/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const crypto = require('crypto');
const zlib = require('zlib');
const xmlparser = require('xml-parser');
const errors = require('../../lib/errors');
const finish = require('./finish');
const motorfit = require('./motorfit');
const xml = require('./xml');

const FORMAT = 'OpenRocket';
const MIME = 'application/x-openrocket';

// Point count is half the coordinate list in OpenRocket's ClusterConfiguration.
const ClusterCount = {
  single: 1,
  double: 2,
  '3-row': 3,
  '4-row': 4,
  '3-ring': 3,
  '4-ring': 4,
  '5-ring': 5,
  '6-ring': 6,
  '3-star': 4,
  '4-star': 5,
  '5-star': 6,
  '6-star': 7,
};

const MountTags = new Set(['bodytube', 'innertube']);
const BodyTags = new Set(['nosecone', 'bodytube', 'transition']);
const RadiusTags = ['outerradius', 'radius', 'aftradius', 'foreradius'];

const EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

function parse(data, error) {
  const text = decode(data, error);
  if (text == null)
    return;

  const doc = xmlparser(text);
  if (doc?.root?.name !== 'openrocket') {
    error(errors.DATA_FILE_FORMAT, 'design file is not an OpenRocket document');
    return;
  }

  const rocket = xml.child(doc.root, 'rocket');
  if (rocket == null) {
    error(errors.INVALID_INFO, 'OpenRocket document has no rocket');
    return;
  }

  // The file lists the sustainer first, inside <subcomponents>. The launch stage is the last one.
  const elements = stageElements(rocket);
  const diameters = stageDiameters(elements);
  // a stage's CG override is from its own front, which is where the stages above it end
  let front = 0;
  const stages = elements
    .map((el, n) => {
      const bodyLength = stageLength(el);
      const cg = replacingCg(el);
      const stage = {
        name: xml.text(el, 'name'),
        mmts: mountsOf(el, error),
        bodyDiameter: diameters[n],
        bodyLength,
        mass: replacingMass(el),
        cg: cg > 0 && front != null ? front + cg : undefined,
        cd: stageCd(el),
      };
      front = front != null && bodyLength > 0 ? front + bodyLength : undefined;
      return stage;
    })
    .toReversed();

  const bodyDiameter = maxDiameter(rocket);
  if (!(bodyDiameter > 0)) {
    error(errors.INVALID_INFO, 'OpenRocket design has no body diameter');
    return;
  }

  const result = {
    format: FORMAT,
    mimeType: MIME,
    name: xml.text(rocket, 'name'),
    bodyDiameter,
    stages: stages.map(({ name, mmts, bodyDiameter, bodyLength, mass, cg }) => {
      const stage = { name, mmts };
      if (bodyDiameter > 0)
        stage.bodyDiameter = bodyDiameter;
      if (bodyLength > 0)
        stage.bodyLength = bodyLength;
      if (mass > 0)
        stage.mass = mass;
      if (mass > 0 && cg > 0)
        stage.cg = cg;
      return stage;
    }),
  };
  const guideLength = rodLength(doc.root);
  if (guideLength > 0)
    result.guideLength = guideLength;

  // A stated launch-stage Cd wins. Otherwise the outside finish supplies a default.
  // A rocket-level mass override is the whole dry weight. Otherwise each stage
  // must state its own.
  const [launch] = stages;
  finish.assignCd(result, launch?.cd, finish.fromOpenRocket(rocket));
  // The CG is the rocket-level override's, from the nose tip, or else the stage
  // overrides' combined when every stage states both mass and CG.
  const rocketMass = replacingMass(rocket);
  if (rocketMass > 0) {
    result.mass = rocketMass;
  } else {
    const masses = stages.map(stage => stage.mass);
    if (masses.length > 0 && masses.every(mass => mass > 0))
      result.mass = masses.reduce((sum, mass) => sum + mass, 0);
  }
  const rocketCg = replacingCg(rocket);
  if (rocketCg > 0) {
    result.cg = rocketCg;
  } else if (rocketMass == null && stages.length > 0 && stages.every(stage => stage.mass > 0 && stage.cg > 0)) {
    const mass = stages.reduce((sum, stage) => sum + stage.mass, 0);
    result.cg = stages.reduce((sum, stage) => sum + stage.mass * stage.cg, 0) / mass;
  }

  return result;
}

function decode(data, error) {
  return open(data, error)?.text;
}

