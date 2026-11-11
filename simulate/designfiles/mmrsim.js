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
// and mass is kilograms. The launch stage is first, and the mount a motor link
// fills is marked launch: true. A successful response also carries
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
  const result = {
    format: info.format,
    mimeType: info.mimeType,
    stages: stagesFrom(body.mounts, body.launchMount),
  };
  const name = text(body.name);
  if (name != null)
    result.name = name;
  assignPositive(result, 'bodyDiameter', analysis.referenceDiameterM);
  assignPositive(result, 'mass', analysis.dryMassKg);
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
function stagesFrom(mounts, launchKey) {
  if (!Array.isArray(mounts))
    return [];

  const byIndex = new Map();
  const order = [];
  let launchStage;
  mounts.forEach(mount => {
    if (mount == null || !Number.isInteger(mount.stageIndex) || mount.stageIndex < 0)
      return;
    const diameter = positive(mount.diameterM);
    const length = positive(mount.maxMotorLengthM);
    if (diameter == null && length == null)
      return;
    let stage = byIndex.get(mount.stageIndex);
    if (stage == null) {
      stage = { name: text(mount.stageName), mmts: [], index: mount.stageIndex };
      byIndex.set(mount.stageIndex, stage);
      order.push(stage);
    }
    const mmt = { count: mount.count >= 1 ? Math.round(mount.count) : 1 };
    if (diameter != null)
      mmt.diameter = diameter;
    if (length != null)
      mmt.length = length;
    if (typeof launchKey === 'string' && mount.key === launchKey) {
      mmt.launch = true;
      launchStage = stage;
    }
    stage.mmts.push(mmt);
  });

  order.sort((a, b) => b.index - a.index);
  if (launchStage != null) {
    order.splice(order.indexOf(launchStage), 1);
    order.unshift(launchStage);
  }
  return order.map(stage => ({ name: stage.name, mmts: stage.mmts }));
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
