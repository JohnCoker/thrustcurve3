import fs from 'fs';
import path from 'path';
import { MongoClient, ObjectId, Db } from 'mongodb';
import { DELETED_USER_EMAIL } from '../../lib/contributors';
import { openRocketComplete, Samples } from './helpers';

/** IDs of the temporary records, all distinct from anything in the sample database. */
export const Temp = {
  account: 'e2e000000000000000000001',
  closed: 'e2e000000000000000000002',
  spammer: 'e2e000000000000000000003',
  motorNote: 'e2e000000000000000000004',
  simFileNote: 'e2e000000000000000000005',
  spamNote: 'e2e000000000000000000006',
  keptNote: 'e2e00000000000000000000e',
  simFile: 'e2e000000000000000000007',
  spamFile: 'e2e00000000000000000000d',
  rocket: 'e2e000000000000000000008',
  /** has a RASAero design file, which names motors as their data files do */
  rasaeroRocket: 'e2e00000000000000000000f',
  cert: 'e2e000000000000000000009',
  manufacturer: 'e2e00000000000000000000a',
  certOrg: 'e2e00000000000000000000b',
  /** stands for no certification, as in the production database */
  uncertified: 'e2e000000000000000000010',
  motor: 'e2e00000000000000000000c',
};

/** Row ID of the temporary rocket in the old site's database. */
export const OldRocketId = 999998;

/** Login names of the temporary accounts; the password is the same as for the other test users. */
export const TempEmail = {
  account: 'smoke.account@example.com',
  closed: 'smoke.closed@example.com',
  spammer: 'smoke.spammer@example.com',
};

const designSamples = path.join(__dirname, '../../simulate/designfiles/spec/samples');

/** Run with the database that bin/www-test uses. */
async function withDatabase<T>(run: (db: Db) => Promise<T>) {
  const client = await MongoClient.connect('mongodb://127.0.0.1/test');
  try {
    return await run(client.db());
  } finally {
    await client.close();
  }
}

/** Remove an account that a test registered, with its rockets and guide results. */
export function removeAccount(email: string) {
  return withDatabase(async db => {
    const account = await db.collection('contributors').findOne({ email });
    if (account == null)
      return;
    await Promise.all(['rockets', 'guideresults'].map(name => db.collection(name).deleteMany({ _contributor: account._id })));
    await db.collection('contributors').deleteOne({ _id: account._id });
  });
}

/**
 * Give an account that a test registered a rocket like the sample one, but with this motor mount (in mm).
 * @return the rocket's ID
 */
export function addRocket(email: string, mmtDiameter: number, mmtLength: number) {
  return withDatabase(async db => {
    const account = await db.collection('contributors').findOne({ email });
    const sample = await db.collection('rockets').findOne({ _id: new ObjectId(Samples.Versatile) });
    const mount = { mmtDiameter, mmtDiameterUnit: 'mm', mmtLength, mmtLengthUnit: 'mm', mmtCount: 1, adapters: [] };
    const rocket = { ...sample, _id: new ObjectId(), _contributor: account!._id, public: false, stages: [{ mmts: [mount] }] };
    await db.collection('rockets').insertOne(rocket);
    return rocket._id.toString();
  });
}

/** Have an account ignore manufacturers, including those out of production, which the preferences page does not list. */
export function ignoreManufacturers(email: string, abbrevs: string[]) {
  return withDatabase(async db => {
    await db.collection('contributors').updateOne({ email }, { $set: { 'preferences.ignoreManufacturers': abbrevs } });
  });
}

/** Whether the site still holds the uploaded design file that the add rocket form names with this token. */
export function isDesignHeld(token: string) {
  return withDatabase(async db => await db.collection('rocketimports').findOne({ token }) != null);
}

/** Remove the saved rankings of popular motors, so the site calculates the day's again. */
export function removeRankings() {
  return withDatabase(async db => {
    await db.collection('motorrankings').deleteMany({});
  });
}

/** Indexes of the collection where the site keeps sessions. */
export function sessionIndexes() {
  return withDatabase(db => db.collection('sessions').indexes());
}

const removeCertOrgs = (db: Db) =>
  db.collection('certorgs').deleteMany({ $or: [{ abbrev: /^SmokeTest/ }, { _id: new ObjectId(Temp.uncertified) }] });

/** Remove everything except the certification organizations. */
async function remove(db: Db) {
  const accounts = { $in: [Temp.account, Temp.closed, Temp.spammer].map(id => new ObjectId(id)) };
  await Promise.all([
    ...['motornotes', 'simfilenotes', 'simfiles', 'rockets', 'favoritemotors', 'guideresults'].map(name =>
      db.collection(name).deleteMany({ _contributor: accounts })),
    // deleting an account reassigns what it contributed, so these may no longer belong to one
    ...['motornotes', 'simfilenotes'].map(name => db.collection(name).deleteMany({ subject: 'smoke' })),
    db.collection('simfiles').deleteMany({ _id: { $in: [Temp.simFile, Temp.spamFile].map(id => new ObjectId(id)) } }),
    db.collection('motorcerts').deleteMany({ fileName: 'smoke.pdf' }),
    db.collection('propellantinfos').deleteMany({ _manufacturer: new ObjectId(Temp.manufacturer) }),
    // in this order since some pages expect every motor to have a manufacturer
    db.collection('motors').deleteMany({ _manufacturer: new ObjectId(Temp.manufacturer) })
      .then(() => db.collection('manufacturers').deleteMany({ abbrev: /^SmokeTest/ })),
    db.collection('contributors').deleteMany({ _id: accounts }),
  ]);

  // the site adds this account when the first one is deleted, and the sample database does not have it
  const deletedUser = await db.collection('contributors').findOne({ email: DELETED_USER_EMAIL });
  if (deletedUser != null) {
    const owned = await Promise.all(['motornotes', 'simfilenotes', 'simfiles', 'motorcerts'].map(name =>
      db.collection(name).findOne({ _contributor: deletedUser._id })));
    if (owned.every(record => record == null))
      await db.collection('contributors').deleteOne({ _id: deletedUser._id });
  }
}

