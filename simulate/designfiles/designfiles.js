/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const errors = require('../../lib/errors');
const openrocket = require('./openrocket');
const rocksim = require('./rocksim');
const rasaero = require('./rasaero');
const mmrsim = require('./mmrsim');

const AllFormats = [ openrocket, rocksim, rasaero ];

function formatInfo(format) {
  if (format == null || format === '')
    return;

  const key = String(format).toLowerCase().replace(/^\./, '');
  return AllFormats.find(info =>
    info.format.toLowerCase() === key || info.extension.slice(1) === key);
}

function guessFormat(data) {
  if (data == null || data === '')
    return;

  if (Buffer.isBuffer(data)) {
    if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b)
      return openrocket.format;
    if (data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b)
      return openrocket.format;
    data = data.toString('utf8');
  }
  if (typeof data !== 'string')
    return;

  const s = data.replace(/^\uFEFF/, '').trim().toLowerCase();
  if (s.includes('<openrocket'))
    return openrocket.format;
  if (s.includes('<rocksimdocument'))
    return rocksim.format;
  if (s.includes('<rasaerodocument') || s.includes('.rasaerodocument'))
    return rasaero.format;
}

function parseData(format, data, error) {
  error ??= () => {};

  const info = formatInfo(format);
  if (info == null) {
    error(errors.DATA_FILE_FORMAT, 'unknown design file format "{1}"', format);
    return;
  }
  return info.parse(data, error);
}

// Whether withMotor() can rewrite this format; the format's module decides by
// exporting withMotor or not.
function canAddMotor(format) {
  const info = formatInfo(format);
  return info != null && typeof info.withMotor === 'function';
}

// The stored design file rewritten to fly one motor in its launch stage.
function withMotor(format, data, motor, error) {
  error ??= () => {};

  const info = formatInfo(format);
  if (info == null || typeof info.withMotor !== 'function') {
    error(errors.DATA_FILE_FORMAT, 'unable to add a motor to design file format "{1}"', format);
    return;
  }
  return info.withMotor(data, motor, error);
}

// The local reading is the design. MMRocket Sim fills whatever that reading
// left out: dry weight, a Cd the file did not state, body diameter, name, dry CG
// and CP, each stage's measurements, and motor mounts and where they end. A value the file already has is kept, except that a Cd taken from
// MMRocket Sim brings its reference diameter, the area that Cd was calculated on.
// There is no guide length in the response. The share link comes along on the
// same response, as mmrsimShareLink, and is stored on the design file. The notes
// come along as mmrsimNotes for the form to show.
function read(local, data, filename, options) {
  if (local == null || !needsRemote(local))
    return Promise.resolve(local);
  return mmrsim.describe(data, filename, options).then(remote => {
    if (remote == null)
      return local;
    return fillGaps(local, remote);
  });
}

// Guide length is not in the response, so a missing guide alone does not call out.
// The local readers never find a CP, so in practice every file calls out.
function needsRemote(local) {
  return !(local.mass > 0) || !statedCd(local) || !(local.bodyDiameter > 0) || !launchMountComplete(local) ||
         !(local.cg > 0) || !(local.cp > 0);
}

function statedCd(local) {
  return local.cd > 0 && local.cdInferred === false;
}

// The form asks for the widest tube of the launch stage. Count defaults to one.
function launchMountComplete(local) {
  const mount = launchMount(local);
  return mount != null && mount.diameter > 0 && mount.length > 0;
}

function launchMount(local) {
  const stage = Array.isArray(local.stages) ? local.stages[0] : null;
  const mmts = stage && stage.mmts;
  if (!Array.isArray(mmts))
    return;
  let widest;
  mmts.forEach(mmt => {
    if (mmt == null)
      return;
    if (widest == null) {
      widest = mmt;
      return;
    }
    const width = mmt.diameter > 0 ? mmt.diameter : 0;
    const other = widest.diameter > 0 ? widest.diameter : 0;
    if (width > other)
      widest = mmt;
  });
  return widest;
}

