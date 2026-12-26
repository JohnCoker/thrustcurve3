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
  this.manufacturers.byText = this.allManufacturers.byText;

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
 * The manufacturer named by free text, as by findByName but ignoring case only when the text has at least three
 * characters, so "estes" and "cti" are found but "at" is not taken for AeroTech's alias "AT".
 * Called as a method of an array of manufacturers, as the byText of the caches.
 */
function manufacturerByText(v) {
  if (v == null || v.length < 2)
    return;
  if (v.length < 3)
    return this.find(m => namesOf(m).includes(v));
  return findByName.call(this, v);
}

function getManufacturers(req, cb) {
  if (manufacturerCache != null) {
    cb(manufacturerCache);
  } else {
    findCurrent(req, done => req.db.Manufacturer.find({}, undefined, { sort: { name: 1 } }, done), function(results) {
      manufacturerCache = results;

      manufacturerCache.byId = function(v, fake) {
        if (v != null) {
          for (let i = 0; i < this.length; i++) {
            if (sameId(this[i]._id, v))
              return this[i];
          }
        }
        if (fake)
          return FakeEntry;
      };

      manufacturerCache.byName = findByName;
      manufacturerCache.byText = manufacturerByText;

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
      certOrgCache = results;

      certOrgCache.byId = function(v, fake) {
        if (v != null) {
          for (let i = 0; i < this.length; i++) {
            if (sameId(this[i]._id, v))
              return this[i];
          }
        }
        if (fake)
          return FakeEntry;
      };

      certOrgCache.byName = findByName;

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

function summarize(motors, manufacturers, certOrgs) {
  const cache = new MetadataCache(manufacturers, certOrgs);
  motors.forEach(motor => cache.add(motor));
  cache.organize();
  return cache;
}

// the only motor fields that MetadataCache.add and isAvailable read
const SummaryFields = '_manufacturer _certOrg type diameter impulseClass burnTime propellantInfo caseInfo availability';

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
 * Words that name a motor type in free text, by MotorTypeEnum value.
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

// a common name, perhaps followed by a delay, as in "C6-5" or "1/2A6-2"
const CommonNameWordRegex = /^((?:1\/[248]A|[A-O])[0-9]+(?:\.[0-9]+)?)(?:-[0-9A-Z]+)?$/;

// a diameter in millimeters, as in "29mm" (the "mm" may also be the next word)
const MillimetersRegex = /^([0-9]+(?:\.[0-9]+)?)(mm)?$/i;

// the most words in a manufacturer's name, such as "Piotr Tendera Rocket Motors"
const MaxManufacturerWords = 4;

/*
 * Pick motor search criteria out of free text, as typed in the quick search box, using the manufacturers and
 * diameters of the cache (a MetadataCache). Each word or phrase that names a manufacturer, impulse class, common
 * name (any delay suffix is dropped, as in "C6-5"), motor type or a diameter in millimeters ("29mm" or "29 mm")
 * becomes that criterion; the criteria are meant to be combined with AND. A single letter is an impulse class,
 * never one of the single-letter manufacturer aliases. Only the first word of each kind is taken; later ones are
 * left over.
 *
 * Returns { criteria, text }: the criteria keyed by search parameter name (manufacturer, impulseClass,
 * commonName, type, diameter in meters), all as strings, and the words left over, joined by spaces
 * (empty if every word was recognized).
 */
function parseSearchText(text, cache) {
  const words = (text || '').split(/\s+/).filter(w => w !== '');
  const criteria = {}, rest = [];

  // set a criterion unless one of its kind was already found
  const take = (key, value) => {
    if (value == null || Object.hasOwn(criteria, key))
      return false;
    criteria[key] = String(value);
    return true;
  };

  // the cache diameter within tolerance of a number of millimeters
  const diameter = mm => cache.diameters.find(d => Math.abs(d - parseFloat(mm) / 1000) < MotorDiameterTolerance);

  // the number of words starting at i that name a manufacturer, longest first (0 if none)
  const manufacturerWords = i => {
    for (let n = Math.min(MaxManufacturerWords, words.length - i); n > 0; n--) {
      if (take('manufacturer', cache.manufacturers.byText(words.slice(i, i + n).join(' '))?.abbrev))
        return n;
    }
    return 0;
  };

  // the number of words starting at i that are one criterion other than a manufacturer (0 if none)
  const otherWords = i => {
    const word = words[i], upper = word.toUpperCase();
    if (take('impulseClass', toImpulseClass(word)))
      return 1;
    const cn = CommonNameWordRegex.exec(upper);
    if (cn && take('commonName', cn[1]))
      return 1;
    if (take('type', TypeWords[word.toLowerCase()]))
      return 1;
    const mm = MillimetersRegex.exec(word);
    if (mm && mm[2] && take('diameter', diameter(mm[1])))
      return 1;
    if (mm && !mm[2] && /^mm$/i.test(words[i + 1] || '') && take('diameter', diameter(mm[1])))
      return 2;
    return 0;
  };

  let i = 0;
  while (i < words.length) {
    const n = manufacturerWords(i) || otherWords(i);
    if (n > 0) {
      i += n;
    } else {
      rest.push(words[i]);
      i++;
    }
  }
  return { criteria, text: rest.join(' ') };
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
    cache.manufacturers.byName = findByName;
    cache.manufacturers.byText = manufacturerByText;
    cache.certOrgs.byName = findByName;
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
   * @param {object} cache MetadataCache whose manufacturers and diameters are recognized
   * @return {object} { criteria, text } criteria by search parameter name and the words left over
   */
  parseSearchText,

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
