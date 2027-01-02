/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const _ = require('underscore'),
      https = require('https'),
      express = require('express'),
      crypto = require('node:crypto'),
      fileUpload = require('express-fileupload'),
      router = express.Router(),
      errors = require('../lib/errors'),
      metadata = require('../lib/metadata'),
      units = require('../lib/units'),
      context = require('../lib/context'),
      helpers = require('../lib/helpers'),
      { round, toFracMM, fromFracMM, toCC, fromCC } = require('../lib/number'),
      ranking = require('../database/ranking'),
      parsers = require('../simulate/parsers'),
      analyze = require('../simulate/analyze'),
      graphs = require('../render/graphs'),
      guiderun = require('../simulate/guiderun'),
      designfiles = require('../simulate/designfiles'),
      rocketdesign = require('../lib/rocketdesign'),
      locals = require('./locals.js'),
      setCanonical = require('./canonical.js'),
      setDate = require('./setdate.js'),
      authorized = require('./authorized.js'),
      authenticated = require('./authenticated.js'),
      { sameId } = require('../lib/ids');

const MaxViewed = 100,            // maximum recorded in recent views
      LastViewed = MaxViewed / 4; // threshold for de-duping recorded views

const defaults = {
  layout: 'motors',
};

const searchLink = '/motors/search.html';


/*
 * /motors/:mfr/:desig/
 * Specific motor details, renders with motors/details.hbs template.
 */
let classCounts = {}, classHistograms = {};

/*
 * Forget everything kept in memory about motors, after one is saved.
 */
function flushMotors() {
  metadata.flush();
  classCounts = {};
  classHistograms = {};
}

function getClassCount(req, cls, cb) {
  if (Object.hasOwn(classCounts, cls)) {
    cb(classCounts[cls]);
    return;
  }

  req.db.Motor.countDocuments({ impulseClass: cls }, req.success(function(count) {
    classCounts[cls] = count;
    cb(count);
  }));
}

/*
 * Conditions for the motor a page address names, by either designation.
 */
function namedMotor(desig) {
  return { $or: [{ designation: desig }, { altDesignation: desig }] };
}

function getMotor(req, res, parents, redirect, cb) {
  req.db.Manufacturer.findOne({ abbrev: req.params.mfr }, req.success(function(manufacturer) {
    if (manufacturer == null) {
      if (redirect)
        res.redirect(303, searchLink);
      else
        res.status(404).send('unknown manufacturer abbreviation ' + req.params.mfr);
    }
    else {
      let q = req.db.Motor.findOne({ _manufacturer: manufacturer._id, ...namedMotor(req.params.desig) });
      if (parents)
        q = q.populate('_relatedMfr _certOrg');
      q.exec(req.success(function(motor) {
        const notFound = () => {
          if (redirect)
            res.redirect(303, searchLink);
          else
            res.status(404).send('unknown motor designation ' + req.params.desig);
        };
        if (motor == null && req.method === 'GET')
          redirectFromRelated(req, res, manufacturer, req.params.desig, 3, notFound);
        else if (motor == null)
          notFound();
        else {
          // count all the motors in this class
          getClassCount(req, motor.impulseClass, function(classCount) {
            req.db.MotorCert.countDocuments({ _motor: motor._id }, req.success(function(certCount) {
              cb(motor, manufacturer, { classCount, certCount });
            }));
          });
        }
      }));
    }
  }));
}

/*
 * Redirect permanently to the motor that matches these conditions, under its manufacturer and primary
 * designation. This keeps the query and the page within the motor, which is what follows this many parts
 * of the requested path. Calls notFound if there is no such motor.
 */
function redirectToMotor(req, res, conditions, parts, notFound) {
  req.db.Motor.findOne(conditions).populate('_manufacturer').exec(req.success(function(motor) {
    if (motor == null || motor._manufacturer == null) {
      notFound();
      return;
    }
    const [, path, query] = /^([^?]*)(.*)$/.exec(req.originalUrl);
    const page = path.split('/').slice(parts + 1).join('/');
    res.redirect(301, helpers.motorLink(motor) + page + query);
  }));
}

/*
 * A motor moved to the brand it is sold under keeps its maker as the related manufacturer, so
 * links that name the maker redirect to the motor under its own. Calls notFound otherwise.
 */
function redirectFromRelated(req, res, related, desig, parts, notFound) {
  redirectToMotor(req, res, { _relatedMfr: related._id, ...namedMotor(desig) }, parts, notFound);
}

function recordView(req, motor, source) {
  // don't record bot views
  if (req.isBot())
    return;

  // don't record multiple views in quick succession
  let seen = false;
  if (req.session.motorsViewed == null)
    req.session.motorsViewed = [];
  else {
    const i = req.session.motorsViewed.indexOf(motor._id.toString());
    if (i >= 0) {
      req.session.motorsViewed.splice(i, 1);
      seen = i < LastViewed;
    }
    if (req.session.motorsViewed.length >= MaxViewed)
      req.session.motorsViewed.length = MaxViewed - 1;
  }
  req.session.motorsViewed.splice(0, 0, motor._id.toString());
  req.session.touch();
  if (seen)
    return;

  // guess source if possible
  if (source == null) {
    if (req.query && req.query.source && req.db.schema.MotorViewSourceEnum.indexOf(req.query.source) >= 0)
      // check query parameter (from redirect)
      source = req.query.source;
    else {
      // check referring page to determine source
      const ref = req.header('Referer');
      if (ref) {
        if (/manufacturers\/.*motors\.html/.test(ref))
          source = 'manufacturer';
        else if (/motors\/search\.html/.test(ref))
          source = 'search';
        else if (/motors\/guide\.html/.test(ref))
          source = 'guide';
        else if (/motors\/browser\.html/.test(ref))
          source = 'browser';
        else if (/motors\/popular\.html/.test(ref))
          source = 'popular';
        else if (/mystuff\/favorites\.html/.test(ref))
          source = 'favorite';
        else if (/updates\.html/.test(ref))
          source = 'updates';
      }
    }
  }

  // record this view
  const view = new req.db.MotorView({
    _motor: motor._id,
    _contributor: req.user ? req.user._id : undefined,
    source: source
  });
  // the page does not need this, but an unhandled rejection would stop the server
  req.db.MotorView.create(view).catch(err => console.error('unable to record motor view', err));
}

const MOTORCATO = 'https://www.motorcato.org';

