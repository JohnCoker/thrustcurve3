/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

// MMRocket Sim reads the design and returns a calculated Cd, marked cdInferred.
// The call is made only when MMRSIM_API_KEY is set. A timeout or any other failure
// returns null so the caller can keep its own reading of the file.
//
// https://api.mmrsim.mountainmanrockets.com/describe
// The measurements use the same shape as the local readers. Lengths are meters
// and mass is kilograms. Positions (cg, cp, a mount's aft end) are measured aft
// from the nose tip of the whole rocket. The launch stage is first, and the mount
// a motor link fills is marked launch: true. A successful response also carries
// mmrsimShareLink, the URL that opens that design in MMRocket Sim, and
// mmrsimNotes, the analysis cautions to show beside figures taken from it.
// designLink() returns just that URL, or the error code that refused it.

const Endpoint = 'https://api.mmrsim.mountainmanrockets.com/describe';
const ShareLink = 'https://mmrsim.mountainmanrockets.com/#d=1.';
const UserAgent = 'thrustcurve-server/1.0 (+https://www.thrustcurve.org)';

// The API suggests waiting two minutes, including time spent queued. Someone is
// waiting on the upload form, so that call gives up sooner and the form asks for
// whatever is still missing. A disconnect does not cancel the work on the server.
const TimeoutMs = 3000;

// Refusals of the file itself. Sending the same bytes again gets the same answer.
const FileErrors = new Set([
  'FILENAME_REQUIRED',
  'EMPTY_FILE',
  'INVALID_FILE',
  'FILE_TOO_LARGE',
  'LINK_TOO_LARGE',
  'DESIGN_BUILD_FAILED',
]);

const Formats = {
  ork: { format: 'OpenRocket', mimeType: 'application/x-openrocket' },
  rkt: { format: 'RockSim', mimeType: 'application/xml' },
  cdx1: { format: 'RASAero II', mimeType: 'application/xml' },
};

function describe(data, filename, options) {
  return postDescribe(data, filename, options).then(reply => fromDescribe(reply.body));
}

// { link } on success; { error } with the API code, or null when no answer came back.
// fileError is true when the file itself was refused.
function designLink(data, filename, options) {
  return postDescribe(data, filename, options).then(reply => {
    const link = shareLink(reply.body);
    if (link != null)
      return { link };
    const error = reply.error || null;
    return { error, fileError: FileErrors.has(error) };
  });
}

function postDescribe(data, filename, options) {
  return describeFile(data, filename, options).catch(err => {
    logFailure(filename, 'request failed: ' + (err && err.message));
    return {};
  });
}

async function describeFile(data, filename, options) {
  options = options || {};
  const key = apiKey(options);
  if (key == null)
    return {};

  const bytes = fileBytes(data);
  if (bytes == null || bytes.length === 0 || bytes.length > 8 * 1024 * 1024)
    return {};

  const url = new URL(Endpoint);
  url.searchParams.set('filename', uploadName(filename));
  const fetchImpl = options.fetch || fetch;
  const timeoutMs = options.timeoutMs > 0 ? options.timeoutMs : TimeoutMs;

  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + key,
        'User-Agent': UserAgent,
        'Content-Type': 'application/octet-stream',
      },
      body: bytes,
    });
  } catch (err) {
    const timedOut = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    logFailure(filename, timedOut ? 'no answer within ' + timeoutMs + ' ms' : 'transport failure');
    return {};
  }

  const type = response.headers && response.headers.get ? (response.headers.get('content-type') || '') : '';
  let body;
  if (type.includes('application/json')) {
    try {
      body = JSON.parse(await response.text());
    } catch {
      body = undefined;
    }
  }

  if (!response.ok) {
    const code = body && body.error && typeof body.error.code === 'string' ? body.error.code : undefined;
    logFailure(filename, 'HTTP ' + response.status + (code ? ' ' + code : ' (no API error body)'));
    return { error: code };
  }
  if (body == null) {
    logFailure(filename, 'HTTP ' + response.status + ' without a JSON body');
    return {};
  }
  return { body };
}

// The status and code only. The key, the file, and the returned link stay out of the log.
function logFailure(filename, detail) {
  console.error('MMRocket Sim describe of "' + uploadName(filename) + '": ' + detail);
}