// The XML text and how it was stored: plain text, gzip, or a zip archive, whose
// entries come along so the archive can be written back with the rest intact.
function open(data, error) {
  if (data == null || data === '') {
    error(errors.DATA_FILE_EMPTY, 'missing data');
    return;
  }

  if (typeof data === 'string') {
    const trimmed = data.replace(/^\uFEFF/, '').trim();
    if (trimmed.startsWith('<'))
      return { text: trimmed, kind: 'xml' };
    data = Buffer.from(data, 'latin1');
  }
  if (!Buffer.isBuffer(data) || data.length === 0) {
    error(errors.DATA_FILE_EMPTY, 'missing data');
    return;
  }
  if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b) {
    try {
      return { text: zlib.gunzipSync(data).toString('utf8'), kind: 'gzip' };
    } catch {
      error(errors.DATA_FILE_FORMAT, 'invalid gzip OpenRocket file');
      return;
    }
  }
  if (data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b) {
    const entries = zipEntries(data);
    const entry = entries && designEntry(entries);
    const xmlText = entry && readEntry(data, entry);
    if (xmlText == null) {
      error(errors.DATA_FILE_FORMAT, 'OpenRocket archive has no rocket.ork entry');
      return;
    }
    return { text: xmlText, kind: 'zip', zip: data, entries, entry };
  }

  const text = data.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (text.startsWith('<'))
    return { text, kind: 'xml' };
  error(errors.DATA_FILE_FORMAT, 'design file is not OpenRocket XML or a zip archive');
}

function designEntry(entries) {
  return entries.find(e => e.name === 'rocket.ork' || e.name.endsWith('/rocket.ork')) ??
         entries.find(e => e.name.endsWith('.ork') || e.name.endsWith('.xml'));
}

// The central directory, one record per entry, or null when it is unreadable.
function zipEntries(buf) {
  const eocd = findEocd(buf);
  if (eocd == null)
    return null;

  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50)
      return null;
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const nameBytes = buf.subarray(offset + 46, offset + 46 + nameLen);
    entries.push({
      name: nameBytes.toString('utf8'),
      nameBytes,
      flags: buf.readUInt16LE(offset + 8),
      method: buf.readUInt16LE(offset + 10),
      time: buf.readUInt16LE(offset + 12),
      date: buf.readUInt16LE(offset + 14),
      crc: buf.readUInt32LE(offset + 16),
      compSize: buf.readUInt32LE(offset + 20),
      size: buf.readUInt32LE(offset + 24),
      localOff: buf.readUInt32LE(offset + 42),
    });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function entryData(buf, entry) {
  const localOff = entry.localOff;
  if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50)
    return null;
  const nameLen = buf.readUInt16LE(localOff + 26);
  const extraLen = buf.readUInt16LE(localOff + 28);
  const dataStart = localOff + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compSize;
  if (dataEnd > buf.length)
    return null;
  return buf.subarray(dataStart, dataEnd);
}

function readEntry(buf, entry) {
  const slice = entryData(buf, entry);
  return slice == null ? null : inflate(slice, entry.method);
}

// The same archive with one entry's contents replaced. The other entries are
// copied as stored.
function rezip(buf, entries, replaced, text) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    let stored, method, crc, size;
    if (entry === replaced) {
      const raw = Buffer.from(text, 'utf8');
      stored = zlib.deflateRawSync(raw);
      method = 8;
      crc = zlib.crc32(raw);
      size = raw.length;
    } else {
      stored = entryData(buf, entry);
      if (stored == null)
        return null;
      method = entry.method;
      crc = entry.crc;
      size = entry.size;
    }
    // sizes are known up front, so no trailing data descriptor
    const flags = entry.flags & ~0x0008;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(entry.time, 10);
    local.writeUInt16LE(entry.date, 12);
    local.writeUInt32LE(crc >>> 0, 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(entry.nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, entry.nameBytes, stored);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(entry.time, 12);
    central.writeUInt16LE(entry.date, 14);
    central.writeUInt32LE(crc >>> 0, 16);
    central.writeUInt32LE(stored.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(entry.nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, entry.nameBytes);

    offset += local.length + entry.nameBytes.length + stored.length;
  }
  const directory = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(directory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, eocd]);
}

function findEocd(buf) {
  if (buf.length < 22)
    return;
  const min = Math.max(0, buf.length - (22 + 0xffff));
  const at = buf.lastIndexOf(EOCD, buf.length - 22);
  return at >= min ? at : undefined;
}

function inflate(slice, method) {
  if (method === 0)
    return slice.toString('utf8');
  if (method === 8) {
    try {
      return zlib.inflateRawSync(slice).toString('utf8');
    } catch {
      return null;
    }
  }
}

