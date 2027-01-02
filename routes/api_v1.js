/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const express = require('express'),
      bodyParser = require('body-parser'),
      router = express.Router(),
      mongoose = require('mongoose'),
      _ = require('underscore'),
      async = require('async'),
      yamljs = require('yamljs'),
      errors = require('../lib/errors'),
      units = require('../lib/units'),
      metadata = require('../lib/metadata'),
      schema = require('../database/schema'),
      mounts = require('../lib/mounts'),
      parsers = require('../simulate/parsers'),
      guiderun = require('../simulate/guiderun'),
      { round, toFracMM, toCC } = require('../lib/number'),
      data = require('../render/data'),
      api1 = require('../lib/api'),
      openapi = require('../lib/api/openapi'),
      httpCache = require('../lib/cache'),
      context = require('../lib/context'),
      { sameId } = require('../lib/ids');

require('body-parser-xml')(bodyParser);

const APIPrefix = '/api/v1/';
const LegacyPrefix = '/servlets/';

/*
 * Responses are data for programs, at an address for each query, so none are for search engines.
 */
router.all([APIPrefix + '*', LegacyPrefix + '*'], function(req, res, next) {
  res.set('X-Robots-Tag', 'noindex');
  next();
});

/*
 * CORS support. We allow access from anywhere for the API, including with credentials
 * which requires echoing back the requested origin in the Allow-Origin response header.
 */
router.all(APIPrefix + '*', function(req, res, next) {
  let origin = '*';
  if (req.header('origin') != null)
    origin = req.header('origin');
  else if (forwardedProtocol(req) != null)
    origin = forwardedProtocol(req) + '://' + req.header('host');
  else if (req.protocol && req.get('host'))
    origin = req.protocol + '://' + req.get('host');
  res.header('Access-Control-Allow-Origin', origin);
  res.header('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With');
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE');
  res.header('Access-Control-Allow-Credentials', 'true');
  req.success = cb => success(req, res, cb);
  next();
});
router.all(LegacyPrefix + '*', function(req, res, next) {
  // simpler CORS support for legacy endpoints
  res.header('Access-Control-Allow-Origin', '*');
  req.isLegacy = true;
  req.success = cb => success(req, res, cb);
  next();
});

/*
 * Log a failure on our side, returning the message for the caller, who is not told any more about it.
 */
function logFailure(req, error) {
  // not the query, which may have a password
  console.error(`API failure: ${req.method} ${req.path}:`, error);
  return 'Internal server error.';
}

/*
 * On errors, instead of a web site page, we send an appropriate error response. A string is a message for the
 * caller; anything else is a failure on our side.
 */
function sendError(req, res, error, status) {
  const msg = typeof error === 'string' && error !== '' ? error : logFailure(req, error);

  if (status == null)
    status = 500;

  let body;
  if (/.json$/.test(req.path)) {
    res.type('json');
    body = JSON.stringify({ error: msg }, undefined, 2);
  } else if (req.isLegacy || /.xml$/.test(req.path)) {
    let root;
    if (/^\/(?:api\/v1|servlets)\/([a-z]+).*$/.test(req.path))
      root = req.path.replace(/^([a-z1]*\/)*([a-z]*).*$/, "$2-response");
    else
      root = "response";
    const format = new data.XMLFormat();
    format.root(root);
    format.element('error', msg);
    res.type(format.type());
    body = format.toString();
  } else {
    body = msg;
  }

  res.status(status)
     .send(body);
}

/*
 * The API's version of req.success, which reports errors in the format of the response.
 */
function success(req, res, cb) {
  const store = context.getStore();
  return function(err, result) {
    context.run(store, function() {
      if (err) {
        sendError(req, res, err);
        return;
      }
      try {
        cb(result);
      } catch (e) {
        sendError(req, res, e);
      }
    });
  };
}

/*
 * API body support. We don't require a Content-Type to be specified, so if we assume
 * the body type implied by the path.
 */
const jsonBodyParser = bodyParser.json({ type: () => true });

function jsonParser(req, res, next) {
  jsonBodyParser(req, res, err => {
    if (err) {
      let msg;
      if (err.message)
        msg = err.message.replace(/^\w*Error: */, '').trim();
      if (msg == null || msg === '')
        msg = 'JSON parsing failed';
      sendError(req, res, msg, 400);
    } else {
      req.isJSON = true;
      next();
    }
  });
}

const xmlBodyParser = bodyParser.xml({ type: () => true });

