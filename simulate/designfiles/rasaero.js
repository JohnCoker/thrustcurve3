/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const xmlparser = require('xml-parser');
const errors = require('../../lib/errors');
const finish = require('./finish');
const motorfit = require('./motorfit');
const xml = require('./xml');

const FORMAT = 'RASAero II';
const MIME = 'application/xml';

// RASAero II stores lengths in inches. A saved launch weight includes the motor,
// so this parser does not report that weight as dry mass. Recovery CD is the
// parachute, not the rocket. The file has no motor-mount tube, so each stage
// has only its name, diameter, and body length, and the caller asks for the mount.
const INCH = 0.0254;

const SustainerTags = new Set(['nosecone', 'bodytube', 'transition', 'boattail', 'fincan']);

function parse(data, error) {
  if (data == null || typeof data !== 'string' || data.trim() === '') {
    error(errors.DATA_FILE_EMPTY, 'missing data');
    return;
  }

  const doc = xmlparser(data.replace(/^\uFEFF/, ''));
  if (doc?.root == null || !/rasaerodocument$/i.test(doc.root.name)) {
    error(errors.DATA_FILE_FORMAT, 'design file is not a RASAero II document');
    return;
  }

  const design = xml.child(doc.root, 'RocketDesign') ?? doc.root;
  // stage 0 is the sustainer, then booster 1 below it and booster 2 at the bottom
  const sizes = [];
  let boosters = 0;
  for (const el of design.children ?? []) {
    const stage = stageOf(el.name, boosters);
    if (stage == null)
      continue;
    if (stage > boosters)
      boosters = stage;
    sizes[stage] ??= { diameter: 0, length: 0, tail: 0 };
    const size = sizeOf(el);
    if (size == null)
      continue;
    for (const diameter of [size.diameter, size.rear]) {
      if (diameter > 0)
        sizes[stage].diameter = Math.max(sizes[stage].diameter, diameter);
    }
    const part = partLength(el, size);
    sizes[stage].length += part.length;
    sizes[stage].tail += part.tail;
  }
  const bodyDiameter = Math.max(0, ...sizes.filter(size => size != null).map(size => size.diameter));

  if (!(bodyDiameter > 0)) {
    error(errors.INVALID_INFO, 'RASAero design has no body diameter');
    return;
  }

  const result = {
    format: FORMAT,
    mimeType: MIME,
    name: xml.text(doc.root, 'Name') ?? xml.text(doc.root, 'RocketName') ?? xml.text(design, 'Name'),
    bodyDiameter,
    stages: stagesFrom(sizes),
  };
  const guide = guideLength(doc.root);
  if (guide > 0)
    result.guideLength = guide;
  finish.assignCd(result, undefined, finish.fromRASAero(design));
  return result;
}

// Which stage an airframe element belongs to: 0 for the sustainer, 1 or 2 for a
// booster, or undefined for anything else. A current file has one <Booster>
// element per booster, top one first. Older files prefix each booster part with
// Booster1 or Booster2.
function stageOf(name, boosters) {
  const key = (name ?? '').toLowerCase();
  if (key === 'booster')
    return Math.min(2, boosters + 1);
  if (key.startsWith('booster1'))
    return key === 'booster1nozzle' ? undefined : 1;
  if (key.startsWith('booster2'))
    return key === 'booster2nozzle' ? undefined : 2;
  if (SustainerTags.has(key))
    return 0;
}

// What a part adds to its stage's length: the airframe sections in length, and
// the boat tail at the stage's aft end in tail. A booster starts at the end of
// the stage above's last section, at its <Location>, with that stage's boat tail
// inside it, so only the bottom stage's boat tail is outside the stack. The
// booster's shoulder, the step up to its diameter, is ahead of its <Length>; RASAero
// lists the booster as the two together. A fin can is a sleeve over the aft end of
// the body tube and adds nothing. Seen in RASAero II's own examples.
function partLength(el, size) {
  const key = (el.name ?? '').toLowerCase();
  const length = size.length ?? 0;
  if (key === 'booster')
    return {
      length: length + (inches(xml.text(el, 'ShoulderLength')) ?? 0),
      tail: inches(xml.text(el, 'BoattailLength')) ?? 0,
    };
  const part = key.replace(/^booster[12]/, '');
  if (part === 'boattail')
    return { length: 0, tail: length };
  if (part === 'nosecone' || part === 'bodytube' || part === 'transition')
    return { length, tail: 0 };
  return { length: 0, tail: 0 };
}

