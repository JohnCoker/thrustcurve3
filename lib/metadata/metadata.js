/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const _ = require('underscore'),
      path = require('path'),
      fs = require('fs'),
      schema = require('../../database/schema'),
      mounts = require('../mounts'),
      units = require('../../lib/units'),
      helpers = require('../../lib/helpers'),
      { sameId } = require('../ids');

const MotorDiameterTolerance = 0.0015;

let manufacturerCache, certOrgCache, propInfoCache,
    allMotorCache, availableMotorCache;

/*
 * Number of times the caches have been flushed. Anything read from the database
 * before the latest flush may be out of date, and must not be cached.
 */
let flushCount = 0;

function deepFreeze(o) {
  if (Array.isArray(o)) {
    for (let i = 0; i < o.length; i++)
      deepFreeze(o[i]);
  }

  const keys = Object.keys(o);
  for (let i = 0; i < o.length; i++) {
    const k = keys[i];
    if (typeof o[k] == 'object')
      deepFreeze(o[k]);
  }

  Object.freeze(o);
}

const CdFinishes = [
  { label: 'perfect', value: 0.3 },
  { label: 'good', value: 0.45 },
  { label: 'average', value: 0.6 },
  { label: 'high', value: 1.0, last: true },
];
deepFreeze(CdFinishes);

/*
 * Summarizes the motors added to it. Manufacturers and cert orgs are looked up
 * in the lists given, not the shared caches, since those may be flushed while
 * the motors are being loaded.
 */
function MetadataCache(allManufacturers, allCertOrgs) {
  this.allManufacturers = allManufacturers;
  this.allCertOrgs = allCertOrgs;
  this.manufacturers = [];
  this.certOrgs = [];
  this.types = [];
  this.diameters = [];
  this.impulseClasses = [];
  this.burnTimes = [];
  this.propellants = [];
  this.cases = [];
  // every word that free text can find a motor by, in lower case; only in the caches of all and available motors
  this.words = new Set();
  // the abbreviation and common name of every motor, as in "Estes C6", and with the exact thrust of designations such as
  // "C3.4T"; only in the same caches as words
  this.names = new Set();
  // the abbreviations of the manufacturer and related manufacturer of motors that have both, as in "Quest by AeroTech";
  // only in the same caches as words
  this.relatedMfrs = new Set();
  this.count = 0;
}
MetadataCache.prototype.add = function(motor) {
  // add the manufacturer
  const mfr = this.allManufacturers.byId(motor._manufacturer);
  if (mfr && this.manufacturers.indexOf(mfr) < 0)
    this.manufacturers.push(mfr);

  // add the certOrg
  let v = this.allCertOrgs.byId(motor._certOrg);
  if (v && this.certOrgs.indexOf(v) < 0)
    this.certOrgs.push(v);

  // add the type
  v = motor.type;
  if (v && this.types.indexOf(v) < 0)
    this.types.push(v);

  // add the diameter
  v = motor.diameter;
  if (v > 0 && this.diameters.indexOf(v) < 0)
    this.diameters.push(v);

  // add the impulse class
  v = motor.impulseClass;
  if (v && this.impulseClasses.indexOf(v) < 0)
    this.impulseClasses.push(v);

  // add the burn time
  v = burnTimeGroup(motor.burnTime);
  if (v && this.burnTimes.indexOf(v.nominal) < 0)
    this.burnTimes.push(v.nominal);

  // add the propellant
  v = motor.propellantInfo;
  if (v) {
    let info = this.propellants.find(i => i.name == v);
    if (info == null) {
      info = {
        name: v,
        manufacturers: [],
      };
      this.propellants.push(info);
    }
    if (mfr && info.manufacturers.indexOf(mfr.abbrev) < 0)
      info.manufacturers.push(mfr.abbrev);
  }

  // add the case
  if (motor.type != 'SU' && (v = motor.caseInfo)) {
    let info = this.cases.find(i => i.name == v);
    if (info == null) {
      info = {
        name: v,
        manufacturers: [],
        diameter: motor.diameter,
      };
      this.cases.push(info);
    }
    if (mfr && info.manufacturers.indexOf(mfr.abbrev) < 0)
      info.manufacturers.push(mfr.abbrev);
  }

  this.count++;
};
MetadataCache.prototype.organize = function() {
  // sort manufacturers by name
  this.manufacturers.sort(function(a, b) {
    return a.name.localeCompare(b.name);
  });
  this.manufacturers.byId = this.allManufacturers.byId;
  this.manufacturers.byName = this.allManufacturers.byName;

  // sort cert orgs by name
  this.certOrgs.sort(function(a, b) {
    return a.name.localeCompare(b.name);
  });
  this.certOrgs.byId = this.allCertOrgs.byId;
  this.certOrgs.byName = this.allCertOrgs.byName;

  // sort types by schema order
  this.types.sort(function(a,b) {
    return schema.MotorTypeEnum.indexOf(a) - schema.MotorTypeEnum.indexOf(b);
  });

  // sort diameters and remove off-by-one values
  this.diameters.sort(function(a, b) {
    return a - b;
  });
  let i = 1;
  while (i < this.diameters.length) {
    if (this.diameters[i] < this.diameters[i - 1] + 0.0015)
      this.diameters.splice(i, 1);
    else
      i++;
  }

  // sort impulse classes
  this.impulseClasses.sort();

  // sort burn times
  this.burnTimes.sort();

  // display summary of impulse classes
  if (this.impulseClasses.length > 2)
    this.classRange = this.impulseClasses[0] + '−' + this.impulseClasses[this.impulseClasses.length - 1];
  else if (this.impulseClasses.length > 1)
    this.classRange = this.impulseClasses[0] + '&' + this.impulseClasses[1];
  else if (this.impulseClasses.length > 0)
    this.classRange = this.impulseClasses[0];
  else
    this.classRange = '—';

  // sort propellants
  this.propellants.sort((a, b) => a.name.localeCompare(b.name));

  // sort cases
  this.cases.sort((a, b) => helpers.nameCompare(a.name, b.name));

  deepFreeze(this);
};
MetadataCache.prototype.diametersMM = function() {
  return this.diameters.map(d => {
    d *= 1000;
    let s;
    if (d > 12) {
      s = d.toFixed();
    } else {
      s = d.toFixed(1);
      if (/\.0$/.test(s))
        s = s.replace(/\.0$/, '');
    }
    return s;
  });
};

const FakeEntry = { name: "Unknown", abbrev: "?" };
Object.freeze(FakeEntry);

/*
 * Call find with a callback for its results, again if the caches are flushed
 * before they arrive, then cb with results that are safe to cache.
 */
function findCurrent(req, find, cb) {
  const asOf = flushCount;
  find(req.success(function(results) {
    if (flushCount !== asOf)
      findCurrent(req, find, cb);
    else
      cb(results);
  }));
}

/*
 * The manufacturer or certification organization whose name, abbreviation or alias is v, ignoring case unless one
 * matches exactly; if none, FakeEntry when fake is set. An object, such as from a malformed API request, names none.
 * Called as a method of an array of either, as the byName of the caches.
 */
function findByName(v, fake) {
  if (v != null && typeof v !== 'object') {
    v = v.toString();
    const lower = v.toLowerCase();
    const found = this.find(m => namesOf(m).includes(v)) ||
                  this.find(m => namesOf(m).some(n => n.toLowerCase() === lower));
    if (found)
      return found;
  }
  if (fake)
    return FakeEntry;
}