function shareLink(body) {
  if (body == null || body.api !== '1' || typeof body.link !== 'string')
    return null;
  if (!body.link.startsWith(ShareLink))
    return null;
  return body.link;
}

// Map a /describe success body onto the local reader shape. Anything else,
// including an error envelope, is treated as no result.
function fromDescribe(body) {
  if (body == null || body.api !== '1' || body.analysis == null)
    return null;
  const info = Formats[body.sourceFormat];
  if (info == null)
    return null;

  const analysis = body.analysis;
  const withheld = dryIncludesMotor(body.notes);
  const result = {
    format: info.format,
    mimeType: info.mimeType,
    stages: stagesFrom(body.stages, body.mounts, body.launchMount, withheld),
  };
  if (withheld)
    result.dryIncludesMotor = true;
  const name = text(body.name);
  if (name != null)
    result.name = name;
  assignPositive(result, 'bodyDiameter', analysis.referenceDiameterM);
  assignPositive(result, 'bodyLength', analysis.lengthM);
  if (!withheld) {
    assignPositive(result, 'mass', analysis.dryMassKg);
    assignPositive(result, 'cg', analysis.dryCgM);
  }
  assignPositive(result, 'cp', analysis.cpM);
  const cd = analysis.cdEstimate && analysis.cdEstimate.value;
  if (cd > 0 && Number.isFinite(cd)) {
    result.cd = cd;
    result.cdInferred = true;
  }
  const link = shareLink(body);
  if (link != null)
    result.mmrsimShareLink = link;
  const notes = notesFrom(body.notes);
  if (notes != null)
    result.mmrsimNotes = notes;
  return result;
}

// MMRocket Sim keeps a mass override that includes a motor it could not back out
// (a custom motor, say) and says so only in an analysis note, such as "...so the
// dry mass and CG include that motor." Those figures are then not dry, so the
// dry mass and CG, the rocket's and every stage's, are left for the user to enter.
//
// A sentence qualifies when it is about the dry figures or a mass override and
// says they include a motor (or motors), not a motor's part such as its mount or
// retainer, and does not deny it ("does not include"). "With a motor" counts
// only in the same clause as the mass or CG it qualifies, so "1.2 kg; simulated
// with an F67 motor" does not; a "loaded" weight or mass counts too. Sentences
// end at a period that is not inside a number such as 1.2.
const DryFigures = /\b(?:dry|mass override)\b/i;
const MotorNamed = '(?:(?:the|a|an|that|this|its|their)\\s+)?(?:[\\w-]+\\s+)?motors?\\b' +
  '(?!\\s+(?:mounts?|tubes?|retainers?|hardware|blocks?|hooks?|clips?|cases?|casings?|closures?|adapters?)\\b)';
const IncludesMotor = new RegExp(
  '\\binclud(?:e|es|ed|ing)\\s+' + MotorNamed +
  '|\\b(?:mass|weight|cg|figures|override)\\b[^;,:]*?\\bwith\\s+' + MotorNamed +
  '|\\bloaded\\s+(?:mass|weight)\\b', 'i');
