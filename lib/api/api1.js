/*
 * Copyright 2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const metadata = require('../metadata'),
      errors = require('../errors'),
      units = require('../units'),
      mounts = require('../mounts'),
      schema = require('../../database/schema'),
      data = require('../../render/data'),
      parseNumber = require('../number').parseNumber,
      { sameId } = require('../ids');

function hasOwn(object, name) {
  if (object == null || typeof object !== 'object' || typeof name !== 'string')
    return false;
  return Object.hasOwn(object, name);
}

function getRequest(req, rootElt) {
  let request;
  if (req.method == 'GET') {
    request = req.query;
    Object.defineProperty(request, 'isGET', { value: true });
  } else {
    const root = getElement(req.body, rootElt);
    request = (typeof root === 'object' ? root : undefined) || req.body || {};
    Object.defineProperty(request, 'isXML', { value: req.isXML });
    Object.defineProperty(request, 'isJSON', { value: req.isJSON });
  }
  return request;
}

function hasElement(parent, name) {
  if (parent && typeof parent == 'object') {
    if (hasOwn(parent, name))
      return true;
    if (/-[a-z]/.test(name)) {
      const name2 = data.JSONFormat.camelCase(name);
      if (hasOwn(parent, name2))
        return true;
    }
  }
  return false;
}

function getElement(parent, name, parse, error) {
  if (parent && typeof parent == 'object') {
    if (hasOwn(parent, name)) {
      const v = trimValue(parent[name]);
      if (v != null && parse != null) {
        const d = parse(v);
        if (d == null) {
          if (error)
            error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".', name, v);
          return;
        }
        return d;
      } else
        return v;
    }

    if (/-[a-z]/.test(name)) {
      const name2 = data.JSONFormat.camelCase(name);
      if (hasOwn(parent, name2)) {
        const v = trimValue(parent[name2]);
        if (v != null && parse != null) {
          const d = parse(v);
          if (d == null) {
            if (error)
              error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".', name2, v);
            return;
          }
          return d;
        } else
          return v;
      }
    }
  }
}

function getElementName(parent, name, request) {
  if (parent && typeof parent == 'object') {
    if (hasOwn(parent, name))
      return name;

    if (/-[a-z]/.test(name)) {
      const name2 = data.JSONFormat.camelCase(name);
      if (hasOwn(parent, name2) || request && request.isJSON)
        return name2;
    }
  }

  return name;
}

/*
 * Whether a value is an XML element with attributes and text but no children, which parsing makes { $, _ }.
 */
function isTextElement(v) {
  return typeof v === 'object' && typeof v._ === 'string' && Object.keys(v).every(k => k === '_' || k === '$');
}

/*
 * A value without surrounding space, and out of what XML parsing puts around it: an array that has only it, or an
 * element with attributes.
 */
function unwrapValue(v) {
  if (v == null)
    return;
  if (typeof v === 'string')
    return v.trim();
  if (Array.isArray(v) && v.length < 2)
    return unwrapValue(v[0]);
  return isTextElement(v) ? unwrapValue(v._) : v;
}

/*
 * The value of a criterion, undefined if it is a wildcard.
 */
function trimValue(v) {
  const value = unwrapValue(v);
  return value === '*' || value === 'all' ? undefined : value;
}

function trimChildren(v, name) {
  // [ { rocket: [ [Object], [Object] ] } ]
  if (v?.length == 1 && v[0] != null && typeof v[0] === 'object' &&
      hasOwn(v[0], name) && Array.isArray(v[0][name]))
    v = v[0][name];
  return v;
}

function stringValue(v) {
  if (v != null)
    return errors.valueText(v);
}

/*
 * A username or password from a request, which must be plain text. Anything else is malformed and has no value; in
 * particular, an object must never get into a query, where it could be an operator ({ "$regex": "^a" }).
 * Unlike for criteria, "all" and "*" are ordinary values.
 */