function namesOf({ name, abbrev, aliases }) {
  return [name, abbrev, ...(aliases || [])];
}

/*
 * Add the byId and byName methods to a list of manufacturers or certification organizations, and return it. Like
 * findByName, byId gives FakeEntry for none when fake is set.
 */
function withLookups(list) {
  return Object.assign(list, {
    byId(v, fake) {
      return this.find(m => v != null && sameId(m._id, v)) || (fake ? FakeEntry : undefined);
    },
    byName: findByName,
  });
}

function getManufacturers(req, cb) {
  if (manufacturerCache != null) {
    cb(manufacturerCache);
  } else {
    findCurrent(req, done => req.db.Manufacturer.find({}, undefined, { sort: { name: 1 } }, done), function(results) {
      manufacturerCache = withLookups(results);

      deepFreeze(manufacturerCache);
      cb(manufacturerCache);
    });
  }
}

function getCertOrgs(req, cb) {
  if (certOrgCache != null) {
    cb(certOrgCache);
  } else {
    findCurrent(req, done => req.db.CertOrg.find({}, undefined, { sort: { name: 1 } }, done), function(results) {
      certOrgCache = withLookups(results);

      deepFreeze(certOrgCache);
      cb(certOrgCache);
    });
  }
}

function getPropellantInfo(req, cb) {
  if (propInfoCache != null) {
    cb(propInfoCache);
  } else {
    findCurrent(req, done => req.db.PropellantInfo.find({}, undefined, { sort: { name: 1 } }, done), function(results) {
      propInfoCache = results;
      deepFreeze(propInfoCache);
      cb(propInfoCache);
    });
  }
}

/*
 * The MetadataCache of motors, given all manufacturers and cert orgs (as from withLookups).
 */
function summarize(motors, manufacturers, certOrgs) {
  const cache = new MetadataCache(manufacturers, certOrgs);
  motors.forEach(motor => cache.add(motor));
  cache.words = motorWords(motors);
  cache.relatedMfrs = new Set(motors.filter(m => m._relatedMfr != null)
    .map(m => [m._manufacturer, m._relatedMfr].map(id => manufacturers.byId(id)?.abbrev).join(' by ')));
  cache.names = new Set(motors.flatMap(m => {
    const abbrev = manufacturers.byId(m._manufacturer)?.abbrev;
    const inDesignations = [m.designation, m.altDesignation].map(classThrust);
    return [m.commonName, m.altName, ...inDesignations].filter(name => name).map(name => `${abbrev} ${name}`);
  }));
  cache.organize();
  return cache;
}

// the motor fields that free text is looked for in
const TextFields = ['designation', 'altDesignation', 'commonName', 'altName', 'caseInfo', 'propellantInfo'];

// the only motor fields that summarize and isAvailable read
const SummaryFields = ['_manufacturer', '_relatedMfr', '_certOrg', 'type', 'diameter', 'impulseClass', 'burnTime', 'availability',
  ...TextFields].join(' ');

/*
 * Read all motors and replace the motor caches, then call done, with the error if it failed.
 */
function readMotorCaches(db, done) {
  // used in place of a request, since this is not done for any particular one
  const loader = {
    db,
    success: cb => (err, result) => err ? done(err) : cb(result),
  };

  // start over if the caches were flushed, since what has been read may be out of date
  const asOf = flushCount;
  function restarted() {
    if (flushCount === asOf)
      return false;
    readMotorCaches(db, done);
    return true;
  }

  getManufacturers(loader, function(manufacturers) {
    getCertOrgs(loader, function(certOrgs) {
      if (restarted())
        return;
      db.Motor.find({}, SummaryFields, loader.success(function(motors) {
        if (restarted())
          return;

        try {
          allMotorCache = summarize(motors, manufacturers, certOrgs);
          availableMotorCache = summarize(motors.filter(motor => motor.isAvailable), manufacturers, certOrgs);
        } catch (e) {
          done(e);
          return;
        }
        done();
      }));
    });
  });
}

/*
 * Callbacks of the requests waiting for the motor caches, if they are being read.
 */
let motorCacheWaiters;

/*
 * Load the motor caches. Reading all motors takes a lot of memory for a moment, so requests that
 * need them at the same time share it. Each continues, or fails, through its own req.success,
 * which restores that request's user and preferences.
 */
function loadMotorCaches(req, cb) {
  const waiter = req.success(cb);
  if (motorCacheWaiters != null) {
    motorCacheWaiters.push(waiter);
    return;
  }

  motorCacheWaiters = [waiter];
  readMotorCaches(req.db, function(err) {
    const waiters = motorCacheWaiters;
    motorCacheWaiters = undefined;
    waiters.forEach(waiter => waiter(err));
  });
}

function getAllMotors(req, cb) {
  if (allMotorCache != null) {
    cb(allMotorCache);
  } else {
    loadMotorCaches(req, function() {
      cb(allMotorCache);
    });
  }
}

function getAvailableMotors(req, cb) {
  if (availableMotorCache != null) {
    cb(availableMotorCache);
  } else {
    loadMotorCaches(req, function() {
      cb(availableMotorCache);
    });
  }
}

function getMotors(req, cb) {
  if (allMotorCache != null && availableMotorCache != null) {
    cb(allMotorCache, availableMotorCache);
  } else {
    loadMotorCaches(req, function() {
      cb(allMotorCache, availableMotorCache);
    });
  }
}

function get(req, cb) {
  getMotors(req, function() {
    cb({
      manufacturers: manufacturerCache,
      certOrgs: certOrgCache,
      allMotors: allMotorCache,
      availableMotors: availableMotorCache
    });
  });
}

function flush() {
  flushCount++;
  manufacturerCache = undefined;
  certOrgCache = undefined;
  propInfoCache = undefined;
  allMotorCache = undefined;
  availableMotorCache = undefined;
}

/** Query clauses for the size of motors that fit a launch mount or adapter; none if its size is not known. */
function motorSizeClauses(mount) {
  const { mmtDiameter, mmtLength } = mounts.mountMKS(mount);
  if (mmtDiameter == null || !isFinite(mmtDiameter) || mmtLength == null || !isFinite(mmtLength))
    return [];
  return [{
    diameter: {
      $gt: mmtDiameter - MotorDiameterTolerance,
      $lt: mmtDiameter + MotorDiameterTolerance
    },
    length: { $lt: mmtLength + MotorDiameterTolerance },
  }];
}

/** Query for the available motors that fit a rocket's launch mount or its adapters, if the size of the mount is known. */
function rocketMotorsQuery(rocket) {
  const mount = mounts.launchMount(rocket);
  const own = motorSizeClauses(mount);
  if (own.length < 1)
    return undefined;
  return {
    availability: { $in: schema.MotorAvailableEnum },
    $or: [...own, ...(mount.adapters ?? []).flatMap(motorSizeClauses)],
  };
}

function getRocketMotors(req, rocket, cb) {
  get(req, function(caches) {
    const fit = new MetadataCache(caches.manufacturers, caches.certOrgs);

    if (rocket == null) {
      cb(fit);
      return;
    }

    const query = rocketMotorsQuery(rocket);
    if (query) {
      req.db.Motor.find(query)
        .sort({ totalImpulse: 1 })
        .exec(req.success(function(motors) {
          for (let i = 0; i < motors.length; i++)
            fit.add(motors[i]);
          fit.organize();
          cb(fit);
        }));
    } else {
      fit.organize();
      cb(fit);
    }
  });
}