function xmlParser(req, res, next) {
  xmlBodyParser(req, res, err => {
    if (err) {
      let msg;
      if (err.message)
        msg = err.message.replace(/^\w*Error: */, '').trim();
      if (msg == null || msg === '')
        msg = 'XML parsing failed';
      sendError(req, res, msg, 400);
    } else {
      req.isXML = true;
      next();
    }
  });
}


/*
 * /api/v1/openapi, /api/v1/swagger
 * The specification of the JSON API, as OpenAPI 3.1 or the older Swagger 2.0.
 */
function sendSpec(res, type, text) {
  res.set('Cache-Control', httpCache.public)
     .type(type)
     .send(text);
}

function sendSpecJSON(req, res, spec) {
  sendSpec(res, 'application/json', JSON.stringify(spec, undefined, req.hasQueryProperty('pretty') ? 2 : undefined));
}

router.get(APIPrefix + 'openapi.yml', function(req, res, _next) {
  res.type('application/yaml')
     .set('Cache-Control', httpCache.public)
     .sendFile(openapi.SpecFile);
});
router.get(APIPrefix + 'openapi.json', function(req, res, _next) {
  sendSpecJSON(req, res, openapi.spec());
});
router.get(APIPrefix + 'swagger.yml', function(req, res, _next) {
  sendSpec(res, 'application/yaml', yamljs.stringify(openapi.swagger(), 20, 2));
});
router.get(APIPrefix + 'swagger.json', function(req, res, _next) {
  sendSpecJSON(req, res, openapi.swagger());
});


/*
 * Report errs in the response and send it, as a failure (status 400) if any are errors rather than warnings.
 * A failure is kept in the API error log with the names of the request's parameters, to learn how clients misread
 * the API.
 */
function respond(req, res, format, errs, request) {
  format.error(errs);
  const failed = errs.hasErrors();
  if (failed) {
    req.db.ApiError.record({
      endpoint: req.path,
      params: Object.keys(request || {}).filter(k => k !== '$'),
      messages: errs.errors.filter(e => !e.warning).map(e => e.message),
      userAgent: req.get('User-Agent'),
    });
  }
  format.send(res, failed);
}

/*
 * Properties to spread into a result, none for the legacy endpoints, whose schemas don't have them.
 */
function unlessLegacy(req, info) {
  return req.isLegacy ? {} : info;
}

/*
 * /api/v1/metadata
 * Possible motor search criteria, either as XML or JSON.
 */
function sendMetadata(req, res, format, request, metadata, errs) {
  // a manufacturer or cert. org., with the aliases a search accepts for it; in XML they are one
  // comma-separated attribute (the edit forms split on commas, so an alias never has one)
  function named({ name, abbrev, aliases }) {
    const info = { name, abbrev };
    if (!req.isLegacy && aliases != null && aliases.length > 0)
      info.aliases = format.isXML() ? aliases.join(',') : Array.from(aliases);
    return info;
  }

  format.root('metadata-response', (req.isLegacy ? '2008' : '2026') + '/MetadataResponse');
  // the schemas require every list, even if empty
  format.elementList('manufacturers', _.map(metadata.manufacturers, named), true);
  format.elementList('cert-orgs', _.map(metadata.certOrgs, named), true);
  format.elementList('types', metadata.types, true);
  format.lengthList('diameters', metadata.diameters, true);
  format.elementList('impulse-classes', metadata.impulseClasses, true);
  format.sourceURL(fullURL(req, '/'));
  respond(req, res, format, errs, request);
}

function doMetadata(req, res, format) {
  const request = api1.getRequest(req, 'metadata-request');

  metadata.get(req, function(cache) {
    const errs = new errors.Collector();
    const query = api1.searchQuery(request, cache, errs);
    const keys = Object.keys(query);
    if (keys.length == 1 && query.availability == 'available') {
      // available motors
      sendMetadata(req, res, format, request, cache.availableMotors, errs);
    } else if (keys.length > 0) {
      // specific motor query
      metadata.getMatchingMotors(req, query, function(metadata) {
        sendMetadata(req, res, format, request, metadata, errs);
      });
    } else {
      // all motors
      sendMetadata(req, res, format, request, cache.allMotors, errs);
    }
  });
}