router.get('/motors/:mfr/:desig/', function(req, res, next) {
  getMotor(req, res, true, true, function(motor, manufacturer, info) {
    req.db.SimFile.find({ _motor: motor._id }, undefined, { sort: guiderun.NewestFirst }).populate('_contributor').exec(req.success(function(simfiles) {
      req.db.MotorNote.find({ _motor: motor._id }, undefined, { sort: { updatedAt: -1 } }).populate('_contributor').exec(req.success(function(notes) {
        // record the motor view
        recordView(req, motor);

        // calculate initial thrust
        let initialThrust;
        if (simfiles.length > 0) {
          initialThrust = 0;
          let n = 0;
          for (let i = 0; i < simfiles.length; i++) {
            const parsed = parsers.parseData(simfiles[i].format, simfiles[i].data, new errors.Collector());
            if (parsed != null) {
              const stats = analyze.stats(parsed, null);
              if (stats != null && stats.initialThrust > 0) {
                initialThrust += stats.initialThrust;
                n++;
              }
            }
          }
          if (n > 1)
            initialThrust /= n;
        }

        // edit link on notes
        notes.forEach(n => {
          n.editNoteLink = '/notes/motor/' + n._id + '/edit.html';
        });

        const details = locals(req, defaults, {
          path: req.helpers.motorLink(manufacturer, motor),
          title: req.helpers.motorFullName(manufacturer, motor),
          manufacturer: manufacturer,
          motor: motor,
          certified: motor._certOrg != null && motor._certOrg.abbrev != 'UNC',
          simfiles: simfiles,
          initialThrust: initialThrust,
          notes: notes,
          classCount: info.classCount,
          isCompare: info.classCount >= 5,
          certCount: info.certCount,
          hasCerts: info.certCount > 0,
          isReloadCase: motor.type == 'reload' && motor.caseInfo,
          editLink: req.helpers.motorLink(manufacturer, motor) + 'edit.html',
          certLink: req.helpers.motorLink(manufacturer, motor) + 'cert.html',
          addCertLink: req.helpers.motorLink(manufacturer, motor) + 'addcert.html',
          addNoteLink: '/notes/motor/' + motor._id + '/add.html',
        });
        if (!motor.isp && motor.totalImpulse > 0 && motor.propellantWeight > 0)
          details.ispEst = motor.totalImpulse / (motor.propellantWeight * 9.8);
        if (motor.propellantWeight && motor.totalWeight)
          details.massFrac = motor.propellantWeight / motor.totalWeight;
        if (simfiles.length > 0)
          details.thrustCurveLink = req.helpers.motorLink(manufacturer, motor) + 'thrustcurve.svg';

        // find rockets this motor fits, then MESS, then render
        metadata.getMotorMyRockets(req, motor, rockets => {
          const motorLink = req.helpers.motorLink(manufacturer, motor);
          if (rockets && rockets.length > 0) {
            // pick and parse the motor's curve once; each rocket only re-runs the flight sim
            const chosen = guiderun.representativeDataFile(motor, simfiles);
            const curve = chosen && chosen.data;
            const motorId = motor._id.toString().toLowerCase();
            rockets.forEach(rocket => {
              const run = guiderun.guideOneMotor(rocket, motor, curve);
              rocket.pass = run.pass;
              rocket.fail = run.fail;
              rocket.reason = run.reason;
              rocket.altitude = run.simulation == null ? undefined : run.simulation.maxAltitude;
              rocket.velocity = run.simulation == null ? undefined : run.simulation.maxVelocity;
              rocket.detailsLink = motorLink + 'rocket/' + rocket._id;
              // MMRocket Sim: store the /describe link, then append &motor=<id> at click time
              if (rocket.designFile != null && rocket.designFile.mmrsimShareLink)
                rocket.mmrsimLink = rocket.designFile.mmrsimShareLink + '&motor=' + motorId;
              // the design file itself, rewritten to fly this motor
              Object.assign(rocket, designWithMotorLinks(motorLink, rocket));
            });
            details.rockets = rockets;
          }

          function finish() {
            if (req.user) {
              // check if this is a favorite motor
              details.username = req.user.name;
              details.addFavoriteLink = '/mystuff/addfavorite.html?motor=' + motor._id;
              details.removeFavoriteLink = '/mystuff/removefavorite.html?motor=' + motor._id;
              req.db.FavoriteMotor.findOne({ _contributor: req.user._id, _motor: motor._id }, req.success(function(favorite) {
                details.favorite = favorite;
                res.render('motors/details', details);
              }));
            } else {
              // render the motor details (no user)
              res.render('motors/details', details);
            }
          }

          // get MESS status
          const url = (MOTORCATO + '/api/1/motor?manufacturer=' + encodeURIComponent(manufacturer.name) +
                     '&motor=' + motor.commonName);
          const get = https.get(url, res => {
            if (res.statusCode != 200)
              return finish();
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
              try {
                const json = JSON.parse(data);
                if (json != null && json.result != null) {
                  details.mess = {
                    failureCount: json.result.failureCount,
                    searchUrl: MOTORCATO + json.result.searchURL,
                    reportUrl: (MOTORCATO + '/report?manufacturer=' +
                                encodeURIComponent(json.result.manufacturer) +
                                '&motor=' + encodeURIComponent(json.result.motor) +
                                '&type=' + encodeURIComponent(motor.type)),
                  };
                  if (req.user != null) {
                    details.mess.reportUrl += ('&name=' + encodeURIComponent(req.user.name) +
                                               '&email=' + encodeURIComponent(req.user.email));
                  }
                }
              } catch (e) {}
              finish();
            });
          });
          get.on('error', e => finish())
             .end();
        });
      }));
    }));
  });
});
router.get('/motorsearch.jsp', function(req, res, next) {
  const id = req.query.id;
  if (id && /^[1-9][0-9]*$/.test(id)) {
    // old-style MySQL row ID; go to motor details
    req.db.Motor.findOne({ migratedId: parseInt(id) }).populate('_manufacturer').exec(req.success(function(result) {
      if (result)
        res.redirect(301, req.helpers.motorLink(result));
      else
        res.redirect(303, searchLink);
    }));
  } else {
    res.redirect(301, searchLink);
  }
});

router.get('/motors/:mfr/:desig/rocket/:rocketId', authenticated, function(req, res, next) {
  if (!req.db.isId(req.params.rocketId)) {
    res.status(404).send();
    return;
  }
  getMotor(req, res, true, true, function(motor, manufacturer) {
    req.db.Rocket.findOne({ _id: req.params.rocketId, _contributor: req.user._id }, req.success(function(rocket) {
      if (rocket == null) {
        res.status(404).send();
        return;
      }
      req.db.SimFile.find({ _motor: motor._id }, undefined, { sort: guiderun.NewestFirst }).exec(req.success(function(simfiles) {
        const run = guiderun.guideOneMotor(rocket, motor, simfiles);
        run.motor = motor;
        run.manufacturer = manufacturer;
        run.rocket = rocket;
        res.render('guide/details', locals(req, defaults, Object.assign({
          title: 'Motor Guide Run Details',
          rocket: rocket,
          motor: motor,
          manufacturer: manufacturer,
          run: run,
          hasDeployDelay: guiderun.hasDeployDelay(run),
          rocketLink: '/mystuff/rocket/' + rocket._id + '/',
        }, designWithMotorLinks(req.helpers.motorLink(manufacturer, motor), rocket))));
      }));
    }));
  });
});

// designAppLink and designAppName for a rocket whose design file can be rewritten
// to fly this motor (see designfiles.canAddMotor)
function designWithMotorLinks(motorLink, rocket) {
  const file = rocket && rocket.designFile;
  if (file == null || !designfiles.canAddMotor(file.format))
    return {};
  return {
    designAppLink: motorLink + 'rocket/' + rocket._id + '/design',
    designAppName: file.format,
  };
}

/*
 * /motors/:mfr/:desig/rocket/:rocketId/design
 * Download the rocket's design file with its motors replaced by this one.
 */
router.get('/motors/:mfr/:desig/rocket/:rocketId/design', function(req, res, next) {
  if (!req.db.isId(req.params.rocketId)) {
    res.status(404).send();
    return;
  }
  getMotor(req, res, false, false, function(motor, manufacturer) {
    req.db.Rocket.findOne({ _id: req.params.rocketId }, req.success(function(rocket) {
      const file = rocket && rocket.designFile;
      if (file == null || file.content == null || !designfiles.canAddMotor(file.format)) {
        res.status(404).send();
        return;
      }
      const isOwner = req.user != null && sameId(req.user._id, rocket._contributor);
      if (!rocket.public && !isOwner) {
        res.status(403).send();
        return;
      }

      function send(simfiles) {
        const download = rocketdesign.motorDownload(rocket, manufacturer, motor, simfiles);
        if (download.status != null) {
          res.status(download.status).type('text/plain').send(download.message || '');
          return;
        }
        res.attachment(download.name).type(download.type).send(download.content);
      }
      const dataFormat = rocketdesign.engineDataFormat(rocket);
      if (dataFormat != null) {
        req.db.SimFile.find({ _motor: motor._id, format: dataFormat }, undefined, { sort: guiderun.NewestFirst })
          .exec(req.success(send));
      } else {
        send([]);
      }
    }));
  });
});

router.get('/motors/:mfr/:desig/thrustcurve.svg', function(req, res, next) {
  getMotor(req, res, true, true, function(motor, manufacturer) {
    req.db.SimFile.find({ _motor: motor._id }, undefined, { sort: guiderun.NewestFirst }).exec(req.success(function(simfiles) {
      const chosen = guiderun.representativeDataFile(motor, simfiles);
      const data = chosen && chosen.data;
      if (data == null) {
        res.status(400).send('no simfiles to graph');
        return;
      }

      let unit;
      if (req.query && req.query.unit)
        unit = req.query.unit;
      setCanonical(res, helpers.motorLink(manufacturer, motor) + 'thrustcurve.svg');
      graphs.sendThrustCurve(res, {
        data,
        width: 750,
        height: 450,
        unit: unit,
      });
    }));
  });
});