// The notes come along only when a figure came from MMRocket Sim, or when the
// dry mass and CG were left out because they include a motor. That note is about
// the file's own mass override, so the masses and CGs read from the file go too.
function fillGaps(reading, remote) {
  const local = remote.dryIncludesMotor ? withoutDryFigures(reading) : reading;
  const result = Object.assign({}, local);
  let used = false;
  if (blank(local.name) && !blank(remote.name))
    result.name = remote.name;
  if (!statedCd(local) && remote.cd > 0 && remote.bodyDiameter > 0) {
    result.cd = remote.cd;
    result.cdInferred = true;
    result.bodyDiameter = remote.bodyDiameter;
    used = true;
  } else if (!(local.bodyDiameter > 0) && remote.bodyDiameter > 0) {
    result.bodyDiameter = remote.bodyDiameter;
    used = true;
  }
  if (!(local.mass > 0) && remote.mass > 0) {
    result.mass = remote.mass;
    used = true;
  }
  ['cg', 'cp'].forEach(name => {
    if (!(local[name] > 0) && remote[name] > 0) {
      result[name] = remote[name];
      used = true;
    }
  });
  if (!(local.bodyLength > 0) && remote.bodyLength > 0)
    result.bodyLength = remote.bodyLength;
  if (!(local.guideLength > 0) && remote.guideLength > 0)
    result.guideLength = remote.guideLength;
  if (remote.mmrsimShareLink)
    result.mmrsimShareLink = remote.mmrsimShareLink;
  const stages = mergeStages(local.stages, remote.stages);
  if (stages !== local.stages) {
    result.stages = stages;
    used = true;
  }
  // a withheld dry mass and CG are explained by the notes, so they come along too
  if ((used || remote.dryIncludesMotor) && remote.mmrsimNotes)
    result.mmrsimNotes = remote.mmrsimNotes;
  return result;
}

function withoutDryFigures(reading) {
  const copy = Object.assign({}, reading);
  delete copy.mass;
  delete copy.cg;
  if (Array.isArray(reading.stages)) {
    copy.stages = reading.stages.map(stage => {
      if (stage == null)
        return stage;
      const rest = Object.assign({}, stage);
      delete rest.mass;
      delete rest.cg;
      return rest;
    });
  }
  return copy;
}

// Both readings list the launch stage first. A file with no mounts takes the
// remote stages, keeping the file's stage diameters, body lengths, and masses when it has the
// same number of stages. Otherwise each stage keeps its own tubes and only a
// missing diameter, length, or count is copied across, tube by tube. A stage's
// own measurements and its tubes' positions are filled only when both readings
// have the same number of stages, because otherwise which stage matches which is
// unknown; the launch stage, first in both, always matches.
function mergeStages(localStages, remoteStages) {
  if (!Array.isArray(remoteStages) || remoteStages.length === 0)
    return localStages;
  if (!hasMount(localStages)) {
    if (!Array.isArray(localStages) || localStages.length !== remoteStages.length)
      return remoteStages;
    return remoteStages.map((remote, index) => Object.assign({}, remote, stageMeasures(localStages[index])));
  }

  const sameStages = localStages.length === remoteStages.length;
  let changed = false;
  const merged = localStages.map((stage, index) => {
    const remote = remoteStages[index];
    if (remote == null)
      return stage;
    const next = mergeStage(stage, remote, sameStages, sameStages || index === 0);
    if (next !== stage)
      changed = true;
    return next;
  });
  return changed ? merged : localStages;
}

function mergeStage(local, remote, measures, positions) {
  const name = blank(local.name) && !blank(remote.name) ? remote.name : local.name;
  const mmts = mergeMounts(local.mmts, remote && remote.mmts, positions);
  const filled = {};
  if (measures) {
    StageMeasures.forEach(key => {
      if (!(local[key] > 0) && remote[key] > 0)
        filled[key] = remote[key];
    });
  }
  if (name === local.name && mmts === local.mmts && Object.keys(filled).length === 0)
    return local;
  return Object.assign({}, local, { name, mmts }, filled);
}

const StageMeasures = ['bodyDiameter', 'bodyLength', 'mass', 'cg'];

// The file's own stage measurements, kept over MMRocket Sim's.
function stageMeasures(stage) {
  const measures = {};
  StageMeasures.forEach(key => {
    if (stage != null && stage[key] > 0)
      measures[key] = stage[key];
  });
  return measures;
}