router.get(APIPrefix + 'metadata.json', function(req, res, _next) {
  doMetadata(req, res, new data.JSONFormat());
});
router.post(APIPrefix + 'metadata.json', jsonParser, function(req, res, _next) {
  doMetadata(req, res, new data.JSONFormat());
});
router.get(APIPrefix + 'metadata.xml', function(req, res, _next) {
  doMetadata(req, res, new data.XMLFormat());
});
router.post([APIPrefix + 'metadata.xml', LegacyPrefix + 'metadata'], xmlParser, function(req, res, _next) {
  doMetadata(req, res, new data.XMLFormat());
});


/*
 * The value of a criterion to report. One that isn't text, a number or a boolean is invalid, and is shown as JSON.
 */
function criterionValue(v) {
  return typeof v === 'object' ? errors.valueText(v) : v;
}

/*
 * /api/v1/search
 * Search for motors, either as XML or JSON.
 */
function criteriaQueries(req, cache, criteria, criteriaInfo, queries) {
  Object.keys(criteria).map(crit => {
    const info = {
      name: crit,
      value: criterionValue(criteria[crit]),
    };

    const critErrs = new errors.Collector();
    const one = {};
    one[crit] = criteria[crit];
    const query = api1.searchQuery(one, cache, critErrs);
    if (critErrs.errorCount() > 0) {
      info.error = critErrs.lastError().message;
      info.matches = 0;
    } else {
      queries.push(function(cb) {
        metadata.resolveMotorQuery(req, query, function(err, motorQuery) {
          if (err)
            return cb(err);
          req.db.Motor.countDocuments(motorQuery, function(err, count) {
            if (err)
              return cb(err);
            info.matches = count;
            cb(null, count);
          });
        });
      });
    }
    criteriaInfo.push(info);
  });
}

function doSearch(req, res, format) {
  const request = api1.getRequest(req, 'search-request');
  const errs = new errors.Collector();

  format.root('search-response', (req.isLegacy ? '2016' : '2026') + '/SearchResponse');

  const maxResults = api1.getMaxResults(request, errs);

  let resultMatches = 0;

  metadata.get(req, function(cache) {
    const strict = req.isLegacy ? false : ['max-results', 'data-fields'];
    const query = api1.searchQuery(request, cache, errs, strict);
    const criteria = api1.searchCriteria(request);

    const criteriaInfo = [];
    const queries = [];
    criteriaQueries(req, cache, criteria, criteriaInfo, queries);

    let results = [];
    if (errs.errorCount() === 0) {
      queries.push(function(cb) {
        metadata.resolveMotorQuery(req, query, function(err, motorQuery) {
          if (err)
            return cb(err);
          findMotors(motorQuery, cb);
        });
      });
    }

    function findMotors(motorQuery, cb) {
        req.db.Motor.find(motorQuery)
          .sort({ totalImpulse: 1 })
          .exec(function(err, motors) {
            if (err)
              return cb(err);

            // have raw motor results
            results = motors;
            resultMatches = results.length;
            if (maxResults > 0 && results.length > maxResults)
              results.splice(maxResults, results.length - maxResults);

            // count the number of simfiles
            const sfq = { _motor : { $in: motors.map(m => m._id) } };
            req.db.SimFile.find(sfq, '_id _motor').exec(function(err, simfiles) {
              if (err)
                return cb(err);

              motors.forEach(m => {
                m.simFileCount = 0;
                simfiles.forEach(sf => {
                  if (sameId(sf._motor, m._id))
                    m.simFileCount++;
                });
              });

              // map motor IDs
              if (req.isLegacy) {
                req.db.IntIdMap.map(motors, function(err, ints) {
                  if (err)
                    return cb(err);
                  if (ints.length != motors.length)
                    return cb(new Error('unable to map motor results to int IDs'));

                  for (let i = 0; i < motors.length; i++)
                    motors[i].externalId = ints[i];

                  return cb(null, motors);
                });
              } else {
                motors.forEach(m => {
                  m.externalId = m._id.toString();
                });
                return cb(null, motors);
              }
            });
          });
    }

    function send() {
      format.elementListFull('criteria', criteriaInfo, { matches: resultMatches });
      format.elementListFull('results', results.map(motor => {
        const mfr = cache.manufacturers.byId(motor._manufacturer, true);
        const org = cache.certOrgs.byId(motor._certOrg, true);
        const info = {
          "motor-id": motor.externalId,
          'manufacturer': mfr.name,
          'manufacturer-abbrev': mfr.abbrev,
          designation: motor.designation,
          ...unlessLegacy(req, { 'alt-designation': motor.altDesignation }),
          'common-name': motor.commonName,
          ...unlessLegacy(req, { 'alt-name': motor.altName }),
          'impulse-class': motor.impulseClass,
          diameter: motor.diameter * 1000,
          length: motor.length * 1000,
          type: motor.type,
          'cert-org': org.name,
          ...unlessLegacy(req, { 'cert-date': motor.certDate?.toISOString() }),
          'avg-thrust-n': motor.avgThrust,
          'max-thrust-n': motor.maxThrust,
          'tot-impulse-ns': motor.totalImpulse,
          'burn-time-s': motor.burnTime,
          'data-files': motor.simFileCount,
          'info-url': motor.dataSheet,
          'total-weight-g': motor.totalWeight * 1000,
          'prop-weight-g': motor.propellantWeight * 1000,
          ...unlessLegacy(req, {
            'burnout-weight-g': round(motor.burnoutWeight * 1000, 2),
            [format.isJSON() ? 'oxidizerVolumeCC' : 'oxidizer-volume-cc']: toCC(motor.oxidizerVolume),
          }),
          delays: motor.delays,
          ...unlessLegacy(req, { 'delay-adjustable': motor.delayAdjustable }),
          'case-info': motor.caseInfo,
          'prop-info': motor.propellantInfo,
          ...unlessLegacy(req, {
            'nozzle-info': motor.nozzleType,
            'nozzle-throat-diameter': toFracMM(motor.nozzleThroatDiameter),
            'nozzle-exit-diameter': toFracMM(motor.nozzleExitDiameter),
          }),
          sparky: motor.sparky,
          'updated-on': motor.updatedAt,
          availability: motor.availability,
        };
        if (format.isJSON())
          info.source_url = fullURL(req, req.helpers.motorLink(mfr, motor));
        return info;
      }));
      format.sourceURL(fullURL(req, '/motors/search.html'));
      respond(req, res, format, errs, request);
    }

    if (queries.length > 0) {
      async.parallel(queries, success(req, res, _results => {
        send();
      }));
    } else
      send();
  });
}