// The launch stage first, as the other readers list them. Every stage has no mount.
// Each stage's length is what shows in the stack, so the lengths add up to the
// rocket's; the launch stage alone has its boat tail outside.
function stagesFrom(sizes) {
  const stages = [];
  for (let n = sizes.length - 1; n >= 0; n--) {
    if (sizes[n] == null)
      continue;
    const stage = { name: n === 0 ? 'Sustainer' : 'Booster ' + n, mmts: [] };
    if (sizes[n].diameter > 0)
      stage.bodyDiameter = sizes[n].diameter;
    const length = sizes[n].length + (stages.length === 0 ? sizes[n].tail : 0);
    if (length > 0)
      stage.bodyLength = length;
    stages.push(stage);
  }
  return stages;
}

// A current file stores length and diameter as child elements. The rear diameter
// of a transition or boat tail counts when it is the widest point. Older files
// put length then diameter in the element text.
function sizeOf(el) {
  const words = (el.content ?? '').trim().split(/\s+/);
  const length = inches(words[0]) ?? inches(xml.text(el, 'Length') ?? xml.text(el, 'Len'));
  const diameter = inches(words[1]) ?? inches(xml.text(el, 'Diameter') ?? xml.text(el, 'Dia'));
  const rear = inches(xml.text(el, 'RearDiameter')) ?? inches(xml.text(el, 'BoattailRearDiameter'));
  if (length == null && diameter == null && rear == null)
    return;
  return { length, diameter, rear };
}

function inches(value) {
  if (value == null || value === '')
    return;
  const n = Number(String(value).trim().split(/\s+/)[0]);
  if (!Number.isFinite(n) || n <= 0)
    return;
  return n * INCH;
}

// The launch site's rod or rail length, in feet. A body tube's RailGuideHeight
// is how far its rail buttons stand off, not the guide.
function guideLength(root) {
  const feet = inches(xml.text(xml.child(root, 'LaunchSite'), 'RodLength'));
  return feet > 0 ? feet * 12 : undefined;
}

// RASAero names a motor "<name>  (<maker>)" and looks it up by those two in its
// RASP engine file (rasp.eng). The name and maker from the motor's own RASP data
// (motor.raspName, motor.raspMfg) match what is pasted into that file. Without
// them, the codes seen in RASAero files are matched by the first word of
// ThrustCurve's manufacturer name or abbreviation; another maker goes by its
// ThrustCurve abbreviation.
const MakerCodes = {
  aerotech: 'AT',
  apogee: 'AP',
  cesaroni: 'CTI',
  cti: 'CTI',
  estes: 'ES',
  quest: 'QU',
};

function engineName(motor) {
  if (motor.raspName && motor.raspMfg)
    return motor.raspName + '  (' + motor.raspMfg + ')';
  let code;
  for (const name of [motor.manufacturer, motor.manufacturerAbbrev]) {
    const word = String(name ?? '').trim().split(/\s+/)[0].toLowerCase();
    if (Object.hasOwn(MakerCodes, word)) {
      code = MakerCodes[word];
      break;
    }
  }
  code ??= motor.manufacturerAbbrev ?? motor.manufacturer;
  return motor.designation + '  (' + code + ')';
}

/*
 * The design with its simulations replaced by one that flies this motor in the
 * launch stage: the lower booster when there is one, else the sustainer. RASAero
 * names motors only in its simulations, so that one is all there is. It has every
 * field RASAero II writes, in its order. The launch stage's weight is the loaded
 * weight of everything on the pad, motor.dryMass plus motor.totalWeight, in pounds;
 * without both, the file's own launch weight stays.
 * Each CG, nozzle, and delay comes from the file's first simulation, as do an upper
 * stage's weight and motor, since RASAero II will not fly a stage without one. The
 * launch stage's CG moves for this motor's weight (see launchCG); the others are for
 * the file's own motors. The old results are cleared.
 */