function getCredential(request, name) {
  const v = hasOwn(request, name) ? unwrapValue(request[name]) : undefined,
        isText = typeof v === 'string' || typeof v === 'number';
  return { value: isText ? String(v) : undefined, malformed: v != null && !isText };
}

function basicLogin(authorization) {
  const [, encoded] = /^Basic +([A-Za-z0-9+/]+=*)$/i.exec(authorization || '') || [];
  if (encoded == null)
    return;
  const [, username, password] = /^([^:]*):(.*)$/s.exec(Buffer.from(encoded, 'base64').toString('utf8')) || [];
  return username ? { username, password, malformed: false } : undefined;
}

function getLogin(request, authorization) {
  const username = getCredential(request, 'username'),
        password = getCredential(request, 'password');
  const login = {
    username: username.value,
    password: password.value,
    malformed: username.malformed || password.malformed,
  };
  const isEmpty = !login.malformed && login.username == null && login.password == null;
  return isEmpty && basicLogin(authorization) || login;
}

function intValue(v) {
  if (v == null)
    return;
  if (typeof v === 'number')
    return isFinite(v) ? Math.round(v) : undefined;

  if (/^-?\d+$/.test(stringValue(v))) {
    v = parseNumber(v);
    if (isFinite(v))
      return v;
  }
}

function numberValue(v) {
  if (v == null)
    return;
  if (typeof v === 'number')
    return isFinite(v) ? v : undefined;

  v = parseNumber(stringValue(v));
  return isFinite(v) ? v : undefined;
}

/*
 * The one of the values that v is, ignoring case; undefined if none.
 */
function enumValue(values, v) {
  const lower = stringValue(v).toLowerCase();
  return values.find(e => e.toLowerCase() === lower);
}

function booleanValue(v) {
  if (v == null)
    return;
  if (typeof v === 'boolean')
    return v;
  if (typeof v === 'number') {
    if (v === 1)
      return true;
    if (v === 0)
      return false;
    return;
  }
  if (typeof v !== 'string' || v === '')
    return;

  v = v.toLowerCase();
  if (v === 'true' || v === 'yes' || v === 'on' || v === '1')
    return true;
  if (v === 'false' || v === 'no' || v === 'off' || v === '0')
    return false;
}

function dateValue(v) {
  if (v == null || typeof v !== 'string' || v === '')
    return;

  const parsed = /^(\d{4})-(\d{1,2})-(\d{1,2})(T.*)?$/.exec(v);
  if (parsed == null)
    return;
  const y = parseInt(parsed[1]);
  let m = parseInt(parsed[2]);
  let d = parseInt(parsed[3]);
  if (isNaN(y) || y < 1900 || y > 9999 ||
      isNaN(m) || m < 1 || m > 12 ||
      isNaN(d) || d < 1 || d > 31)
    return;
  if (m < 10)
    m = '0' + String(m);
  if (d < 10)
    d = '0' + String(d);
  return new Date(y, m - 1, d);
}

function closeTo(a, b) {
  if (a == b)
    return true;
  return Math.abs(a - b) / Math.min(Math.abs(a), Math.abs(b)) < 1e-10;
}

const MAX_RESULTS = 'max-results';

function getMaxResults(request, errs, dflt) {
  if (!hasElement(request, MAX_RESULTS) && dflt != null)
    return dflt;
  let maxResults = getElement(request, MAX_RESULTS, intValue, errs);
  if (maxResults == null)
    maxResults = 20;
  else if (maxResults <= 0)
    maxResults = -1;
  return maxResults;
}

function isId(v) {
  return typeof v === 'string' ? schema.IdRegex.test(v) : false;
}

/*
 * The search syntax is supported for both the metadata and search endpoints.
 */