router.get(APIPrefix + 'search.json', function(req, res, _next) {
  doSearch(req, res, new data.JSONFormat());
});
router.post(APIPrefix + 'search.json', jsonParser, function(req, res, _next) {
  doSearch(req, res, new data.JSONFormat());
});
router.get(APIPrefix + 'search.xml', function(req, res, _next) {
  doSearch(req, res, new data.XMLFormat());
});
router.post([APIPrefix + 'search.xml', LegacyPrefix + 'search'], xmlParser, function(req, res, _next) {
  doSearch(req, res, new data.XMLFormat());
});


/*
 * /api/v1/download
 * Download sim files, either as XML or JSON.
 */
function doDownload(req, res, format) {
  const request = api1.getRequest(req, 'download-request');
  const errs = new errors.Collector();

  let wantData = true;
  let wantSamples = false;
  const data = api1.getElement(request, "data");
  if (data != null && data !== 'file') {
    if (data === 'samples') {
      wantData = false;
      wantSamples = true;
    } else if (data === 'both') {
      wantData = true;
      wantSamples = true;
    } else {
      errs(errors.INVALID_QUERY, 'Invalid data value "{1}".', data);
    }
  }

  const maxResults = api1.getMaxResults(request, errs, -1);

  metadata.get(req, function(cache) {
    const query = api1.downloadQuery(request, cache, errs);

    format.root('download-response', (req.isLegacy ? '2014' : '2026') + '/DownloadResponse');

    function send(results) {
      format.elementListFull('results', results.map(simfile => {
        const result = {
          "motor-id": simfile.externalMotorId,
          "simfile-id": simfile.externalId,
          format: simfile.format,
          source: simfile.dataSource,
          license: simfile.license || '',
          ...unlessLegacy(req, {
            // the date NewestFirst sorts by, so it agrees with the order of the results
            'upload-date': simfile.updatedAt,
            'measured-date': simfile.measuredDate?.toISOString(),
          }),
        };
        if (wantData)
          result.data = Buffer.from(simfile.data).toString('base64');
        if (wantSamples) {
          const parsed = parsers.parseData(simfile.format, simfile.data, errors.ignore);
          if (parsed != null) {
            result.samples = parsed.points.map(pt => {
              return {
                time: pt.time,
                thrust: pt.thrust,
              };
            });
          }
        }
        result["info-url"] = req.helpers.simfileLink(simfile);
        result["data-url"] = req.helpers.simfileDownloadLink(simfile);
        if (format.isJSON())
          result.source_url = fullURL(req, result["info-url"]);
        return result;
      }));
      respond(req, res, format, errs, request);
    }

    if (errs.errorCount() > 0) {
      send([]);
      return;
    }

    function run() {
      req.db.SimFile.find(query)
        .sort(guiderun.NewestFirst)
        .populate('_motor')
        .exec(success(req, res, function(simfiles) {
          // have raw simfile results
          if (simfiles.length < 1)
            return send(simfiles);
          if (maxResults > 0 && simfiles.length > maxResults)
            simfiles.splice(maxResults, simfiles.length - maxResults);

          // map output motor and simfile IDs
          if (req.isLegacy) {
            async.parallel([
              function(cb) {
                const motors = simfiles.map(s => s._motor);
                req.db.IntIdMap.map(motors, cb);
              },
              function(cb) {
                req.db.IntIdMap.map(simfiles, cb);
              },
            ], success(req, res, maps => {
              simfiles.forEach((s, i) => {
                s.externalId = maps[1][i];
                s.externalMotorId = maps[0][i];
              });
              send(simfiles);
            }));
          } else {
            simfiles.forEach(s => {
              s.externalId = s._id.toString();
              s.externalMotorId = s._motor._id.toString();
            });
            send(simfiles);
          }
        }));
    }

    // map input motor IDs
    if (req.isLegacy) {
      const ints = [];
      if (query._motor.$in) {
        query._motor.$in.forEach(id => {
          id = api1.intValue(id);
          if (id > 0)
            ints.push(id);
        });
      }
      if (ints.length > 0) {
        req.db.IntIdMap.lookup(req.db.Motor, ints, success(req, res, function(motors) {
          if (motors.length > 0) {
            query._motor = { $in: motors.map(m => m._id) };
            run();
          } else
            send([]);
        }));
      } else
        send([]);
    } else {
      const ids = [];
      if (query._motor.$in) {
        query._motor.$in.forEach(id => {
          try {
            ids.push(mongoose.Types.ObjectId(id));
          } catch (e) {
            // invalid ID; drop from query
          }
        });
      }
      if (ids.length > 0) {
        query._motor = { $in: ids };
        run();
      } else {
        send([]);
      }
    }
  });
}

