"use strict";

const async = require('async'),
      mongoose = require('mongoose'),
      { MongoMemoryServer } = require('mongodb-memory-server'),
      schema = require('..'),
      mounts = require('../../../lib/mounts');
mongoose.Promise = require('bluebird');

describe('schemas', function() {
  let startTime;
  let mongoServer;

  beforeAll(async () => {
    // WiredTiger is the MongoDB 7 storage engine. mongodb-memory-server defaults to ephemeralForTest.
    mongoServer = await MongoMemoryServer.create({
      instance: { storageEngine: 'wiredTiger' },
    });
    const mongoUri = mongoServer.getUri();
    await mongoose.connect(mongoUri, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      useCreateIndex: true,
      useFindAndModify: false
    });
    startTime = new Date();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await new Promise((resolve, reject) => {
      mongoose.connection.db.dropDatabase(err => {
        if (err) reject(err);
        else resolve();
      });
    });
  });

  describe('manufacturer', function() {
    var ManufacturerModel = null;

    beforeAll(function(done) {
      ManufacturerModel = mongoose.models.Manufacturer || schema.ManufacturerModel(mongoose);
      done();
    });

    beforeEach( function(done){
      new ManufacturerModel({
          name: 'Rockets R Us',
          abbrev: 'RRU',
          aliases: ['RocketsRUs', 'RRUS'],
          website: 'http://rocketsrus.com/'
      }).save(function(err) {
        expect(err).toBeNull();
        done();
      });
    });

    it('manufacturers may be saved to the database.', function( done) {
      ManufacturerModel.countDocuments().exec().then( function( cnt ){
          expect(cnt).toBeGreaterThan( 0);
          done();
      });
    });

    it('can find manufacturer by abbrev', function( done) {
      ManufacturerModel.findOne({ abbrev: 'RRU' }).exec()
      .then( function( found ){
        var now = new Date();

        expect(found).toBeDefined();
        expect(found).not.toBeNull();
        expect(found._id).toBeDefined();

        expect(found.createdAt).toBeDefined();
        expect(found.createdAt).toBeGreaterThan(startTime);
        expect(found.createdAt).toBeLessThan(now);

        expect(found.updatedAt).toBeDefined();
        expect(found.updatedAt).toBeGreaterThan(startTime);
        expect(found.updatedAt).toBeLessThan(now);

        expect(found.name).toBe('Rockets R Us');
        expect(found.abbrev).toBe('RRU');
        expect(found.aliases.join()).toBe('RocketsRUs,RRUS');
        expect(found.website).toBe('http://rocketsrus.com/');
        expect(found.active).toBe(true);

        done();
      });

    });

    it('can find active manufacturers', function( done) {
      ManufacturerModel.find({ active: true }).countDocuments().exec()
      .then( function(count) {
        expect( count).toBeDefined();
        expect( count).toBeGreaterThan(0);
        done();
      });
    });

    it('update', function( done) {
      var queryTime;

      queryTime = new Date();
      ManufacturerModel.findOne({ abbrev: 'RRU' }).exec()
      .then( function( priorFound) {
        expect(priorFound).toBeDefined();

        priorFound.aliases = priorFound.aliases.concat(['RUS']);
        priorFound.save( function(err){
          expect(err).toBeNull();
          if (err) return done();
          setImmediate(function(){
            ManufacturerModel.findOne({ abbrev: 'RRU' }).exec()
            .then( function( updated){
              var now = new Date();

              expect(updated).toBeDefined();
              expect(updated).not.toBeNull();
              expect(updated._id.toString()).toBe( priorFound._id.toString());
              expect(updated.createdAt.toISOString()).toBe( priorFound.createdAt.toISOString());
              expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(queryTime.getTime());
              expect(updated.updatedAt.getTime()).toBeLessThanOrEqual(now.getTime());
              expect(updated.aliases.indexOf('RUS')).toBeGreaterThan(-1);

              done();
            });
          });
        });
      });
    });
  });

  // certorg (aka Certification Orginization )
  var CertOrgModel = null;
  describe('certorg', function() {

    beforeAll( function(done){
      CertOrgModel = schema.CertOrgModel(mongoose);
      done();
    });

    beforeEach( function(done){
      new CertOrgModel({
        name: 'Good Rocketry Association',
        abbrev: 'GRA',
        aliases: ['GoodRocketry', 'Good'],
        website: 'http://goodrocketry.org/'
      }).save(function(err) {
        expect(err).toBeNull();
        done();
      });
    });

    it('certorgs may be saved to the database', function( done) {
      CertOrgModel.countDocuments().exec()
      .then( function( cnt ){
        expect(cnt).toBeGreaterThan( 0);
        done();
      });
    });

    it('find abbrev', function( done){
      CertOrgModel.findOne({ abbrev: 'GRA' }).exec()
      .then( function( found) {

        expect(found).toBeDefined();
        expect(found).not.toBeNull();

        expect(found._id).toBeDefined();
        expect(found.createdAt).toBeDefined();
        expect(found.updatedAt).toBeDefined();
        expect(found.name).toBe('Good Rocketry Association');
        expect(found.abbrev).toBe('GRA');
        expect(found.aliases.join()).toBe('GoodRocketry,Good');
        expect(found.website).toBe('http://goodrocketry.org/');
        done();
      });
    });

    it('find active', function( done) {
      CertOrgModel.findOne({ active: true }).countDocuments().exec()
      .then( function( orgCount ) {
        expect( orgCount).toBeDefined();
        expect( orgCount).toBeGreaterThan(0);
        done();
      });
    });
  });

  describe('contributor', function() {
    var ContributorModel = null;

    beforeAll( function(done){
      ContributorModel = schema.ContributorModel(mongoose);
      done();
    });

    beforeEach( function( done){
      new ContributorModel({
          email: 'joe@xample.com',
      	  name: 'Joe Anyone',
      	  organization: 'XYZ Rocket Club',
          password: 'very secret',
      	  showEmail: true,
      	  website: 'http://example.com/joes-rockets.html',
      }).save(function(err) {
        expect(err).toBeNull();
        done();
      });
    });

    it('certorgs may be saved to the database', function( done) {
      ContributorModel.countDocuments().exec()
      .then( function( cnt ){
        expect(cnt).toBeGreaterThan( 0);
        done();
      });
    });

    it('verify saved', function( done ) {
      ContributorModel.findOne({ email: 'joe@xample.com' }).exec()
      .then( function( found ){

        expect(found).toBeDefined();
        expect(found.email).toBe('joe@xample.com');
      	expect(found.password).toMatch(/^\$2a\$11\$[a-zA-Z0-9+\/.]+=*$/);
      	expect(found.name).toBe('Joe Anyone');
      	expect(found.organization).toBe('XYZ Rocket Club');
        expect(found.showEmail).toBe(true);
	expect(found.website).toBe('http://example.com/joes-rockets.html');

        done();
      });
    });

    it('contributor password match', function( done ) {
      ContributorModel.findOne({ email: 'joe@xample.com' }).exec()
      .then( function( found) {

        expect(found).toBeDefined();
      	found.comparePassword('very secret', function(err, isMatch) {
      	  if (err){
      	    console.error(err);
            fail('passwords do not match');
      	  }else{
      	    expect(isMatch).toBe(true);
            done();
          }
        });
      });
    });

    it('comparePassword fail', function( done) {
      ContributorModel.findOne({ email: 'joe@xample.com' }).exec()
      .then( function( found) {
        expect(found).toBeDefined();

	      found.comparePassword('vary sacred', function(err, isMatch) {
      	  if (err){
      	    console.error(err);
      	  }else{
      	    expect(isMatch).toBe(false);
            done();
          }
        });
      });
    });

    it('hasPermission', function( done) {
      ContributorModel.findOne({ email: 'joe@xample.com' }).exec()
      .then( function( found) {
        expect( found.hasPermission('editMotors')).toBe(false);
        expect( found.hasPermission('noSuchPerm')).toBe(false);
        done();
      });
    });
  });

  describe('intIdMap', function() {
    var IntIdMapModel = null;
    var orgs;

    beforeAll(function(done) {
      IntIdMapModel = schema.IntIdMapModel(mongoose);
      done();
    });

    let mapped;
    beforeEach(function(done) {
      orgs = [];
      async.series([
        function(cb) {
          new CertOrgModel({
            name: 'Old Rocketry Association',
            abbrev: 'ORA',
            migratedId: 1,
          }).save(function(err, doc) {
            expect(err).toBeNull();
            if (doc)
              orgs[0] = doc;
            cb();
          });
        },
        function(cb) {
          new CertOrgModel({
            name: 'New Rocketry Association',
            abbrev: 'NRA',
          }).save(function(err, doc) {
            expect(err).toBeNull();
            if (doc)
              orgs[1] = doc;
            cb();
          });
        },
        function(cb) {
          new CertOrgModel({
            name: 'Another Rocketry Association',
            abbrev: 'ARA',
          }).save(function(err, doc) {
            expect(err).toBeNull();
            if (doc)
              orgs[2] = doc;
            cb();
          });
        },
        function(cb) {
          expect(orgs.length).toBe(3);
          for (var i = 0; i < orgs.length; i++)
            expect(orgs[i].name).toBeDefined();
          IntIdMapModel.map(orgs, function(err, ints) {
            expect(err).toBeNull();
            expect(ints.length).toBe(3);
            expect(ints[0]).toBe(1);
            for (var i = 1; i < ints.length; i++) {
              expect(ints[i]).toBeGreaterThan(1000000);
              for (var j = 0; j < i; j++)
                expect(ints[i]).not.toBe(ints[j]);
            }
            mapped = ints;

            IntIdMapModel.countDocuments().exec().then(function(count) {
              expect(count).toBe(3);
              cb();
            });
          });
        }
      ], function(err) {
        expect(err).toBeNull();
        done();
      });
    });

    it("count", function(done) {
      IntIdMapModel.countDocuments(function(err, count) {
        expect(err).toBe(null);
        expect(count).toBe(3);
        done();
      });
    });

    it("lookupOne non-existent", function(done) {
      IntIdMapModel.lookupOne(CertOrgModel, 3, function(err, doc) {
        expect(err).toBeNull();
        expect(doc).toBeUndefined();
        done();
      });
    });
    it("lookup non-existent", function(done) {
      IntIdMapModel.lookup(CertOrgModel, [3, 2003, 1000003], function(err, docs) {
        expect(err).toBeNull();
        expect(docs).toBeDefined();
        expect(docs.length).toBe(0);
        done();
      });
    });

    it("lookupOne", function(done) {
      IntIdMapModel.lookupOne(CertOrgModel, 1, function(err, doc) {
        expect(err).toBeNull();
        expect(doc).toBeDefined();
        expect(doc._id.toString()).toBe(orgs[0]._id.toString());
        done();
      });
    });
    it("lookup", function(done) {
      IntIdMapModel.lookup(CertOrgModel, [1, 2002, mapped[1]], function(err, docs) {
        expect(err).toBeNull();
        expect(docs).toBeDefined();
        expect(docs.length).toBe(2);
        expect(docs[0]._id.toString()).toBe(orgs[0]._id.toString());
        if (docs[1]._id.toString() != orgs[1]._id.toString() && docs[1]._id.toString() != orgs[2]._id.toString())
          expect(docs[1]._id.toString()).toBe(orgs[1]._id.toString() + ' | ' + orgs[2]._id.toString());
        done();
      });
    });

    it("re-map old", function(done) {
      IntIdMapModel.mapOne(orgs[0], function(err, int) {
        expect(err).toBeNull();
        expect(int).toBe(1);
        done();
      });
    });

    it("re-map new", function(done) {
      const N = 10;
      let finished = 0;
      for (let i = 0; i < N; i++) {
        const which = 1 + i % 2;
        IntIdMapModel.mapOne(orgs[which], function(err, int) {
          expect(err).toBeNull();
          expect(int).toBe(mapped[which]);
          finished++;
          if (finished === N)
            done();
        });
      }
    });
  });

  describe('rocket', function() {
    var RocketModel;

    beforeAll(function() {
      RocketModel = mongoose.models.Rocket || schema.RocketModel(mongoose);
    });

    function baseRocket(extra) {
      return Object.assign({
        _contributor: new mongoose.Types.ObjectId(),
        name: 'Alpha',
        bodyDiameter: 1,
        bodyDiameterUnit: 'in',
        weight: 4,
        weightUnit: 'oz',
        cd: 0.5,
        guideLength: 36,
        guideLengthUnit: 'in',
        mmtDiameter: 18,
        mmtDiameterUnit: 'mm',
        mmtLength: 3,
        mmtLengthUnit: 'in',
        mmtCount: 1,
      }, extra);
    }

    it('gives a rocket without stages an empty launch tube, ignoring root mount fields', function(done) {
      new RocketModel(baseRocket()).save(function(err, rocket) {
        expect(err).toBeNull();
        expect(rocket.stages.length).toBe(1);
        const mount = rocket.stages[0].mmts[0];
        expect(mounts.launchMount(rocket)).toBe(mount);
        expect(mount.mmtDiameter).toBeUndefined();
        expect(mount.mmtDiameterMKS).toBeNull();
        expect(mount.mmtCount).toBe(1);
        expect(rocket.mmtDiameter).toBeNull();
        expect(rocket.mmtDiameterMKS).toBeNull();
        expect(rocket.mmtCount).toBe(1);
        done();
      });
    });

    it('copies the first stage mount onto the root', function(done) {
      new RocketModel(baseRocket({
        stages: [{
          name: 'Booster',
          mmts: [{
            mmtDiameter: 29,
            mmtDiameterUnit: 'mm',
            mmtLength: 6,
            mmtLengthUnit: 'in',
            mmtCount: 2,
            adapters: [{
              mmtDiameter: 24,
              mmtDiameterUnit: 'mm',
              mmtLength: 70,
              mmtLengthUnit: 'mm',
              weight: 5,
              weightUnit: 'g',
            }],
          }],
        }],
      })).save(function(err, rocket) {
        expect(err).toBeNull();
        RocketModel.findById(rocket._id).exec(function(err, found) {
          expect(err).toBeNull();
          expect(found.mmtDiameter).toBe(29);
          expect(found.mmtDiameterUnit).toBe('mm');
          expect(found.mmtDiameterMKS).toBeCloseTo(0.029);
          expect(found.mmtLength).toBe(6);
          expect(found.mmtLengthUnit).toBe('in');
          expect(found.mmtLengthMKS).toBeCloseTo(0.1524);
          expect(found.stages[0].name).toBe('Booster');
          expect(found.mmtCount).toBe(2);
          expect(found.adapters.length).toBe(1);
          expect(found.adapters[0].mmtDiameter).toBe(24);
          expect(found.adapters[0].mmtLength).toBe(70);
          expect(found.adapters[0].weight).toBe(5);
          expect(found.adapters[0].weightUnit).toBe('g');
          expect(found.stages[0].mmts[0].mmtDiameterMKS).toBeCloseTo(0.029);
          expect(found.stages[0].mmts[0].mmtLengthMKS).toBeCloseTo(0.1524);
          done();
        });
      });
    });

    it('stores each stage body diameter, body length, and weight with their MKS values', async function() {
      const created = await new RocketModel(baseRocket({
        stages: [{
          name: 'Booster',
          bodyDiameter: 2.6,
          bodyDiameterUnit: 'in',
          bodyLength: 40,
          bodyLengthUnit: 'in',
          weight: 4,
          weightUnit: 'oz',
          mmts: [{ mmtDiameter: 29, mmtDiameterUnit: 'mm', mmtLength: 6, mmtLengthUnit: 'in', mmtCount: 1 }],
        }, {
          name: 'Sustainer',
          bodyDiameter: 41.6,
          bodyDiameterUnit: 'mm',
          mmts: [],
        }],
      })).save();

      const found = await RocketModel.findById(created._id);
      expect(found.stages[0].bodyDiameter).toBe(2.6);
      expect(found.stages[0].bodyDiameterUnit).toBe('in');
      expect(found.stages[0].bodyDiameterMKS).toBeCloseTo(0.06604, 5);
      expect(found.stages[0].bodyLength).toBe(40);
      expect(found.stages[0].bodyLengthMKS).toBeCloseTo(1.016, 5);
      expect(found.stages[1].bodyLengthMKS).toBeNull();
      expect(found.stages[0].weight).toBe(4);
      expect(found.stages[0].weightUnit).toBe('oz');
      expect(found.stages[0].weightMKS).toBeCloseTo(0.1134, 4);
      expect(found.stages[1].bodyDiameterMKS).toBeCloseTo(0.0416, 5);
      expect(found.stages[1].weight).toBeUndefined();
      expect(found.stages[1].weightMKS).toBeNull();
    });

    it('clears the root mount when the first stage has no tube', function(done) {
      new RocketModel(baseRocket({
        mmtCount: 3,
        adapters: [{
          mmtDiameter: 13,
          mmtDiameterUnit: 'mm',
          mmtLength: 1.75,
          mmtLengthUnit: 'in',
          weight: 0.1,
          weightUnit: 'oz',
        }],
        stages: [{ name: 'Booster', mmts: [] }],
      })).save(function(err, rocket) {
        expect(err).toBeNull();
        RocketModel.findById(rocket._id).exec(function(err, found) {
          expect(err).toBeNull();
          expect(found.stages[0].mmts.length).toBe(0);
          expect(mounts.launchMount(found)).toEqual({});
          expect(found.mmtDiameter).toBeNull();
          expect(found.mmtDiameterUnit).toBeNull();
          expect(found.mmtDiameterMKS).toBeNull();
          expect(found.mmtLength).toBeNull();
          expect(found.mmtLengthUnit).toBeNull();
          expect(found.mmtLengthMKS).toBeNull();
          expect(found.mmtCount).toBeNull();
          expect(found.adapters.length).toBe(0);
          done();
        });
      });
    });

    it('does not bring back a removed launch tube from the root copy', function(done) {
      new RocketModel(stagedRocket()).save(function(err, rocket) {
        expect(err).toBeNull();
        expect(rocket.stages[0].mmts.length).toBe(1);
        rocket.stages[0].mmts.splice(0, 1);
        rocket.save(function(err, saved) {
          expect(err).toBeNull();
          expect(saved.stages[0].mmts.length).toBe(0);
          expect(saved.mmtDiameter).toBeNull();
          expect(saved.mmtCount).toBeNull();
          done();
        });
      });
    });

    function stagedRocket() {
      return baseRocket({
        stages: [{
          name: 'Booster',
          mmts: [{
            mmtDiameter: 29,
            mmtDiameterUnit: 'mm',
            mmtLength: 6,
            mmtLengthUnit: 'in',
            mmtCount: 1,
            adapters: [{ mmtDiameter: 24, mmtDiameterUnit: 'mm', mmtLength: 70, mmtLengthUnit: 'mm' }],
          }],
        }],
      });
    }

    it('copies an edit and a new adapter on the launch tube onto the root', async function() {
      const created = await new RocketModel(stagedRocket()).save();
      const found = await RocketModel.findById(created._id);
      const mount = found.stages[0].mmts[0];
      mount.mmtLength = 8;
      mount.adapters.push({ mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 70, mmtLengthUnit: 'mm' });
      await found.save();

      const saved = await RocketModel.findById(created._id);
      expect(saved.mmtLength).toBe(8);
      expect(saved.mmtLengthMKS).toBeCloseTo(0.2032);
      expect(saved.adapters.map(adapter => adapter.mmtDiameter)).toEqual([24, 18]);
      expect(saved.stages[0].mmts[0].mmtLengthMKS).toBeCloseTo(0.2032);
    });

    it('replaces a change made only to the root mount of a staged rocket', async function() {
      const created = await new RocketModel(stagedRocket()).save();
      const found = await RocketModel.findById(created._id);
      found.mmtLength = 8;
      found.adapters = [];
      await found.save();

      const saved = await RocketModel.findById(created._id);
      expect(saved.mmtLength).toBe(6);
      expect(saved.adapters.length).toBe(1);
    });
  });

  describe('rocketImport', function() {
    var RocketImportModel;

    beforeAll(function() {
      RocketImportModel = mongoose.models.RocketImport || schema.RocketImportModel(mongoose);
    });

    it('holds a design file with its stages and notes', async function() {
      const created = await new RocketImportModel({
        _contributor: new mongoose.Types.ObjectId(),
        token: 'abc123',
        name: 'Alpha.ork',
        format: 'OpenRocket',
        mimeType: 'application/x-openrocket',
        content: Buffer.from('<openrocket/>'),
        stages: [{ name: 'Sustainer', mmts: [{ mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtCount: 1 }] }],
        notes: ['The dry figures include a motor the file did not separate.'],
      }).save();

      const found = await RocketImportModel.findById(created._id);
      expect(found.content.toString()).toBe('<openrocket/>');
      expect(found.stages[0].mmts[0].mmtDiameter).toBe(18);
      expect(found.notes).toEqual(['The dry figures include a motor the file did not separate.']);
    });

    it('expires a held design file after a day', async function() {
      await RocketImportModel.syncIndexes();
      const indexes = await RocketImportModel.collection.indexes();
      const ttl = indexes.find(index => index.key.createdAt === 1);
      expect(ttl).toBeDefined();
      expect(ttl.expireAfterSeconds).toBe(24 * 60 * 60);
    });
  });

  describe('permissions', function() {
    describe("getPermissionKey", function() {
      it("missing", function() {
        expect(schema.getPermissionKey()).toBeUndefined();
        expect(schema.getPermissionKey(null)).toBeUndefined();
        expect(schema.getPermissionKey('')).toBeUndefined();
        expect(schema.getPermissionKey({a:1})).toBeUndefined();
      });
      it("invalid", function() {
        expect(schema.getPermissionKey('stuff')).toBeUndefined();
      });
      it("motors", function() {
        expect(schema.getPermissionKey('motors')).toBe('editMotors');
        expect(schema.getPermissionKey('Motors')).toBe('editMotors');
        expect(schema.getPermissionKey('editMotors')).toBe('editMotors');
      });
    });
  });

});