function getHistogram(req, cls, stat, cb) {
  const key = cls + ':' + stat;
  if (Object.hasOwn(classHistograms, key)) {
    cb(classHistograms[key]);
    return;
  }

  const q = { impulseClass: cls };
  q[stat] = { $gt: 0 };
  req.db.Motor.find(q, '_id ' + stat, req.success(function(all) {
    // too few motors to compare against
    let histogram = null;
    if (all.length >= 3) {
      histogram = graphs.histogramOf(all.map(m => m[stat]), all.length >= 50 ? 10 : 5) || null;
      if (histogram != null) {
        histogram.cls = cls;
        histogram.stat = stat;
      }
    }
    classHistograms[key] = histogram;
    cb(histogram);
  }));
}

router.get('/motors/:mfr/:desig/compare.svg', function(req, res, next) {
  // determine the motor statistic
  if (!req.query.stat) {
    res.status(404).send('motor statistic not specified');
    return;
  }

  let stat;
  if (req.query.stat == 'impulse')
    stat = 'totalImpulse';
  else if (req.query.stat == 'thrust')
    stat = 'avgThrust';
  else if (req.query.stat == 'burn')
    stat = 'burnTime';
  else
    stat = req.query.stat;
  if (!Object.hasOwn(req.db.Motor.schema.paths, stat)) {
    res.status(404).send('unknown motor statistic ' + stat);
    return;
  }

  let format;
  if (stat == 'totalImpulse')
    format = function(v) { return units.formatPrefFromMKS(v, 'force', false) + 's'; };
  else if (/Thrust/.test(stat))
    format = function(v) { return units.formatPrefFromMKS(v, 'force', false); };
  else if (stat == 'burnTime')
    format = helpers.formatDuration;
  else
    format = function(v) { return v.toFixed(); };

  // load this motor
  getMotor(req, res, false, false, function(primary, manufacturer) {
    // get the histogram for this impulse class and stat
    getHistogram(req, primary.impulseClass, stat, function(histogram) {
      if (histogram == null) {
        res.status(404).send('too little data for ' + stat);
        return;
      }
      setCanonical(res, helpers.motorLink(manufacturer, primary) + 'compare.svg?stat=' + stat);
      graphs.sendHistogram(res, {
        histogram,
        primary: primary[stat],
        format: format,
      });
    });
  });
});


/*
 * The link for a search with these parameters, but for motors of any availability.
 */
function allAvailabilityLink(params) {
  const entries = Object.entries({ ...params, availability: 'all' });
  return searchLink + '?' + new URLSearchParams(entries.flatMap(([k, v]) => [v].flat().map(e => [k, e])));
}

/*
 * /motors/search.html
 * General motor search, renders with motors/search.hbs template. Numeric values are read by
 * metadata.parseSearchRange: a repeated value is a range, either end of which may be blank.
 * For length, a value that is not repeated is the maximum.
 *
 * Fields with units (see metadata.SearchUnitTypes) are given in the stored MKS units, except that a length over 10 is
 * taken as millimeters, unless a "<type>Unit" parameter such as forceUnit=lbf names other units. The form sends the
 * preferred units this way and shows values again in them, so a search link means the same for everyone.
 *
 * Without an availability, only available motors are found; but if there is quick search text and it finds none of those,
 * the others are shown, and if it finds both, the page says how many are left out.
 */