router.get(APIPrefix + 'download.json', function(req, res, _next) {
  doDownload(req, res, new data.JSONFormat());
});
router.post(APIPrefix + 'download.json', jsonParser, function(req, res, _next) {
  doDownload(req, res, new data.JSONFormat());
});
router.get(APIPrefix + 'download.xml', function(req, res, _next) {
  doDownload(req, res, new data.XMLFormat());
});
router.post([APIPrefix + 'download.xml', LegacyPrefix + 'download'], xmlParser, function(req, res, _next) {
  doDownload(req, res, new data.XMLFormat());
});


/*
 * There is no WWW-Authenticate header, since it would make browsers prompt for a login.
 */
function sendUnauthorized(req, res, format) {
  res.status(401);
  const errs = new errors.Collector();
  errs(errors.INVALID_LOGIN, 'Invalid username/password specified.');
  format.error(errs);
  format.send(res);
}

/*
 * Whether the request is from a page of this site, or not from a browser. Browsers send Origin with any request
 * that lets a page of another site read the response.
 */
function isSameSite(req) {
  const origin = req.header('origin');
  return origin == null || (URL.canParse(origin) && new URL(origin).host === req.header('host'));
}

/*
 * Whether the request was sent without encryption, as the proxy says. Without a proxy, it is only a concern in production.
 */
function isInsecure(req) {
  const forwarded = forwardedProtocol(req);
  return forwarded != null ? forwarded !== 'https' : process.env.NODE_ENV === 'production';
}

/*
 * Find the account a request is about, calling cb with it and whether the caller has proven to be its owner. They
 * have not if there is no password. If the login is wrong, this responds and cb is not called.
 *
 * Old clients send a password over HTTP or in the URL, so those are accepted, but not HTTP Basic login over HTTP.
 *
 * A GET without credentials uses the login of the web site, but only from its own pages, since any site can call
 * the API.
 */