const ID = 'id';
const MANUFACTURER = 'manufacturer';
const DESIGNATION = 'designation';
const COMMON_NAME = 'common-name';
const IMPULSE_CLASS = 'impulse-class';
const DIAMETER = 'diameter';
const TYPE = 'type';
const CERT_ORG = 'cert-org';
const SPARKY = 'sparky';
const INFO_UPDATED_SINCE = 'info-updated-since';
const HAS_DATA_FILES = 'has-data-files';
const DATA_UPDATED_SINCE = 'data-updated-since';
const AVAILABILITY = 'availability';

const SearchCriteria = [
  ID,
  MANUFACTURER,
  DESIGNATION,
  COMMON_NAME,
  IMPULSE_CLASS,
  DIAMETER,
  TYPE,
  CERT_ORG,
  SPARKY,
  INFO_UPDATED_SINCE,
  HAS_DATA_FILES,
  DATA_UPDATED_SINCE,
  AVAILABILITY,
  MAX_RESULTS,
];

function searchQuery(request, cache, error, strict) {
  const query = {},
      ors = [];

  if (request == null || typeof request !== 'object')
    return query;

  // id
  let v = getElement(request, ID);
  if (v != null) {
    if (!isId(v)) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".', ID, v);
      query._id = null;
    } else
      query._id = v;
  }

  // manufacturer
  v = getElement(request, MANUFACTURER);
  if (v != null) {
    const m = cache.manufacturers.byName(v);
    if (m == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".', MANUFACTURER, v);
      query._manufacturer = null;
    } else
      query._manufacturer = m._id;
  }

  // designation
  v = getElement(request, DESIGNATION);
  if (v != null) {
    const d = metadata.toDesignation(v);
    if (d == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".', DESIGNATION, v);
      query.designation = null;
    } else {
      ors.push([
        { designation: d },
        { altDesignation: d },
      ]);
    }
  }

  // common name
  v = getElement(request, COMMON_NAME);
  if (v != null) {
    const cn = metadata.toCommonName(v);
    if (cn == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".',
            getElementName(request, COMMON_NAME, request), v);
      query.commonName = null;
    } else {
      ors.push([
        { commonName: cn },
        { altName: cn },
      ]);
    }
  }

  // impulse class
  v = getElement(request, 'impulse-class');
  if (v != null) {
    const ic = metadata.toImpulseClass(v);
    if (ic == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".',
            getElementName(request, IMPULSE_CLASS, request), v);
      query.impulseClass = null;
    } else
      query.impulseClass = ic;
  }

  // diameter, mm
  v = getElement(request, DIAMETER);
  if (v != null) {
    let d = numberValue(v);
    if (d > 0) {
      d /= 1000;
      query.diameter = {
        $gt: d - metadata.MotorDiameterTolerance,
        $lt: d + metadata.MotorDiameterTolerance
      };
    } else {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}"; expected millimeters.', DIAMETER, v);
      query.diameter = 0;
    }
  }

  // motor type
  v = getElement(request, TYPE);
  if (v != null) {
    const t = enumValue(cache.allMotors.types, v);
    if (t == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".', TYPE, v);
      query.type = null;
    } else
      query.type = t;
  }

  // cert. org.
  v = getElement(request, CERT_ORG);
  if (v != null) {
    const o = cache.certOrgs.byName(v);
    if (o == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".',
            getElementName(request, CERT_ORG, request), v);
      query._certOrg = null;
    } else
      query._certOrg = o._id;
  }

  // sparky
  v = getElement(request, SPARKY);
  if (v != null) {
    const b = booleanValue(v);
    if (b == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}"; expected true/false.', SPARKY, v);
      query.sparky = null;
    } else
      query.sparky = b;
  }

  // info-updated-since
  v = getElement(request, INFO_UPDATED_SINCE);
  if (v != null) {
    const d = dateValue(v);
    if (d == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}"; expected ISO date.',
            getElementName(request, INFO_UPDATED_SINCE, request), v);
      query.updatedAt = null;
    } else
      query.updatedAt = { $gte: d };
  }

  // has-data-files
  v = getElement(request, HAS_DATA_FILES);
  if (v != null) {
    const b = booleanValue(v);
    if (b == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}"; expected true/false.',
            getElementName(request, HAS_DATA_FILES, request), v);
    } else {
      query.simfiles = { $exists: b };
    }
  }

  // data-updated-since
  v = getElement(request, DATA_UPDATED_SINCE);
  if (v != null) {
    const d = dateValue(v);
    if (d == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}"; expected ISO date.',
            getElementName(request, DATA_UPDATED_SINCE, request), v);
    } else {
      query.simfiles = { updatedAt: { $gte: d } };
    }
  }

  // availability
  v = getElement(request, AVAILABILITY);
  if (v != null) {
    const a = enumValue(['all', 'available', ...schema.MotorAvailabilityEnum], v);
    if (a == null) {
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".', AVAILABILITY, v);
      query.availability = null;
    } else if (a === 'available')
      query.availability = { $in: schema.MotorAvailableEnum };
    else if (a !== 'all')
      query.availability = a;
  }

  // Optional error check for invalid criteria. This is only applicable for the
  // search verb since it gives false positives for other verbs that use search,
  // but also have other properties in the input.
  if (strict) {
    Object.keys(request).forEach(p => {
      if (p == "$" || // turd from XML parsing
          Array.isArray(strict) && strict.indexOf(p) >= 0)
        return;
      if (SearchCriteria.indexOf(p) < 0 && SearchCriteria.indexOf(data.JSONFormat.kebabCase(p)) < 0)
        error(errors.INVALID_QUERY, 'Invalid search criterion "{1}".', p);
    });
  }

  // form final expression
  if (ors.length == 1) {
    query.$or = ors[0];
  } else if (ors.length > 1) {
    query.$and = [];
    ors.forEach(o => query.$and.push({ $or: o }));
  }

  return query;
}