function stageElements(rocket) {
  return (xml.child(rocket, 'subcomponents')?.children ?? []).filter(el => el.name === 'stage');
}

function mountsOf(stage, error, ordinals) {
  const found = [];
  gather(stage, 1, found, error, ordinals);
  return found;
}

function gather(el, multiplier, found, error, ordinals) {
  const children = el.children ?? [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    const { name } = child;
    if (name === 'podset' || name === 'parallelstage') {
      const copies = count(xml.text(child, 'instancecount'), 1);
      gather(child, multiplier * copies, found, error, ordinals);
      continue;
    }
    if (MountTags.has(name) && xml.child(child, 'motormount') != null) {
      const mmt = toMount(child, multiplier, children, i, error);
      if (mmt != null) {
        if (ordinals != null)
          mmt.ordinal = ordinals.get(xml.child(child, 'motormount'));
        found.push(mmt);
      }
    }
    gather(child, multiplier, found, error, ordinals);
  }
}

function toMount(tube, multiplier, siblings, index, error) {
  const outer = outerRadius(tube, siblings, index);
  const thickness = xml.number(xml.text(tube, 'thickness')) ?? 0;
  const length = xml.number(xml.text(tube, 'length'));
  if (!(outer > thickness) || !(length > 0)) {
    error(errors.INVALID_INFO, 'OpenRocket motor mount has no diameter and length');
    return;
  }
  const overhang = xml.number(xml.text(xml.child(tube, 'motormount'), 'overhang')) ?? 0;
  return {
    diameter: 2 * (outer - thickness),
    length: length + overhang,
    count: clusterCount(tube, error) * multiplier,
  };
}

// A saved file often says radius "auto", meaning the tube continues the previous part.
function outerRadius(tube, siblings, index) {
  const stated = xml.number(xml.text(tube, 'outerradius')) ?? xml.number(xml.text(tube, 'radius'));
  if (stated > 0)
    return stated;
  for (let i = index - 1; i >= 0; i--) {
    const el = siblings[i];
    if (!BodyTags.has(el.name))
      continue;
    for (const tag of ['aftradius', 'outerradius', 'radius']) {
      const radius = xml.number(xml.text(el, tag));
      if (radius > 0)
        return radius;
    }
  }
}

function clusterCount(tube, error) {
  const name = xml.text(tube, 'clusterconfiguration');
  if (name == null)
    return 1;
  if (Object.hasOwn(ClusterCount, name))
    return ClusterCount[name];
  error(errors.INVALID_INFO, 'unknown OpenRocket cluster configuration "{1}"', name);
  return 1;
}

function count(value, fallback) {
  const n = xml.number(value);
  return n >= 1 ? Math.round(n) : fallback;
}

function replacingMass(el) {
  const replaces = xml.flag(xml.text(el, 'overridesubcomponentsmass')) ||
                   xml.flag(xml.text(el, 'overridesubcomponents'));
  const mass = xml.number(xml.text(el, 'overridemass'));
  if (replaces && mass > 0)
    return mass;
}

// a CG override that stands for the component and everything in it, from its front
function replacingCg(el) {
  const replaces = xml.flag(xml.text(el, 'overridesubcomponentscg')) ||
                   xml.flag(xml.text(el, 'overridesubcomponents'));
  const cg = xml.number(xml.text(el, 'overridecg'));
  if (replaces && cg > 0)
    return cg;
}

function stageCd(stage) {
  const replaces = xml.flag(xml.text(stage, 'overridesubcomponentscd')) ||
                   xml.flag(xml.text(stage, 'overridesubcomponents'));
  const cd = xml.number(xml.text(stage, 'overridecd'));
  if (replaces && cd > 0)
    return cd;
}

// Each stage's widest point, top stage first. A part whose radius is "auto"
// continues the part above it, which may be the bottom of the stage above, so
// the airframe is followed down through the stages in order.
function stageDiameters(stages) {
  let above;
  return stages.map(stage => {
    let max = maxDiameter(stage);
    for (const part of xml.child(stage, 'subcomponents')?.children ?? []) {
      if (!BodyTags.has(part.name))
        continue;
      const fore = statedRadius(part, part.name === 'bodytube' ? ['radius', 'outerradius'] : ['foreradius']) ?? above;
      const aft = statedRadius(part, part.name === 'bodytube' ? ['radius', 'outerradius'] : ['aftradius']) ?? fore;
      for (const radius of [fore, aft]) {
        if (radius > 0)
          max = Math.max(max, radius * 2);
      }
      if (aft > 0)
        above = aft;
    }
    return max > 0 ? max : undefined;
  });
}