function doSearch(req, res, params) {
  metadata.getPropellantInfo(req, function(propInfo) {
    metadata.getMotors(req, function(all, available) {
      const query = {},
          sort = { totalImpulse: 1, designation: 1 };

      const original = params;
      params = _.extend({}, params);
      const typed = typeof params.text === 'string' ? params.text.trim() : undefined;
      let correction, designation, ignored, size;
      if (typed) {
        // words of the quick search text that name criteria become those parameters, unless already given
        const parsed = metadata.ignoreUnknownWords(metadata.parseSearchText(typed, all), all, propInfo);
        const isGiven = k => [k, k === 'manufacturer' ? 'mfr' : undefined]
          .some(n => n != null && params[n] != null && params[n] !== '');
        if (!isGiven('manufacturer'))
          correction = parsed.correction;
        if (!isGiven('commonName'))
          ({ designation, size } = parsed);
        Object.entries(parsed.criteria)
          .filter(([k]) => !isGiven(k))
          .forEach(([k, v]) => { params[k] = v; });
        params.text = parsed.text;
        ignored = parsed.ignored;
      }
      // the units of the numeric values, by unit type, where named by a "<type>Unit" parameter
      const givenUnits = {};
      let failed = false;
      new Set(Object.values(metadata.SearchUnitTypes)).forEach(type => {
        const label = params[type + 'Unit'];
        delete params[type + 'Unit'];
        if (typeof label == 'string' && label.trim() !== '') {
          givenUnits[type] = units[type].get(label.trim());
          if (givenUnits[type] == null)
            failed = true;
        }
      });

      // how to read a numeric parameter in the units given and show it again in the preferred ones
      const rangeOptions = k => {
        const type = metadata.SearchUnitTypes[k];
        if (type == null)
          return {};
        return { toStored: givenUnits[type]?.toMKS, toShown: units.getUnitPref(type).fromMKS };
      };

      // the preferred units, in which the form takes values
      const formUnits = {
        length: units.getUnitPref('length').label,
        force: units.getUnitPref('force').label,
      };

      let hasParams = false;
      let isFresh = true;
      let keys = Object.keys(params);
      if (keys.length > 0)
        isFresh = false;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const given = params[k];
        let v = given;
        if (v == null) {
          delete params[k];
          continue;
        }
        let a;
        if (Array.isArray(v)) {
          a = v.filter(e => e.trim() !== '');
          if (a.length == 0) {
            delete params[k];
            continue;
          }
          v = params[k] = a[0].trim();
          if (a.length == 1)
            a = undefined;
        } else {
          v = v.trim();
          if (v === '') {
            delete params[k];
            continue;
          }
        }

        if (k == 'manufacturer' || k == 'mfr') {
          // motors of any of several
          const mfrs = (a || [v]).map(name => all.manufacturers.byName(name.trim()));
          if (mfrs.every(m => m != null))
            query._manufacturer = a ? { $in: _.map(mfrs, '_id') } : mfrs[0]._id;
          else
            failed = true;
          if (a)
            params[k] = a;

        } else if (k == 'relatedMfr') {
          const m = all.allManufacturers.byName(v);
          if (m != null)
            query._relatedMfr = m._id;
          else
            failed = true;

        } else if (k == 'certOrg' || k == 'cert') {
          const m = all.certOrgs.byName(v);
          if (m != null)
            query._certOrg = m._id;
          else
            failed = true;

        } else if (k == 'designation') {
          v = metadata.toDesignation(v);
          query.$or = [
            { designation: v },
            { altDesignation: v },
          ];

        } else if (k == 'commonName') {
          v = metadata.toCommonName(v);
          if (v != null)
            Object.assign(query, metadata.commonNameCondition(v, size));
          else
            failed = true;

        } else if (k == 'name') {
          const designation = metadata.toDesignation(v), commonName = metadata.toCommonName(v);
          query.$or = [
            { designation },
            { altDesignation: designation },
            ...(commonName == null ? [] : [{ commonName }, { altName: commonName }]),
          ];

        } else if (k == 'diameter') {
          let min = 9e9, max = 0;
          if (a) {
            a.forEach(function(v) {
              v = parseFloat(v);
              if (v > 0) {
                if (v > 1)
                  v /= 1000;
                min = Math.min(v, min);
                max = Math.max(v, max);
              } else
                failed = true;
            });
          } else {
            v = parseFloat(v);
            if (v > 0) {
              if (v > 1)
                v /= 1000;
              min = max = v;
            } else
              failed = true;
          }
          query.diameter = metadata.diameterCondition(min, max);

        } else if (k == 'impulseClass') {
          v = metadata.toImpulseClass(v);
          query.impulseClass = v;

        } else if (k == 'length') {
          // values over 10 are taken as millimeters (no motor is 10m long); a lone value is the maximum
          const options = rangeOptions(k);
          const range = metadata.parseSearchRange(given, {
            ...options,
            single: 'max',
            toStored: options.toStored || (n => n > 10 ? n / 1000 : n),
            tolerance: () => metadata.MotorDiameterTolerance,
          });
          if (range) {
            query.length = range.condition;
            params.length = range.shown;
          } else
            failed = true;

        } else if (k == 'text') {
          // whatever parseSearchText did not recognize
          Object.assign(query, metadata.textCondition(v, propInfo));

        } else if (k == 'availability') {
          if (v == 'available')
            query.availability = { $in: req.db.schema.MotorAvailableEnum };
          else if (v == 'all')
            ; // no restriction
          else
            query.availability = v;

        } else if (k == 'sparky') {
          if (v == 'regular' || v == 'false')
            query.sparky = false;
          else if (v == 'sparky' || v == 'true')
            query.sparky = true;

        } else if (k == 'class1') {
          if (v == 'true' || v == 'on' || v == 'class1')
            query.propellantWeight = { $lte: 0.125 };
          else if (v == 'false' || v == 'off' || v == 'regular')
            query.propellantWeight = { $gt: 0.125 };

        } else if (k == 'hazmatExempt') {
          if (v == 'regular' || v == 'false' || v == 'off')
            query.hazmatExempt = false;
          else if (v == 'exempt' || v == 'true' || v == 'on')
            query.hazmatExempt = true;

        } else if (k == 'csfmApproved') {
          if (v == 'unapproved' || v == 'false' || v == 'off')
            query.csfmApproved = false;
          else if (v == 'approved' || v == 'true' || v == 'on')
            query.csfmApproved = true;

        } else if (Object.hasOwn(req.db.Motor.schema.paths, k)) {
          if (req.db.Motor.schema.paths[k].instance == 'Number') {
            const range = metadata.parseSearchRange(given, rangeOptions(k));
            if (range) {
              query[k] = range.condition;
              params[k] = range.shown;
            } else
              failed = true;
          } else {
            query[k] = v;
          }

        } else if (k == 'flameColor' || k == 'smokeColor') {
          // handle later

        } else {
          delete params[k];
        }
      }

      // apply flame and/or smoke color
      if (query.propellantInfo == null && (params.flameColor || params.smokeColor)) {
        const matches = [];
        propInfo.forEach(info => {
          let match = true;
          if (params.flameColor != null && params.flameColor != info.flameColor)
            match = false;
          if (params.smokeColor != null && params.smokeColor != info.smokeColor)
            match = false;
          if (match)
            matches.push(info.name);
        });
        query.propellantInfo = { $in: matches };
      }

      // the criteria as searched, before the form's defaults are filled in below
      const searched = _.omit(params, 'text');

      // see if we have any selective query parameters
      keys = Object.keys(query);
      if (keys.length > 1 || (keys.length == 1 && keys[0] != 'availability'))
        hasParams = true;

      // text with nothing to search for, such as only punctuation, finds nothing
      if (typed && !hasParams)
        failed = true;

      // always initialize radio parameters
      if (!Object.hasOwn(params, 'sparky'))
        params.sparky = 'all';
      if (!Object.hasOwn(params, 'class1'))
        params.class1 = 'all';
      if (!Object.hasOwn(params, 'hazmatExempt'))
        params.hazmatExempt = 'all';
      if (!Object.hasOwn(params, 'csfmApproved'))
        params.csfmApproved = 'all';
      const prefersAvailable = typed && !Object.hasOwn(params, 'availability');
      if (prefersAvailable) {
        params.availability = 'all';
      } else if (!Object.hasOwn(params, 'availability')) {
        params.availability = 'available';
        if (hasParams)
          query.availability = { $in: req.db.schema.MotorAvailableEnum };
      }

      // collect query parameter names
      keys = Object.keys(params);
      let paramNames = '';
      for (let i = 0; i < keys.length; i++) {
        if (i > 0)
          paramNames += ", ";
        paramNames += keys[i].replace(/[A-Z]/, function(l) { return ' ' + l; })
                             .replace(/^[a-z]/, function(l) { return l.toUpperCase(); });
      }

      // set up propellant flame and smoke colors
      function colors(dest, which) {
        const key = which + 'Color';
        const map = new Map();
        propInfo.forEach(info => {
          const v = info[key];
          if (v == null || v === '')
            return;
          let e = map.get(v);
          if (e == null) {
            e = {
              manufacturers: [],
              name: v,
            };
            map.set(v, e);
          }
          const mfr = all.manufacturers.byId(info._manufacturer);
          if (mfr && e.manufacturers.indexOf(mfr.abbrev) < 0)
            e.manufacturers.push(mfr.abbrev);
        });
        map.forEach(e => dest.push(e));
        dest.sort((a, b) => a.name.localeCompare(b.name));
      }
      const flameColors = [], smokeColors = [];
      colors(flameColors, 'flame');
      colors(smokeColors, 'smoke');

      // keep the text people type, but not what crawlers follow
      const recordSearch = matches => {
        if (typed && !req.isBot())
          req.db.SearchLog.record({ text: typed, criteria: searched, matches });
      };

      // only the empty search form is indexed
      if (failed || hasParams)
        res.set('X-Robots-Tag', 'noindex');

      if (failed) {
        recordSearch(0);
        res.render('motors/search', locals(req, defaults, {
          path: '',
          title: 'Search Results',
          correction,
          ignored,
          allMotors: all,
          availableMotors: available,
          flameColors,
          smokeColors,
          params: params,
          multiParams: keys.length > 1,
          paramNames: paramNames,
          formUnits,
          results: [],
          isFresh: isFresh,
          isSearchDone: true,
          isNoneFound: true
        }));
      } else if (hasParams) {
        // perform search
        const motors = found => req.db.Motor.find(found).sort(sort).populate('_manufacturer _relatedMfr');
        const search = { text: params.text, designation };
        const find = (condition, fields, cb) =>
          req.db.Motor.find(condition, fields.join(' ')).lean().exec(req.success(cb));
        const prefer = cb => metadata.preferDesignation(query, search, propInfo, find, cb);
        prefer((found, contradicted) => motors(found).exec(req.success(function(matches) {
          recordSearch(matches.length);
          const availableMatches = prefersAvailable ? matches.filter(motor => motor.isAvailable) : [];
          const results = availableMatches.length > 0 ? availableMatches : matches;
          const hiddenCount = matches.length - results.length;
          if (matches.length == 1 && contradicted.length < 1) {
            // record this as a search view
            recordView(req, matches[0], 'search');

            // redirect to single result
            res.redirect(303, req.helpers.motorLink(matches[0]));
          } else {
            // show multiple search results
            res.render('motors/search', locals(req, defaults, {
              path: '',
              title: 'Search Results',
              correction,
              ignored: [ignored, ...contradicted].filter(word => word).join(' '),
              allMotors: all,
              availableMotors: available,
              flameColors,
              smokeColors,
              params: params,
              multiParams: keys.length > 1,
              paramNames: paramNames,
              formUnits,
              results: results,
              hiddenCount,
              isOneHidden: hiddenCount == 1,
              showAllLink: hiddenCount > 0 ? allAvailabilityLink(original) : undefined,
              isFresh: isFresh,
              isSearchDone: true,
              isNoneFound: results.length < 1
            }));
          }
        })));
      } else {
        // render search page without doing query
        res.render('motors/search', locals(req, defaults, {
          title: 'Attribute Search',
          allMotors: all,
          availableMotors: available,
          flameColors,
          smokeColors,
          params: params,
          multiParams: keys.length > 1,
          paramNames: paramNames,
          formUnits,
          isFresh: isFresh,
          isSearchDone: false
        }));
      }
    });
  });
}