// Tubes are matched by their place in the stage for the size each lacks. Where
// a tube ends, and which is the launch tube, come only from a tube of the same
// diameter (preferring the same count), since the two readings may list a
// stage's tubes in different orders. Without positions, none are copied.
function mergeMounts(localMmts, remoteMmts, positions) {
  const remote = (Array.isArray(remoteMmts) ? remoteMmts : []).map(mmt => positions ? mmt : withoutPosition(mmt));
  if (remote.length === 0)
    return localMmts;
  const local = Array.isArray(localMmts) ? localMmts : [];
  if (!local.some(usefulMount))
    return remote;

  const used = new Set();
  const sources = local.map(mmt => {
    if (mmt == null || !positions)
      return;
    const k = sameTubeIndex(mmt, remote, used);
    if (k >= 0)
      used.add(k);
    return remote[k];
  });

  let changed = false;
  const count = Math.max(local.length, remote.length);
  const merged = [];
  for (let i = 0; i < count; i++) {
    if (local[i] == null) {
      if (remote[i] != null && !used.has(i)) {
        merged.push(remote[i]);
        changed = true;
      }
      continue;
    }
    const mmt = mergeMount(local[i], remote[i], sources[i]);
    if (mmt !== local[i])
      changed = true;
    merged.push(mmt);
  }
  return changed ? merged : localMmts;
}

// the readings may round a tube's inside diameter a little differently
const TubeTolerance = 0.0005;

function sameTubeIndex(local, remote, used) {
  if (!(local.diameter > 0))
    return -1;
  let found = -1;
  remote.forEach((tube, k) => {
    if (used.has(k) || tube == null || !(Math.abs(tube.diameter - local.diameter) < TubeTolerance))
      return;
    const sameCount = (tube.count || 1) === (local.count || 1);
    if (found < 0 || (sameCount && (remote[found].count || 1) !== (local.count || 1)))
      found = k;
  });
  return found;
}

function withoutPosition(mmt) {
  if (mmt == null || (mmt.aft == null && mmt.overhang == null && !mmt.launch))
    return mmt;
  const rest = Object.assign({}, mmt);
  delete rest.aft;
  delete rest.overhang;
  delete rest.launch;
  return rest;
}

// size from the tube in the same place, position and launch from the same tube
function mergeMount(local, remote, source) {
  const next = Object.assign({}, local);
  let filled = false;
  if (remote != null) {
    if (!(local.diameter > 0) && remote.diameter > 0) {
      next.diameter = remote.diameter;
      filled = true;
    }
    if (!(local.length > 0) && remote.length > 0) {
      next.length = remote.length;
      filled = true;
    }
    if (!(local.count > 0) && remote.count > 0) {
      next.count = remote.count;
      filled = true;
    }
  }
  if (source != null) {
    if (!(local.aft > 0) && source.aft > 0) {
      next.aft = source.aft;
      filled = true;
    }
    if (local.overhang == null && Number.isFinite(source.overhang)) {
      next.overhang = source.overhang;
      filled = true;
    }
    if (source.launch && !local.launch) {
      next.launch = true;
      filled = true;
    }
  }
  return filled ? next : local;
}

function hasMount(stages) {
  if (!Array.isArray(stages))
    return false;
  return stages.some(stage => Array.isArray(stage && stage.mmts) && stage.mmts.some(usefulMount));
}

function usefulMount(mmt) {
  return mmt != null && (mmt.diameter > 0 || mmt.length > 0);
}

function blank(value) {
  return typeof value !== 'string' || value.trim() === '';
}