function searchCriteria(request) {
  const found = {};
  SearchCriteria.forEach(crit => {
    const v = getElement(request, crit);
    if (v != null) {
      const en = getElementName(request, crit, request);
      found[en] = v;
    }
  });
  return found;
}

/*
 * The download syntax is supported for both the metadata and download endpoints.
 */
const MOTOR_ID = 'motor-id';
const MOTOR_IDS = 'motor-ids';
const FORMAT = 'format';
const LICENSE = 'license';

function downloadQuery(request, cache, error) {
  const query = {};

  // single motor id or array of ids
  const motorIds = [];
  let motorErrors = false;
  // each string may be several IDs separated by commas
  function addIds(value) {
    stringValue(value).split(',').map(id => id.trim()).forEach(id => {
      if (id !== '' && !motorIds.includes(id))
        motorIds.push(id);
    });
  }
  function extractIds(value, prop) {
    if (Array.isArray(value)) {
      value.forEach(id => {
        if (id == null || id === '') {
          if (!motorErrors) {
            error(errors.INVALID_QUERY, 'Invalid {1} value; expected an array of IDs.',
                  getElementName(request, prop, request));
          }
          return;
        }
        addIds(id);
      });
    } else {
      addIds(value);
    }
  }
  const id = getElement(request, MOTOR_ID);
  if (id != null) {
    if (id === '') {
      error(errors.INVALID_QUERY, 'Invalid {1} value; expected an ID.',
            getElementName(request, MOTOR_ID, request));
      motorErrors = true;
    } else
      extractIds(id, MOTOR_ID);
  }
  const ids = getElement(request, MOTOR_IDS);
  if (ids != null) {
    if (Array.isArray(ids)) {
      extractIds(ids, MOTOR_IDS);
    } else if (typeof ids === 'object' && Array.isArray(ids.id)) {
      extractIds(ids.id, MOTOR_IDS);
    } else if (typeof ids === 'string') {
      extractIds(ids, MOTOR_IDS);
    } else {
      error(errors.INVALID_QUERY, 'Invalid {1} value; expected an array.',
            getElementName(request, MOTOR_IDS, request));
      motorErrors = true;
    }
  }
  if (!motorErrors && motorIds.length < 1) {
    error(errors.INVALID_QUERY, 'No motor IDs specified to download files for.');
    motorErrors = true;
  }
  if (id != null && ids != null) {
    error(errors.INVALID_QUERY, 'Both {1} and {2} specified.',
          getElementName(request, MOTOR_ID), getElementName(request, MOTOR_IDS, request));
    motorErrors = true;
  }
  if (motorErrors)
    query._motor = "0";
  else
    query._motor = { $in: motorIds };

  // format
  let format = getElement(request, FORMAT);
  if (format != null) {
    format = stringValue(format);
    if (schema.SimFileFormatEnum.indexOf(format) < 0)
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".', FORMAT, format);
    query.format = format;
  }

  // license
  let license = getElement(request, LICENSE);
  if (license != null) {
    license = stringValue(license);
    if (schema.SimFileLicenseEnum.indexOf(license) < 0)
      error(errors.INVALID_QUERY, 'Invalid {1} value "{2}".', LICENSE, license);
    query.license = license;
  }

  return query;
}