router.get(searchLink, function(req, res, next) {
  doSearch(req, res, req.query);
});
router.get(['/searchpage.jsp', '/search.shtml'], function(req, res, next) {
  res.redirect(301, searchLink);
});
router.get('/cgi-bin/search.pl', function(req, res, next) {
  // minor adjustments to old search
  let query = '';
  Object.keys(req.query).forEach(p => {
    let v = req.query[p];
    if (v == null || v === '' || v === '(all)')
      return;
    if (p === 'class')
      p = 'impulseClass';
    if (p === 'diameter' && /^\d+$/.test(v))
      v = v / 1000;
    query += (query === '' ? '?' : '&') + p + '=' + encodeURIComponent(v);
  });
  res.redirect(301, searchLink + query);
});

router.post(searchLink, function(req, res, next) {
  doSearch(req, res, req.body);
});


/*
 * /motors/missingdata.html
 * Motors without data, renders with motors/missingdata.hbs template.
 */
router.get('/motors/missingdata.html', function(req, res, next) {
  // get the motor IDs that have data files
  req.db.SimFile.distinct('_motor', req.success(function(ids) {
    // now query all available motors with IDs not in this set
    const query = {
      _id: { $nin: ids },
      availability: { $in: req.db.schema.MotorAvailableEnum }
    };
    req.db.Motor.find(query, undefined, { sort: { totalImpulse: 1, designation: 1 } })
                .populate('_manufacturer')
                .exec(req.success(function(results) {
        res.render('motors/missingdata', locals(req, defaults, {
          title: 'Motors Without Data',
          results: results,
        }));
      }));
  }));
});
router.get(['/missingdata.jsp'], function(req, res, next) {
  res.redirect(301, '/motors/missingdata.html');
});


/*
 * /motors/missingstats.html
 * Motors with missing statistics, renders with motors/missingstats.hbs template.
 */
const ignoreStats = ['isp'];

router.get('/motors/missingstats.html', function(req, res, next) {
  const or = [],
      stats = [];

  // find all numeric statistic elements of motors for which we have a minimum valid value
  const keys = Object.keys(req.db.Motor.schema.paths);
  for (let i = 0; i < keys.length; i++) {
    if (ignoreStats.indexOf(keys[i]) >= 0)
      continue;

    const info = req.db.Motor.schema.paths[keys[i]];
    if (info.instance == 'Number' && info.options.min != null) {
      stats.push({
        field: keys[i],
        label: keys[i][0].toUpperCase() + keys[i].substring(1).replace(/([A-Z])/g, ' $1'),
        min: info.options.min,
        missing: 0,
      });

      if (!info.isRequired) {
        const c = {};
        c[info.path] = null;
        or.push(c);
      }

      const c = {};
      c[info.path] = { $lt: info.options.min };
      or.push(c);
    }
  }
  const classStat = {
    field: 'impulseClass',
    label: 'Impulse Class',
    missing: 0,
  };
  stats.push(classStat);
  const caseStat = {
    field: 'caseInfo',
    label: 'Motor Case',
    missing: 0,
  };
  stats.push(caseStat);
  const propellantStat = {
    field: 'propellantInfo',
    label: 'Propellant Type',
    missing: 0,
  };
  stats.push(propellantStat);

  // also make sure impulseClass is set
  or.push({ impulseClass: { $not: { $regex: /^[A-O]$/ } } });

  // search for all available motors with a missing or invalid value for any of those stats
  const query = {
    $or: or,
    availability: { $in: req.db.schema.MotorAvailableEnum }
  };
  req.db.Motor.find(query, undefined, { sort: { totalImpulse: 1, designation: 1 } })
              .populate('_manufacturer')
              .exec(req.success(function(results) {
    for (let i = 0; i < results.length; i++) {
      const motor = results[i];
      const missing = [];
      let names = '';

      const addMissing = function(stat) {
        missing.push(stat.field);
        stat.missing++;

        if (names !== '')
          names += ', ';
        names += stat.label;
      };

      // numeric stats
      for (let j = 0; j < stats.length; j++) {
        const stat = stats[j];
        const v = motor[stat.field];
        if (stat.min > 0 && (v == null || v < stat.min))
          addMissing(stat);
      }

      // other stats
      if (motor.impulseClass !== motor.commonName.replace(/^[^A-Z]*([A-Z]).*$/, '$1'))
        addMissing(classStat);
      if (motor.type == 'reload' && motor.caseInfo == null)
        addMissing(caseStat);
      if (motor.propellantInfo == null)
        addMissing(propellantStat);

      motor.missingStats = missing;
      motor.missingStatNames = names;
    }

    res.render('motors/missingstats', locals(req, defaults, {
      title: 'Motors Missing Statistics',
      allStats: stats,
      missingStats: _.filter(stats, function(s) { return s.missing > 0; }),
      results: results,
    }));
  }));

});
router.get(['/missingstats.jsp'], function(req, res, next) {
  res.redirect(301, '/motors/missingstats.html');
});


/*
 * /motors/popular.html
 * Most popular motors, renders with motors/popular.hbs template, which says so if too few have been viewed to rank.
 */
router.get('/motors/popular.html', function(req, res, next) {
  ranking.build(req.db, req.success(function(ranking) {
    if (ranking == null) {
      res.set('X-Robots-Tag', 'noindex');
      res.render('motors/popular', locals(req, defaults, 'Popular Motors'));
      return;
    }

    const motorIds = [];

    // collect all motors needed
    let p = ranking.overall;
    for (let i = 0; i < p.motors.length; i++) {
      if (motorIds.indexOf(p.motors[i]._motor) < 0)
        motorIds.push(p.motors[i]._motor);
    }
    ranking.categories.forEach(function(p) {
      for (let i = 0; i < p.motors.length; i++) {
        if (motorIds.indexOf(p.motors[i]._motor) < 0)
          motorIds.push(p.motors[i]._motor);
      }
    });

    // get all the motors in one query
    req.db.Motor.find({ _id: { $in: motorIds } }).populate('_manufacturer').exec(req.success(function(motors) {
      // populate motors manually
      function get(id) {
        if (id == null)
          return;
        for (let k = 0; k < motors.length; k++) {
          if (sameId(motors[k]._id, id))
            return motors[k];
        }
      }
      p = ranking.overall;
      for (let i = 0; i < p.motors.length; i++) {
        p.motors[i].motor = get(p.motors[i]._motor);
        p.motors[i].rank = i + 1;
      }
      ranking.categories.forEach(function(p) {
        for (let i = 0; i < p.motors.length; i++) {
          p.motors[i].motor = get(p.motors[i]._motor);
          p.motors[i].rank = i + 1;
        }
      });

      res.render('motors/popular', locals(req, defaults, {
        title: 'Popular Motors',
        asOf: ranking.asOf,
        overall: ranking.overall,
        categories: ranking.categories,
      }));
    }));
  }));
});


/*
 * /motors/recent.html
 * Most recently viewed motors, renders with motors/recent.hbs template.
 */
function extractClasses(motors) {
  return metadata.countClasses(motors).map(cls => ({ ...cls, multi: cls.count > 1 }));
}

router.get('/motors/recent.html', function(req, res, next) {
  if (req.session.motorsViewed && req.session.motorsViewed.length > 0) {
    req.db.Motor.find({ _id: { $in: req.session.motorsViewed } })
                .populate('_manufacturer')
                .exec(req.success(function(motors) {
      // sort and limit length
      for (let i = 0; i < motors.length; i++)
        motors[i].recentOrder = req.session.motorsViewed.indexOf(motors[i]._id.toString());
      motors.sort(function(a, b) {
        return a.recentOrder - b.recentOrder;
      });
      if (motors.length > LastViewed)
        motors.length = LastViewed;

      // suggest classes to compare
      const classes = extractClasses(motors);
      const suggestions = [];
      if (classes.length > 1) {
        for (let i = 0; i < classes.length; i++) {
          if (classes[i].count > 2)
            suggestions.push(classes[i]);
        }
        suggestions.sort(function(a,b) {
          if (a.count != b.count)
            return b.count - a.count;
          return a.letter.localeCompare(b.letter);
        });
        if (suggestions.length > 3)
          suggestions.length = 3;
      }

      res.render('motors/recent', locals(req, defaults, {
        title: 'Recently Viewed',
        motors: motors,
        impulseClasses: classes,
        suggestClasses: suggestions,
      }));
    }));
  } else {
    res.render('motors/recent', locals(req, defaults, {
      title: 'Recently Viewed',
      motors: [],
      impulseClasses: [],
      suggestClasses: [],
    }));
  }
});