/*
 * Reads a rocket design file into the measurements the motor guide can use.
 * Lengths are meters and mass is kilograms. The first stage lights at launch.
 *
 * The overall dry weight is the design's mass override. OpenRocket states that as one rocket value,
 * or as each stage's own mass. RockSim states it as each stage's known mass when UseKnownMass is set.
 * The stage masses are summed. A calculated mass never becomes the dry weight.
 *
 * Cd is the file's stated drag coefficient when it has one, and cdInferred is false. Otherwise it is
 * inferred from the outside finish and cdInferred is true. read() sits on top of that result. When
 * MMRSIM_API_KEY is set and the file left out a measurement MMRocket Sim returns, it fills that gap:
 * dry weight, an unstated Cd (with its reference diameter), body diameter, name, dry CG and CP,
 * each stage's measurements, or motor mounts.
 * Other figures the file states are kept. When MMRocket Sim notes that the file's mass override still
 * includes a motor it could not back out, no dry mass or CG is used, the file's or its own, for the
 * rocket or any stage, so the form asks for the dry weight. The mount MMRocket Sim would fill with a
 * motor is marked launch: true. The same response contributes mmrsimShareLink when it includes one, stored on
 * the design file, and mmrsimNotes, shown on the form. The call gives up after a few seconds.
 *
 * withMotor() returns a Buffer holding the same design file with its motors, flight configurations,
 * and simulations replaced by one motor in the launch stage. In OpenRocket that is the launch
 * stage's mount nearest the motor's diameter. RASAero names motors only in a simulation, so the
 * result has one simulation with no results. RockSim also names motors only in its simulations,
 * so the result has one, built from the file's first simulation when it has one, with the motor in
 * the launch stage's mount nearest its diameter. canAddMotor() says whether a format has a
 * withMotor(). The motor is
 * { manufacturer, manufacturerAbbrev, designation, commonName, type, diameter, length, delays,
 *   totalWeight, dryMass }
 * with lengths in meters and weights in kilograms. totalWeight is the loaded motor and dryMass the
 * rocket without it; RASAero's simulation states their sum as the launch weight. For RASAero, raspName and raspMfg name the motor as its RASP (.eng) data
 * does, which is how RASAero looks it up, when known. For RockSim, rocksimCode and rocksimMfg
 * name it as its RockSim engine data does, when known.
 *
 * Each stage has its widest body diameter and its body length, the airframe nose to tail, when
 * the file shows them. The body lengths add up to the whole rocket's. A RockSim stage also has its
 * mass: the stage's known mass when UseKnownMass is set, or else the sum of its parts' masses
 * as RockSim calculated them, with any part's known mass in place of its calculated one. A saved
 * rocket keeps none of these stage measurements; its design file is stored to read them again.
 *
 * bodyLength, the whole rocket's length, comes from MMRocket Sim; fromDesign() also adds up the
 * stage body lengths when the file gives every one.
 *
 * Positions are measured aft from the nose tip of the whole rocket: cg is the dry CG and cp the
 * CP (Mach 0.3, zero angle of attack, most forward over roll angles), of the whole rocket; a
 * stage's cg is its own dry CG. The file gives the CGs only when it states them: OpenRocket's
 * CG overrides that cover a stage's or the rocket's parts, and RockSim's known CGs alongside
 * its known masses. MMRocket Sim fills a missing CG and gives the CP, which no file states.
 * A stage's mass and cg include the strap-ons it carries. A mount's aft is the aft end of its tube, and overhang is how far a
 * motor's aft end sits behind that (0 unless the design sets one, negative when forward of it),
 * so aft + overhang is where the motor ends.
 *
 * RASAero II has no motor-mount tube, so its stages have no mounts. The mounts come from
 * MMRocket Sim when that call returns them.
 *
 * {
 *   format: "OpenRocket",
 *   mimeType: "application/x-openrocket",
 *   name: "Alpha",
 *   bodyDiameter: 0.0248,
 *   mass: 0.085,
 *   guideLength: 0.9144,
 *   cd: 0.45,
 *   cdInferred: true,
 *   bodyLength: 0.6,
 *   cg: 0.42,
 *   cp: 0.55,
 *   stages: [
 *     {
 *       name: "Sustainer",
 *       bodyDiameter: 0.0248,
 *       bodyLength: 0.6,
 *       mass: 0.085,
 *       cg: 0.42,
 *       mmts: [ { diameter: 0.018, length: 0.073, count: 1, aft: 0.6, overhang: 0.003 } ]
 *     }
 *   ]
 * }
 */
module.exports = {
  AllFormats,
  formatInfo,
  guessFormat,
  parseData,
  parseOpenRocket: openrocket.parse,
  parseRockSim: rocksim.parse,
  parseRASAero: rasaero.parse,
  describe: mmrsim.describe,
  designLink: mmrsim.designLink,
  read,
  canAddMotor,
  withMotor,
};