/**
 * Remove the temporary records, and any others made using them.
 * The site keeps some of these in memory until an administrator saves a certification organization,
 * so editOrg has to change the temporary one, which is removed last.
 */
export function removeRecords(editOrg: () => Promise<void>) {
  return withDatabase(async db => {
    try {
      await remove(db);
      await editOrg();
    } finally {
      await removeCertOrgs(db);
    }
  });
}

/** Add a temporary account that can do everything, with records that are its own to change and delete. */
export function insertRecords() {
  return withDatabase(async db => {
    // in case an earlier run was interrupted
    await remove(db);
    await removeCertOrgs(db);

    const id = (hex: string) => new ObjectId(hex);
    const now = new Date();
    const dates = { createdAt: now, updatedAt: now };
    const sample = async (name: string, query: object) => {
      const found = await db.collection(name).findOne(query);
      if (found == null)
        throw new Error(`no sample record in ${name}; load the test database with database/testdb.sh`);
      const { migratedId, ...rest } = found;
      return rest;
    };

    const { password } = await sample('contributors', { email: 'flier.fred@gmail.com' });
    const { permissions } = await sample('contributors', { email: 'admin.adam@gmail.com' });
    const expires = new Date(now.getTime() + 60 * 60 * 1000);
    await db.collection('contributors').insertMany([
      { _id: id(Temp.account), ...dates, name: 'Smoke Account', email: TempEmail.account, password, permissions, verified: true,
        resetToken: 'smoke-reset', resetExpires: expires, verifyToken: 'smoke-verify', verifyExpires: expires },
      { _id: id(Temp.closed), ...dates, name: 'Smoke Closed', email: TempEmail.closed, password },
      { _id: id(Temp.spammer), ...dates, name: 'Smoke Spammer', email: TempEmail.spammer, password },
    ]);

    const mine = { ...dates, _contributor: id(Temp.account) };
    const simFile = await sample('simfiles', { format: 'RASP' });
    const note = { subject: 'smoke', content: 'smoke', approved: false };
    // for a motor whose name has to be encoded in links
    const slashMotor = await sample('motors', { designation: '1/2A6' });
    await db.collection('simfiles').insertMany([
      { ...simFile, ...mine, _id: id(Temp.simFile), _motor: slashMotor._id },
      { ...simFile, ...mine, _id: id(Temp.spamFile), _contributor: id(Temp.spammer) },
    ]);
    await db.collection('motornotes').insertMany([
      { _id: id(Temp.motorNote), ...mine, ...note, _motor: simFile._motor },
      { _id: id(Temp.spamNote), ...mine, ...note, _motor: simFile._motor, _contributor: id(Temp.spammer) },
    ]);
    await db.collection('simfilenotes').insertMany([Temp.simFileNote, Temp.keptNote].map(hex => (
      { _id: id(hex), ...mine, ...note, _simFile: simFile._id })));
    const rocket = { ...await sample('rockets', { name: 'Versatile' }), ...mine, name: 'SmokeTest', public: false };
    await db.collection('rockets').insertMany([
      { ...rocket, _id: id(Temp.rocket), migratedId: OldRocketId,
        designFile: { name: 'rocket.ork', format: 'OpenRocket', mimeType: 'application/x-openrocket',
                      content: Buffer.from(openRocketComplete('SmokeTest')) } },
      { ...rocket, _id: id(Temp.rasaeroRocket),
        designFile: { name: 'rocket.CDX1', format: 'RASAero II', mimeType: 'application/xml',
                      content: fs.readFileSync(path.join(designSamples, 'IonDrive.CDX1')) } },
    ]);

    const named = { ...dates, name: 'SmokeTest', abbrev: 'SmokeTest', aliases: [], active: false };
    await db.collection('manufacturers').insertOne({ _id: id(Temp.manufacturer), ...named });
    await db.collection('certorgs').insertMany([
      { _id: id(Temp.certOrg), ...named },
      { _id: id(Temp.uncertified), ...named, name: 'Uncertified', abbrev: 'UNC' },
    ]);
    // without a propellant or case, since the lists of those need each motor's manufacturer to be in the site's memory
    const { propellantInfo, caseInfo, ...motor } = await sample('motors', { _id: simFile._motor });
    await db.collection('motors').insertOne({
      ...motor, ...dates, _id: id(Temp.motor), _manufacturer: id(Temp.manufacturer), designation: 'C6-SMOKE', availability: 'OOP',
    });
    await db.collection('motorcerts').insertOne({
      _id: id(Temp.cert), ...mine, _motor: simFile._motor, _certOrg: motor._certOrg, certDate: 20200102,
      contentType: 'application/pdf', fileName: 'smoke.pdf', content: Buffer.from('%PDF-1.4 smoke'),
    });
  });
}