function withMotor(data, motor, error) {
  if (Buffer.isBuffer(data))
    data = data.toString('utf8');
  if (data == null || typeof data !== 'string' || data.trim() === '') {
    error(errors.DATA_FILE_EMPTY, 'missing data');
    return;
  }

  const doc = xmlparser(data.replace(/^\uFEFF/, ''));
  if (doc?.root == null || !/rasaerodocument$/i.test(doc.root.name)) {
    error(errors.DATA_FILE_FORMAT, 'design file is not a RASAero II document');
    return;
  }
  const design = xml.child(doc.root, 'RocketDesign') ?? doc.root;
  const boosters = Math.min(2, (design.children ?? []).filter(el => /^booster$/i.test(el.name)).length);
  const stage = boosters > 0 ? 'Booster' + boosters : 'Sustainer';

  const close = /<\/[^>]*RASAeroDocument\s*>/i.exec(data);
  if (close == null) {
    error(errors.DATA_FILE_FORMAT, 'RASAero II document is not complete');
    return;
  }

  // the file's first simulation, for what the motor does not change
  const old = {};
  const first = xml.child(xml.child(doc.root, 'SimulationList'), 'Simulation');
  for (const el of first?.children ?? [])
    old[el.name] = el.content?.trim();
  const kept = name => {
    const n = xml.number(old[name]);
    return n > 0 ? number(n) : '0';
  };

  const fields = [];
  const add = (name, value) => fields.push([name, value]);
  const weight = launchWeight(motor);
  let cg;
  if (weight != null) {
    const stages = parse(data, () => {})?.stages ?? [];
    const tail = stages.reduce((sum, s) => sum + (s.bodyLength > 0 ? s.bodyLength : 0), 0) / INCH;
    cg = launchCG(motor, xml.number(old[stage + 'LaunchWt']), xml.number(old[stage + 'CG']), tail);
  }
  const stageFields = (prefix, delays, include) => {
    const launch = prefix === stage;
    const upper = prefix === 'Sustainer' || boosters > Number(prefix.slice(-1));
    if (launch)
      add(prefix + 'Engine', engineName(motor));
    else if (upper && old[prefix + 'Engine'])
      add(prefix + 'Engine', old[prefix + 'Engine']);
    add(prefix + 'LaunchWt', launch && weight != null ? weight : kept(prefix + 'LaunchWt'));
    for (const name of delays)
      add(prefix + name, launch && name === 'CG' && cg != null ? cg : kept(prefix + name));
    if (include)
      add('Include' + prefix, boosters >= Number(prefix.slice(-1)) ? 'True' : 'False');
  };
  stageFields('Sustainer', ['NozzleDiameter', 'CG', 'IgnitionDelay'], false);
  stageFields('Booster1', ['SeparationDelay', 'IgnitionDelay', 'CG', 'NozzleDiameter'], true);
  stageFields('Booster2', ['Delay', 'CG', 'NozzleDiameter'], true);
  for (const name of ['FlightTime', 'TimetoApogee', 'MaxAltitude', 'MaxVelocity', 'OptimumWt', 'OptimumMaxAlt'])
    add(name, '0');

  const outer = motorfit.indentAt(data, data.search(/<SimulationList\b/)) || '  ';
  const lines = [
    '<SimulationList>',
    '  <Simulation>',
    ...fields.map(([name, value]) => '    <' + name + '>' + xml.escape(value) + '</' + name + '>'),
    '  </Simulation>',
    '</SimulationList>',
  ];
  const nl = motorfit.eol(data);
  const list = lines.map((line, i) => (i === 0 ? '' : outer) + line).join(nl);

  let text = data;
  const existing = /<SimulationList\s*\/>|<SimulationList\b[^>]*>[\s\S]*?<\/SimulationList>/.exec(text);
  if (existing != null)
    text = text.slice(0, existing.index) + list + text.slice(existing.index + existing[0].length);
  else
    text = text.slice(0, close.index) + outer + list + nl + text.slice(close.index);
  return Buffer.from(text, 'utf8');
}

const POUND = 0.45359237;

// Everything on the pad with this motor loaded, in pounds to two places, or
// undefined without both weights.
function launchWeight(motor) {
  if (!(motor.dryMass > 0) || !(motor.totalWeight > 0))
    return;
  return number(Math.round((motor.dryMass + motor.totalWeight) / POUND * 100) / 100);
}

// The launch CG, in inches from the nose, with this motor in place of the file's own.
// The airframe is the dry weight, at the CG that gives the file's loaded CG with the
// file's motor, whose weight is the rest of the file's launch weight. Each motor's
// CG is half its length ahead of the tail, and the file's motor's length is
// guessed from this one's, in proportion to their weights. Undefined, keeping the
// file's CG, without all of that or when the answer is not on the rocket.
function launchCG(motor, fileWeight, fileCG, tail) {
  if (!(motor.dryMass > 0) || !(motor.totalWeight > 0) || !(motor.length > 0))
    return;
  if (!(fileWeight > 0) || !(fileCG > 0) || !(tail > fileCG))
    return;
  const dry = motor.dryMass / POUND;
  const loaded = motor.totalWeight / POUND;
  const fileMotor = fileWeight - dry;
  if (!(fileMotor > 0))
    return;
  const length = motor.length / INCH;
  const fileLength = Math.min(length * fileMotor / loaded, tail);
  const airframeMoment = fileWeight * fileCG - fileMotor * (tail - fileLength / 2);
  const cg = (airframeMoment + loaded * (tail - length / 2)) / (dry + loaded);
  if (!(cg > 0 && cg < tail))
    return;
  return number(Math.round(cg * 100) / 100);
}

// RASAero writes plain decimals: 61, 22.79.
function number(n) {
  return String(Math.round(n * 10000) / 10000);
}

module.exports = {
  format: FORMAT,
  extension: '.cdx1',
  mimeType: MIME,
  parse,
  withMotor,
};