/*
 * The saverockets definitions need to be translated to Rocket models.
 */
const CLIENT_ID = 'client-id';
const NAME = 'name';
const PUBLIC = 'public';
const BODY_DIAMETER = 'body-diameter-m';
const WEIGHT = 'weight-kg';
const MMT_DIAMETER = 'mmt-diameter-mm';
const MMT_LENGTH = 'mmt-length-mm';
const MMT_COUNT = 'mmt-count';
const CD = 'cd';
const GUIDE_LENGTH = 'guide-length-m';
const WEBSITE = 'website';
const COMMENTS = 'comments';
const ADAPTERS = 'adapters';

function rocketModels(req, request, error, existing, results) {
  if (!Array.isArray(request.rockets)) {
    error(errors.INVALID_ROCKET, 'Invalid rockets value; expecting array.');
    return;
  }

  const prefs = {
    lengthUnit: 'mm',
    massUnit: 'g',
  };
  if (req.user.preferences) {
    if (req.user.preferences.lengthUnit)
      prefs.lengthUnit = req.user.preferences.lengthUnit;
    if (req.user.preferences.massUnit)
      prefs.massUnit = req.user.preferences.massUnit;
  }

  const models = [];
  trimChildren(request.rockets, 'rocket').forEach(rocket => {
    const clientId = stringValue(getElement(rocket, CLIENT_ID));
    const id = stringValue(getElement(rocket, ID));
    const name = stringValue(getElement(rocket, NAME));

    let model;
    if (id != null && existing != null)
      model = existing.find(e => sameId(e._id, id));
    if (model == null) {
      if (id != null) {
        error(errors.INVALID_ROCKET, 'Invalid rocket {1} value; expected existing ID.', ID);
        results.push({
          'client-id': clientId,
          id, name,
          status: 'invalid',
        });
        return;
      }
      model = new req.db.Rocket({ _contributor: req.user });
    }

    // create/update this rocket
    let changed = false, invalid = false;

    if (name == null) {
      if (model.isNew) {
        error(errors.INVALID_ROCKET, 'Missing rocket {1} value.', NAME);
        invalid = true;
      }
    } else {
      if (String(name) != model.name) {
        model.name = String(name);
        changed = true;
      }
    }

    const pub = getElement(rocket, PUBLIC);
    if (pub == null) {
      if (model.isNew)
        model.public = true;
    } else {
      const b = booleanValue(pub);
      if (b == null) {
        error(errors.INVALID_ROCKET, 'Invalid rocket {1} value.', PUBLIC);
        invalid = true;
      } else if (b != model.public) {
        model.public = b;
        changed = true;
      }
    }

    function length(src, dest, prop, what) {
      let n = numberValue(getElement(src, prop));
      if (n == null || n <= 0) {
        if (n != null || src != rocket || model.isNew) {
          error(errors.INVALID_ROCKET, 'Invalid {1} {2} value; expected length.',
                what, getElementName(src, prop, request));
          invalid = true;
        }
        return;
      }

      const sep = prop.lastIndexOf('-');
      const inUnit = prop.substring(sep + 1);
      if (inUnit != "m" && inUnit != "mm") {
        error(errors.INVALID_ROCKET, 'Invalid {1} {2} property.',
              what, getElementName(src, prop, request));
        invalid = true;
        return;
      }
      if (inUnit === 'mm')
        n /= 1000;
      const field = data.JSONFormat.camelCase(prop.substring(0, sep));

      const unitField = field + 'Unit';
      if (dest[unitField] == null) {
        if (field == 'mmtDiameter')
          dest[unitField] = 'mm';
        else
          dest[unitField] = prefs.lengthUnit;
      }
      const cur = units.convertUnitToMKS(dest[field], 'length', dest[unitField]);
      if (dest[field] == null || !closeTo(cur, n)) {
        dest[field] = units.convertUnitFromMKS(n, 'length', dest[unitField]);
        changed = true;
      }
    }
    // the motor mount fields and adapters go to the launch mount, which saving copies onto the rocket
    const mount = mounts.ensureLaunchMount(model);

    length(rocket, model, BODY_DIAMETER, "rocket");
    length(rocket, mount, MMT_DIAMETER, "rocket");
    length(rocket, mount, MMT_LENGTH, "rocket");
    length(rocket, model, GUIDE_LENGTH, "rocket");

    const mmtCount = intValue(getElement(rocket, MMT_COUNT));
    if (mmtCount == null) {
      if (model.isNew)
        mount.mmtCount = 1;
    } else {
      if (mmtCount < 1) {
        error(errors.INVALID_ROCKET, 'Invalid rocket {1} value.', MMT_COUNT);
        invalid = true;
      } else if (mmtCount != mount.mmtCount) {
        mount.mmtCount = mmtCount;
        changed = true;
      }
    }

    function mass(src, dest, prop, what) {
      const n = numberValue(getElement(src, prop));
      if (n == null || n <= 0) {
        if (n != null || src != rocket || model.isNew) {
          error(errors.INVALID_ROCKET, 'Invalid {1} {2} value; expected mass.',
                what, getElementName(src, prop, request));
          invalid = true;
        }
        return;
      }

      const sep = prop.lastIndexOf('-');
      const inUnit = prop.substring(sep + 1);
      if (inUnit != "kg") {
        error(errors.INVALID_ROCKET, 'Invalid {1} {2} property.',
              what, getElementName(src, prop, request));
        invalid = true;
        return;
      }
      const field = data.JSONFormat.camelCase(prop.substring(0, sep));

      const unitField = field + 'Unit';
      if (dest[unitField] == null)
        dest[unitField] = prefs.massUnit;
      const cur = units.convertUnitToMKS(dest[field], 'mass', dest[unitField]);
      if (dest[field] == null || !closeTo(cur, n)) {
        dest[field] = units.convertUnitFromMKS(n, 'mass', dest[unitField]);
        changed = true;
      }
    }
    mass(rocket, model, WEIGHT, "rocket");

    const cd = numberValue(getElement(rocket, CD));
    if (cd == null) {
      if (model.isNew) {
        error(errors.INVALID_ROCKET, 'Invalid rocket {1} value.', CD);
        invalid = true;
      }
    } else {
      if (cd < 0.1) {
        error(errors.INVALID_ROCKET, 'Invalid rocket {1} value.', CD);
        invalid = true;
      } else if (!closeTo(cd, model.cd)) {
        model.cd = cd;
        changed = true;
      }
    }

    function str(field) {
      if (!hasElement(rocket, field))
        return;
      const v = stringValue(getElement(rocket, field));
      if (v == null) {
        if (model[field] != null) {
          model[field] = null;
          changed = true;
        }
      } else {
        if (model[field] !== v) {
          model[field] = v;
          changed = true;
        }
      }
    }
    str(WEBSITE);
    str(COMMENTS);

    if (hasElement(rocket, ADAPTERS)) {
      let adapters = trimChildren(rocket[ADAPTERS], 'adapter');
      if (adapters == null) {
        if (mount.adapters != null && mount.adapters.length > 0) {
          mount.adapters.splice(0, mount.adapters.length);
          changed = true;
        }
      } else {
        if (typeof adapters === 'object' && hasElement(adapters, MMT_DIAMETER))
          adapters = [adapters];
        if (!Array.isArray(adapters)) {
          error(errors.INVALID_ROCKET, 'Invalid {1} value; expecting array.', ADAPTERS);
          invalid = true;
        } else {
          adapters.forEach((adapter, i) => {
            let adapterModel = mount.adapters[i];
            let added = false;
            if (adapterModel == null) {
              adapterModel = {};
              added = true;
            }
            length(adapter, adapterModel, MMT_DIAMETER, "adapter");
            length(adapter, adapterModel, MMT_LENGTH, "adapter");
            mass(adapter, adapterModel, WEIGHT, "adapter");
            if (added) {
              mount.adapters.push(adapterModel);
              changed = true;
            }
          });
          if (mount.adapters.length > adapters.length) {
            mount.adapters.splice(adapters.length, mount.adapters.length - adapters.length);
            changed = true;
          }
        }
      }
    }

    if (invalid) {
      results.push({
        'client-id': clientId,
        id, name,
        status: 'invalid',
      });
    } else if (!changed) {
      results.push({
        'client-id': clientId,
        id, name: model.name,
        status: 'unchanged',
      });
    } else {
      model.clientId = clientId;
      if (!model.isNew)
        model.id = id;
      models.push(model);
    }
  });
  return models;
}