function authenticate(req, res, format, request, cb) {
  const authorization = isInsecure(req) ? undefined : req.header('authorization'),
        { username, password, malformed } = api1.getLogin(request, authorization);
  if (req.method == 'GET' && username == null && !malformed && req.user != null && isSameSite(req)) {
    cb(req.user, true);
  } else if (malformed || username == null) {
    sendUnauthorized(req, res, format);
  } else {
    req.db.Contributor.findOne({ email: username }, success(req, res, function(user) {
      if (user == null) {
        // email not registered
        sendUnauthorized(req, res, format);
      } else if (password == null) {
        cb(user, false);
      } else {
        user.comparePassword(password, success(req, res, function(isMatch) {
          if (isMatch)
            cb(user, true);
          else
            sendUnauthorized(req, res, format);
        }));
      }
    }));
  }
}

/*
 * /api/v1/getrockets
 * Download saved rockets for a contributor (account).
 */
function doGetRockets(req, res, format) {
  const request = api1.getRequest(req, 'getrockets-request');
  const errs = new errors.Collector();

  format.root('getrockets-response', (req.isLegacy ? '2015' : '2020') + '/GetRocketsResponse');

  function query(user, publicOnly) {
    const q = { _contributor: user._id };
    if (publicOnly)
      q.public = true;
    req.db.Rocket.find(q, schema.RocketListFields).exec(success(req, res, function(rockets) {
      function send(rockets) {
        format.elementListFull('results', 'rocket', rockets.map(rocket => {
          const info = {
            id: rocket.externalId,
            name: rocket.name,
          };
          if (!req.isLegacy)
            info.public = rocket.public;

          function m(n, unit) {
            return units.convertUnitToMKS(n, 'length', unit);
          }
          function mm(n, unit) {
            const m = units.convertUnitToMKS(n, 'length', unit);
            if (m == null)
              return;
            return Math.round(m * 1000000) / 1000;
          }
          function kg(n, unit) {
            return units.convertUnitToMKS(n, 'mass', unit);
          }

          info['body-diameter-m'] = m(rocket.bodyDiameter, rocket.bodyDiameterUnit);
          const mount = mounts.launchMount(rocket);
          info['mmt-diameter-mm'] = mm(mount.mmtDiameter, mount.mmtDiameterUnit);
          info['mmt-length-mm'] = mm(mount.mmtLength, mount.mmtLengthUnit);
          if (!req.isLegacy)
            info['mmt-count'] = mount.mmtCount;
          info['weight-kg'] = kg(rocket.weight, rocket.weightUnit);
          if (!req.isLegacy && mount.adapters != null && mount.adapters.length > 0) {
            info.adapters = mount.adapters.map(adapter => {
              return {
                'mmt-diameter-mm': mm(adapter.mmtDiameter, adapter.mmtDiameterUnit),
                'mmt-length-mm': mm(adapter.mmtLength, adapter.mmtLengthUnit),
                'weight-kg': kg(adapter.weight, adapter.weightUnit),
              };
            });
          }
          info.cd = rocket.cd;
          info['guide-length-m'] = m(rocket.guideLength, rocket.guideLengthUnit);
          info.website = rocket.website;
          info.comments = rocket.comments;
          info['created-on'] = rocket.createdAt;
          info['updated-on'] = rocket.updatedAt;
          return info;
        }));
        format.error(errs);
        format.send(res);
      }

      if (req.isLegacy) {
        req.db.IntIdMap.map(rockets, success(req, res, function(ints) {
          if (ints.length != rockets.length)
            return sendError(req, res, new Error('unable to map rocket results to int IDs'));
          for (let i = 0; i < rockets.length; i++)
            rockets[i].externalId = ints[i];
          send(rockets);
        }));
      } else {
        rockets.forEach(r => r.externalId = r._id.toString());
        send(rockets);
      }
    }));
  }

  authenticate(req, res, format, request, (user, isOwner) => query(user, !isOwner));
}

router.get(APIPrefix + 'getrockets.json', function(req, res, _next) {
  doGetRockets(req, res, new data.JSONFormat());
});
router.post(APIPrefix + 'getrockets.json', jsonParser, function(req, res, _next) {
  doGetRockets(req, res, new data.JSONFormat());
});
router.get(APIPrefix + 'getrockets.xml', function(req, res, _next) {
  doGetRockets(req, res, new data.XMLFormat());
});
router.post([APIPrefix + 'getrockets.xml', LegacyPrefix + 'getrockets'], xmlParser, function(req, res, _next) {
  doGetRockets(req, res, new data.XMLFormat());
});


/*
 * /api/v1/saverockets
 * Save defined rockets for a contributor (account).
 */