/*
 * /motors/compare.html
 * Compare different motors, renders with motors/compare.hbs template.
 */
const comp_impulseBurnTimeImg = '/motors/compare-impulseBurnTime.svg',
      comp_impulseAvgThrustImg = '/motors/compare-impulseAvgThrust.svg',
      comp_thrustCurveImg = '/motors/compare-thrustCurve.svg';

/**
 * Sizes of the comparison graphs, which the page also uses to leave room for them while they load.
 */
const comp_impulseSize = { width: 300, height: 200 },
      comp_thrustCurveSize = { width: 800, height: 500 };

/**
 * Get the motors to compare or merge from the "motors" parameter, which may be repeated or a comma-separated list.
 * Any over the most allowed are ignored.
 */
function chosenMotorIds(req) {
  const { motors } = req.method === 'POST' ? req.body : req.query;
  const ids = typeof motors === 'string' ? motors.trim().split(/ *, */) : motors || [];
  return ids.filter(id => id !== '').slice(0, req.app.locals.maxMotorChoices);
}

function compare(req, res) {
  const ids = chosenMotorIds(req);
  if (ids.length > 0) {
    const oids = [];
    const mids = [];
    ids.forEach(id => {
      if (req.db.isId(id))
        oids.push(id);
      else if (/^[1-9]\d*/.test(id))
        mids.push(id);
    });
    let q;
    if (oids.length > 0 && mids.length > 0) {
      q = { $or: [ { _id: { $in: oids } }, { migratedId: { $in: mids } } ] };
    } else if (mids.length > 0) {
      q = { migratedId: { $in: mids } };
    } else {
      q = { _id: { $in: ids } };
    }
    req.db.Motor.find(q).populate('_manufacturer').exec(req.success(function(motors) {
      const classes = extractClasses(motors);
      let query = '?';

      for (let i = 0; i < motors.length; i++) {
        if (i > 0)
          query += '&';
        query += 'motors=' + motors[i]._id;
      }

      graphs.assignColors(motors);
      res.render('motors/compare', locals(req, defaults, {
        title: 'Compare Motors',
        motors: motors,
        // roughly the order that the curves end
        legend: motors.slice().sort((a, b) => (a.burnTime || 0) - (b.burnTime || 0)),
        impulseClasses: classes,
        multiClasses: classes.length > 1,
        singleClass: classes.length == 1 ? classes[0].letter : undefined,
        impulseBurnTimeImg: comp_impulseBurnTimeImg + query,
        impulseAvgThrustImg: comp_impulseAvgThrustImg + query,
        thrustCurveImg: comp_thrustCurveImg + query,
        impulseSize: comp_impulseSize,
        thrustCurveSize: comp_thrustCurveSize,
        canCompare: motors.length > 1,
      }));
    }));
  } else {
    res.render('motors/compare', locals(req, defaults, {
      title: 'Compare Motors',
      motors: [],
      impulseClasses: [],
      multiClasses: false,
      canCompare: false,
    }));
  }
}
router.get('/motors/compare.html', function(req, res, next) {
  compare(req, res);
});
router.post('/motors/compare.html', function(req, res, next) {
  compare(req, res);
});

router.get(comp_impulseBurnTimeImg, function(req, res, next) {
  const ids = chosenMotorIds(req);
  if (ids.length > 0) {
    req.db.Motor.find({ _id: { $in: ids } }).select('_id commonName impulseClass totalImpulse burnTime').exec(req.success(function(motors) {
      graphs.sendImpulseComparison(res, {
        motors: motors,
        stat: 'burnTime',
        ...comp_impulseSize,
      });
    }));
  } else {
    res.status(400).send('no motors to compare');
  }
});

router.get(comp_impulseAvgThrustImg, function(req, res, next) {
  const ids = chosenMotorIds(req);
  if (ids.length > 0) {
    req.db.Motor.find({ _id: { $in: ids } }).select('_id commonName impulseClass totalImpulse avgThrust').exec(req.success(function(motors) {
      graphs.sendImpulseComparison(res, {
        motors: motors,
        stat: 'avgThrust',
        ...comp_impulseSize,
      });
    }));
  } else {
    res.status(400).send('no motors to compare');
  }
});

router.get(comp_thrustCurveImg, function(req, res, next) {
  const ids = chosenMotorIds(req);
  if (ids.length > 0) {
    req.db.Motor.find({ _id: { $in: ids } }).select('_id commonName burnTime').exec(req.success(function(motors) {
      req.db.SimFile.find({ _motor: { $in: ids } }, undefined, { sort: guiderun.NewestFirst }).exec(req.success(function(simfiles) {
        for (let i = 0; i < motors.length; i++) {
          const chosen = guiderun.representativeDataFile(motors[i], simfiles);
          motors[i].data = chosen && chosen.data;
        }
        graphs.sendThrustCurveComparison(res, {
          motors: motors,
          ...comp_thrustCurveSize,
        });
      }));
    }));
  } else {
    res.status(400).send('no motors to compare');
  }
});


/*
 * /motors/merge.html
 * Merge multiple motors into a single thrust curve.
 */
function merge(req, res, params, submit) {
  delete req.session.mergedId;
  delete req.session.graphData;

  // collect the inputs
  const inputs = [];
  const motorIds = chosenMotorIds(req);
  if (motorIds.length > 0) {
    motorIds.filter(id => req.db.isId(id))
            .forEach(id => inputs.push({ motorId: id, count: 1, offset: 0 }));
  } else {
    const max = req.app.locals.maxMotorChoices;
    const count = Math.min(parseInt(params.count) || max, max);
    for (let i = 0; i <= count; i++) {
      const id = params['motor' + i.toFixed()];
      if (req.db.isId(id)) {
        const count = parseInt(params['count' + i.toFixed()]) || 1;
        const offset = parseFloat(params['offset' + i.toFixed()]) || 0;
        inputs.push({ motorId: id, count, offset });
      }
    }
  }
  inputs.forEach((input, i) => input.n = i + 1);

  // query the motors
  const q = { _id: { $in: inputs.map(i => i.motorId) } };
  req.db.Motor.find(q).populate('_manufacturer').exec(req.success(function(found) {
    const allErrors = [];
    const outputs = {
      title: 'Merge Motors',
      inputs,
      count: inputs.length,
      multiInputs: inputs.length > 1,
      errors: allErrors,
    };
    if (inputs.length < 1 && submit) {
      allErrors.push('No motors selected for merge.');
    }
    const ids = [];
    inputs.forEach(input => {
      input.motor = found.find(m => sameId(m._id, input.motorId));
      if (input.motor == null)
        allErrors.push('Motor ID "' + input.motorId + '" not found.');
      else
        ids.push(input.motor._id);
    });
    if (submit && allErrors.length === 0) {
      req.db.SimFile.find({ _motor: { $in: ids } }, undefined, { sort: guiderun.NewestFirst })
                    .exec(req.success(function(simfiles) {
        inputs.forEach(input => {
          const e = new errors.Collector();
          const chosen = guiderun.representativeDataFile(input.motor, simfiles, e);
          if (chosen) {
            input.file = chosen.file;
            input.info = chosen.data.info;
            input.points = chosen.data.points;
          } else if (e.hasErrors()) {
            e.errors.forEach(info => allErrors.push(input.motor.designation + ': ' + info.message + '.'));
          } else {
            allErrors.push('No simulator file for ' + input.motor.designation + '.');
          }
        });
        if (allErrors.length === 0) {
          const e = function(code, msg) {
            allErrors.push('Merge error: ' + msg + '.');
          };
          outputs.merged = parsers.mergeData(inputs, e);
          if (outputs.merged) {
            const graph = graphs.thrustCurve({
              data: outputs.merged,
              width: 750,
              height: 450,
            });
            req.session.mergedId = crypto.randomUUID();
            if (graph) {
              req.session.mergedGraph = graph.render();
              outputs.curveUrl = '/motors/merged/' + req.session.mergedId + '/curve.svg';
            }
            outputs.simfiles = [];
            parsers.AllFormats.forEach(fmt => {
              const file = fmt.print(outputs.merged);
              if (file) {
                req.session['merged' + fmt.format] = file;
                outputs.simfiles.push({
                  format: fmt.format,
                  url: '/motors/merged/' + req.session.mergedId + '/merged' + fmt.extension,
                });
              }
            });
          }
        }
        res.render('motors/merge', locals(req, defaults, outputs));
      }));
    } else {
      res.render('motors/merge', locals(req, defaults, outputs));
    }
  }));
}