function countRocketMotors(req, rocket, filter, cb) {
  const query = rocketMotorsQuery(rocket);
  if (query)
    req.db.Motor.countDocuments({ ...query, ...filter }, req.success(cb));
  else
    cb(0);
}

/*
 * Inverse of getRocketMotors, using only the launch mount (stages[0].mmts[0]).
 * Other stage tubes are not considered. A motor fits when its diameter is within
 * MotorDiameterTolerance of that mount and its length is less than the mount
 * length plus that same tolerance. Adapters on the rocket are checked the same
 * way. This reads the current user's rockets once; it is not cached.
 */
function sizeClause(prefix, diameterUnit, dLow, dHigh, lengthUnit, lMin) {
  return {
    [prefix + 'mmtDiameterUnit']: diameterUnit,
    [prefix + 'mmtDiameter']: { $gt: dLow, $lt: dHigh },
    [prefix + 'mmtLengthUnit']: lengthUnit,
    [prefix + 'mmtLength']: { $gt: lMin },
  };
}

function launchTubeClauses(motor) {
  const tol = MotorDiameterTolerance;
  const clauses = [Object.assign(launchMountDiameterQuery(motor.diameter), {
    [mounts.LaunchMountPath + 'mmtLengthMKS']: { $gt: motor.length - tol },
  })];

  // The same comparison getRocketMotors makes after converting to meters.
  // Stored meter values cover rockets saved through the model. The unit pairs
  // cover a launch tube or adapter that only has the entered measurement.
  units.length.labels.forEach(diameterUnit => {
    const dLow = units.convertUnitFromMKS(motor.diameter - tol, 'length', diameterUnit);
    const dHigh = units.convertUnitFromMKS(motor.diameter + tol, 'length', diameterUnit);
    if (!isFinite(dLow) || !isFinite(dHigh))
      return;
    units.length.labels.forEach(lengthUnit => {
      const lMin = units.convertUnitFromMKS(motor.length - tol, 'length', lengthUnit);
      if (!isFinite(lMin))
        return;
      clauses.push(sizeClause(mounts.LaunchMountPath, diameterUnit, dLow, dHigh, lengthUnit, lMin));
      clauses.push({
        [mounts.LaunchMountPath + 'adapters']: { $elemMatch: sizeClause('', diameterUnit, dLow, dHigh, lengthUnit, lMin) },
      });
    });
  });
  return clauses;
}

// Query clause for rockets whose launch mount diameter (in meters) is within
// MotorDiameterTolerance of the given one.
function launchMountDiameterQuery(mks) {
  return {
    [mounts.LaunchMountPath + 'mmtDiameterMKS']: {
      $gt: mks - MotorDiameterTolerance,
      $lt: mks + MotorDiameterTolerance,
    },
  };
}

function getMotorMyRockets(req, motor, cb) {
  if (req == null || req.user == null || req.user._id == null ||
      motor == null || !(motor.diameter > 0) || !(motor.length > 0)) {
    cb([]);
    return;
  }

  req.db.Rocket.find({
    _contributor: req.user._id,
    $or: launchTubeClauses(motor),
  }, schema.RocketListFields).sort({ name: 1 }).exec(req.success(function(rockets) {
    cb(rockets || []);
  }));
}

/*
 * searchQuery records hasDataFiles and dataUpdatedSince as query.simfiles.
 * Simfiles are a separate collection, so that clause is not a Motor field.
 * Resolve it to a Motor _id constraint before find().
 */
function motorIdClause(existing, ids, exclude) {
  const single = existing != null && existing.$in == null && existing.$nin == null;
  if (single) {
    const has = ids.some(id => sameId(id, existing));
    if (exclude)
      return has ? { $in: [] } : existing;
    return has ? existing : { $in: [] };
  }
  if (ids.length < 1)
    return exclude ? existing : { $in: [] };
  return exclude ? { $nin: ids } : { $in: ids };
}

function resolveMotorQuery(req, query, cb) {
  if (query == null || query.simfiles == null) {
    cb(null, query);
    return;
  }

  const sfq = Object.assign({}, query.simfiles);
  const exclude = sfq.$exists === false;
  if (Object.hasOwn(sfq, '$exists'))
    delete sfq.$exists;

  req.db.SimFile.find(sfq, { _motor: true }).exec(function(err, simfiles) {
    if (err) {
      cb(err);
      return;
    }

    const byId = new Map();
    if (simfiles != null) {
      simfiles.forEach(sf => {
        if (sf._motor != null)
          byId.set(sf._motor.toString(), sf._motor);
      });
    }

    const mq = Object.assign({}, query);
    delete mq.simfiles;
    const nextId = motorIdClause(mq._id, [...byId.values()], exclude);
    if (nextId === undefined)
      delete mq._id;
    else
      mq._id = nextId;
    cb(null, mq);
  });
}

function getMatchingMotors(req, query, cb) {
  get(req, function(caches) {
    const match = new MetadataCache(caches.manufacturers, caches.certOrgs);

    if (query == null) {
      cb(match);
      return;
    }

    resolveMotorQuery(req, query, req.success(function(motorQuery) {
      if (motorQuery._id != null && motorQuery._id.$in != null && motorQuery._id.$in.length === 0) {
        match.organize();
        cb(match);
        return;
      }
      req.db.Motor.find(motorQuery)
        .sort({ totalImpulse: 1 })
        .exec(req.success(function(motors) {
          for (let i = 0; i < motors.length; i++)
            match.add(motors[i]);
          match.organize();
          cb(match, motors);
        }));
    }));
  });
}

const burnTimeGroups = [
  { nominal: 0.25, label: "¼" + helpers.SEP_UNIT_S, min: 0.0,  max: 0.35 },
  { nominal: 0.5,  label: "½" + helpers.SEP_UNIT_S, min: 0.35, max: 0.66 },
  { nominal: 0.75, label: "¾" + helpers.SEP_UNIT_S, min: 0.65, max: 0.85 },
];
(function() {
  let last = burnTimeGroups[burnTimeGroups.length - 1].max;
  for (let i = 1; i < 7; i++) {
    const max = i + 0.5;
    burnTimeGroups.push({ nominal: i, label: i.toFixed() + helpers.SEP_UNIT_S, min: last, max: max });
    last = max;
  }
  burnTimeGroups.push({ nominal: 7, label: '7' + helpers.SEP_UNIT_S + '+', min: last, max: Infinity });
})();
deepFreeze(burnTimeGroups);

function burnTimeGroup(v) {
  if (typeof v != 'number' || !isFinite(v) || v <= 0)
    return;

  for (let i = 0; i < burnTimeGroups.length - 1; i++) {
    if (v <= burnTimeGroups[i + 1].min)
      return burnTimeGroups[i];
  }

  return burnTimeGroups[burnTimeGroups.length - 1];
}

/*
 * A search value as upper-case text; undefined if it is empty or not text or a number, since a value from the API can
 * be anything JSON allows.
 */
function upperText(v) {
  const isText = typeof v === 'string' && v !== '' || typeof v === 'number';
  return isText ? String(v).toUpperCase() : undefined;
}

function toDesignation(s) {
  s = upperText(s);
  if (s == null)
    return;
  s = s.replace(/[^A-Z0-9_./-]+/g, '_');
  return s;
}