// The stage's airframe, end to end. Its outside parts follow one another from
// the nose down, and the next stage starts where it ends. Pods, inner tubes, and
// couplers that slide into the next stage are inside these parts.
function stageLength(stage) {
  let sum = 0;
  for (const part of xml.child(stage, 'subcomponents')?.children ?? []) {
    if (BodyTags.has(part.name))
      sum += Math.max(0, xml.number(xml.text(part, 'length')) ?? 0);
  }
  return sum > 0 ? sum : undefined;
}

function statedRadius(el, tags) {
  for (const tag of tags) {
    const radius = xml.number(xml.text(el, tag));
    if (radius > 0)
      return radius;
  }
}

function maxDiameter(el, max = 0) {
  if (el == null || el.name === 'innertube')
    return max;
  if (BodyTags.has(el.name)) {
    for (const tag of RadiusTags) {
      const radius = xml.number(xml.text(el, tag));
      if (radius > 0)
        max = Math.max(max, radius * 2);
    }
  }
  for (const child of el.children ?? [])
    max = maxDiameter(child, max);
  return max;
}

function rodLength(root) {
  for (const sim of xml.child(root, 'simulations')?.children ?? []) {
    if (sim.name !== 'simulation')
      continue;
    const length = xml.number(xml.text(xml.child(sim, 'conditions'), 'launchrodlength'));
    if (length > 0)
      return length;
  }
}

// Per-configuration elements; all of them name a configid that is removed.
const ConfigTags = 'motorconfiguration|ignitionconfiguration|deploymentconfiguration|separationconfiguration';
const ConfigPattern = new RegExp('[ \\t]*<(' + ConfigTags + ')\\b[^>]*?\\/>[ \\t]*\\r?\\n?|' +
                                 '[ \\t]*<(' + ConfigTags + ')\\b[^>]*>[\\s\\S]*?<\\/\\2>[ \\t]*\\r?\\n?', 'g');
const MotorPattern = /[ \t]*<motor\b[^>]*?\/>[ \t]*\r?\n?|[ \t]*<motor\b[^>]*>[\s\S]*?<\/motor>[ \t]*\r?\n?/g;
const Marker = '\u0000motorconfiguration\u0000';

const MotorType = { SU: 'single', reload: 'reload', hybrid: 'hybrid' };

/*
 * The design with every motor and flight configuration taken out and one new
 * configuration, the default, that puts this motor in the launch stage's mount
 * that best fits it. Simulations are dropped, since they name the old
 * configurations. The result is stored the way the original was (XML, gzip, or
 * zip, keeping the archive's other entries).
 */