function doSaveRockets(req, res, format) {
  const request = api1.getRequest(req, 'saverockets-request');
  const errs = new errors.Collector();

  format.root('saverockets-response', '2020/SaveRocketsResponse');

  const results = [];
  function send() {
    format.elementListFull('results', results);
    format.error(errs);
    format.send(res, errs.hasErrors());
  }

  function query(user) {
    req.db.Rocket.find({ _contributor: user._id }).exec(success(req, res, function(existing) {
      req.user = user;
      const upserts = api1.rocketModels(req, request, errs, existing, results);
      if (upserts != null && upserts.length > 0) {
        const saves = [];
        upserts.forEach(upsert => {
          saves.push(function(cb) {
            const wasNew = upsert.isNew;
            upsert.save(function(err, updated) {
              const result = {
                'client-id': upsert.clientId,
                id: upsert.id,
                name: upsert.name,
              };
              if (err) {
                // what is wrong with the rocket is for the caller to fix, but not a database failure
                errs(errors.INVALID_ROCKET, 'Error saving rocket definition: {1}',
                     err instanceof mongoose.Error.ValidationError ? err.message : logFailure(req, err));
                result.status = 'invalid';
              } else {
                result.id = updated._id.toString();
                result.status = wasNew ? 'created' : 'updated';
              }
              cb(null, result);
            });
          });
        });
        async.parallel(saves, success(req, res, saved => {
          saved.forEach(r => results.push(r));
          send();
        }));
      } else {
        // nothing to save
        send();
      }
    }));
  }

  authenticate(req, res, format, request, (user, isOwner) => {
    if (isOwner)
      query(user);
    else
      sendUnauthorized(req, res, format);
  });
}

router.post(APIPrefix + 'saverockets.json', jsonParser, function(req, res, _next) {
  doSaveRockets(req, res, new data.JSONFormat());
});
router.post(APIPrefix + 'saverockets.xml', xmlParser, function(req, res, _next) {
  doSaveRockets(req, res, new data.XMLFormat());
});


/*
 * /api/v1/motorguide
 * Find motors that work for a rocket design.
 */
