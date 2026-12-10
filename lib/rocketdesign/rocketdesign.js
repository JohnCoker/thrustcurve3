/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const units = require('../units');
const errors = require('../errors');
const mounts = require('../mounts');
const parsers = require('../../simulate/parsers');
const designfiles = require('../../simulate/designfiles');

// Measurements the motor guide and the rocket form both require.
// The labels are what we ask the user to type when a design file omits them.
const Needed = [
  ['name', 'name'],
  ['bodyDiameter', 'body diameter'],
  ['weight', 'dry weight'],
  ['mmtDiameter', 'motor mount diameter'],
  ['mmtLength', 'motor mount length'],
  ['mmtCount', 'motor mount count'],
  ['cd', 'drag coefficient'],
  ['guideLength', 'guide length'],
];


/*
 * Turn a parsed design file into the rocket the form edits.
 * Lengths and mass are in the caller's units, including the rocket's length, CG
 * and CP and where each mount ends (saving keeps that only for the launch tube).
 * Stages keep their names and tubes; the file is stored, so their other
 * measurements are read again when needed. Mount diameter is millimeters, the
 * unit the rocket form already uses; saving fills in the meter value.
 * The launch mount is the tube MMRocket Sim marked launch: true, or else the
 * widest tube of the first stage. It is moved to the front of that stage,
 * because saving copies that first tube onto the rocket.
 *
 * {
 *   rocket: { name, bodyDiameter, stages, ... },
 *   missing: [ 'dry weight' ]
 * }
 */
function fromDesign(extracted, options) {
  extracted = extracted || {};
  options = options || {};

  const lengthUnit = options.lengthUnit;
  const massUnit = options.massUnit;
  const guideUnit = options.guideUnit;
  const rocket = {
    public: true,
    name: designName(extracted, options.fileName),
    bodyDiameter: measure(extracted.bodyDiameter, 'length', lengthUnit),
    bodyDiameterUnit: lengthUnit,
    weight: measure(extracted.mass, 'mass', massUnit),
    weightUnit: massUnit,
    mmtDiameterUnit: 'mm',
    mmtLengthUnit: lengthUnit,
    cd: drag(extracted.cd),
    guideLength: measure(extracted.guideLength, 'length', guideUnit),
    guideLengthUnit: guideUnit,
    bodyLength: measure(overallLength(extracted), 'length', lengthUnit),
    bodyLengthUnit: lengthUnit,
    cg: measure(extracted.cg, 'length', lengthUnit),
    cgUnit: lengthUnit,
    cp: measure(extracted.cp, 'length', lengthUnit),
    cpUnit: lengthUnit,
  };

  const stages = stagesFrom(extracted.stages, lengthUnit);
  if (stages.length > 0) {
    stages[0].mmts = launchFirst(stages[0].mmts);
    stages.forEach(stage => stage.mmts.forEach(mmt => delete mmt.launch));
    rocket.stages = stages;
  }

  // the form edits the launch mount, the first tube of the first stage; one
  // that has no tube gets an empty one holding the form's default units
  if (stages.length > 0) {
    delete rocket.mmtDiameterUnit;
    delete rocket.mmtLengthUnit;
    if (stages[0].mmts.length < 1)
      stages[0].mmts.push({});
    const main = stages[0].mmts[0];
    if (main.mmtDiameterUnit == null)
      main.mmtDiameterUnit = 'mm';
    if (main.mmtLengthUnit == null)
      main.mmtLengthUnit = lengthUnit;
  }
  const mount = mounts.launchMount(rocket);

  return {
    rocket,
    missing: Needed.filter(([key]) => absent((mounts.LaunchMountFields.includes(key) ? mount : rocket)[key]))
                   .map(([, label]) => label),
  };
}

// Sentence shown above the form when the file left something out.
function prompt(missing) {
  if (missing == null || missing.length < 1)
    return;

  let list;
  if (missing.length === 1)
    list = missing[0];
  else if (missing.length === 2)
    list = missing[0] + ' or ' + missing[1];
  else
    list = missing.slice(0, -1).join(', ') + ', or ' + missing[missing.length - 1];
  const verb = missing.length === 1 ? 'it' : 'them';
  return 'The design file did not include the ' + list + '. Enter ' + verb + ' to save the rocket.';
}

/*
 * Attach a held design file, its MMRocket Sim share link, and the stages it
 * contained, to a rocket the form is about to save. The form's motor-mount
 * fields are the launch mount, already the first tube of the first stage.
 * They replace that tube so a correction survives the save hook, which copies
 * it back onto the rocket.
 */
