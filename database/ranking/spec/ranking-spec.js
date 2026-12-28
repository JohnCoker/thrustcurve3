"use strict";

const { promisify } = require('util');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const schema = require('../../schema/schema');
const ranking = require('../ranking');

describe("ranking", function() {
  let manufacturer = null;

  let db;
  let mongoServer;
  beforeAll(async () => {
    // WiredTiger is the MongoDB 7 storage engine. mongodb-memory-server defaults to ephemeralForTest.
    mongoServer = await MongoMemoryServer.create({
      instance: { storageEngine: "wiredTiger" },
    });
    const mongoUri = mongoServer.getUri();
    await mongoose.connect(mongoUri, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      useCreateIndex: true,
      useFindAndModify: false
    });

    db = {
      mongoose: mongoose,
      Manufacturer: mongoose.models.Manufacturer || schema.ManufacturerModel(mongoose),
      Motor: schema.MotorModel(mongoose),
      MotorView: schema.MotorViewModel(mongoose),
      MotorRanking: schema.MotorRankingModel(mongoose),
    };
    Object.freeze(db);

    const mfr = new db.Manufacturer({
      name: 'Rockets R Us',
      abbrev: 'RRU',
      aliases: ['RocketsRUs', 'RRUS'],
      website: 'http://rocketsrus.com/'
    });
    manufacturer = await mfr.save();
    expect(manufacturer).toBeTruthy();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.dropDatabase();
  });

  it("build", function( done) {
    expect(manufacturer).toBeDefined();

    const motorIds = [];
    let promises = [];
    const impulseClassCount = 15;
    let avg = 1.5;
    // Impulse numbers here match NAR motor code impulse limits:
    //   http://www.nar.org/standards-and-testing-committee/standard-motor-codes/
    for (let i = 0; i < impulseClassCount; i++) {
      const cls = String.fromCharCode('A'.charCodeAt(0) + i).toUpperCase();
      const desig = cls + Math.round(avg).toFixed();

      promises.push( db.Motor.create({
        _manufacturer: manufacturer,
        designation: desig,
        commonName: desig,
        delays: 'P',
        type: 'SU',
        impulseClass: cls,
        diameter: 18,
        length: 100,
        avgThrust: avg,
        totalImpulse: avg * 3,
        availability: 'regular'
      })
      .then( function( saved){
        motorIds.push( saved._id);
      }));
      avg *= 2.0;
    }

    Promise.all(promises)
    .then( function(){
      expect(motorIds.length).toBe( impulseClassCount);
      promises = [];
    })
    .then( function(){
      // this needs to be >= 101, or else the ranker will reject.
      const sampleSize = 200;
      const sequentialViews = 50;

      const loopStartTime = new Date().getTime(); // magic numbers #2,3
      for (let index = 0; index < sampleSize; index++) {
        const viewTime = new Date(loopStartTime + Math.random() * 500);

        let currentMotor;
        if (index < sequentialViews){
          currentMotor = motorIds[Math.floor(impulseClassCount / 2)];
        }else{
          currentMotor = motorIds[Math.floor(Math.random() * motorIds.length)];
        }
        expect(currentMotor).not.toBeNull();

        promises.push(
          db.MotorView.create({
            _motor: currentMotor,
            createdAt: viewTime,
            updateAt: viewTime,
          }, function( err, currentView){
            expect(err).toBeNull();
          })
        );
      }
      return Promise.all( promises);
    })
    .then( function(){
      // Use native driver - drop collection to avoid MongoMemoryServer/Mongoose quirks
      return new Promise((resolve, reject) => {
        mongoose.connection.db.dropCollection('motorrankings', err => {
          if (err && err.codeName !== 'NamespaceNotFound') reject(err);
          else resolve();
        });
      });
    })
    .then( function(){
      ranking.build(db, function(err, result) {
        expect( err).toBeFalsy();
        if( err){
          console.log(err);
          done();
        }
        expect( result).toBeTruthy();

        expect( result.overall ).toBeTruthy();
        expect( result.overall.motors).toBeTruthy();
        expect( result.overall.motors.length).toBe(15);

        expect( result.categories).toBeTruthy();
        expect( result.categories.length).toBe(5);
        for (let index = 0; index < result.categories.length; index++) {
          const category = result.categories[index];

          expect( category).toBeTruthy();
          expect( category.label).toBeDefined();
          expect( category.classes).toBeDefined();
          expect( category.motors).toBeDefined();
          expect( category.motors.length).toBe( category.classes.length);
        }

        done();
      });

    })
    .catch( function(err){
      console.error("catch-all error block!");
      fail(err);
      done();
    });
  });

  describe("with a fixed maxDate", function() {
    const maxDate = new Date('2024-03-31T00:00:00Z');
    const calculate = promisify(ranking.calculate),
          build = promisify(ranking.build);

    let motors;
    beforeEach(async () => {
      motors = await db.Motor.insertMany(Array.from({ length: 12 }, (_, i) => ({
        _manufacturer: manufacturer,
        designation: 'C' + (i + 1),
        commonName: 'C' + (i + 1),
        delays: 'P',
        type: 'SU',
        impulseClass: 'C',
        diameter: 18,
        length: 100,
        avgThrust: i + 1,
        totalImpulse: 9,
        availability: 'regular'
      })));
    });

    /** View every motor once on each day, counted from maxDate. */
    const viewOn = (...days) => db.MotorView.insertMany(days.flatMap(day => motors.map(motor => ({
      _motor: motor._id,
      createdAt: new Date(maxDate.getTime() + day * 24 * 60 * 60 * 1000)
    }))));
    const viewCounts = doc => doc.overall.motors.map(m => m.views);

    it("calculate includes views up to and at maxDate", async function() {
      // ten views of each motor in range, the last at the limit, and one after it
      await viewOn(-9, -8, -7, -6, -5, -4, -3, -2, -1, 0, 1);

      expect(viewCounts(await calculate({ ...db, maxDate }))).toEqual(Array(12).fill(10));
    });

    it("has no result, and no error, without enough views", async function() {
      expect(await calculate({ ...db, maxDate })).toBeUndefined();

      // more than the minimum of 100, but only after the limit
      await viewOn(1, 2, 3, 4, 5, 6, 7, 8, 9);
      expect(await calculate({ ...db, maxDate })).toBeUndefined();

      await viewOn(0);
      expect(await build({ ...db, maxDate })).toBeUndefined();
      expect(await db.MotorRanking.countDocuments()).toBe(0);
    });

    it("simultaneous builds all get the one saved ranking", async function() {
      // dropping the database also dropped the unique index on the date
      await db.MotorRanking.createIndexes();
      await viewOn(-9, -8, -7, -6, -5, -4, -3, -2, -1, 0);
      const results = await Promise.all(Array.from({ length: 4 }, () => build({ ...db, maxDate })));
      const saved = await db.MotorRanking.find();
      expect(saved.length).toBe(1);
      expect(results.map(result => result.id)).toEqual(results.map(() => saved[0].id));
    });

    it("build keeps the day's ranking unless forced to replace it", async function() {
      await viewOn(-9, -8, -7, -6, -5, -4, -3, -2, -1, 0);
      const first = await build({ ...db, maxDate });
      expect(viewCounts(first)).toEqual(Array(12).fill(10));

      await viewOn(-10);
      const kept = await build({ ...db, maxDate });
      expect(kept.id).toBe(first.id);
      expect(viewCounts(kept)).toEqual(Array(12).fill(10));

      await build({ ...db, maxDate, force: true });
      const saved = await db.MotorRanking.find();
      expect(saved.map(r => r.id)).toEqual([first.id]);
      expect(viewCounts(saved[0])).toEqual(Array(12).fill(11));
    });
  });
});