/*
 * The common name in a search value, without any catalog number before it or propellant and delay after it. Classes
 * below A are fractions, as in "1/2A6".
 */
function toCommonName(s) {
  s = upperText(s);
  if (s == null)
    return;
  s = s.replace(/^(?:[0-9]*[ -]*)?((?:1\/[248]A|[A-O])[0-9.]+).*$/, '$1');
  if (isCommonName(s))
    return s;
}

function isCommonName(s) {
  if (s == null || s === '')
    return false;
  return /^(?:1\/[248]A|[A-O])[0-9.]+$/.test(s);
}

/*
 * The motor type (a MotorTypeEnum value) that each word names in free text. One with a dash may also be typed as two.
 */
const TypeWords = Object.freeze({
  su: 'SU',
  'single-use': 'SU',
  reload: 'reload',
  reloads: 'reload',
  reloadable: 'reload',
  hybrid: 'hybrid',
  hybrids: 'hybrid',
});

// a common name, perhaps followed by a delay, as in "C6-5", or by the rest of a designation, as in "H160-LB"
const CommonNameWordRegex = /^((?:1\/[248]A|[A-O])[0-9]+(?:\.[0-9]+)?)(?:-([0-9A-Z]+))?$/;

// a delay in seconds, perhaps adjustable, or "P" for plugged; many motors have the same one, so it does not tell which
// motor is meant, even where a designation has it
const DelayRegex = /^(?:[0-9]+A?|P)$/;

// a diameter in millimeters, as in "29mm" (the "mm" may also be the next word)
const MillimetersRegex = /^([0-9]+(?:\.[0-9]+)?)(mm)?$/i;

// one of Cesaroni's product lines named for its diameter in millimeters, as in "Pro54"; Pro150 is not, being 161mm
const ProLineRegex = /^pro[ -]?(24|29|38|54|75|98)(?: ?mm)?$/i;

// an impulse class and thrust in upper-case text, which a common name or designation has ("Pro38" does not)
const ClassThrustRegex = /(?:^|[^A-Z])((?:1\/[248])?[A-O][0-9]+(?:\.[0-9]+)?)/;

/*
 * The impulse class and thrust in a word, as "G80" is of "HP-G80T-7"; undefined if there is none.
 */
function classThrust(word) {
  return ClassThrustRegex.exec((word || '').toUpperCase())?.[1];
}

// the most words in a manufacturer's name, such as "Piotr Tendera Rocket Motors"
const MaxManufacturerWords = 4;

// the words that may join the names of several manufacturers
const JoiningWordRegex = /^(?:by|and|or)$/i;

// the most words of free text used in a search, so that a long text does not become a costly query
const MaxSearchWords = 20;

/*
 * The words of free text, at most MaxSearchWords. Double quotes and backslashes separate words like spaces do, since
 * they are part of no name.
 */
