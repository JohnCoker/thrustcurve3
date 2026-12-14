"use strict";

const mongoose = require('mongoose'),
      { MongoMemoryServer } = require('mongodb-memory-server'),
      schema = require('../../../database/schema'),
      metadata = require('..');

mongoose.Promise = require('bluebird');

describe('fitting motors and rockets', function() {
  const motor = { diameter: 0.018, length: 0.070 };
  let mongoServer, Rocket, Motor, owner, other;

  beforeAll(async function() {
    mongoServer = await MongoMemoryServer.create({
      instance: { storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(mongoServer.getUri(), {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      useCreateIndex: true,
      useFindAndModify: false,
    });
    Rocket = mongoose.models.Rocket || schema.RocketModel(mongoose);
    Motor = mongoose.models.Motor || schema.MotorModel(mongoose);
    owner = new mongoose.Types.ObjectId();
    other = new mongoose.Types.ObjectId();
  });

  afterAll(async function() {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async function() {
    await Rocket.deleteMany({});
  });

  function req(user) {
    return {
      user: user,
      db: { Rocket, Motor },
      success: function(cb) {
        return function(err, result) {
          if (err)
            throw err;
          cb(result);
        };
      },
    };
  }

  function rocketsFor(user) {
    return new Promise(function(resolve) {
      metadata.getMotorMyRockets(req(user), motor, resolve);
    });
  }

  // mount fields in the defaults or extra go to the launch tube, unless extra has stages
  const MountFields = ['mmtDiameter', 'mmtDiameterUnit', 'mmtLength', 'mmtLengthUnit', 'mmtCount', 'adapters'];

  function save(extra) {
    const fields = Object.assign({
      _contributor: owner,
      name: 'Rocket',
      public: true,
      bodyDiameter: 1,
      bodyDiameterUnit: 'in',
      weight: 4,
      weightUnit: 'oz',
      cd: 0.5,
      guideLength: 36,
      guideLengthUnit: 'in',
      mmtDiameter: 18,
      mmtDiameterUnit: 'mm',
      mmtLength: 80,
      mmtLengthUnit: 'mm',
      mmtCount: 1,
    }, extra);
    const mount = {};
    MountFields.forEach(name => {
      if (name in fields)
        mount[name] = fields[name];
      delete fields[name];
    });
    if (fields.stages == null)
      fields.stages = [{ mmts: [mount] }];
    return new Rocket(fields).save();
  }

  it('counts the available motors that fit the mount or an adapter', async function() {
    await Motor.collection.insertMany([
      { type: 'SU', diameter: 0.018, length: 0.070, availability: 'regular' },
      { type: 'reload', diameter: 0.018, length: 0.070, availability: 'occasional' },
      { type: 'SU', diameter: 0.018, length: 0.070, availability: 'OOP' },
      { type: 'SU', diameter: 0.018, length: 0.095, availability: 'regular' },
      { type: 'SU', diameter: 0.013, length: 0.045, availability: 'regular' },
    ]);
    const count = (rocket, filter = {}) => new Promise(resolve => metadata.countRocketMotors(req(), rocket, filter, resolve));
    const plain = await save();
    expect(await count(plain)).toBe(2);
    expect(await count(plain, { type: { $nin: ['SU'] } })).toBe(1);
    const adapters = [{ mmtDiameter: 13, mmtDiameterUnit: 'mm', mmtLength: 50, mmtLengthUnit: 'mm' }];
    expect(await count(await save({ adapters }))).toBe(3);
    expect(await count({ stages: [] })).toBe(0);
  });

  it('returns nothing without a user or a motor size', function(done) {
    save().then(function() {
      metadata.getMotorMyRockets(req(null), motor, function(none) {
        expect(none).toEqual([]);
        metadata.getMotorMyRockets(req({ _id: owner }), { diameter: 0, length: 0.07 }, function(unsized) {
          expect(unsized).toEqual([]);
          done();
        });
      });
    }).catch(done.fail);
  });

  it('returns the owner rockets whose launch tube fits, in name order', function(done) {
    Promise.all([
      save({ name: 'Wide', mmtDiameter: 29 }),
      save({ name: 'Fits' }),
      save({ name: 'Short', mmtLength: 50 }),
      save({
        name: 'Someone Else',
        _contributor: other,
      }),
      save({
        name: 'Sustainer Only',
        mmtDiameter: 29,
        mmtLength: 100,
        stages: [
          { name: 'Booster', mmts: [{ mmtDiameter: 29, mmtDiameterUnit: 'mm', mmtLength: 100, mmtLengthUnit: 'mm', mmtCount: 1 }] },
          { name: 'Sustainer', mmts: [{ mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 80, mmtLengthUnit: 'mm', mmtCount: 1 }] },
        ],
      }),
      save({
        name: 'Near',
        mmtDiameter: 19.4,
      }),
      save({
        name: 'Far',
        mmtDiameter: 20,
      }),
    ]).then(function() {
      return rocketsFor({ _id: owner });
    }).then(function(rockets) {
      expect(rockets.map(rocket => rocket.name)).toEqual(['Fits', 'Near']);
      done();
    }).catch(done.fail);
  });

  it('matches a launch tube that has entered units but no stored meter values', function(done) {
    save({ name: 'Entered' }).then(function(rocket) {
      return Rocket.updateOne({ _id: rocket._id }, { $unset: { 'stages.0.mmts.0.mmtDiameterMKS': '', 'stages.0.mmts.0.mmtLengthMKS': '' } });
    }).then(function() {
      return rocketsFor({ _id: owner });
    }).then(function(rockets) {
      expect(rockets.map(rocket => rocket.name)).toEqual(['Entered']);
      done();
    }).catch(done.fail);
  });

  it('matches an adapter on the launch tube, including mixed units', function(done) {
    Promise.all([
      save({
        name: 'Adapter',
        mmtDiameter: 29,
        mmtLength: 100,
        adapters: [{ mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 3, mmtLengthUnit: 'in' }],
      }),
      save({
        name: 'Short Adapter',
        mmtDiameter: 29,
        mmtLength: 100,
        adapters: [{ mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 50, mmtLengthUnit: 'mm' }],
      }),
      save({
        name: 'Inch Adapter',
        mmtDiameter: 29,
        mmtLength: 100,
        adapters: [{ mmtDiameter: 0.71, mmtDiameterUnit: 'in', mmtLength: 2.76, mmtLengthUnit: 'in' }],
        designFile: {
          name: 'inch.ork',
          format: 'OpenRocket',
          mimeType: 'application/xml',
          content: Buffer.from('<rocket/>'),
          mmrsimShareLink: 'https://mmrsim.mountainmanrockets.com/#d=1.inch',
        },
      }),
    ]).then(function() {
      return rocketsFor({ _id: owner });
    }).then(function(rockets) {
      expect(rockets.map(rocket => rocket.name)).toEqual(['Adapter', 'Inch Adapter']);
      const inch = rockets[1];
      expect(inch.designFile.mmrsimShareLink).toBe('https://mmrsim.mountainmanrockets.com/#d=1.inch');
      expect(inch.designFile.content).toBeUndefined();
      done();
    }).catch(done.fail);
  });
});