router.get('/motors/merge.html', function(req, res, next) {
  merge(req, res, req.query, req.query.submit == 'true');
});
router.post('/motors/merge.html', function(req, res, next) {
  merge(req, res, req.body, true);
});
router.get('/motors/merged/:id/:file', function(req, res, next) {
  const id = req.params.id;
  if (!/^[a-z0-9-]+$/.test(id) || req.session.mergedId != id) {
    res.status(404).end();
    return;
  }

  const file = req.params.file;
  if (/^[a-z0-9_-]+\.svg$/.test(file) && req.session.mergedGraph) {
    res.type(graphs.SVG)
       .end(req.session.mergedGraph);
    return;
  }
  const fmt = parsers.AllFormats.find(fmt => file.endsWith(fmt.extension));
  if (fmt != null && req.session['merged' + fmt.format]) {
    res.type(fmt.mimeType)
       .set('Content-Disposition', 'attachment; filename="' + file.replace(/^.*\//, '') + '"')
       .end(req.session['merged' + fmt.format]);
    return;
  }
  res.status(404).end();
});


/*
 * /motors/updates.html
 * Recent motor updates, renders with motors/updates.hbs template.
 */
router.get('/motors/updates.html', function(req, res, next) {
  metadata.getManufacturers(req, function(manufacturers) {
    req.db.Motor.find({}, undefined, { sort: { updatedAt: -1 } })
                .select('_manufacturer designation type diameter updatedAt')
                .limit(20)
                .exec(req.success(function(motors) {
      req.db.SimFile.find({}, undefined, { sort: { updatedAt: -1 } })
                    .select('_motor _contributor format updatedAt')
                    .limit(20)
                    .populate('_motor _contributor')
                    .exec(req.success(function(simfiles) {
        // populate the manufacturers
        for (let i = 0; i < motors.length; i++) {
          if (!motors[i].populated('_manufacturer'))
            motors[i]._manufacturer = manufacturers.byId(motors[i]._manufacturer);
        }
        for (let i = 0; i < simfiles.length; i++) {
          if (!simfiles[i]._motor.populated('_manufacturer'))
            simfiles[i]._motor._manufacturer = manufacturers.byId(simfiles[i]._motor._manufacturer);
        }

        res.render('motors/updates', locals(req, defaults, {
          title: 'Recent Updates',
          motors: motors,
          simfiles: simfiles
        }));
      }));
    }));
  });
});
router.get(['/updates.jsp'], function(req, res, next) {
  res.redirect(301, '/motors/updates.html');
});


// Digits after the decimal point kept of a motor's numbers, both shown in the edit form and saved: of those in
// N, Ns and s, and of those in mm and g. Nozzle diameters and oxidizer volume have their own, in lib/number.
const ValueDigits = 3, MMGDigits = 2;

function toMMGS(v) {
  if (v != null)
    return round(v * 1000, MMGDigits);
}

/*
 * /motors/:mfr/:desig/edit.html
 * Edit motor info, renders with motors/edit.hbs template.
 */
router.get('/motors/:mfr/:desig/edit.html', authorized('motors'), function(req, res, next) {
  metadata.get(req, function(caches) {
    if (!req.params.mfr || req.params.mfr == '-') {
      // create a new motor without a manufacturer
      res.render('motors/edit', locals(req, defaults, {
        title: 'New Motor',
        motor: { availability: 'regular' },
        isNew: true,
        submitLink: '/motors/-/new/edit.html',
        manufacturers: caches.manufacturers,
        certOrgs: caches.certOrgs,
        allMotors: caches.allMotors,
        schema: req.db.schema
      }));
      return;
    }

    req.db.Manufacturer.findOne({ abbrev: req.params.mfr }, req.success(function(manufacturer) {
      if (manufacturer != null) {
        req.db.Motor.findOne({ _manufacturer: manufacturer._id, designation: req.params.desig }, req.success(function(motor) {
          if (motor) {
            // convert to mm/g/s
            [ 'avgThrust', 'maxThrust', 'totalImpulse', 'burnTime', 'isp' ].forEach(p => {
              motor[p] = round(motor[p], ValueDigits);
            });
            motor.diameter = toMMGS(motor.diameter);
            motor.length = toMMGS(motor.length);
            motor.totalWeight = toMMGS(motor.totalWeight);
            motor.propellantWeight = toMMGS(motor.propellantWeight);
            motor.burnoutWeight = toMMGS(motor.burnoutWeight);
            motor.oxidizerVolume = toCC(motor.oxidizerVolume);
            motor.nozzleThroatDiameter = toFracMM(motor.nozzleThroatDiameter);
            motor.nozzleExitDiameter = toFracMM(motor.nozzleExitDiameter);

            // edit this data
            res.render('motors/edit', locals(req, defaults, {
              title: 'Edit ' + motor.designation,
              manufacturer: manufacturer,
              motor: motor,
              isEdit: true,
              submitLink: req.helpers.motorLink(manufacturer, motor) + 'edit.html',
              isCreated: req.query.result == 'created',
              isSaved: req.query.result == 'saved',
              isUnchanged: req.query.result == 'unchanged',
              manufacturers: caches.manufacturers,
              certOrgs: caches.certOrgs,
              allMotors: caches.allMotors,
              schema: req.db.schema
            }));
          } else {
            // create a new motor for this manufacturer
            res.render('motors/edit', locals(req, defaults, {
              title: 'New Motor',
              manufacturer: manufacturer,
              motor: {
                _manufacturer: manufacturer._id,
                availability: 'regular',
              },
              isNew: true,
              submitLink: '/motors/' + encodeURIComponent(manufacturer.abbrev) + '/new/edit.html',
              manufacturers: caches.manufacturers,
              certOrgs: caches.certOrgs,
              allMotors: caches.allMotors,
              schema: req.db.schema
            }));
          }
        }));
      } else {
        res.redirect(303, '/manufacturers/');
      }
    }));
  });
});

// Parse a number and convert it to the value stored, which is undefined unless still positive after rounding.
function parsePositive(s, toStored) {
  const n = toStored(parseFloat(s));
  if (Number.isFinite(n) && n > 0)
    return n;
}

function parseValue(s) {
  return parsePositive(s, n => round(n, ValueDigits));
}

function parseMMGS(s) {
  return parsePositive(s, n => round(n / 1000, MMGDigits + 3));
}

function doSubmit(req, res, motor) {
  let isNew = false, isChanged = false;

  if (motor == null) {
    motor = {};
    isNew = true;
  }

  // non-numeric values
  [ '_manufacturer',
    '_relatedMfr',
    '_certOrg',
    'designation',
    'altDesignation',
    'commonName',
    'altName',
    'impulseClass',
    'type',
    'delays',
    'certDesignation',
    'caseInfo',
    'propellantInfo',
    'nozzleType',
    'dataSheet',
    'availability',
  ].forEach(function(p) {
    if (req.hasBodyProperty(p)) {
      const s = req.body[p].trim();
      if (s === '') {
        if (motor[p] != null) {
          motor[p] = undefined;
          isChanged = true;
        }
      } else {
        if (motor[p] == null || req.body[p] != motor[p].toString()) {
          motor[p] = req.body[p];
          isChanged = true;
        }
      }
    }
  });
  if (!req.hasBodyProperty('impulseClass') && motor.commonName != null) {
    const cls = motor.commonName.replace(/^(1\/[248])?([A-O]).*$/, '$2');
    if (cls.length == 1 && motor.impulseClass != cls) {
      motor.impulseClass = cls;
      isChanged = true;
    }
  }

  if (setDate(req, motor, 'certDate'))
    isChanged = true;

  // numeric values
  [ 'avgThrust',
    'maxThrust',
    'totalImpulse',
    'burnTime',
    'isp',
  ].forEach(function(p) {
    if (req.hasBodyProperty(p)) {
      const s = req.body[p].trim();
      if (s === '') {
        if (motor[p] != null) {
          motor[p] = undefined;
          isChanged = true;
        }
      } else {
        const n = parseValue(s);
        if (n != motor[p]) {
          motor[p] = n;
          isChanged = true;
        }
      }
    }
  });

  // numeric values, convert mm/g/s
  [ 'diameter',
    'length',
    'totalWeight',
    'propellantWeight',
    'burnoutWeight',
  ].forEach(function(p) {
    if (req.hasBodyProperty(p)) {
      const s = req.body[p].trim();
      if (s === '') {
        if (motor[p] != null) {
          motor[p] = undefined;
          isChanged = true;
        }
      } else {
        const n = parseMMGS(s);
        if (n != motor[p]) {
          motor[p] = n;
          isChanged = true;
        }
      }
    }
  });

  // nozzle diameters, entered in mm to 0.01, and oxidizer volume, in cc to 0.1
  Object.entries({
    nozzleThroatDiameter: fromFracMM,
    nozzleExitDiameter: fromFracMM,
    oxidizerVolume: fromCC,
  }).forEach(function([p, toStored]) {
    if (req.hasBodyProperty(p)) {
      const n = parsePositive(req.body[p], toStored);
      if (n != motor[p]) {
        motor[p] = n;
        isChanged = true;
      }
    }
  });

  // boolean values
  [ 'delayAdjustable',
    'sparky',
    'hazmatExempt',
    'csfmApproved',
  ].forEach(function(p) {
    if (req.hasBodyProperty(p)) {
      const s = req.body[p].trim();
      const b = s > 0 || s == 'true' || s == 'on';
      if (b !== motor[p]) {
        motor[p] = b;
        isChanged = true;
      }
    } else if (req.hasBodyProperty(p + '-present')) {
      if (motor[p] !== false) {
        motor[p] = false;
        isChanged = true;
      }
    }
  });

  req.db.Manufacturer.findOne({ _id: motor._manufacturer }, req.success(function(manufacturer) {
    let url;
    if (manufacturer)
      url = '/motors/' + encodeURIComponent(manufacturer.abbrev) + '/' + encodeURIComponent(motor.designation) + '/edit.html';
    else
      url = '/motors/-/' + encodeURIComponent(motor.designation) + '/edit.html';
    if (isNew) {
      req.db.Motor.create(new req.db.Motor(motor), req.success(function(updated) {
        flushMotors();
        res.redirect(303, url + '?result=created');
      }));
    } else {
      if (isChanged) {
        motor.save(req.success(function(updated) {
          flushMotors();
          res.redirect(303, url + '?result=saved');
        }));
      } else {
        res.redirect(303, url + '?result=unchanged');
      }
    }
  }));
}

router.post('/motors/:mfr/:desig/edit.html', authorized('motors'), function(req, res, next) {
  if (req.db.isId(req.body._id)) {
    // edit existing motor
    req.db.Motor.findOne({ _id: req.body._id }, req.success(function(motor) {
      if (motor == null)
        res.redirect(303, searchLink);
      else
        doSubmit(req, res, motor);
    }));
  } else {
    // add new motor
    doSubmit(req, res);
  }
});

/*
 * /motors/:mfr/:desig/cert.html
 * View certification documents.
 */
router.get('/motors/:mfr/:desig/cert.html', function(req, res, next) {
  getMotor(req, res, false, false, function(motor, manufacturer) {
    req.db.MotorCert.find({ _motor: motor._id }, undefined, { sort: { certDate: -1 } })
                    .populate('_contributor _certOrg')
                    .exec(req.success(function(certs) {
      let added;
      if (req.query && req.query.added) {
        certs.forEach(cert => {
          if (sameId(cert._id, req.query.added)) {
            cert.added = true;
            added = cert;
          }
        });
      }
      if (certs.length < 1)
        res.set('X-Robots-Tag', 'noindex');
      res.render('motors/cert', locals(req, defaults, {
        path: req.helpers.motorLink(manufacturer, motor) + 'cert.html',
        title: req.helpers.motorFullName(manufacturer, motor) + ' Certification',
        manufacturer: manufacturer,
        motor: motor,
        certs: certs,
        certCount: certs.length,
        hasCerts: certs.length > 0,
        added: added,
        motorLink: req.helpers.motorLink(manufacturer, motor),
        addCertLink: req.helpers.motorLink(manufacturer, motor) + 'addcert.html',
      }));
    }));
  });
});

router.get('/motors/:mfr/:desig/addcert.html', authorized('motors'), function(req, res, next) {
  metadata.get(req, function(caches) {
    getMotor(req, res, false, false, function(motor, manufacturer) {
      res.render('motors/addcert', locals(req, defaults, {
        title: 'Upload Certification Doc.',
        manufacturer: manufacturer,
        motor: motor,
        certOrgs: caches.certOrgs.filter(o => o.abbrev != 'UNC'),
        isErrors: false,
        submitLink: req.helpers.motorLink(manufacturer, motor) + 'addcert.html',
      }));
    });
  });
});

function upload() {
  return context.keep(fileUpload({
    limits: { fileSize: 500000 },
    abortOnLimit: true,
    debug: false,
  }));
}

router.post('/motors/:mfr/:desig/addcert.html', authorized('motors'), upload(), function(req, res, next) {
  metadata.get(req, function(caches) {
    getMotor(req, res, false, false, function(motor, manufacturer) {
      let certOrg, isErrors = false;
      if (!req.hasBodyProperty("certOrg") || (certOrg = caches.certOrgs.byId(req.body.certOrg)) == null)
        isErrors = true;
      let certDate;
      if (!req.hasBodyProperty("certDate") || (certDate = new Date(req.body.certDate)) == 'Invalid Date')
        isErrors = true;
      let file;
      if (req.files == null || req.files.file == null)
        isErrors = true;
      else
        file = req.files.file;
      if (isErrors) {
        res.render('motors/addcert', locals(req, defaults, {
          title: 'Upload Certification Doc.',
          manufacturer: manufacturer,
          motor: motor,
          certOrgs: caches.certOrgs.filter(o => o.abbrev != 'UNC'),
          isErrors: true,
          submitLink: req.helpers.motorLink(manufacturer, motor) + 'addcert.html',
        }));
      } else {
        const cert = new req.db.MotorCert({
          _motor: motor,
          _contributor: req.user,
          _certOrg: certOrg,
          certDate,
          contentType: file.mimetype,
          fileName: file.name,
          content: file.data,
        });
        cert.save(req.success(function(updated) {
          res.redirect(302, req.helpers.motorLink(manufacturer, motor) + 'cert.html?added=' + updated._id);
        }));
      }
    });
  });
});

router.get("/motors/cert/:id/:file", function(req, res, next) {
  const id = req.params.id;
  if (!req.db.isId(id)) {
    res.status(404).send('missing certification ID');
    return;
  }
  req.db.MotorCert.findOne({ _id: id }, req.success(function(cert) {
    if (cert == null) {
      res.status(404).send('unknown certification ID');
      return;
    }
    setCanonical(res, `/motors/cert/${cert._id}/${encodeURIComponent(cert.fileName)}`);
    res.type(cert.contentType)
       .send(cert.content);
  }));
});

/*
 * /motors/:mfr/1/2A6/, /motors/:mfr/1/2A6/:page
 * The site's links encode a slash in the designation, but others' links may not, so redirect
 * permanently to the encoded address. This is last so that it only sees what no other route takes.
 */
router.get(['/motors/:mfr/:head/:tail', '/motors/:mfr/:head/:tail/:page'], function(req, res, next) {
  const { mfr, head, tail } = req.params,
        desig = head + '/' + tail,
        parts = 4;
  req.db.Manufacturer.findOne({ abbrev: mfr }, req.success(function(manufacturer) {
    if (manufacturer == null) {
      next();
      return;
    }
    redirectToMotor(req, res, { _manufacturer: manufacturer._id, ...namedMotor(desig) }, parts,
                    () => redirectFromRelated(req, res, manufacturer, desig, parts, () => next()));
  }));
});

module.exports = router;