function searchWords(text) {
  return (text || '').split(/[\s"\\]+/).filter(w => w !== '').slice(0, MaxSearchWords);
}

// an impulse class and thrust apart, perhaps with a propellant and delay, but not a class and a size in millimeters
const SplitNameRegex =
  /(^| )(1\/[248]A|[A-O])[ -]([0-9]+(?:\.[0-9]+)?(?! ?mm\b)[A-Z]*(?:-(?:[0-9]{1,2}[A-Z]?|P))?)(?= |$)/gi;

// a word with an impulse class and thrust, then "P" for plugged as a word of its own
const SplitPluggedRegex = /((?:^|[^A-Z])[A-O][0-9][^ ]*) (P)(?= |$)/gi;

/*
 * Whether text starts with two numbers that are the size of one of the cases, as "24-40" and "24 40" are of
 * "RMS-24/40".
 */
function startsWithCaseSize(text, cases) {
  const size = /^([0-9]+)[ -]([0-9]+)(?= |$)/.exec(text);
  if (size == null)
    return false;
  const regex = wholeWordsRegex(size.slice(1));
  return cases.some(({ name }) => regex.test(name));
}

/*
 * The words of free text as by searchWords, but with the parts of a motor's name that were typed apart as one word:
 *  - an impulse class and thrust, as "f-15", "f 50" and "g 80t-7" are "f15", "f50" and "g80t-7", unless the numbers are
 *    the size of one of the cases, as in "e 24-40"; names that have the dash, such as "J-326-LR", are kept
 *  - "P" for plugged after a motor, as "M1939W P" is "M1939W-P"
 */
function searchNames(text, cases) {
  const joined = searchWords(text).join(' ')
    .replace(SplitNameRegex, (split, before, letter, name, offset, all) =>
      startsWithCaseSize(all.slice(offset + split.length - name.length), cases) ? split : before + letter + name)
    .replace(SplitPluggedRegex, '$1-$2');
  return searchWords(joined);
}

// the smallest diameter in millimeters that is taken for one without "mm"; smaller numbers are thrusts, as in "a 10"
const MinBareDiameter = 13;

/*
 * The { impulseClass, diameter } that a common name may mean if free text has its class and thrust as two words and the
 * thrust is one of the diameters, as in "k 54"; undefined if not.
 */
function splitSize(text, commonName, diameters) {
  const [, impulseClass, mm] = /^([A-O])([0-9]+)$/.exec(commonName) || [];
  const isSplit = searchWords(text)
    .some((word, i, words) => word.toUpperCase() === impulseClass && words[i + 1] === mm);
  const diameter = isSplit && mm >= MinBareDiameter && diameters.find(d => Math.round(d * 1000) === Number(mm));
  if (diameter)
    return { impulseClass, diameter };
}

/*
 * The MongoDB condition for a diameter in meters, or a range of them, within MotorDiameterTolerance.
 */
function diameterCondition(min, max = min) {
  return { $gt: min - MotorDiameterTolerance, $lt: max + MotorDiameterTolerance };
}

/*
 * The MongoDB condition for motors with a common name, or with the class and diameter of size, if given (as from
 * parseSearchText).
 */
function commonNameCondition(commonName, size) {
  const names = [{ commonName }, { altName: commonName }];
  return {
    $or: size ? [...names, { impulseClass: size.impulseClass, diameter: diameterCondition(size.diameter) }] : names,
  };
}

/*
 * Whether one edit turns a into b: a character added, removed or replaced, or two neighbors swapped.
 */
function isOneEdit(a, b) {
  const shorter = Math.min(a.length, b.length);
  let start = 0, end = 0;
  while (start < shorter && a[start] === b[start])
    start++;
  while (end < shorter - start && a.at(-1 - end) === b.at(-1 - end))
    end++;
  const from = a.slice(start, a.length - end), to = b.slice(start, b.length - end);
  return Math.max(from.length, to.length) === 1 ||
         from.length === 2 && to.length === 2 && from[0] === to[1] && from[1] === to[0];
}

// the shortest manufacturer name to look for misspelled; one edit makes a shorter one into some other name
const MinMisspelledLength = 5;

/*
 * The only manufacturer with a name that is one edit from some text, in any case; undefined if none or several.
 */
function misspelledManufacturer(text, manufacturers) {
  const typed = text.toLowerCase();
  const near = manufacturers.filter(m => namesOf(m)
    .some(n => n.length >= MinMisspelledLength && isOneEdit(typed, n.toLowerCase())));
  return near.length === 1 ? near[0] : undefined;
}

/*
 * Find a misspelled manufacturer in words that name nothing else, as { typed, manufacturer, rest }: the words as
 * typed, the manufacturer meant and the other words; undefined if there is none. Words with digits are never taken as
 * misspelled, since a near miss of a motor or case is a different one, nor are words that motors have.
 */
function findMisspelledManufacturer(words, cache) {
  const isCandidate = w => !/[0-9]/.test(w) && !cache.words.has(w.toLowerCase());
  const lengths = _.range(Math.min(MaxManufacturerWords, words.length), 0, -1);
  return lengths
    .flatMap(n => words.slice(0, words.length - n + 1).map((_word, i) => ({ i, n, phrase: words.slice(i, i + n) })))
    .filter(({ phrase }) => phrase.every(isCandidate))
    .map(({ i, n, phrase }) => ({
      typed: phrase.join(' '),
      manufacturer: misspelledManufacturer(phrase.join(' '), cache.manufacturers),
      rest: words.toSpliced(i, n),
    }))
    .find(({ manufacturer }) => manufacturer != null);
}

/*
 * Pick motor search criteria out of free text, as typed in the quick search box, using the manufacturers and
 * diameters of the cache (a MetadataCache). Each word or phrase that names a manufacturer, impulse class, common
 * name (any delay suffix is dropped, as in "C6-5"), motor type or a diameter in millimeters ("29mm" or "29 mm")
 * becomes that criterion, where a class and thrust typed apart, as in "C 6" or "C-6", are one common name; the
 * criteria are meant to be combined with AND. "Pro" and a size, as in "Pro54" or "pro 54", is both Cesaroni and that
 * diameter. Every manufacturer named is taken; of the other kinds only the first word is, and later ones are left over,
 * unless they mean the same. Two manufacturers with "by" between them, as in "Quest by AeroTech", are the manufacturer
 * and related manufacturer, if there are motors with both.
 *
 * A single letter is the first of these that applies:
 *  - "P" after a motor is plugged
 *  - the alias of a manufacturer, if they make the motor that another word names, as in "e D12"
 *  - the propellant of the common name before it, as in "G75 J", unless it is the class again
 *  - an impulse class
 *
 * If no manufacturer is named, words left over that are one edit from a manufacturer's name are taken as that.
 *
 * Returns { criteria, text, designation, correction, size }: the criteria keyed by search parameter name (manufacturer,
 * relatedMfr, impulseClass, commonName, type, diameter in meters), all as strings, but manufacturer as an array of them
 * if several are named, whose motors are all to be found; and the words left over, joined by spaces
 * (empty if every word was recognized). If the common name was typed with more than a delay, as in "H160-LB" or "G75 J",
 * there is also a designation, all of that as one word, which may name one motor. Only if a manufacturer's name was
 * misspelled, correction is { typed, name }: the words typed and the name they were taken as. If the common name was
 * typed apart and may be a class and diameter instead, as "k 54" may be 54mm K motors, size is
 * { impulseClass, diameter }, to be found as well (see commonNameCondition).
 */
function parseSearchText(text, cache) {
  const words = searchNames(text, cache.cases);
  const criteria = {}, otherManufacturers = new Set();
  let rest = [], designation;
  // the common names of the motors named
  const named = words.map(classThrust).filter(name => name != null);

  // whether a letter is the alias of a manufacturer; only if motors are named and they make them all, since it may also
  // be an impulse class or propellant
  const isAlias = letter => {
    const abbrev = cache.manufacturers.byName(letter)?.abbrev;
    return named.length > 0 && named.every(name => cache.names.has(`${abbrev} ${name}`));
  };

  // whether a word is the propellant letter of the common name before it, as in "G75 J", not its class again
  const isPropellant = (word, commonName) =>
    /^[A-Z]$/i.test(word) && !commonName.includes(word.toUpperCase()) && !isAlias(word);

  // whether a criterion has a value and does not contradict one of its kind that was already found
  const canTake = (key, value) => value != null && (criteria[key] ?? String(value)) === String(value);

  // set a criterion if possible
  const take = (key, value) => {
    if (!canTake(key, value))
      return false;
    criteria[key] = String(value);
    return true;
  };

  // the cache diameter within tolerance of a number of millimeters
  const diameter = mm => cache.diameters.find(d => Math.abs(d - parseFloat(mm) / 1000) < MotorDiameterTolerance);

  // the number of words starting at i that name a manufacturer, longest first (0 if none)
  const manufacturerWords = i => {
    for (let n = Math.min(MaxManufacturerWords, words.length - i); n > 0; n--) {
      const name = words.slice(i, i + n).join(' ');
      const abbrev = cache.manufacturers.byName(name)?.abbrev;
      if ((name.length > 1 || isAlias(name)) && take('manufacturer', abbrev))
        return n;
      // a single letter or a product line that contradicts the first manufacturer may mean something else
      if (abbrev != null && name.length > 1 && !ProLineRegex.test(name)) {
        otherManufacturers.add(abbrev);
        return n;
      }
    }
    return 0;
  };

  // the number of words starting at i that name a Cesaroni product line (0 if none, or if it contradicts another word)
  const proLineWords = i => {
    const n = [3, 2, 1].find(n => ProLineRegex.test(words.slice(i, i + n).join(' ')));
    if (n == null)
      return 0;
    const [, mm] = ProLineRegex.exec(words.slice(i, i + n).join(' '));
    const line = { manufacturer: cache.manufacturers.byName('Cesaroni')?.abbrev, diameter: diameter(mm) };
    if (!Object.entries(line).every(([key, value]) => canTake(key, value)))
      return 0;
    Object.entries(line).forEach(([key, value]) => take(key, value));
    return n;
  };

  // the number of words starting at i that are one criterion other than a manufacturer (0 if none)
  const otherWords = i => {
    const word = words[i], upper = word.toUpperCase();
    if (take('impulseClass', toImpulseClass(word)))
      return 1;
    const cn = CommonNameWordRegex.exec(upper);
    if (cn && take('commonName', cn[1])) {
      if (cn[2] && !DelayRegex.test(cn[2])) {
        designation = upper;
      } else if (!cn[2] && isPropellant(words[i + 1], cn[1])) {
        designation = upper + words[i + 1].toUpperCase();
        return 2;
      }
      return 1;
    }
    if (take('type', TypeWords[word.toLowerCase()]))
      return 1;
    if (take('type', TypeWords[words.slice(i, i + 2).join('-').toLowerCase()]))
      return 2;
    const mm = MillimetersRegex.exec(word);
    if (mm && mm[2] && take('diameter', diameter(mm[1])))
      return 1;
    if (mm && !mm[2] && /^mm$/i.test(words[i + 1] || '') && take('diameter', diameter(mm[1])))
      return 2;
    return 0;
  };

  let i = 0;
  while (i < words.length) {
    const n = proLineWords(i) || manufacturerWords(i) || otherWords(i);
    if (n > 0) {
      i += n;
    } else {
      rest.push(words[i]);
      i++;
    }
  }

  if (otherManufacturers.size > 0) {
    const mfrs = [criteria.manufacturer, ...otherManufacturers];
    if (cache.relatedMfrs.has(mfrs.join(' by ')) && rest.some(word => /^by$/i.test(word)))
      [criteria.manufacturer, criteria.relatedMfr] = mfrs;
    else
      criteria.manufacturer = mfrs;
    rest = rest.filter(word => !JoiningWordRegex.test(word));
  }

  const size = splitSize(text, criteria.commonName, cache.diameters);
  const found = { criteria, ...(designation && { designation }), ...(size && { size }) };
  const misspelled = criteria.manufacturer == null ? findMisspelledManufacturer(rest, cache) : undefined;
  if (misspelled == null)
    return { ...found, text: rest.join(' ') };
  const { typed, manufacturer } = misspelled;
  take('manufacturer', manufacturer.abbrev);
  const correction = { typed, name: manufacturer.abbrev };
  return { ...found, text: misspelled.rest.join(' '), correction };
}

/*
 * The runs of letters and digits in text, which are what searches compare.
 */
function wordParts(text) {
  return text.split(/[^A-Z0-9]+/i).filter(part => part !== '');
}

/*
 * The words, in lower case, of the TextFields of motors, as a Set.
 */
function motorWords(motors) {
  return new Set(motors.flatMap(m => TextFields.flatMap(field => wordParts(m[field] || '')))
    .map(word => word.toLowerCase()));
}

/*
 * Leave out the words of a search (as from parseSearchText) that can find no motor, as "motor" in "K550 motor" or a
 * second motor type, so that the others still do. Known words are those of the cache (a MetadataCache) and the flame
 * colors of propInfo (as from getPropellantInfo). A word with digits is kept, since it most likely names a motor or case
 * that we don't have.
 *
 * Returns the search with its text reduced and the words left out as ignored, joined by spaces; or the same search if
 * there are none or nothing else would be left to search for.
 */
function ignoreUnknownWords(search, cache, propInfo) {
  const colors = new Set(propInfo.flatMap(({ flameColor }) => wordParts((flameColor || '').toLowerCase())));
  const isKnown = word => /[0-9]/.test(word) ||
    wordParts(word.toLowerCase()).every(part => cache.words.has(part) || colors.has(part));
  const [known, unknown] = _.partition(searchWords(search.text), isKnown);
  if (unknown.length === 0 || known.length === 0 && _.isEmpty(search.criteria))
    return search;
  return { ...search, text: known.join(' '), ignored: unknown.join(' ') };
}

/*
 * Matches text that has these parts, in order, as whole words, in any case and with any punctuation between them.
 */
function wholeWordsRegex(parts) {
  return new RegExp(`(^|[^A-Z0-9])${parts.join('[^A-Z0-9]+')}($|[^A-Z0-9])`, 'i');
}

/*
 * The names of the propellants with a flame of the color that words[i] names, which may be one of a mix, as "blue" is
 * of "blue-white". None if the word and one beside it are in a propellant's name, as in "blue thunder", since then it
 * means that propellant. Words are lists of parts, and propInfo is as from getPropellantInfo.
 */
function flamePropellants(words, i, propInfo) {
  const isInName = [words.slice(i - 1, i + 1), words.slice(i, i + 2)]
    .filter(pair => pair.length === 2)
    .map(pair => wholeWordsRegex(pair.flat()))
    .some(regex => propInfo.some(({ name }) => regex.test(name)));
  if (isInName)
    return [];
  const regex = wholeWordsRegex(words[i]);
  return _.uniq(propInfo.filter(({ flameColor }) => flameColor && regex.test(flameColor)).map(({ name }) => name));
}

/*
 * How to find each word of free text in a motor, as { word, regex, propellants }: matched by any of the TextFields or
 * by propellantInfo being one of the propellants. Words without letters or digits are left out.
 *
 * Any punctuation in a word matches any other, so that "76-6000" finds the case "76/6000", but "x" does not match
 * "29x112". A color also finds motors with that color of flame, going by propInfo (as from getPropellantInfo).
 */
function wordMatchers(text, propInfo) {
  const words = searchWords(text).filter(word => wordParts(word).length > 0);
  const parts = words.map(wordParts);
  return words.map((word, i) =>
    ({ word, regex: wholeWordsRegex(parts[i]), propellants: flamePropellants(parts, i, propInfo) }));
}

/*
 * The MongoDB condition for motors that have every word of free text, as by wordMatchers; undefined if the text has no
 * letters or digits.
 */
function textCondition(text, propInfo = []) {
  const $and = wordMatchers(text, propInfo).map(({ regex, propellants }) => {
    const fields = TextFields.map(field => ({ [field]: regex }));
    return { $or: propellants.length > 0 ? [...fields, { propellantInfo: { $in: propellants } }] : fields };
  });
  if ($and.length > 0)
    return { $and };
}

// the most parts between dashes considered in a designation; real ones have up to four
const MaxDesignationParts = 6;

/*
 * The designations that a typed word may mean, the most complete first: the word itself, then each shorter run of its
 * parts between dashes, of those that have an impulse class and thrust. People type delays and other parts that we
 * don't store, so "H165R-14A" may mean "H165R" and "3G-7649M1290-P" may mean "7649M1290-P".
 */
function designationCandidates(word) {
  const parts = toDesignation(word).split('-').slice(0, MaxDesignationParts);
  const lengths = parts.map((_part, i) => parts.length - i);
  return lengths
    .flatMap(n => parts.slice(0, parts.length - n + 1).map((_part, i) => parts.slice(i, i + n).join('-')))
    .filter(d => ClassThrustRegex.test(d));
}

/*
 * The designations that each word of a search may mean, as lists by designationCandidates. The search is as from
 * parseSearchText, whose designation is only taken whole, since the common name alone is already a criterion.
 */
function searchDesignations({ text, designation }) {
  const words = searchWords(text).map(designationCandidates);
  return designation == null ? words : [[designation], ...words];
}

/*
 * Matches designations that are d (as from toDesignation) or have it as whole parts, as "HP-J270W" and "F42T/L" have
 * "J270W" and "F42T".
 */
function designationRegex(d) {
  return new RegExp(`(^|[-_/])${d.replaceAll('.', '\\.')}($|[-_/])`);
}

/*
 * The MongoDB condition for motors that any word of a search (as for searchDesignations) may name by designation, to be
 * narrowed down by motorsByDesignation; undefined if no word looks like one.
 */
function designationCondition(search) {
  const $in = searchDesignations(search).flat().map(designationRegex);
  if ($in.length > 0)
    return { $or: [{ designation: { $in } }, { altDesignation: { $in } }] };
}

/*
 * Those of motors that the words of a search (as for searchDesignations) name by designation, going by the most
 * complete candidate of each word that names any. Words that name none are ignored.
 */
function motorsByDesignation(search, motors) {
  const named = d => {
    const regex = designationRegex(d);
    return motors.filter(m => [m.designation, m.altDesignation].some(v => v != null && regex.test(v)));
  };
  return _.uniq(searchDesignations(search).flatMap(candidates =>
    candidates.map(named).find(found => found.length > 0) || []));
}

/*
 * The words of free text that name a propellant or color of flame, going by propInfo (as from getPropellantInfo), which
 * none of the motors have. Other words, as "DMS" in "DMS F62T", do not contradict a motor that is without them.
 */
function contradictedWords(text, motors, propInfo) {
  return wordMatchers(text, propInfo)
    .filter(({ regex }) => propInfo.some(info => regex.test(info.name) || regex.test(info.flameColor || '')))
    .filter(({ regex, propellants }) =>
      !motors.some(m => regex.test(m.propellantInfo || '') || propellants.includes(m.propellantInfo)))
    .map(({ word }) => word);
}

/*
 * Call cb with the query to run for a search with free text, and a list of the words of it that contradict what the query
 * finds. If the text names motors by designation, among those that the rest of the query matches, the query is for them,
 * and the words are their contradictedWords; otherwise it is the query as given, and there are none.
 *
 * The search is { text, designation } as from parseSearchText, and the text's own condition (from textCondition) is the
 * query's $and. Motors are read by find(condition, fields, cb), with the names of the fields needed.
 */
function preferDesignation(query, search, propInfo, find, cb) {
  const condition = designationCondition(search);
  if (condition == null) {
    cb(query, []);
    return;
  }
  const others = _.omit(query, '$and');
  find({ $and: [others, condition] }, ['designation', 'altDesignation', 'propellantInfo'], motors => {
    const named = motorsByDesignation(search, motors);
    if (named.length > 0)
      cb({ ...others, _id: { $in: _.map(named, '_id') } }, contradictedWords(search.text, named, propInfo));
    else
      cb(query, []);
  });
}

/*
 * The unit type (as lib/units names them) of each numeric motor field that a search may give in units other than
 * the stored MKS ones, by a "<type>Unit" parameter such as forceUnit=lbf. Other numeric fields are always given
 * in their stored units.
 */
const SearchUnitTypes = Object.freeze({
  length: 'length',
  nozzleThroatDiameter: 'length',
  nozzleExitDiameter: 'length',
  avgThrust: 'force',
  maxThrust: 'force',
  totalWeight: 'mass',
  propellantWeight: 'mass',
  burnoutWeight: 'mass',
  oxidizerVolume: 'volume',
});

// how much wider than given a range of a numeric search parameter is by default (fraction of the value)
const SearchRangeTolerance = 0.01;

// how far from a lone value a numeric search parameter "about" it reaches (fraction of the value)
const SearchAboutTolerance = 0.05;

/*
 * Read a numeric search parameter as a MongoDB condition on the stored value. The parameter is a string, or an array
 * when repeated, as the "from" and "to" fields of the search form send it. In an array, blank entries are open ends:
 * ["4", ""] is at least 4 and ["", "8"] at most 8; with two or more values, the range runs from the least to the
 * greatest. A lone string starting with ">" or "<" is likewise a minimum or maximum. Otherwise a lone value is read as
 * options.single says: "about" (the default) for within 5% of it, or "max" for at most it.
 *
 * Every value must be a positive number. The bounds are widened by options.tolerance(stored value), 1% by default,
 * so that a value typed from a rounded display still matches; options.toStored converts a typed number to the units
 * stored, the identity by default.
 *
 * Returns undefined if no value was given, null if a value is not a positive number, and otherwise
 * { condition, shown }: the condition ($gt and/or $lt) and the [from, to] strings for the form to show again,
 * as typed or, given options.toShown, converted from the stored values by it (for the form's units).
 */
function parseSearchRange(given, options) {
  const {
    single = 'about',
    toStored = n => n,
    toShown,
    tolerance = n => n * SearchRangeTolerance,
  } = options || {};
  const entries = (Array.isArray(given) ? given : [given])
    .map(v => v == null ? '' : String(v).trim());
  const filled = entries.filter(v => v !== '');
  if (filled.length < 1)
    return undefined;

  // the typed numbers at either end; undefined for an open end, NaN if not a positive number
  const positive = s => {
    const n = parseFloat(s);
    return isFinite(n) && n > 0 ? n : NaN;
  };
  let from, to;
  if (Array.isArray(given) && filled.length > 1) {
    const numbers = filled.map(positive);
    from = Math.min(...numbers);
    to = Math.max(...numbers);
  } else if (Array.isArray(given)) {
    if (entries[0] !== '')
      from = positive(filled[0]);
    else
      to = positive(filled[0]);
  } else {
    const [, op, s] = /^([<>]?)\s*(.*)$/.exec(filled[0]);
    const n = positive(s);
    if (op == '>')
      from = n;
    else if (op == '<' || single == 'max')
      to = n;
    else {
      from = n * (1 - SearchAboutTolerance);
      to = n * (1 + SearchAboutTolerance);
    }
  }
  if (Number.isNaN(from) || Number.isNaN(to))
    return null;

  const [min, max] = [from, to].map(n => n == null ? undefined : toStored(n));
  const condition = {};
  if (min != null)
    condition.$gt = min - tolerance(min);
  if (max != null)
    condition.$lt = max + tolerance(max);
  const shown = toShown ? [min, max].map(n => n == null ? undefined : toShown(n)) : [from, to];
  return { condition, shown: shown.map(n => n == null ? '' : String(Number(n.toPrecision(6)))) };
}

function toImpulseClass(s) {
  s = upperText(s);
  if (s == null)
    return;
  s = s.replace(/^1\/[248]A$/, 'A');
  if (isImpulseClass(s))
    return s;
}

function isImpulseClass(s) {
  if (s == null || s === '')
    return false;
  return /^[A-O]$/.test(s);
}

const Categories = [
  {
    label: 'low-power',
    value: 'lpr',
    regex: /^[A-D]$/
  },
  {
    label: 'mid-power',
    value: 'mpr',
    regex: /^[EFG]$/
  },
  {
    label: 'high-power',
    value: 'hpr',
    regex: /^[H-O]$/,
    group: true,
  },
  {
    label: 'level 1',
    value: 'l1',
    regex: /^[HI]$/
  },
  {
    label: 'level 2',
    value: 'l2',
    regex: /^[JKL]$/
  },
  {
    label: 'level 3',
    value: 'l3',
    regex: /^[MNO]$/
  },
];
deepFreeze(Categories);

function countClasses(motors) {
  const counts = _.countBy(motors, 'impulseClass');
  return Object.keys(counts)
    .filter(letter => /^[A-Z]$/.test(letter))
    .sort()
    .map(letter => ({ letter, count: counts[letter] }));
}

function toCategory(c, specific) {
  if (specific) {
    for (let i = 0; i < Categories.length; i++) {
      if (!Categories[i].group && Categories[i].regex.test(c))
	return Categories[i];
    }
  }

  for (let i = 0; i < Categories.length; i++) {
    if (Categories[i].regex.test(c))
      return Categories[i];
  }
}

/*
 * Path to sample metadata (as per metadata API).
 */
const sampleFile = path.resolve(__dirname + '/../../config/sample-metadata.json');

function sample() {
  const data = JSON.parse(fs.readFileSync(sampleFile));
  const all = new MetadataCache();
  const available = new MetadataCache();
  Object.keys(data).forEach(prop => {
    const values = data[prop];
    if (!Array.isArray(values) || !Array.isArray(all[prop]))
      throw new Error(`metadata.sample: unexpected property "${prop}"!`);

    let idPrefix;
    if (prop == 'manufacturers')
      idPrefix = 'mfr';
    else if (prop == 'certOrgs')
      idPrefix = 'org';
    if (idPrefix) {
      for (let i = idPrefix.length; i < 23; i++)
        idPrefix += '0';
    }
    values.forEach((v, i) => {
      if (idPrefix)
        v._id = idPrefix + (i + 1).toFixed();
      all[prop].push(v);
      available[prop].push(v);
    });
  });

  // make last manufacturer unavailable
  if (available.manufacturers.length > 1)
    available.manufacturers.splice(available.manufacturers.length - 1, 1);

  [all, available].forEach(cache => {
    withLookups(cache.manufacturers);
    withLookups(cache.certOrgs);
  });

  const cache = {
    manufacturers: all.manufacturers,
    certOrgs: all.certOrgs,
    allMotors: all,
    availableMotors: available,
  };
  deepFreeze(cache);
  return cache;
}

/**
 * <p>The metadata module collects and caches information about all motors which makes
 * it easier to build search pages and avoid querying for mostly unchanging info.</p>
 *
 * <p>Note that anything which edits motors and manufacturers should clear the metadata
 * caches by calling <code>flush</code>.</p>
 *
 * <p>And yes, that is caches, plural, since keep metadata for both all motors and only
 * currently available motors.</p>
 *
 * <p>All these functions take a <code>req</code> object which is the Express request object,
 * enhanced for querying the database by <code>app.js</code> for all routes.
 * The loaded metadata is passed to the callback function.</p>
 *
 * @module metadata
 */
module.exports = {
  /**
   * The amount above or below the stated value to match motor diameters in meters.
   * @member {number}
   */
  MotorDiameterTolerance,

  /**
   * Load the cache of all manufacturers (active and inactive).
   * @function
   * @param {object} req request instance
   * @param {function} callback made when manufacturers are loaded
   */
  getManufacturers,

  /**
   * Load the cache of all certification organizations.
   * @function
   * @param {object} req request instance
   * @param {function} callback made when cert orgs are loaded
   */
  getCertOrgs,

  /**
   * Load the cache of propellant meta information.
   * @function
   * @param {object} req request instance
   * @param {function} callback made when propellant info is loaded
   */
  getPropellantInfo,

  /**
   * Load the cache of metadata for all motors (including unavailable ones).
   * @function
   * @param {object} req request instance
   * @param {function} callback made when metadata is loaded
   */
  getAllMotors,

  /**
   * Load the cache of metadata for currently available motors.
   * @function
   * @param {object} req request instance
   * @param {function} callback made when metadata is loaded
   */
  getAvailableMotors,

  /**
   * Load both caches of motor metadata.
   * @function
   * @param {object} req request instance
   * @param {function} callback made when metadata is loaded
   */
  getMotors,

  /**
   * Load all caches and return an object with each one as a property.
   * @function
   * @param {object} req request instance
   * @param {function} callback made when metadata is loaded
   */
  get,

  /**
   * Flush all the caches. To be called once an edit to a motor, manufacturer,
   * cert org or propellant has been saved; any earlier and the old values can be loaded again.
   * @function
   */
  flush,

  /**
   * The list of CD "finish" values.
   * @member {object[]}
   */
  CdFinishes,

  /**
   * Load metadata about motors that fit a certain rocket.
   * @function
   * @param {object} req request instance
   * @param {object} rocket rocket to match
   * @param {function} callback made when metadata is loaded
   */
  getRocketMotors,

  /**
   * Count the motors that getRocketMotors would find, without loading them.
   * @function
   * @param {object} req request instance
   * @param {object} rocket rocket to match
   * @param {object} filter more query clauses that the motors have to match
   * @param {function} callback made with the number of motors
   */
  countRocketMotors,

  /**
   * Query for saved rockets that a motor would fit into the launch tube of.
   * @function
   * @param {object} req request instance
   * @param {object} motor motor to match
   * @param {function} callback made with matching rockets
   */
  getMotorMyRockets,

  /**
   * Query clause for saved rockets whose launch mount diameter is within
   * MotorDiameterTolerance of the given diameter.
   * @function
   * @param {number} mks diameter in meters
   * @return {object} clause to merge into a Rocket query
   */
  launchMountDiameterQuery,

  /**
   * Load metadata about motors that match a query.
   * @function
   * @param {object} req request instance
   * @param {object} query Mongoose query object
   * @param {function} callback made when metadata is loaded
   */
  getMatchingMotors,

  /**
   * Turn a search query into a Motor.find query.
   * hasDataFiles and dataUpdatedSince are stored on query.simfiles and resolved
   * against the simfile collection.
   * @function
   * @param {object} req request instance
   * @param {object} query Mongoose query object from searchQuery
   * @param {function} callback function(err, motorQuery)
   */
  resolveMotorQuery,

  /**
   * Return the discrete burn time group buckets.
   * @member
   * @return {object[]} group info
   */
  burnTimeGroups,

  /**
   * Bucket a burn time into the group collected.
   * If the burn time is not a positive number, undefined is returned.
   * @function
   * @param {number} n burn time
   * @return {object} group info
   */
  burnTimeGroup,

  /**
   * Convert a manufacturer designation into the form stored in the DB.
   * @function
   * @param {string} s search value
   * @return {string} canonical value
   */
  toDesignation,

  /**
   * Convert a motor common name into the form stored in the DB.
   * @function
   * @param {string} s search value
   * @return {string} canonical value, if valid
   */
  toCommonName,

  /**
   * Check whether a string is a motor common name.
   * @function
   * @param {string} s search value
   * @return {boolean} true if common name
   */
  isCommonName,

  /**
   * Pick motor search criteria out of free text.
   * @function
   * @param {string} text as typed in the quick search box
   * @param {object} cache MetadataCache whose manufacturers, motors and diameters are recognized
   * @return {object} { criteria, text, designation, correction, size } criteria by search parameter name, the words
   * left over, the word that may be a whole designation, any misspelled manufacturer and what else the common name may
   * mean
   */
  parseSearchText,
  ignoreUnknownWords,
  withLookups,
  summarize,
  motorWords,
  diameterCondition,
  commonNameCondition,
  textCondition,
  designationCondition,
  motorsByDesignation,
  preferDesignation,

  /**
   * The unit type of each numeric motor field that a search may give in other units, such as force for avgThrust.
   * @type {object}
   */
  SearchUnitTypes,

  /**
   * Read a numeric search parameter, either end of which may be open, as a MongoDB condition.
   * @function
   * @param {string|string[]} given parameter value; an array when repeated, such as by "from" and "to" fields
   * @param {object} [options] single ("about" or "max"), toStored(number), toShown(stored number) and
   *                           tolerance(stored number)
   * @return {object} { condition, shown }; undefined if no value was given, null if one is not a positive number
   */
  parseSearchRange,

  /**
   * Convert an impulse letter class into the form stored in the DB.
   * @function
   * @param {string} s search value
   * @return {string} canonical value, if valid
   */
  toImpulseClass,

  /**
   * Check whether a string is a valid impulse class.
   * @function
   * @param {string} s search value
   * @return {boolean} true if impulse class
   */
  isImpulseClass,

  /**
   * List of categories into which impulse classes are conventionally divided.
   * @member {object[]}
   */
  Categories,

  /**
   * Map an impulse class to a category
   * @function
   * @param {string} c impulse class value
   * @param {boolean} [specific] choose more specific category
   * @return {object} category info
   */
  toCategory,

  /**
   * Count motors by impulse class, in order and omitting classes without any.
   * @function
   * @param {object[]} motors motors with at least impulseClass
   * @return {object[]} letter and count of each class
   */
  countClasses,

  /**
   * Get sample metadata for testing. Note that this does <b>not</b> include motors
   * and only a subset of manufacturers and cert. orgs. This corresponds to the
   * sample data; see database/README.md.
   * @function
   * @return {object} sample metadata cache
   * @see get
   */
  sample,
};