function applyImport(rocket, imported) {
  if (rocket == null || imported == null)
    return rocket;

  if (imported.content != null && imported.format != null && imported.mimeType != null) {
    const content = Buffer.isBuffer(imported.content)
      ? imported.content
      : Buffer.from(imported.content, 'base64');
    rocket.designFile = {
      name: imported.name,
      format: imported.format,
      mimeType: imported.mimeType,
      content,
    };
    if (typeof imported.mmrsimShareLink === 'string' && imported.mmrsimShareLink !== '')
      rocket.designFile.mmrsimShareLink = imported.mmrsimShareLink;
  }

  if (!Array.isArray(imported.stages) || imported.stages.length < 1)
    return rocket;

  const entered = mounts.launchMount(rocket);
  rocket.stages = imported.stages.map(stage => ({
    name: stage && stage.name,
    mmts: Array.isArray(stage && stage.mmts) ? stage.mmts.map(mmt => Object.assign({}, mmt)) : [],
  }));

  const mount = mainMount(entered);
  if (mount == null)
    return rocket;

  const stage = rocket.stages[0];
  if (stage.mmts.length > 0)
    Object.assign(stage.mmts[0], mount);
  else
    stage.mmts.unshift(mount);
  return rocket;
}

function stagesFrom(stages, lengthUnit) {
  if (!Array.isArray(stages))
    return [];
  return stages.map(stage => ({
    name: stage && stage.name,
    mmts: mountsFrom(stage && stage.mmts, lengthUnit),
  }));
}

function mountsFrom(mounts, lengthUnit) {
  if (!Array.isArray(mounts))
    return [];
  const found = [];
  mounts.forEach(mmt => {
    if (mmt == null)
      return;
    const diameter = mmtDiameter(mmt.diameter);
    const length = measure(mmt.length, 'length', lengthUnit);
    if (diameter == null && length == null)
      return;
    const mount = {
      mmtDiameter: diameter,
      mmtDiameterUnit: diameter != null ? 'mm' : undefined,
      mmtLength: length,
      mmtLengthUnit: length != null ? lengthUnit : undefined,
      mmtCount: mmt.count > 0 ? Math.round(mmt.count) : 1,
    };
    const aft = measure(mmt.aft, 'length', lengthUnit);
    if (aft != null) {
      mount.mmtAft = aft;
      mount.mmtAftUnit = lengthUnit;
    }
    const overhang = signedMeasure(mmt.overhang, lengthUnit);
    if (overhang != null) {
      mount.mmtOverhang = overhang;
      mount.mmtOverhangUnit = lengthUnit;
    }
    if (mmt.launch)
      mount.launch = true;
    found.push(mount);
  });
  return found;
}

function launchFirst(mounts) {
  const index = Array.isArray(mounts) ? mounts.findIndex(mmt => mmt.launch) : -1;
  if (index < 0)
    return widestFirst(mounts);
  return [mounts[index]].concat(mounts.slice(0, index), mounts.slice(index + 1));
}

// Equal diameters keep their original order. A tube with no diameter sorts last.
function widestFirst(mounts) {
  if (!Array.isArray(mounts) || mounts.length < 2)
    return mounts;
  return mounts.map((mmt, index) => ({ mmt, index }))
    .sort((a, b) => {
      const width = b.mmt.mmtDiameter > 0 ? b.mmt.mmtDiameter : 0;
      const other = a.mmt.mmtDiameter > 0 ? a.mmt.mmtDiameter : 0;
      if (width !== other)
        return width - other;
      return a.index - b.index;
    })
    .map(item => item.mmt);
}

function mainMount(entered) {
  if (entered == null || !(entered.mmtDiameter > 0) || !(entered.mmtLength > 0))
    return;
  const mount = mounts.mountFields(entered);
  if (!(mount.mmtCount > 0))
    mount.mmtCount = 1;
  return mount;
}

// The whole rocket's length: as read, or else the stage body lengths added up
// when every stage has one.
function overallLength(extracted) {
  if (extracted.bodyLength > 0)
    return extracted.bodyLength;
  const stages = Array.isArray(extracted.stages) ? extracted.stages : [];
  if (stages.length < 1 || !stages.every(stage => stage != null && stage.bodyLength > 0))
    return;
  return stages.reduce((sum, stage) => sum + stage.bodyLength, 0);
}

function designName(extracted, fileName) {
  const named = extracted && typeof extracted.name === 'string' ? extracted.name.trim() : '';
  if (named !== '')
    return named;
  if (typeof fileName !== 'string')
    return;
  const base = fileName.split(/[/\\]/).pop().replace(/\.[^.]+$/, '').trim();
  return base !== '' ? base : undefined;
}

function measure(mks, type, unit) {
  if (!(mks > 0) || unit == null)
    return;
  const value = Math.round(units.convertUnitFromMKS(mks, type, unit) * 1000) / 1000;
  return value > 0 ? value : undefined;
}

// a length that can be zero or negative
function signedMeasure(mks, unit) {
  if (typeof mks !== 'number' || !Number.isFinite(mks) || unit == null)
    return;
  const value = Math.round(units.convertUnitFromMKS(mks, 'length', unit) * 1000) / 1000;
  return value === 0 ? 0 : value;
}

function mmtDiameter(mks) {
  if (!(mks > 0))
    return;
  const value = Math.round(units.convertMMTFromMKS(mks) * 1000) / 1000;
  return value > 0 ? value : undefined;
}

