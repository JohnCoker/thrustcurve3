'use strict';

const { promisify } = require('util'),
      mongoose = require('mongoose'),
      { MongoMemoryServer } = require('mongodb-memory-server'),
      schema = require('../../../database/schema'),
      contributors = require('../contributors');

const [deleteAccount, deleteSpam, getDeletedUser] =
  [contributors.deleteAccount, contributors.deleteSpam, contributors.getDeletedUser].map(promisify);

describe('contributors', function() {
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

    function model(name, factory) {
      return mongoose.models[name] || factory(mongoose);
    }
    db = {
      Contributor: model('Contributor', schema.ContributorModel),
      Manufacturer: model('Manufacturer', schema.ManufacturerModel),
      Motor: model('Motor', schema.MotorModel),
      MotorNote: model('MotorNote', schema.MotorNoteModel),
      MotorCert: model('MotorCert', schema.MotorCertModel),
      SimFile: model('SimFile', schema.SimFileModel),
      SimFileNote: model('SimFileNote', schema.SimFileNoteModel),
      Rocket: model('Rocket', schema.RocketModel),
      MotorView: model('MotorView', schema.MotorViewModel),
      FavoriteMotor: model('FavoriteMotor', schema.FavoriteMotorModel),
      GuideResult: model('GuideResult', schema.GuideResultModel),
    };
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  let motorId;
  beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    const mfr = await db.Manufacturer.create({
      name: 'Rockets R Us',
      abbrev: 'RRU',
    });
    const motor = await db.Motor.create({
      _manufacturer: mfr._id,
      designation: 'C6',
      commonName: 'C6',
      impulseClass: 'C',
      type: 'SU',
      delays: '3',
      diameter: 0.018,
      length: 0.07,
      avgThrust: 6,
      totalImpulse: 10,
      availability: 'regular',
    });
    motorId = motor._id;
  });

  function contributor(email, name) {
    return db.Contributor.create({
      email: email,
      name: name,
      password: 'secret',
      showEmail: true,
    });
  }

  it('reassigns public data, clears views, and deletes the account', function(done) {
    contributor('michael@example.com', 'Michael Puckett').then(function(user) {
      return Promise.all([
        db.Rocket.create({ _contributor: user._id, name: 'Alpha' }),
        db.FavoriteMotor.create({ _contributor: user._id, _motor: motorId }),
        db.MotorView.create({ _contributor: user._id, _motor: motorId, source: 'search' }),
        db.SimFile.create({
          _contributor: user._id,
          _motor: motorId,
          format: 'RASP',
          dataSource: 'user',
          data: '; C6\n',
        }),
        db.MotorNote.create({
          _contributor: user._id,
          _motor: motorId,
          subject: 'note',
          content: 'hello',
        }),
      ]).then(function() {
        return user;
      });
    }).then(function(user) {
      contributors.deleteAccount(db, user, function(err, result) {
        expect(err).toBeNull();
        expect(result.deletedUser.email).toBe(contributors.DELETED_USER_EMAIL);
        expect(result.deletedUser.password).toBe('*');
        expect(result.simfiles).toBe(1);
        expect(result.motorNotes).toBe(1);
        expect(result.views).toBe(1);
        expect(result.rockets).toBe(1);
        expect(result.favorites).toBe(1);

        const deletedId = result.deletedUser._id;
        db.Contributor.findOne({ email: 'michael@example.com' }, function(err, gone) {
          expect(err).toBeNull();
          expect(gone).toBeNull();
          db.SimFile.findOne({ _motor: motorId }, function(err, file) {
            expect(err).toBeNull();
            expect(file._contributor.toString()).toBe(deletedId.toString());
            db.MotorNote.findOne({ _motor: motorId }, function(err, note) {
              expect(err).toBeNull();
              expect(note._contributor.toString()).toBe(deletedId.toString());
              db.MotorView.findOne({ _motor: motorId }, function(err, view) {
                expect(err).toBeNull();
                expect(view).not.toBeNull();
                expect(view._contributor).toBeUndefined();
                db.Rocket.countDocuments({ name: 'Alpha' }, function(err, rockets) {
                  expect(err).toBeNull();
                  expect(rockets).toBe(0);
                  db.FavoriteMotor.countDocuments({ _motor: motorId }, function(err, favs) {
                    expect(err).toBeNull();
                    expect(favs).toBe(0);
                    result.deletedUser.comparePassword('*', function(err, match) {
                      expect(err).toBeNull();
                      expect(match).toBe(false);
                      done();
                    });
                  });
                });
              });
            });
          });
        });
      });
    }).catch(done.fail);
  });

  it('reuses the same Deleted User', function(done) {
    contributor('one@example.com', 'One').then(function(first) {
      return db.SimFile.create({
        _contributor: first._id,
        _motor: motorId,
        format: 'RASP',
        dataSource: 'user',
        data: 'one',
      }).then(function() {
        return deleteAccount(db, first);
      }).then(function(result) {
        return result.deletedUser._id.toString();
      });
    }).then(function(deletedId) {
      return contributor('two@example.com', 'Two').then(function(second) {
        return db.SimFile.create({
          _contributor: second._id,
          _motor: motorId,
          format: 'RockSim',
          dataSource: 'user',
          data: 'two',
        }).then(function() {
          return deleteAccount(db, second);
        }).then(function(result) {
          return { deletedId: deletedId, again: result.deletedUser._id.toString() };
        });
      });
    }).then(function(ids) {
      expect(ids.again).toBe(ids.deletedId);
      db.Contributor.countDocuments({ email: contributors.DELETED_USER_EMAIL }, function(err, n) {
        expect(err).toBeNull();
        expect(n).toBe(1);
        db.SimFile.find({ _contributor: ids.deletedId }, function(err, files) {
          expect(err).toBeNull();
          expect(files.length).toBe(2);
          done();
        });
      });
    }).catch(done.fail);
  });

  it('refuses to delete the Deleted User account', function(done) {
    contributors.getDeletedUser(db, function(err, deleted) {
      expect(err).toBeNull();
      contributors.deleteAccount(db, deleted, function(err) {
        expect(err).toBeTruthy();
        expect(err.message).toMatch(/cannot delete/);
        db.Contributor.findOne({ email: contributors.DELETED_USER_EMAIL }, function(err, still) {
          expect(err).toBeNull();
          expect(still).not.toBeNull();
          done();
        });
      });
    });
  });

  describe('getDeletedUser', function() {
    it('replaces a password that could be used to log in', async () => {
      const { _id } = await contributor(contributors.DELETED_USER_EMAIL, contributors.DELETED_USER_NAME);

      const deleted = await getDeletedUser(db);

      expect(deleted.id).toBe(_id.toString());
      expect(deleted.password).toBe('*');
      expect((await db.Contributor.findById(_id)).password).toBe('*');
    });

    it('refuses an account someone else registered with the reserved email', async () => {
      const { _id, password } = await contributor(contributors.DELETED_USER_EMAIL, 'Someone Else');

      const err = await getDeletedUser(db).catch(e => e);

      expect(err.message).toMatch(/already registered/);
      expect((await db.Contributor.findById(_id)).password).toBe(password);
    });

    it('adds only one account when called twice at once', async () => {
      // dropping the database also dropped the unique index on email
      await db.Contributor.ensureIndexes();

      const [one, two] = await Promise.all([getDeletedUser(db), getDeletedUser(db)]);

      expect(one.id).toBe(two.id);
      expect(await db.Contributor.countDocuments({ email: contributors.DELETED_USER_EMAIL })).toBe(1);
    });
  });

  describe('deleteSpam', function() {
    const simFile = user => db.SimFile.create({
      _contributor: user._id,
      _motor: motorId,
      format: 'RASP',
      dataSource: 'user',
      data: '; C6\n',
    });
    const motorNote = userId => db.MotorNote.create({
      _contributor: userId,
      _motor: motorId,
      subject: 'note',
      content: 'hello',
    });
    const simFileNote = (userId, file) => db.SimFileNote.create({
      _contributor: userId,
      _simFile: file._id,
      subject: 'note',
      content: 'hello',
    });

    it('deletes the author and all their notes, but keeps their data files', async () => {
      const spammer = await contributor('spammer@example.com', 'Spammer');
      const other = await contributor('other@example.com', 'Other');
      const file = await simFile(spammer);
      const spam = await motorNote(spammer._id);
      await motorNote(spammer._id);
      await simFileNote(spammer._id, file);
      const kept = [await motorNote(other._id), await simFileNote(other._id, file)];

      await deleteSpam(db, spam);

      expect(await db.Contributor.findById(spammer._id)).toBeNull();
      expect(await db.Contributor.findById(other._id)).not.toBeNull();
      expect((await db.MotorNote.find()).map(n => n.id)).toEqual([kept[0].id]);
      expect((await db.SimFileNote.find()).map(n => n.id)).toEqual([kept[1].id]);
      const { _contributor } = await db.SimFile.findById(file._id).populate('_contributor');
      expect(contributors.isDeletedUser(_contributor)).toBe(true);
    });

    it('refuses an author who has permissions, and deletes nothing', async () => {
      const editor = await contributor('editor@example.com', 'Editor');
      await db.Contributor.updateOne({ _id: editor._id }, { $set: { 'permissions.editNotes': true } });
      const spam = await motorNote(editor._id);

      const err = await deleteSpam(db, spam).catch(e => e);

      expect(err.status).toBe(403);
      expect(await db.Contributor.findById(editor._id)).not.toBeNull();
      expect(await db.MotorNote.countDocuments()).toBe(1);
    });

    it('deletes only the note when it belongs to Deleted User', async () => {
      const deleted = await getDeletedUser(db);
      const spam = await motorNote(deleted._id);
      const kept = await motorNote(deleted._id);

      await deleteSpam(db, spam);

      expect((await db.MotorNote.find()).map(n => n.id)).toEqual([kept.id]);
      expect(await db.Contributor.findById(deleted._id)).not.toBeNull();
    });

    it('deletes only the note when its author is already gone', async () => {
      const missing = mongoose.Types.ObjectId();
      const spam = await motorNote(missing);
      const kept = await motorNote(missing);

      await deleteSpam(db, spam);

      expect((await db.MotorNote.find()).map(n => n.id)).toEqual([kept.id]);
    });
  });
});