function doMotorGuide(req, res, format) {
  const request = api1.getRequest(req, 'motorguide-request');
  const errs = new errors.Collector();

  format.root('motorguide-response', (req.isLegacy ? '2014' : '2020') + '/MotorGuideResponse');

  const criteriaInfo = [];
  let criteriaMatches = 0;
  let results = [];
  let okCount = 0, failedCount = 0;
  function send() {
    format.elementListFull('criteria', criteriaInfo, { matches: criteriaMatches });
    format.elementListFull('results', results,
                           { 'ok-count': okCount, 'failed-count': failedCount }, true);
    format.sourceURL(fullURL(req, '/motors/guide.html'));
    respond(req, res, format, errs, request);
  }

  const maxResults = api1.getMaxResults(request, errs);

  metadata.get(req, function(cache) {
    const rocket = api1.guideRocket(req, request, errs);
    const search = api1.searchQuery(request, cache, errs);
    if (rocket == null || errs.hasErrors()) {
      send();
      return;
    }

    const criteria = api1.searchCriteria(request);
    const queries = [];
    criteriaQueries(req, cache, criteria, criteriaInfo, queries);
    async.parallel(queries, success(req, res, _results => {
      req.db.Motor.countDocuments(search).exec(success(req, res, function(matchCount) {
        criteriaMatches = matchCount;
        if (matchCount < 1) {
          send();
          return;
        }
        search.diameter = { $gt: rocket.mmtDiameter - metadata.MotorDiameterTolerance,
                            $lt: rocket.mmtDiameter + metadata.MotorDiameterTolerance };
        search.length = { $lt: rocket.mmtLength + metadata.MotorDiameterTolerance };
        req.db.Motor.find(search)
                    .sort({ totalImpulse: 1 })
                    .exec(success(req, res, function(motors) {
          req.db.SimFile.find({ _motor: { $in: _.pluck(motors, '_id') } })
                        .sort(Object.assign({ _motor: 1 }, guiderun.NewestFirst))
                        .exec(success(req, res, function(simfiles) {
            // for each motor, get what info we can
            const filesFor = guiderun.simfilesByMotor(simfiles);
            motors.forEach(motor => {

              // simulate the newest usable sim file (files are sorted newest first per motor)
              // and apply the same pass/fail rules as the site guide, at the default
              // launch conditions (sea level, 20°C, 15m/s off the guide)
              const judged = guiderun.runMotor(rocket, 1, null, motor, filesFor(motor));
              const simulation = judged.simulation;
              const ttw = judged.thrustWeight;
              const result = {};
              if (judged.reason === 'slow off guide')
                result.status = 'guide-vel';
              else if (judged.reason === 'apogee too low')
                result.status = 'too-low';
              else if (judged.reason === 'thrust:weight')
                result.status = '5-to-1';
              else if (judged.reason != null)
                result.status = judged.reason;
              if (result.status != null) {
                failedCount++;
              } else {
                result.status = 'ok';
                okCount++;
              }

              // set up motor info
              const mfr = cache.manufacturers.byId(motor._manufacturer);
              result['motor-id'] = motor._id.toString();
              result.manufacturer = mfr.name;
              result['manufacturer-abbrev'] = cache.manufacturers.byId(motor._manufacturer).abbrev;
              result.designation = motor.designation;
              result['common-name'] = motor.commonName;
              result['thrust-to-weight'] = ttw;
              result['simulations-run'] = 0;

              // add the simulation info if we have it
              if (simulation != null) {
                result['simulations-run'] = 1;
                result['liftoff-mass'] = simulation.liftoffMass;
                result['burnout-mass'] = simulation.burnoutMass;
                result['liftoff-time'] = simulation.liftoffTime;
                result['burnout-time'] = simulation.burnoutTime;
                result['apogee-time'] = simulation.apogeeTime;
                result['max-acceleration'] = simulation.maxAcceleration;
                result['guide-velocity'] = simulation.guideVelocity;
                result['max-velocity'] = simulation.maxVelocity;
                result['burnout-altitude'] = simulation.burnoutAltitude;
                result['max-altitude'] = simulation.maxAltitude;
                if (judged.optimalDelay != null)
                  result['optimal-delay'] = judged.optimalDelay;
              }

              if (format.isJSON())
                result.source_url = fullURL(req, req.helpers.motorLink(mfr, motor));

              results.push(result);
            });

            // if we have motors that work, drop the failures
            if (okCount > 0)
              results = results.filter(r => r.status === 'ok');
            if (maxResults > 0 && results.length > maxResults)
              results.length = maxResults;

            if (results.length > 0 && req.isLegacy) {
              // map motor IDs
              req.db.IntIdMap.map(motors, success(req, res, function(ints) {
                results.forEach(result => {
                  const index = motors.indexOf(motors.find(m => sameId(m._id, result['motor-id'])));
                  result['motor-id'] = ints[index];
                });
                send();
              }));
            } else {
              send();
            }
          }));
        }));
      }));
    }));
  });
}

router.get(APIPrefix + 'motorguide.json', function(req, res, _next) {
  doMotorGuide(req, res, new data.JSONFormat());
});
router.post(APIPrefix + 'motorguide.json', jsonParser, function(req, res, _next) {
  doMotorGuide(req, res, new data.JSONFormat());
});
router.get(APIPrefix + 'motorguide.xml', function(req, res, _next) {
  doMotorGuide(req, res, new data.XMLFormat());
});
router.post([APIPrefix + 'motorguide.xml', LegacyPrefix + 'motorguide'], xmlParser, function(req, res, _next) {
  doMotorGuide(req, res, new data.XMLFormat());
});

function fullURL(req, path) {
  if (path == null || path === '')
    path = '/';
  if (!/^https?:\/\//i.test(path)) {
    const host = process.env.DOMAIN ?? 'www.thrustcurve.org';
    path = publicProtocol(req) + '://' + host + path;
  }
  return path;
}

// The protocol of the original request, http or https, as the proxy says; undefined without a proxy.
// Each of several proxies may add to the header, the first being the one the client reached.
function forwardedProtocol(req) {
  const proto = req.header('x-forwarded-proto')?.split(',')[0].trim().toLowerCase();
  return proto === 'https' || proto === 'http' ? proto : undefined;
}

// The Node process is reached over HTTP; TLS stops at the proxy, so req.protocol
// stays http on the live site. Citation URLs use the public https origin.
function publicProtocol(req) {
  const proto = forwardedProtocol(req);
  if (proto === 'https' || process.env.NODE_ENV === 'production')
    return 'https';
  return proto || req.protocol || 'http';
}

/*
 * An error thrown by a handler above gets a response in the format of the API, not the error page of the site.
 */
router.use(function(err, req, res, next) {
  if (res.headersSent)
    next(err);
  else
    sendError(req, res, err, err.status);
});

module.exports = router;