function drag(cd) {
  if (!(cd > 0))
    return;
  const value = Math.round(cd * 100) / 100;
  return value >= 0.1 ? value : undefined;
}

function absent(value) {
  if (typeof value === 'string')
    return value.trim() === '';
  return !(value > 0);
}

/**
 * A file name safe for a Content-Disposition header: no folders, quotes, or line breaks.
 * @param {string} name file name as uploaded
 * @return {string} the name, or "design" when nothing is left
 */
function attachmentName(name) {
  let file = typeof name === 'string' ? name.split(/[/\\]/).pop() : '';
  file = file.replace(/["\r\n]/g, '').trim();
  return file === '' ? 'design' : file;
}

/**
 * The download link for a rocket's stored design file.
 * @param {object} rocket with designFile.name
 * @return {string} the path, or undefined when there is no named design file
 */
function designFileUrl(rocket) {
  const file = rocket && rocket.designFile;
  if (file == null || typeof file.name !== 'string' || file.name.trim() === '')
    return;
  return '/mystuff/rocket/' + rocket._id + '/design/' + encodeURIComponent(file.name);
}

// The name and maker in this motor's data files of one format, preferring a file
// that names it by its designation (Estes has both "C6-0" and "C6" RASP files for the C6).
function dataEngine(simfiles, motor, format) {
  const engines = [];
  for (const simfile of simfiles ?? []) {
    if (simfile.format != null && simfile.format !== format)
      continue;
    const parsed = parsers.parseData(format, simfile.data, new errors.Collector());
    const info = parsed && parsed.info;
    if (info != null && info.name && info.manufacturer)
      engines.push({ name: info.name.trim(), manufacturer: info.manufacturer.trim() });
  }
  return engines.find(engine => engine.name.toUpperCase() === motor.designation.toUpperCase()) ?? engines[0];
}

// The motor data format each design program looks its motors up in.
const EngineDataFormats = {
  'RASAero II': 'RASP',
  'RockSim': 'RockSim',
};

/**
 * The format of the motor's data files motorDownload() needs: RASAero looks the
 * motor up in its RASP engine file, and RockSim by code and maker in its own engine
 * files, so the motor is named as that data names it.
 * @param {object} rocket with designFile.format
 * @return {string} the simfile format, or undefined when none is needed
 */
function engineDataFormat(rocket) {
  const format = rocket?.designFile?.format;
  return format != null && Object.hasOwn(EngineDataFormats, format) ? EngineDataFormats[format] : undefined;
}

// The rocket's dry weight in kilograms, from its stored MKS value or its weight and unit.
function dryMass(rocket) {
  if (rocket.weightMKS > 0)
    return rocket.weightMKS;
  if (rocket.weight > 0 && rocket.weightUnit != null)
    return units.convertUnitToMKS(rocket.weight, 'mass', rocket.weightUnit);
}

/**
 * The rocket's design file rewritten to fly one motor, ready to send.
 * @param {object} rocket with name, designFile, and dry weight
 * @param {object} manufacturer with name and abbrev
 * @param {object} motor as stored
 * @param {object[]} simfiles the motor's data files in engineDataFormat(rocket), if any
 * @return {object} { name, type, content }, or { status, message } when it cannot be made
 */
function motorDownload(rocket, manufacturer, motor, simfiles) {
  const file = rocket && rocket.designFile;
  if (file == null || file.content == null || !designfiles.canAddMotor(file.format))
    return { status: 404 };

  const dataFormat = engineDataFormat(rocket);
  const engine = dataFormat == null ? undefined : dataEngine(simfiles, motor, dataFormat);
  const error = new errors.Collector();
  const content = designfiles.withMotor(file.format, file.content, {
    manufacturer: manufacturer.name,
    manufacturerAbbrev: manufacturer.abbrev,
    designation: motor.designation,
    commonName: motor.commonName,
    type: motor.type,
    diameter: motor.diameter,
    length: motor.length,
    delays: motor.delays,
    totalWeight: motor.totalWeight,
    dryMass: dryMass(rocket),
    raspName: dataFormat === 'RASP' && engine ? engine.name : undefined,
    raspMfg: dataFormat === 'RASP' && engine ? engine.manufacturer : undefined,
    rocksimCode: dataFormat === 'RockSim' && engine ? engine.name : undefined,
    rocksimMfg: dataFormat === 'RockSim' && engine ? engine.manufacturer : undefined,
  }, error);
  // the stored file is fine but cannot take this motor (no launch-stage mount, say)
  if (content == null)
    return { status: 422, message: error.errors.map(e => e.message).join('\n') };

  const ext = /\.[^.]+$/.exec(attachmentName(file.name));
  const extension = ext ? ext[0] : designfiles.formatInfo(file.format).extension;
  return {
    name: attachmentName(rocket.name + ' - ' + motor.commonName + extension),
    type: file.mimeType || 'application/octet-stream',
    content,
  };
}

module.exports = {
  fromDesign,
  prompt,
  applyImport,
  attachmentName,
  designFileUrl,
  engineDataFormat,
  motorDownload,
};
