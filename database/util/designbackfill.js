/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 *
 * Backfill what rockets imported from a design file before the design readers
 * kept it: the rocket's length, dry CG and CP, and where its launch tube ends,
 * which the motor guide's stability check reads. Each rocket's stored design file
 * is read again; only empty fields are filled, so nothing a user entered changes.
 *
 * The one exception is a RockSim guide length. Those were read from the design's
 * own setting, only the default for new simulations, instead of the guide its
 * simulations fly. A guide length still equal to that setting is replaced; one
 * the user has changed is left alone.
 *
 * The CG is filled only while the dry weight still matches the file's, since a
 * CG goes with a weight. The launch tube's position is filled only while it is
 * still the file's launch tube (mounts.sameTube, as saving judges it).
 * updatedAt is left alone, since no user changed the rocket, and a rocket edited
 * while this runs is skipped.
 *
 * The local readers never find a CP or where a mount ends. With --mmrsim each file
 * is also sent to MMRocket Sim (MMRSIM_API_KEY must be set), as an upload is, which
 * fills in the CP, the launch tube's position, and any CG the file does not state.
 *
 * Run from the repository root, against MONGODB_URI or the local database.
 * Dry run (lists the changes only):
 *   node database/util/designbackfill.js [--mmrsim] ["<connection string>"]
 * Apply:
 *   node database/util/designbackfill.js --apply [--mmrsim] ["<connection string>"]
 * Running it again changes nothing.
 */
'use strict';

const path = require('path');
const root = path.join(__dirname, '..', '..');
const units = require('../../lib/units');
const errors = require('../../lib/errors');
const mounts = require('../../lib/mounts');
const rocketdesign = require('../../lib/rocketdesign');
const designfiles = require('../../simulate/designfiles');

// the dry weight may differ this much from the file's and still go with its CG
const MassShare = 0.02;

/*
 * The changes for one rocket, given its stored document and its design file read
 * again. Values are in the units the rocket already uses.
 *
 * {
 *   set: { 'bodyLength': 30, 'bodyLengthUnit': 'in', 'bodyLengthMKS': 0.762, ... },
 *   changes: [ 'length 30 in', ... ],
 *   skipped: [ 'CG: dry weight changed since import', ... ]
 * }
 */
function plan(rocket, extracted, content) {
  const set = {}, changes = [], skipped = [];
  const lengthUnit = rocket.bodyDiameterUnit || rocket.mmtLengthUnit || 'in';
  const massUnit = rocket.weightUnit || 'oz';
  const guideUnit = rocket.guideLengthUnit || 'ft';
  const built = rocketdesign.fromDesign(extracted, { lengthUnit, massUnit, guideUnit }).rocket;

  const assign = (prefix, name, value, unit, type, label) => {
    set[prefix + name] = value;
    set[prefix + name + 'Unit'] = unit;
    set[prefix + name + 'MKS'] = units.convertUnitToMKS(value, type, unit);
    changes.push(label + ' ' + value + ' ' + unit);
  };

  const massFits = massMatches(rocket, extracted);
  if (!massFits && built.cg > 0)
    skipped.push('CG: dry weight changed since import');

  if (absent(rocket.bodyLength) && built.bodyLength > 0)
    assign('', 'bodyLength', built.bodyLength, lengthUnit, 'length', 'length');
  if (absent(rocket.cg) && built.cg > 0 && massFits)
    assign('', 'cg', built.cg, lengthUnit, 'length', 'CG');
  if (absent(rocket.cp) && built.cp > 0)
    assign('', 'cp', built.cp, lengthUnit, 'length', 'CP');

  const guide = staleGuide(rocket, extracted, content);
  if (guide != null && built.guideLength > 0)
    assign('', 'guideLength', built.guideLength, guideUnit, 'length',
           'guide length ' + rocket.guideLength + ' ' + rocket.guideLengthUnit + ' →');

  // fromDesign puts the launch tube first, as the import did
  const tube = mounts.launchMount(rocket);
  const read = built.stages?.[0]?.mmts?.[0];
  if (tube == null || tube.mmtAft != null || !(read?.mmtAft > 0))
    return { set, changes, skipped };
  if (!mounts.sameTube(mounts.tubeOf(read), mounts.tubeOf(tube))) {
    skipped.push('launch mount position: it is no longer the file\'s launch tube');
    return { set, changes, skipped };
  }
  const prefix = mounts.LaunchMountPath;
  assign(prefix, 'mmtAft', read.mmtAft, read.mmtAftUnit, 'length', 'launch mount aft');
  if (tube.mmtOverhang == null && Number.isFinite(read.mmtOverhang))
    assign(prefix, 'mmtOverhang', read.mmtOverhang, read.mmtOverhangUnit, 'length', 'launch mount overhang');
  return { set, changes, skipped };
}