function withMotor(data, motor, error) {
  const opened = open(data, error);
  if (opened == null)
    return;

  const doc = xmlparser(opened.text);
  const rocket = doc?.root?.name === 'openrocket' ? xml.child(doc.root, 'rocket') : null;
  if (rocket == null) {
    error(errors.DATA_FILE_FORMAT, 'design file is not an OpenRocket document');
    return;
  }
  const ordinals = new Map();
  for (const el of xml.descendants(rocket)) {
    if (el.name === 'motormount')
      ordinals.set(el, ordinals.size);
  }
  const stages = stageElements(rocket);
  const launch = stages.length > 0 ? mountsOf(stages[stages.length - 1], () => {}, ordinals) : [];
  const mmt = motorfit.chooseMount(launch, motor);
  if (mmt == null || mmt.ordinal == null) {
    error(errors.INVALID_INFO, 'OpenRocket design has no motor mount in the launch stage');
    return;
  }

  const id = crypto.randomUUID();
  // 1.8 and later name when each configuration's motor lights
  const version = /<openrocket\b[^>]*\bversion=["'](\d+)\.(\d+)/.exec(opened.text);
  const ignition = version != null && (Number(version[1]) > 1 || Number(version[2]) >= 8);
  let text = opened.text;
  const nl = motorfit.eol(text);

  // take out the old motors and configurations, remembering where the first configuration was
  let marked = false;
  text = text.replace(ConfigPattern, (match, tag1, tag2) => {
    if (!marked && (tag1 ?? tag2) === 'motorconfiguration') {
      marked = true;
      return match.replace(/<[\s\S]*>/, Marker);
    }
    return '';
  });
  text = text.replace(MotorPattern, '');

  const rocketAt = text.search(/<rocket\b/);
  // from 1.8 a configuration lists its stages, and one it leaves out does not fly
  let configuration = '<motorconfiguration configid="' + id + '" default="true"/>';
  if (ignition) {
    const at = marked ? text.indexOf(Marker) : text.indexOf('<referencetype', rocketAt);
    const indent = at > 0 ? motorfit.indentAt(text, at) : '';
    configuration = '<motorconfiguration configid="' + id + '" default="true">' + nl +
                    stages.map((stage, n) => indent + '  <stage number="' + n + '" active="true"/>' + nl).join('') +
                    indent + '</motorconfiguration>';
  }
  if (marked) {
    text = text.replace(Marker, configuration);
  } else {
    const ref = text.indexOf('<referencetype', rocketAt);
    if (ref > 0) {
      const indent = motorfit.indentAt(text, ref);
      text = text.slice(0, ref) + configuration + nl + indent + text.slice(ref);
    } else {
      const rocketTag = /<rocket\b[^>]*>/.exec(text.slice(rocketAt));
      const at = rocketAt + rocketTag.index + rocketTag[0].length;
      text = text.slice(0, at) + nl + configuration + text.slice(at);
    }
  }

  text = addMotor(text, rocketAt, mmt.ordinal, id, motor, ignition, nl, stages.length > 1);
  if (text == null) {
    error(errors.INVALID_INFO, 'OpenRocket motor mount not found');
    return;
  }

  text = text.replace(/(<simulations\b[^>]*>)[\s\S]*?([ \t]*<\/simulations>)/, (all, start, end) => start + nl + end);

  if (opened.kind === 'gzip')
    return zlib.gzipSync(Buffer.from(text, 'utf8'));
  if (opened.kind === 'zip') {
    const zipped = rezip(opened.zip, opened.entries, opened.entry, text);
    if (zipped == null)
      error(errors.DATA_FILE_FORMAT, 'unable to rewrite OpenRocket archive');
    return zipped ?? undefined;
  }
  return Buffer.from(text, 'utf8');
}

// Put the motor at the end of the nth <motormount> after the start of the rocket.
// Files from 1.8 on also say when it lights, since the mount may default to never.
function addMotor(text, from, ordinal, id, motor, ignition, nl, booster) {
  const pattern = /<motormount\b[^>]*?(\/?)>/g;
  pattern.lastIndex = from;
  let found, n = 0;
  while ((found = pattern.exec(text)) != null) {
    if (n++ === ordinal)
      break;
  }
  if (found == null)
    return;

  const outer = motorfit.indentAt(text, found.index);
  const inner = outer + '  ';
  const delay = motorfit.delaySeconds(motor, booster);
  let lines = [
    '<motor configid="' + id + '">',
    '  <type>' + (MotorType[motor.type] ?? 'single') + '</type>',
    // OpenRocket's motors come from ThrustCurve under the short name ("Estes", not "Estes Industries")
    '  <manufacturer>' + xml.escape(motor.manufacturerAbbrev || motor.manufacturer) + '</manufacturer>',
    '  <designation>' + xml.escape(motor.designation) + '</designation>',
    '  <diameter>' + motor.diameter + '</diameter>',
    '  <length>' + motor.length + '</length>',
    '  <delay>' + (delay == null ? 'none' : delay.toFixed(1)) + '</delay>',
    '</motor>',
  ];
  if (ignition) {
    lines = lines.concat([
      '<ignitionconfiguration configid="' + id + '">',
      '  <ignitionevent>launch</ignitionevent>',
      '  <ignitiondelay>0.0</ignitiondelay>',
      '</ignitionconfiguration>',
    ]);
  }
  const block = lines.map(line => inner + line + nl).join('');

  if (found[1] === '/') {
    const startTag = found[0].replace(/\s*\/>$/, '>');
    return text.slice(0, found.index) + startTag + nl + block + outer + '</motormount>' +
           text.slice(found.index + found[0].length);
  }
  const close = text.indexOf('</motormount>', found.index);
  if (close < 0)
    return;
  const lineStart = text.lastIndexOf('\n', close - 1) + 1;
  const at = /^[ \t]*$/.test(text.slice(lineStart, close)) ? lineStart : close;
  const lead = at === close ? nl : '';
  const tail = at === close ? outer : '';
  return text.slice(0, at) + lead + block + tail + text.slice(at);
}

module.exports = {
  format: FORMAT,
  extension: '.ork',
  mimeType: MIME,
  parse,
  withMotor,
};