/*
 * The motorguide rocket fields need to be extracted from the request.
 */
const ROCKET = 'rocket';

function guideRocket(req, request, error) {
  const rocket = getElement(request, ROCKET);
  if (rocket == null) {
    error(errors.INVALID_ROCKET, 'Missing {1} object.', ROCKET);
    return;
  }

  function num(prop) {
    const n = numberValue(getElement(rocket, prop));
    if (n == null || n <= 0) {
      error(errors.INVALID_ROCKET, 'Invalid rocket {1} value.',
            getElementName(rocket, prop, request));
      return 0;
    }
    return n;
  }

  return {
    name: stringValue(getElement(rocket, NAME)),
    bodyDiameter: num(BODY_DIAMETER),
    mmtDiameter: num(MMT_DIAMETER) / 1000,
    mmtLength: num(MMT_LENGTH) / 1000,
    rocketMass: num(WEIGHT),
    cd: num(CD),
    guideLength: num(GUIDE_LENGTH),
  };
}

/**
 * <p>The api1 module contains utility methods used to implement the <code>/api/v1</code> endpoints.
 *
 * @module api1
 */
module.exports = {
  /**
   * Checks whether the property is defined on the object directly. This is safe to call or null or
   * objects without the normal prototype chain.
   * @param {object} object to inspect
   * @param {string} name property name
   * @return {boolean}
   */
  hasOwn,

  /**
   * <p>Gets the API request object from the Express request.
   * @function
   * @param {object} req Express request
   * @param {string} rootElt XML root element name
   * @return {object} request object
   */
  getRequest,

  /**
   * <p>Gets the credentials sent with an API request, from its <code>username</code> and <code>password</code>
   * or from an <code>Authorization</code> header with HTTP Basic login.
   *
   * <p>The header is used only if the request has neither, so one sent by a client that doesn't expect it to be used
   * never changes what a username or password in the request means.
   * @function
   * @param {object} request API request object
   * @param {string} [authorization] value of the <code>Authorization</code> header, if it may be used
   * @return {object} <code>username</code> and <code>password</code>, each a string or undefined, and
   * <code>malformed</code>, whether either was sent but isn't plain text
   */
  getLogin,

  /**
   * <p>Checks for a child element from the parent object, using either XML or JSON style names.
   * @function
   * @param {object} parent object
   * @param {string} name in XML style
   * @return {object} true if property exists (any value)
   */
  hasElement,

  /**
   * <p>Gets a child element from the parent object, using either XML or JSON style names.
   * @function
   * @param {object} parent object
   * @param {string} name in XML style
   * @param {function} [parse] function to parse value if present
   * @param {function} [error] error function if parsing fails
   * @return {object} value if any
   */
  getElement,

  /**
   * <p>Gets the child element name in the parent object, using either XML or JSON style names.
   * @function
   * @param {object} parent object
   * @param {string} name in XML style
   * @param {object} [request] API request object
   * @return {string} name as present/expected
   */
  getElementName,

  /**
   * <p>Cleans up a value from an input object. This trims strings and turns wildcards into undefined.
   * @function
   * @param {object} v value
   * @param {object} cleaned-up value
   */
  trimValue,

  /**
   * <p>Cleans up a child array value from an input object. This removes extra XML parser layers.
   * @function
   * @param {object} v value
   * @param {string} name child element name
   * @param {object} cleaned-up value
   */
  trimChildren,

  /**
   * <p>Parse an integer value from an input object.
   * @function
   * @param {string} v value
   * @return {number} parsed or undefined
   */
  intValue,

  /**
   * <p>Parse a numeric value from an input object.
   * @function
   * @param {string} v value
   * @return {number} parsed or undefined
   */
  numberValue,

  /**
   * <p>Parse a boolean value from an input object.
   * @function
   * @param {string} v value
   * @return {boolean} parsed or undefined
   */
  booleanValue,

  /**
   * <p>Parse a boolean value from an input object.
   * @function
   * @param {string} v value
   * @return {string} MongoDB ISODate expression
   */
  dateValue,

  /**
   * <p>Whether two numbers are sufficiently close values (1 in 10¹⁰).
   * @function
   * @param {number} a first value
   * @param {number} b second value
   * @return {boolean} true if they are close enough
   */
  closeTo,

  /**
   * <p>Get the maximum results to return, defaulting to 20.
   * @function
   * @param {object} request the request input object
   * @param {object} error error collector
   * @param {number} [default] default value if unspecified
   * @return {number} maximum result count
   */
  getMaxResults,

  /**
   * <p>Produce a query against the Motor model that matches the values specified in the request object.
   * @function
   * @param {object} request the request input object
   * @param {object} metadata cache
   * @param {object} error error collector
   * @param {boolean|string[]} [strict] if truthy, raise error for unknown criteria
   * @return {object} MongoDB query object
   */
  searchQuery,

  /**
   * <p>Extract the names and values of the search criteria specified,
   * @function
   * @param {object} request the request input object
   * @return {object} criteria specified
   */
  searchCriteria,

  /**
   * <p>Produce a query against the SimFile model that matches the values specified in the request object.
   * @function
   * @param {object} request the request input object
   * @param {object} metadata cache
   * @param {object} error error collector
   * @return {object} MongoDB query object
   */
  downloadQuery,

  /**
   * <p>Extract a list of valid rocket models to save from those specified in the request object.
   * For entries that are not valid, results are populated in the array passed in the last argument
   * and not returned.
   * @function
   * @param {object} req Express request
   * @param {object} request the request input object
   * @param {object} error error collector
   * @param {existing} existing rocket models
   * @param {results} partial results array (not to save)
   * @return {object} MongoDB query object
   */
  rocketModels,

  /**
   * <p>Extract the info for a rocket to be used in the motor guide.
   * @function
   * @param {object} req Express request
   * @param {object} request the request input object
   * @param {object} error error collector
   * @return {object} rocket key info
   */
  guideRocket,
};