// The rocket's dry weight is still the file's, or the file has none.
function massMatches(rocket, extracted) {
  if (!(extracted.mass > 0))
    return true;
  const mass = rocket.weightMKS > 0
    ? rocket.weightMKS
    : rocket.weight > 0 && rocket.weightUnit != null ? units.convertUnitToMKS(rocket.weight, 'mass', rocket.weightUnit) : 0;
  return mass > 0 && Math.abs(mass - extracted.mass) <= MassShare * mass;
}

// A RockSim rocket whose guide length is still the design's own setting, which
// the reader used to take, when the simulations fly another. Returns that setting.
function staleGuide(rocket, extracted, content) {
  if (rocket.designFile?.format !== 'RockSim' || !(extracted.guideLength > 0) || !(rocket.guideLengthMKS > 0))
    return;
  const text = Buffer.isBuffer(content) ? content.toString('utf8') : String(content);
  const match = /<LaunchGuideLength>\s*([0-9.eE+-]+)\s*</.exec(text);
  const setting = match ? parseFloat(match[1]) * 0.001 : NaN;
  if (!(setting > 0) || !close(rocket.guideLengthMKS, setting) || close(extracted.guideLength, setting))
    return;
  return setting;
}

function close(a, b) {
  return Math.abs(a - b) <= 0.01 * Math.max(a, b);
}

function absent(value) {
  return !(value > 0);
}

// The stored file read as an upload is, with MMRocket Sim when asked.
async function readStored(rocket, withRemote) {
  const file = rocket.designFile;
  const content = Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content.buffer);
  const data = file.format === 'OpenRocket' ? content : content.toString('utf8');
  const error = new errors.Collector();
  let extracted = designfiles.parseData(file.format, data, error);
  if (extracted != null && withRemote)
    extracted = await designfiles.read(extracted, content, file.name);
  return { extracted, content, error };
}

// The command-line options, or an error for one it does not know.
function options(argv, env) {
  env = env || process.env;
  const apply = argv.includes('--apply');
  const withRemote = argv.includes('--mmrsim');
  const unknown = argv.filter(arg => arg.startsWith('--') && arg !== '--apply' && arg !== '--mmrsim');
  if (unknown.length > 0)
    throw new Error('unknown option ' + unknown.join(' '));
  if (withRemote && !env.MMRSIM_API_KEY)
    throw new Error('--mmrsim needs MMRSIM_API_KEY');
  const uri = argv.find(arg => !arg.startsWith('--')) ||
              env.MONGODB_URI || 'mongodb://127.0.0.1/thrustcurve';
  return { apply, withRemote, uri };
}

// Plan, report and (with apply) save the changes for every rocket in the collection
// that has a design file. Returns the totals.
async function backfill(rockets, { apply, withRemote, log }) {
  log = log || console.log;
  const totals = { files: 0, changed: 0, unreadable: 0, raced: 0 };
  const cursor = rockets.find({ 'designFile.content': { $ne: null } });
  for await (const rocket of cursor) {
    totals.files++;
    const name = rocket._id + ' ' + JSON.stringify(rocket.name) + ' (' + rocket.designFile.format + ')';
    const { extracted, content, error } = await readStored(rocket, withRemote);
    if (extracted == null) {
      totals.unreadable++;
      log(name + ': unreadable: ' + error.errors.map(e => e.message).join('; '));
      continue;
    }
    const { set, changes, skipped } = plan(rocket, extracted, content);
    if (changes.length < 1 && skipped.length < 1)
      continue;
    log(name + ':');
    changes.forEach(change => log('  ' + change));
    skipped.forEach(skip => log('  skipped ' + skip));
    if (changes.length < 1)
      continue;
    totals.changed++;
    if (apply) {
      const result = await rockets.updateOne({ _id: rocket._id, updatedAt: rocket.updatedAt }, { $set: set });
      if (result.matchedCount < 1) {
        totals.raced++;
        log('  not applied: the rocket changed meanwhile');
      }
    }
  }
  return totals;
}

function summary(totals, apply) {
  return totals.files + ' rockets with design files, ' + totals.changed +
         (apply ? ' updated' : ' to update (dry run; add --apply to save)') +
         (totals.raced > 0 ? ', ' + totals.raced + ' skipped as changed meanwhile' : '') +
         (totals.unreadable > 0 ? ', ' + totals.unreadable + ' unreadable' : '') + '.';
}

async function main(argv) {
  const { apply, withRemote, uri } = options(argv);
  const { MongoClient } = require(require.resolve('mongodb', { paths: [root] }));
  const client = new MongoClient(uri);
  await client.connect();
  let totals;
  try {
    totals = await backfill(client.db().collection('rockets'), { apply, withRemote });
  } finally {
    await client.close();
  }
  console.log(summary(totals, apply));
}

module.exports = { plan, options, backfill, summary };

if (require.main === module) {
  main(process.argv.slice(2)).catch(err => {
    console.error(err.message || err);
    process.exitCode = 1;
  });
}
