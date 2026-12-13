'use strict';

const mongoose = require('mongoose'),
      { MongoMemoryServer } = require('mongodb-memory-server'),
      schema = require('../../schema'),
      startup = require('..');

describe('startup', function() {
  let db;
  let mongoServer;

  beforeAll(async () => {
    // WiredTiger is the MongoDB 7 storage engine. mongodb-memory-server defaults to ephemeralForTest.
    mongoServer = await MongoMemoryServer.create({
      instance: { storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(mongoServer.getUri(), {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      useCreateIndex: true,
      useFindAndModify: false
    });
    db = {
      GuideResult: mongoose.models.GuideResult || schema.GuideResultModel(mongoose),
      MotorView: mongoose.models.MotorView || schema.MotorViewModel(mongoose),
    };
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(() => mongoose.connection.dropDatabase());

  describe('removeOldRecords', function() {
    /** Add a record last updated each number of days ago, without the fields that deleting does not read. */
    const insertUpdated = (model, ...days) => model.collection.insertMany(days.map(age => (
      { age, updatedAt: new Date(Date.now() - age * 24 * 60 * 60 * 1000) })));
    const agesLeft = async model => (await model.collection.find().sort({ age: 1 }).toArray()).map(({ age }) => age);

    it('deletes guide results after 60 days', async () => {
      await insertUpdated(db.GuideResult, 0, 59, 62, 400);

      await startup.removeOldRecords(db);

      expect(await agesLeft(db.GuideResult)).toEqual([0, 59]);
    });

    it('deletes motor views after a year, keeping whole months', async () => {
      await insertUpdated(db.MotorView, 0, 62, 364, 398, 800);

      await startup.removeOldRecords(db);

      expect(await agesLeft(db.MotorView)).toEqual([0, 62, 364]);
    });

    it('reports a failure, but still deletes the others', async () => {
      await insertUpdated(db.MotorView, 0, 800);
      const failure = new Error('cannot delete');
      const GuideResult = { deleteMany: () => ({ exec: () => Promise.reject(failure) }) };

      const err = await startup.removeOldRecords({ ...db, GuideResult }).catch(e => e);

      expect(err.errors).toEqual([failure]);
      expect(await agesLeft(db.MotorView)).toEqual([0]);
    });
  });

  it('expireSessions has MongoDB remove sessions at their expiration date', async () => {
    await startup.expireSessions(mongoose.connection);

    const indexes = await mongoose.connection.collection('sessions').indexes();
    expect(indexes.find(({ key }) => key.expires === 1).expireAfterSeconds).toBe(0);
  });
});