const Denied = /\b(?:not|never|no longer)\s+(?:includ|with\b)|n['’]t\s+includ/i;

function motorIncluded(sentence) {
  return DryFigures.test(sentence) && IncludesMotor.test(sentence) && !Denied.test(sentence);
}

function dryIncludesMotor(notes) {
  if (notes == null || !Array.isArray(notes.analysis))
    return false;
  return notes.analysis.some(line => typeof line === 'string' &&
                                     line.split(/\.(?!\d)/).some(motorIncluded));
}

// Only the analysis notes, which qualify the figures themselves, such as a dry
// weight that still includes a motor the file did not separate. The import notes
// describe how MMRocket Sim rebuilt the design for its own simulator.
function notesFrom(notes) {
  if (notes == null || !Array.isArray(notes.analysis))
    return;
  const lines = notes.analysis.map(text).filter(line => line != null);
  return lines.length > 0 ? lines : undefined;
}

// stageIndex 0 is the top of the rocket. The local readers list the launch
// stage, at the bottom, first. When the response names the launch mount, its
// stage goes first, which puts a core ahead of its strap-ons.
//
// The inline stages come from the stages list, so a stage with no motor mount
// (a payload section) is kept, and from the mounts, for a response without that
// list. The local readers fold strap-ons into the stage that carries them, as
// the mounts already do, so a strap-on set's dry mass and CG are folded into
// that stage's own unless massIncludesStrapOns says they already are.
function stagesFrom(stages, mounts, launchKey, withoutMass) {
  const byIndex = new Map();
  const order = [];
  const strapOns = [];
  let launchStage;

  function stageAt(index, name) {
    let stage = byIndex.get(index);
    if (stage == null) {
      stage = { name, mmts: [], index };
      byIndex.set(index, stage);
      order.push(stage);
    } else if (stage.name == null) {
      stage.name = name;
    }
    return stage;
  }

  if (Array.isArray(stages)) {
    stages.forEach(entry => {
      if (entry == null || !Number.isInteger(entry.stageIndex) || entry.stageIndex < 0)
        return;
      if (entry.kind === 'strapOn') {
        strapOns.push(entry);
        return;
      }
      stageAt(entry.stageIndex, text(entry.name)).entry = entry;
    });
  }

  if (Array.isArray(mounts)) {
    mounts.forEach(mount => {
      if (mount == null || !Number.isInteger(mount.stageIndex) || mount.stageIndex < 0)
        return;
      const diameter = positive(mount.diameterM);
      const length = positive(mount.maxMotorLengthM);
      if (diameter == null && length == null)
        return;
      const stage = stageAt(mount.stageIndex, text(mount.stageName));
      const mmt = { count: mount.count >= 1 ? Math.round(mount.count) : 1 };
      if (diameter != null)
        mmt.diameter = diameter;
      if (length != null)
        mmt.length = length;
      const aft = positive(mount.aftM);
      if (aft != null)
        mmt.aft = aft;
      const overhang = finite(mount.motorOverhangM);
      if (overhang != null)
        mmt.overhang = overhang;
      if (typeof launchKey === 'string' && mount.key === launchKey) {
        mmt.launch = true;
        launchStage = stage;
      }
      stage.mmts.push(mmt);
    });
  }

  order.sort((a, b) => b.index - a.index);
  if (launchStage != null) {
    order.splice(order.indexOf(launchStage), 1);
    order.unshift(launchStage);
  }
  return order.map(stage => {
    const result = { name: stage.name };
    if (stage.entry != null) {
      assignPositive(result, 'bodyDiameter', stage.entry.maxDiameterM);
      assignPositive(result, 'bodyLength', stage.entry.lengthM);
      const carried = stage.entry.massIncludesStrapOns === true
        ? []
        : strapOns.filter(entry => entry.stageIndex === stage.index);
      if (!withoutMass)
        Object.assign(result, stageMass(stage.entry, carried));
    }
    result.mmts = stage.mmts;
    return result;
  });
}

// A stage's dry mass and CG with its strap-on sets added. Either is left out
// when any part of it is unknown.
function stageMass(entry, strapOns) {
  let mass = positive(entry.dryMassKg);
  let cg = positive(entry.dryCgM);
  strapOns.forEach(strapOn => {
    const m = positive(strapOn.dryMassKg);
    const c = positive(strapOn.dryCgM);
    if (mass != null && cg != null && m != null && c != null)
      cg = (cg * mass + c * m) / (mass + m);
    else
      cg = undefined;
    mass = mass != null && m != null ? mass + m : undefined;
  });
  const result = {};
  if (mass != null)
    result.mass = mass;
  if (cg != null)
    result.cg = cg;
  return result;
}

function apiKey(options) {
  const value = options != null && Object.hasOwn(options, 'key') ? options.key : process.env.MMRSIM_API_KEY;
  if (typeof value !== 'string')
    return;
  const trimmed = value.trim();
  return trimmed !== '' ? trimmed : undefined;
}

function fileBytes(data) {
  if (Buffer.isBuffer(data))
    return data;
  if (typeof data === 'string')
    return Buffer.from(data);
}

function uploadName(filename) {
  if (typeof filename !== 'string')
    return 'design.ork';
  const base = filename.split(/[/\\]/).pop().trim();
  return base !== '' ? base : 'design.ork';
}

function text(value) {
  if (typeof value !== 'string')
    return;
  const trimmed = value.trim();
  return trimmed !== '' ? trimmed : undefined;
}

function positive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function assignPositive(target, key, value) {
  const n = positive(value);
  if (n != null)
    target[key] = n;
}

module.exports = {
  describe,
  designLink,
  fromDescribe,
};
