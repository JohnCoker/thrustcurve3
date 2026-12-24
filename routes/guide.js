/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const _ = require('underscore'),
      express = require('express'),
      router = express.Router(),
      async = require('async'),
      units = require('../lib/units'),
      metadata = require('../lib/metadata'),
      schema = require('../database/schema'),
      mounts = require('../lib/mounts'),
      flightsim = require('../simulate/flightsim'),
      guiderun = require('../simulate/guiderun'),
      spreadsheet = require('../render/spreadsheet'),
      csv = require('../render/csv'),
      graphs = require('../render/graphs'),
      helpers = require('../lib/helpers'),
      { sameId } = require('../lib/ids'),
      locals = require('./locals.js');

const defaults = {
  layout: 'motors',
};

const guidePage = '/motors/guide.html';

/*
 * Statistics to show in top and compare pages.
 * Values are in MKS; format converts them to the user's units and adds the unit.
 * unitType is the kind of unit preference they convert to, if any, and unitSuffix is
 * added to that unit, or is the whole unit for times. A ratio has neither.
 */
const RESULT_STATS = [
  {
    get: r => r.simulation.maxAltitude,
    label: 'Altitude',
    unitType: 'altitude',
    format: helpers.formatAltitude,
  },
  {
    get: r => r.simulation.maxVelocity,
    label: 'Velocity',
    unitType: 'velocity',
    format: helpers.formatVelocity,
  },
  {
    get: r => r.simulation.maxAcceleration,
    label: 'Acceleration',
    unitType: 'acceleration',
    format: helpers.formatAcceleration,
  },
  {
    get: r => r.simulation.integratedImpulse,
    label: 'Impulse',
    unitType: 'force',
    unitSuffix: 's',
    format: helpers.formatImpulse,
  },
  {
    get: r => r.simulation.apogeeTime,
    label: 'Apogee Time',
    unitSuffix: 's',
    format: helpers.formatDuration,
  },
  {
    get: r => r.thrustWeight,
    label: 'Thrust:Weight',
    format: helpers.formatRatio,
  },
  {
    get: r => r.simulation.guideVelocity,
    label: 'Guide Velocity',
    unitType: 'velocity',
    format: helpers.formatVelocity,
  },
  {
    // older results do not have burnEnd, and their coast time is from burnoutTime
    get: r => r.simulation.burnEnd ?? r.simulation.burnoutTime,
    label: 'Burn Time',
    unitSuffix: 's',
    format: helpers.formatDuration,
  },
  {
    get: r => r.optimalDelay,
    label: 'Coast Time',
    unitSuffix: 's',
    format: helpers.formatDuration,
  },
];
RESULT_STATS[0].first = true;
RESULT_STATS[1].second = true;
RESULT_STATS.forEach((stat, i) => {
  stat.index = i;
  Object.freeze(stat);
});
// name comes from the query string, so it may be missing or repeated; undefined if there is no such stat
RESULT_STATS.byLabel = function(name) {
  const label = String(name).trim().toLowerCase();
  return this.find(stat => stat.label.toLowerCase() === label);
};
Object.freeze(RESULT_STATS);

/** A statistic as a graph axis: its legend, and the value for a result, both in the user's unit. */
function statAxis(stat) {
  const pref = stat.unitType ? units.getUnitPref(stat.unitType) : undefined,
        unit = (pref ? pref.label : '') + (stat.unitSuffix || '');
  return {
    legend: unit ? `${stat.label} (${unit})` : stat.label,
    get: result => {
      const v = stat.get(result);
      return pref && Number.isFinite(v) ? pref.fromMKS(v) : v;
    },
  };
}

/*
 * /motors/guide.html
 * Motor guide setup page, renders with guide/entry.hbs or guide/rocket.hbs templates.
 */
const TEMP_C = 20;
const STABLE_VEL_MS = flightsim.DefaultConditions.stableVel;

function dfltTemperature(tempUnit) {
  return tempUnit === '℉' ? 75 : TEMP_C;
}

const STABLE_VEL = { 'ft/s': 50, 'mph': 34 };
const MAX_DEPLOY_VEL = { 'ft/s': 65, 'mph': 45 };

/**
 * A default velocity in the user's unit, from the round numbers for some units or else converted from m/s.
 * It is in tenths, the step of the fields it starts, since browsers reject values between steps.
 */
function dfltVelocity(mks, rounded, velUnit) {
  return rounded[velUnit] ?? Math.round(units.convertUnitFromMKS(mks, 'velocity', velUnit) * 10) / 10;
}

/**
 * The launch conditions the forms start with, in the user's units.
 * @param [rocket] a saved rocket; if electronics deploy its recovery system, there is no maximum velocity for that
 */
function dfltConditions(rocket) {
  const temperatureUnit = units.getUnitPref('temperature').label;
  const velocityUnit = units.getUnitPref('velocity').label;
  const maxDeployVel = guiderun.maxDeployVelocity(rocket);
  return {
    temperature: dfltTemperature(temperatureUnit),
    temperatureUnit,
    altitude: 0,
    altitudeUnit: units.getUnitPref('altitude').label,
    stableVel: dfltVelocity(STABLE_VEL_MS, STABLE_VEL, velocityUnit),
    stableVelUnit: velocityUnit,
    maxDeployVel: maxDeployVel && dfltVelocity(maxDeployVel, MAX_DEPLOY_VEL, velocityUnit),
    maxDeployVelUnit: velocityUnit,
  };
}

/** The types and manufacturers of the motors that fit a rocket, selected unless the user's preferences ignore them. */
function motorChoices(user, fit) {
  const { ignoreTypes, ignoreManufacturers } = user?.preferences ?? {};
  return {
    types: fit.types.map(t => ({ value: t, selected: !ignoreTypes?.includes(t) })),
    manufacturers: fit.manufacturers.map(m => ({ value: m, selected: !ignoreManufacturers?.includes(m.abbrev) })),
  };
}

function doEntryPage(req, res, rockets) {
  metadata.getAvailableMotors(req, function(available) {
    const q = { public: true };
    if (req.user != null)
      q._contributor = { $ne: req.user._id };
    req.db.Rocket.find(q, schema.RocketListFields, { sort: { updatedAt: -1 } })
                 .limit(10)
                 .populate('_contributor').exec(req.success(function(pubRockets) {
      const lengthUnit = units.getUnitPref('length').label,
          massUnit = units.getUnitPref('mass').label,
          conditions = dfltConditions(),
          guideDefault = units.defaultGuideLength();

      res.render('guide/entry', locals(req, defaults, {
        title: "Motor Guide",
        rockets: rockets,
        rocket: {
          bodyDiameterUnit: lengthUnit,
          weightUnit: massUnit,
          mmtDiameter: 18,
          mmtDiameterUnit: 'mm',
          mmtLengthUnit: lengthUnit,
          cd: 0.6,
          guideLength: guideDefault.value,
          guideLengthUnit: guideDefault.unit,
        },
        conditions: conditions,
        schema: schema,
        metadata: available,
        lengthUnits: units.length,
        massUnits: units.mass,
        temperatureUnits: units.temperature,
        altitudeUnits: units.altitude,
        velocityUnits: units.velocity,
        mmtDiametersMM: available.diametersMM(),
        finishes: metadata.CdFinishes,
        submitLink: guidePage,
        publicCount: pubRockets.length,
        publicRockets: pubRockets,
      }));
    }));
  });
}

function doRocketPage(req, res, rockets, rocket) {
  const mount = mounts.launchMount(rocket);
  const { mmtDiameter, mmtLength } = mounts.mountMKS(mount);
  const conditions = dfltConditions(rocket);

  metadata.getRocketMotors(req, rocket, function(fit) {
    const choices = motorChoices(req.user, fit);
    let editLink;
    if (req.user && sameId(req.user._id, rocket._contributor))
      editLink = '/mystuff/rocket/' + rocket._id + '/edit.html';
    res.render('guide/rocket', locals(req, defaults, {
      title: rocket.name || "motor Guide",
      rockets: rockets,
      rocket: rocket,
      mount: mount,
      mmtDiameter: mmtDiameter,
      mmtLength: mmtLength,
      fit: fit,
      conditions: conditions,
      temperatureUnits: units.temperature,
      altitudeUnits: units.altitude,
      velocityUnits: units.velocity,

      motorCount: fit.count,

      classes: fit.impulseClasses,
      classCount: fit.impulseClasses.length,
      classRange: fit.classRange,

      types: fit.types,
      typeCount: fit.types.length,
      singleType: fit.types.length == 1 ? fit.types[0] : undefined,
      chosenTypes: choices.types,

      manufacturers: fit.manufacturers,
      manufacturerCount: fit.manufacturers.length,
      singleManufacturer: fit.manufacturers.length == 1 ? fit.manufacturers[0] : undefined,
      chosenManufacturers: choices.manufacturers,

      // as checked on the entry page
      allMotors: req.query.allMotors != null,
      favoriteMotors: req.query.favoriteMotors != null,

      submitLink: guidePage,
      editLink: editLink,
      entryLink: guidePage,
    }));
  });
}

/**
 * Load a rocket to run the guide on, which has to be public or the user's own.
 * @param cb called with the rocket, or null if there is none or it is private
 */
function loadRocket(req, id, cb) {
  const visible = [{ public: true }];
  if (req.user)
    visible.push({ _contributor: req.user._id });
  req.db.Rocket.findOne({ _id: id, $or: visible }, req.success(cb));
}

router.get(guidePage, function(req, res, next) {
  if (req.user) {
    req.db.Rocket.find({ _contributor: req.user._id }, schema.RocketListFields, { sort: { name: 1 } }, req.success(function(rockets) {
      if (req.db.isId(req.query.rocket)) {
        // logged in and have starting rocket
        loadRocket(req, req.query.rocket, function(rocket) {
          if (rocket)
            doRocketPage(req, res, rockets, rocket);
          else
            doEntryPage(req, res, rockets);
        });
      } else {
        // logged in, but no starting rocket
        doEntryPage(req, res, rockets);
      }
    }));
  } else if (req.db.isId(req.query.rocket)) {
    // not logged in, but have starting rocket
    loadRocket(req, req.query.rocket, function(rocket) {
      if (rocket)
        doRocketPage(req, res, undefined, rocket);
      else
        doEntryPage(req, res);
    });
  } else {
    // not logged in and no starting rocket
    doEntryPage(req, res);
  }
});
router.get(['/guidepage.jsp', '/motorguide.jsp'], function(req, res, next) {
  res.redirect(301, guidePage);
});


/*
 * /motors/guiderockets.html
 * Search public rockets to run guide, renders with guide/publicrockets.hbs.
 */
router.get('/motors/guiderockets.html', function(req, res) {
  const q = { public: true };
  if (req.user != null)
    q._contributor = { $ne: req.user._id };

  let criteria = 0;
  if (req.query.name != null && req.query.name.trim() !== '') {
    q.name = new RegExp(req.query.name.trim().replace(/[?.*+{}[\]()|\\^$]/g, "\\$&"), "i");
    criteria++;
  }
  if (req.query.bodyDiameter > 0 && req.query.bodyDiameterUnit != null) {
    const v = units.convertUnitToMKS(req.query.bodyDiameter, 'length', req.query.bodyDiameterUnit);
    q.bodyDiameterMKS = { $gt: v * 0.95, $lt: v * 1.05 };
    criteria++;
  }
  if (req.query.mmtDiameter > 0 && req.query.mmtDiameterUnit != null) {
    const v = units.convertUnitToMKS(req.query.mmtDiameter, 'length', req.query.mmtDiameterUnit);
    Object.assign(q, metadata.launchMountDiameterQuery(v));
    criteria++;
  }

  const title = "Search Public Rockets";

  if (criteria > 0) {
    req.db.Rocket.find(q, schema.RocketListFields, { sort: { updatedAt: -1 } })
                 .populate('_contributor').exec(req.success(function(rockets) {
      res.render('guide/publicrockets', locals(req, defaults, {
        title,
        publicCount: rockets.length,
        publicRockets: rockets,
        searched: true,
      }));
    }));
  } else {
    res.render('guide/publicrockets', locals(req, defaults, {
      title,
      publicCount: 0,
      searched: false,
    }));
  }
});


/*
 * /motors/guide.html
 * Motor guide execution page, redirects to /motors/guide/id/summary.html.
 */
function getMMTs(rocket, adapters, errors) {
  const mmts = [];
  let main = true;
  const mount = mounts.launchMount(rocket);

  // add chosen adapters
  if (adapters && adapters.length > 0) {
    main = false;
    for (let i = 0; i < adapters.length; i++) {
      const n = adapters[i];
      if (n === '' || n == '-') {
        main = true;
      } else {
        const a = mount.adapters == null ? null : mount.adapters[parseInt(n)];
        if (a == null)
          errors.push('Invalid motor adapter selected.');
        else {
          const d = units.convertUnitToMKS(a.mmtDiameter, 'length', a.mmtDiameterUnit);
          if (isNaN(d) || d <= 0)
            errors.push('Motor adapter has no MMT diameter.');

          const l = units.convertUnitToMKS(a.mmtLength, 'length', a.mmtLengthUnit);
          if (isNaN(l) || l <= 0)
            errors.push('Motor adapter has no MMT length.');

          const w = units.convertUnitToMKS(a.weight, 'mass', a.weightUnit);
          if (isNaN(w) || w <= 0)
            errors.push('Motor adapter has no weight.');

          mmts.push({
            name: units.formatUnit(a.mmtDiameter, 'length', a.mmtDiameterUnit) + ' adapter',
            adapter: true,
            diameter: d,
            length: l,
            weight: w
          });
        }
      }
    }
  }

  // add main MMT
  if (main) {
    const d = units.convertUnitToMKS(mount.mmtDiameter, 'length', mount.mmtDiameterUnit);
    if (isNaN(d) || d <= 0)
      errors.push('Rocket has no MMT diameter.');
    const l = units.convertUnitToMKS(mount.mmtLength, 'length', mount.mmtLengthUnit);
    if (isNaN(l) || l <= 0)
      errors.push('Rocket has no MMT length.');
    mmts.push({
      name: units.formatUnit(mount.mmtDiameter, 'length', mount.mmtDiameterUnit) + ' MMT',
      adapter: false,
      diameter: d,
      length: l,
      weight: 0
    });
  }

  // sort by diameter descending
  if (mmts.length > 1) {
    mmts.sort(function(a, b) {
      return b.diameter - a.diameter;
    });
  }

  return mmts;
}

/**
 * Run the guide and go to the results.
 * @param entered the fields of the form: conditions, adapters and which motors to run
 * @param ignored types and IDs of manufacturers to leave out, if the form does not say which to run
 */
function doRunGuide(req, res, rocket, entered = req.body, ignored = { types: [], manufacturers: [] }) {
  // get metadata on available motors
  metadata.getAvailableMotors(req, function(available) {
    const errors = [],
        warnings = [];

    // collect rocket inputs
    const built = guiderun.rocketInputs(rocket);
    const inputs = built.inputs;
    const cluster = built.cluster;
    Array.prototype.push.apply(errors, built.errors);
    Array.prototype.push.apply(warnings, built.warnings);
    Object.freeze(inputs);

    // collect launch conditions
    const conditions = {
      temp: units.convertUnitToMKS(entered.temperature, 'temperature', entered.temperatureUnit),
      baseAlt: units.convertUnitToMKS(entered.altitude, 'altitude', entered.altitudeUnit),
      stableVel: units.convertUnitToMKS(entered.stableVel, 'velocity', entered.stableVelUnit),
    };
    if (conditions.temp == null || isNaN(conditions.temp))
      conditions.temp = flightsim.DefaultConditions.temp;
    if (conditions.baseAlt == null || isNaN(conditions.baseAlt))
      conditions.baseAlt = flightsim.DefaultConditions.baseAlt;
    if (conditions.stableVel == null || isNaN(conditions.stableVel))
      conditions.stableVel = flightsim.DefaultConditions.stableVel;
    // blank means that the motor does not have to deploy the recovery system
    const maxDeployVel = parseFloat(entered.maxDeployVel);
    if (maxDeployVel <= 0)
      errors.push('Max deploy velocity must be more than zero, or blank for electronic deployment.');
    else if (maxDeployVel > 0)
      conditions.maxDeployVel = units.convertUnitToMKS(maxDeployVel, 'velocity', entered.maxDeployVelUnit);
    Object.freeze(conditions);

    // collect selected MMT and adapters
    const mmts = getMMTs(rocket, entered.adapters, errors);
    if (mmts == null || mmts.length < 1)
      errors.push('No MMT dimensions and no adapters specified.');

    // build motor filter
    function buildFilter(cb) {
      const filter = {};
      let filterCount = 0;

      // add selected impulse class(es) to filter
      if (entered.classes && entered.classes.length > 0) {
        if (Array.isArray(entered.classes))
          filter.impulseClass = { $in: entered.classes };
        else
          filter.impulseClass = entered.classes;
      } else if (entered.class)
        filter.impulseClass = entered.class;
      if (filter.impulseClass)
        filterCount++;
  
      // add selected motor type(s) to filter
      if (entered.types && entered.types.length > 0) {
        if (Array.isArray(entered.types))
          filter.type = { $in: entered.types };
        else
          filter.type = entered.types;
      } else if (entered.type)
        filter.type = entered.type;
      else if (ignored.types.length > 0)
        filter.type = { $nin: ignored.types };
      if (filter.type)
        filterCount++;
  
      // add selected manufacturer(s) to filter
      if (entered.manufacturers && entered.manufacturers.length > 0) {
        if (Array.isArray(entered.manufacturers))
          filter._manufacturer = { $in: entered.manufacturers };
        else
          filter._manufacturer = entered.manufacturers;
      } else if (entered.manufacturer)
        filter._manufacturer = entered.manufacturer;
      else if (ignored.manufacturers.length > 0)
        filter._manufacturer = { $nin: ignored.manufacturers };
      if (filter._manufacturer)
        filterCount++;
  
      // limit to available motors
      if (!entered.allMotors)
        filter.availability = { $in: schema.MotorAvailableEnum };
  
      // limit to favorites
      if (req.user != null && entered.favoriteMotors) {
        req.db.FavoriteMotor.find({ _contributor: req.user._id })
                            .exec(req.success(function(favorites) {
          filter._id = { $in: favorites.map(f => f._motor) };
          Object.freeze(filter);
          cb(filter, filterCount);
        }));
      } else {
        Object.freeze(filter);
        cb(filter, filterCount);
      }
    }
    buildFilter((filter, filterCount) => {
      // count the number of motors that match the filter
      req.db.Motor.countDocuments(filter, req.success(function(filterMatch) {
        if (filterMatch < 1)
          errors.push('No motors match the filter criteria.');
  
        // bail out if we have input errors
        if (errors.length > 0) {
          res.render('guide/failed', locals(req, defaults, {
            title: "Motor Guide",
            rocket: rocket,
            conditions: conditions,
            errors: errors,
            warnings: warnings,
            schema: schema,
            metadata: available,
            lengthUnits: units.length,
            massUnits: units.mass,
            temperatureUnits: units.temperature,
            altitudeUnits: units.altitude,
            finishes: metadata.CdFinishes,
            submitLink: guidePage,
            rocketsLink: '/mystuff/rockets.html',
          }));
          return;
        }
  
        // set up steps to run, each producing results
        const steps = [];
        const results = [];
        let totalFit = 0;
        let totalSim = 0;
        let totalFail = 0;
        let totalPass = 0;
  
        // one step per motor mount
        for (let i = 0; i < mmts.length; i++) {
          steps.push(function() {
            const mmt = mmts[i];
            return function(cb) {
              // query all motors that fit this MMT
              const query = _.extend({}, filter, {
                diameter: { $gt: mmt.diameter - metadata.MotorDiameterTolerance, $lt: mmt.diameter + metadata.MotorDiameterTolerance },
                length: { $lt: mmt.length + metadata.MotorDiameterTolerance },
              });
              req.db.Motor.find(query)
                .sort({ totalImpulse: 1 })
                .exec(req.success(function(motors) {
                  let simCount = 0, passCount = 0, failCount = 0;
  
                  // query all sim files for the motors that fit
                  req.db.SimFile.find({ _motor: { $in: _.pluck(motors, '_id') } })
                    .sort(guiderun.NewestFirst)
                    .exec(req.success(function(simfiles) {
                      const filesFor = guiderun.simfilesByMotor(simfiles);

                      // for each motor, get what info we can
                      for (let i = 0; i < motors.length; i++) {
                        const motor = motors[i];

                        // simulate and apply the shared pass/fail rules
                        const result = Object.assign({ _motor: motor._id, mmt: mmt.name },
                                               guiderun.runMotor(inputs, cluster, mmt, motor, filesFor(motor), conditions));
                        if (result.simulation)
                          simCount++;
                        if (result.pass)
                          passCount++;
                        else
                          failCount++;
                        results.push(result);
                      }
  
                      mmt.fit = motors.length;
                      mmt.sim = simCount;
                      mmt.pass = passCount;
                      mmt.fail = failCount;
  
                      totalFit += motors.length;
                      totalSim += simCount;
                      totalPass += passCount;
                      totalFail += failCount;
  
                      cb(null, mmt.name);
                    }));
                }));
            };
          }());
        }
  
        // save and redirect to summary page
        steps.push(function(cb) {
          const result = new req.db.GuideResult({
            _rocket: rocket._id,
            _contributor: req.user ? req.user._id : undefined,
            public: req.user == null || !!rocket.public,
            inputs: inputs,
            conditions: conditions,
            mmts: mmts,
            warnings: warnings,
            filters: filterCount,
            filtered: filterMatch,
            fit: totalFit,
            sim: totalSim,
            pass: totalPass,
            fail: totalFail,
            results: results
          });
          req.db.GuideResult.create(result, req.success(function(saved) {
            res.redirect('/motors/guide/' + saved._id + '/summary.html');
            cb(null, 'saved');
          }));
        });
        async.series(steps);
      }));
    });
  });
}

/**
 * Get the types and manufacturers that the user's preferences ignore, whether or not any of their motors are in production.
 * As on the options page, either is empty if leaving them out would leave none of the motors that fit the rocket.
 * @param fitCount number of motors that fit
 * @param cb called with the types and the IDs of the manufacturers
 */
function ignoredMotors(req, rocket, fitCount, cb) {
  const { ignoreTypes, ignoreManufacturers } = req.user?.preferences ?? {};
  const unlessAll = (field, ignored, next) => {
    if (ignored.length < 1 || fitCount < 1)
      next(ignored);
    else
      metadata.countRocketMotors(req, rocket, { [field]: { $nin: ignored } }, count => next(count > 0 ? ignored : []));
  };
  metadata.getManufacturers(req, function(all) {
    const ids = all.filter(m => ignoreManufacturers?.includes(m.abbrev)).map(m => m._id);
    unlessAll('type', [...(ignoreTypes ?? [])], types =>
      unlessAll('_manufacturer', ids, manufacturers => cb({ types, manufacturers })));
  });
}

/**
 * Run the guide for a saved rocket with the launch conditions, adapters and motors that its options page starts with.
 * That page only lists what has motors in production, so this finds more if those out of production are included.
 */
function doRunDefaults(req, res, rocket) {
  const { allMotors, favoriteMotors } = req.body;
  const entered = {
    allMotors,
    favoriteMotors,
    ...dfltConditions(rocket),
    // the motor mount itself and every adapter
    adapters: ['-', ...(mounts.launchMount(rocket).adapters ?? []).keys()],
  };
  metadata.countRocketMotors(req, rocket, {}, function(fitCount) {
    if (fitCount < 1 && !allMotors) {
      // the options page explains that nothing fits
      res.redirect(guidePage + '?rocket=' + rocket._id);
      return;
    }

    ignoredMotors(req, rocket, fitCount, ignored => doRunGuide(req, res, rocket, entered, ignored));
  });
}

router.post(guidePage, function(req, res, next) {
  if (req.db.isId(req.body.rocket)) {
    loadRocket(req, req.body.rocket, function(rocket) {
      if (rocket == null)
        res.redirect(guidePage);
      else if (req.body.choices === 'default')
        doRunDefaults(req, res, rocket);
      else
        doRunGuide(req, res, rocket);
    });
  } else {
    // build a rocket from the entered values
    const entered = {
      bodyDiameter: parseFloat(req.body.bodyDiameter),
      bodyDiameterUnit: req.body.bodyDiameterUnit,
      weight: parseFloat(req.body.weight),
      weightUnit: req.body.weightUnit,
      mmtDiameter: parseFloat(req.body.mmtDiameter),
      mmtDiameterUnit: req.body.mmtDiameterUnit,
      mmtLength: parseFloat(req.body.mmtLength),
      mmtLengthUnit: req.body.mmtLengthUnit,
      cd: parseFloat(req.body.cd),
      guideLength: parseFloat(req.body.guideLength),
      guideLengthUnit: req.body.guideLengthUnit,
    };

    doRunGuide(req, res, entered);
  }
});

/** The results for motors that passed and have a simulation, the ones with statistics to show. */
function simulatedResults(result) {
  return result.results.filter(r => r.pass && r.simulation != null);
}

/*
 * /motors/guide/id/summary.html.
 * Motor guide summary results page, renders with guide/summary.hbs.
 */
function loadGuideResult(req, res, cb) {
  if (!req.db.isId(req.params.id)) {
    res.redirect(guidePage);
    return;
  }

  req.db.GuideResult.findOne({ _id: req.params.id }, req.success(function(result) {
    // make sure viewer can access the result
    if (result == null) {
      res.status(404).send();
      return;
    }
    if (!result.public && (req.user == null || !sameId(req.user._id, result._contributor))) {
      res.status(403).send();
      return;
    }

    // get metadata on manufacturers
    metadata.getManufacturers(req, function(manufacturers) {
      // get all motors that fit
      req.db.Motor.find({ _id: { $in: _.pluck(result.results, '_motor') } }, req.success(function(motors) {
        // complete result elements
        result.results.forEach(r => {
          // set motor and manufacturer
          const m = _.find(motors, function(v) { return sameId(v._id, r._motor); });
          if (m) {
            r.motor = m;
            r.manufacturer = manufacturers.byId(m._manufacturer);
          }

          r.fail = !r.pass;
          r.detailsLink = '/motors/guide/' + req.params.id + '/details/' + r._motor.toString();
        });

        // load rocket if there is one
        if (result._rocket) {
          req.db.Rocket.findOne({ _id: result._rocket }, req.success(function(rocket) {
            result.rocket = rocket;
            cb(result);
          }));
        } else {
          cb(result);
        }
      }));
    });
  }));
}

/** What tells the rocket in this result from others: its name, or its mount and weight if it was not saved. */
function rocketSummary(result) {
  if (result.rocket && result.rocket.name)
    return result.rocket.name;
  return _.pluck(result.mmts, 'name').join('/') + ' ' + helpers.formatMass(result.inputs.rocketMass);
}

function doSummaryPage(req, res, rockets) {
  loadGuideResult(req, res, function(result) {
    const deployReasons = Object.values(guiderun.DeployReasons),
          isOwnRocket = result.rocket != null && req.user != null && sameId(req.user._id, result.rocket._contributor);
    const passResults = _.where(result.results, { pass: true });
    res.render('guide/summary', locals(req, defaults, {
      title: "Motor Guide Results",
      tabTitle: rocketSummary(result) + ' Motor Guide Results',
      rockets: rockets,
      result: result,
      anyResults: result.results.length > 0,
      passResults: passResults,
      deployFail: result.results.filter(r => deployReasons.includes(r.reason)).length,
      rocketEditLink: isOwnRocket && !result.rocket.electronicDeployment ? '/mystuff/rocket/' + result.rocket._id + '/edit.html' : undefined,
      multiDiam: _.uniq(_.map(passResults, r => r.motor.diameter)).length > 1,
      completeLink: '/motors/guide/' + result._id + '/complete.html',
      spreadsheetLink: '/motors/guide/' + result._id + '/spreadsheet.xlsx',
      csvLink: '/motors/guide/' + result._id + '/spreadsheet.csv',
      topLink: '/motors/guide/' + result._id + '/top.html',
      plotLink: '/motors/guide/' + result._id + '/plot.html',
      restartLink: result._rocket ? (guidePage + '?rocket=' + result._rocket) : guidePage,
    }));
  });
}

router.get('/motors/guide/:id/summary.html', function(req, res, next) {
  if (req.user) {
    req.db.Rocket.find({ _contributor: req.user._id }, schema.RocketListFields, { sort: { name: 1 } }, req.success(function(rockets) {
      doSummaryPage(req, res, rockets);
    }));
  } else {
    doSummaryPage(req, res);
  }
});

/*
 * /motors/guide/id/top.html.
 * Motor guide top stats page, renders with guide/top.hbs.
 */
function doTopPage(req, res, rockets) {
  loadGuideResult(req, res, function(result) {
    const tables = [];
    if (result.sim > 1) {
      const simmed = simulatedResults(result);
      RESULT_STATS.forEach(stat => {
        const max = simmed.reduce((max, one) => {
          const v = stat.get(one);
          return v > max ? v : max;
        }, 0);

        function table(sort) {
          let adjective;
          if (/Time$/.test(stat.label))
            adjective = sort > 0 ? "Longest" : "Shortest";
          else
            adjective = sort > 0 ? "Highest" : "Lowest";

          const sorted = simmed.slice();
          sorted.sort((r1, r2) => {
            const v1 = stat.get(r1),
                  v2 = stat.get(r2);
            if (v1 === v2)
              return 0;
            if (v1 == null)
              return 1;
            if (v2 == null)
              return -1;
            if (v1 < v2)
              return sort;
            if (v1 > v2)
              return -sort;
            return 0;
          });

          const rows = [];
          sorted.forEach((one, i) => {
            if (simmed.length > 12 && i >= 10)
              return;
            let v = stat.get(one);
            if (v == null || !isFinite(v) || v < 0)
              v = 0;
            rows.push({
              index: i,
              _motor: one._motor,
              motor: one.motor,
              detailsLink: '/motors/guide/' + req.params.id + '/details/' + one._motor.toString(),
              manufacturer: one.manufacturer,
              value: v,
              formatted: stat.format(v),
              percent: Math.round(100 * (max > 0 ? v / max : 1)),
            });
          });
          if (sorted.length > 12)
            sorted.length = 10;
          return {
            label: adjective + ' ' + stat.label,
            rows,
            max,
          };
        }

        tables.push(table(1));
        tables.push(table(-1));
      });
    }
    res.render('guide/top', locals(req, defaults, {
      title: "Motor Guide Top Motors",
      rockets: rockets,
      result,
      tables,
      summaryLink: '/motors/guide/' + result._id + '/summary.html',
    }));
  });
}

router.get('/motors/guide/:id/top.html', function(req, res) {
  if (req.user) {
    req.db.Rocket.find({ _contributor: req.user._id }, schema.RocketListFields, { sort: { name: 1 } }, req.success(function(rockets) {
      doTopPage(req, res, rockets);
    }));
  } else {
    doTopPage(req, res);
  }
});

/**
 * Size of the motor guide plot, which the page also uses to leave room for it while it loads.
 */
const PlotSize = { width: 600, height: 450 };

/*
 * /motors/guide/id/plot.html.
 * Motor guide plot motors page, renders with guide/plot.hbs.
 */
function doPlotPage(req, res, rockets) {
  loadGuideResult(req, res, function(result) {
    res.render('guide/plot', locals(req, defaults, {
      title: "Motor Guide Motor Plot",
      rockets: rockets,
      result,
      stats: RESULT_STATS,
      firstStat: RESULT_STATS[0],
      secondStat: RESULT_STATS[1],
      points: simulatedResults(result).map(one => ({
        motor: one.motor,
        manufacturer: one.manufacturer,
        detailsLink: one.detailsLink,
        stats: RESULT_STATS.map(stat => ({ label: stat.label, value: stat.format(stat.get(one)) })),
      })),
      summaryLink: '/motors/guide/' + result._id + '/summary.html',
      chartLink: '/motors/guide/' + result._id + '/plot.svg',
      chartSize: PlotSize,
    }));
  });
}

router.get('/motors/guide/:id/plot.html', function(req, res) {
  if (req.user) {
    req.db.Rocket.find({ _contributor: req.user._id }, schema.RocketListFields, { sort: { name: 1 } }, req.success(function(rockets) {
      doPlotPage(req, res, rockets);
    }));
  } else {
    doPlotPage(req, res);
  }
});

router.get('/motors/guide/:id/plot.svg', function(req, res) {
  const xStat = RESULT_STATS.byLabel(req.query.x);
  const yStat = RESULT_STATS.byLabel(req.query.y);
  if (xStat == null || yStat == null) {
    res.status(400).send("invalid x,y statistics");
    return;
  }

  loadGuideResult(req, res, function(result) {
    let title;
    if (result.rocket && result.rocket.name)
      title = result.rocket.name + ' Motor Plot';
    else
      title = 'Motor Guide Plot';

    const xAxis = statAxis(xStat),
          yAxis = statAxis(yStat);
    const points = [];
    if (result.sim > 0) {
      const simmed = simulatedResults(result);
      simmed.forEach(one => {
        points.push({
          x: xAxis.get(one),
          y: yAxis.get(one),
          label: one.motor.designation,
          link: one.detailsLink,
        });
      });
    }

    graphs.sendScatter(res, {
      title: title,
      ...PlotSize,
      xLegend: xAxis.legend,
      yLegend: yAxis.legend,
      points: points,
    });
  });
});

/*
 * /motors/guide/id/complete.html.
 * Motor guide complete results page, renders with guide/complete.hbs.
 */
function doCompletePage(req, res, rockets) {
  loadGuideResult(req, res, function(result) {
    let adapters = false;

    for (let i = 0; i < result.mmts.length; i++) {
      if (result.mmts[i].adapter)
        adapters = true;
    }

    if (result.conditions.stableVel == null)
      result.conditions.stableVel = 15;
    res.render('guide/complete', locals(req, defaults, {
      title: "Motor Guide Complete Results",
      rockets: rockets,
      result: result,
      allResults: result.results,
      multiMMT: result.mmts.length > 1,
      adapters: adapters,
      minGuideVelocity: result.conditions.stableVel || STABLE_VEL_MS,
      minThrustWeight: guiderun.MinThrustWeight,
      summaryLink: '/motors/guide/' + result._id + '/summary.html',
      spreadsheetLink: '/motors/guide/' + result._id + '/spreadsheet.xlsx',
      csvLink: '/motors/guide/' + result._id + '/spreadsheet.csv',
      rocketLink: result.rocket ? '/mystuff/rocket/' + result.rocket._id + '/' : undefined,
      restartLink: result._rocket ? (guidePage + '?rocket=' + result._rocket) : guidePage,
    }));
  });
}

router.get('/motors/guide/:id/complete.html', function(req, res, next) {
  if (req.user) {
    req.db.Rocket.find({ _contributor: req.user._id }, schema.RocketListFields, { sort: { name: 1 } }, req.success(function(rockets) {
      doCompletePage(req, res, rockets);
    }));
  } else {
    doCompletePage(req, res);
  }
});

/*
 * /motors/guide/id/details/motorId
 * Motor guide single run details page, renders with guide/details.hbs.
 */
function loadGuideRun(req, res, cb) {
  loadGuideResult(req, res, result => {
    let run;
    if (req.db.isId(req.params.motorId))
      run = result.results.find(r => sameId(r._motor, req.params.motorId));
    if (run == null) {
      res.status(404).send();
      return;
    }
    run.fullResult = result;
    run.rocket = result.rocket;
    cb(run);
  });
}

router.get('/motors/guide/:id/details/:motorId', function(req, res, next) {
  loadGuideRun(req, res, function(run) {
    const comparePrefix = '/motors/guide/' + req.params.id + '/compare/' + req.params.motorId + '/';
    res.render('guide/details', locals(req, defaults, {
      title: "Motor Guide Run Details",
      rocket: run.rocket,
      motor: run.motor,
      manufacturer: run.manufacturer,
      run,
      hasDeployDelay: guiderun.hasDeployDelay(run),
      otherRunCount: run.fullResult.results.length - 1,
      isCompare: run.simulation != null && run.fullResult.sim > 1,
      guideApogeeImg: comparePrefix + 'maxAltitude.svg',
      guideVelocityImg: comparePrefix + 'maxVelocity.svg',
      guideAccelerationImg: comparePrefix + 'maxAcceleration.svg',
      guideWeightImg: comparePrefix + 'loadedInitialMass.svg',
      summaryLink: '/motors/guide/' + req.params.id + '/summary.html',
      completeLink: '/motors/guide/' + req.params.id + '/complete.html',
    }));
  });
});

router.get('/motors/guide/:id/compare/:motorId/:file', function(req, res, next) {
  const stat = req.params.file.replace(/\..*$/, '');
  const units = stat.replace(/^.*([A-Z][a-z]+)$/, '$1').toLowerCase();
  function get(r) {
    if (r.simulation) {
      if (Object.hasOwn(r.simulation, stat))
        return r.simulation[stat];
      if (r.simulation.inputs && Object.hasOwn(r.simulation.inputs, stat))
        return r.simulation.inputs[stat];
    }
  }
  // a stat is a simulation or input property name; anything else is not found
  if (!/^\w+$/.test(stat)) {
    res.status(404).send();
    return;
  }
  loadGuideRun(req, res, function(run) {
    const histogram = graphs.histogramOf(run.fullResult.results.map(get), 5);
    if (histogram == null) {
      res.status(404).send('no results with ' + stat);
      return;
    }
    histogram.stat = stat;

    graphs.sendHistogram(res, {
      histogram: histogram,
      primary: get(run),
      units,
    });
  });
});

/*
 * /motors/guide/id/spreadsheet.xlsx.
 * Motor guide result spreadsheet, serves file directly.
 */
router.get('/motors/guide/:id/spreadsheet.xlsx', function(req, res, next) {
  loadGuideResult(req, res, function(result) {
    const rocketSheet = new spreadsheet.Worksheet('rocket'),
        motorsSheet = new spreadsheet.Worksheet('motors');

    // warnings
    let row = 0;
    if (result.warnings && result.warnings.length > 0) {
      for (let i = 0; i < result.warnings.length; i++) {
	rocketSheet.setString(row, 0, 'warning: ' + result.warnings[i]);
	row++;
      }
      row++;
    }

    // rocket info
    if (result.rocket) {
      rocketSheet.setString(row, 0, 'Rocket Name');
      rocketSheet.setString(row, 1, result.rocket.name);
      row++;
    }

    rocketSheet.setLabel(row, 0, 'Body Diameter', 'length');
    rocketSheet.setUnit(row, 1, result.inputs.bodyDiameter, 'length');
    row++;

    rocketSheet.setLabel(row, 0, 'Dry Weight', 'mass');
    rocketSheet.setUnit(row, 1, result.inputs.rocketMass, 'mass');
    row++;

    rocketSheet.setLabel(row, 0, 'CD');
    rocketSheet.setNumber(row, 1, result.inputs.cd, -2);
    row++;

    rocketSheet.setLabel(row, 0, 'Guide Length', 'length');
    rocketSheet.setUnit(row, 1, result.inputs.guideLength, 'length');
    row++;

    if (result.inputs.cluster > 1) {
      rocketSheet.setLabel(row, 0, 'Cluster');
      rocketSheet.setNumber(row, 1, result.inputs.cluster, 0);
      row++;
    }

    if (result.conditions.temp != null) {
      rocketSheet.setLabel(row, 0, 'Temperature', 'temperature');
      rocketSheet.setUnit(row, 1, result.conditions.temp, 'temperature');
      row++;
    }

    if (result.conditions.baseAlt != null) {
      rocketSheet.setLabel(row, 0, 'Launch Elevation', 'altitude');
      rocketSheet.setUnit(row, 1, result.conditions.baseAlt, 'altitude');
      row++;
    }

    rocketSheet.setLabel(row, 0, 'Stable Velocity', 'velocity');
    rocketSheet.setUnit(row, 1, result.conditions.stableVel || STABLE_VEL_MS, 'velocity');
    row++;

    if (result.delaysChecked) {
      rocketSheet.setLabel(row, 0, 'Max Deploy Velocity', 'velocity');
      rocketSheet.setUnit(row, 1, result.conditions.maxDeployVel, 'velocity');
      row++;
    }

    rocketSheet.setLabel(row, 0, 'Motors Searched');
    rocketSheet.setNumber(row, 1, result.filtered, 0);
    row++;

    rocketSheet.setLabel(row, 0, 'Date Run');
    rocketSheet.setDate(row, 1, result.updatedAt);
    row++;

    // MMTs
    row++;
    rocketSheet.setLabel(row, 0, 'MMT');
    rocketSheet.setLabel(row, 1, 'Diameter ', 'mmt');
    rocketSheet.setLabel(row, 2, 'Length', 'length');
    rocketSheet.setLabel(row, 3, 'Fit');
    rocketSheet.setLabel(row, 4, 'Sim');
    rocketSheet.setLabel(row, 5, 'Pass');
    rocketSheet.setLabel(row, 6, 'Fail');
    row++;
    for (let i = 0; i < result.mmts.length; i++) {
      if (result.inputs.cluster > 1)
        rocketSheet.setString(row, 0, result.mmts[i].name + ' ×' + result.inputs.cluster.toFixed());
      else
        rocketSheet.setString(row, 0, result.mmts[i].name);
      rocketSheet.setUnit  (row, 1, result.mmts[i].diameter, 'mmt');
      rocketSheet.setUnit  (row, 2, result.mmts[i].length, 'length');
      rocketSheet.setNumber(row, 3, result.mmts[i].fit, 0);
      rocketSheet.setNumber(row, 4, result.mmts[i].sim, 0);
      rocketSheet.setNumber(row, 5, result.mmts[i].pass, 0);
      rocketSheet.setNumber(row, 6, result.mmts[i].fail, 0);
      row++;
    }
    if (result.mmts.length > 1) {
      rocketSheet.setString(row, 0, 'total');
      rocketSheet.setNumber(row, 3, result.fit, 0);
      rocketSheet.setNumber(row, 4, result.sim, 0);
      rocketSheet.setNumber(row, 5, result.pass, 0);
      rocketSheet.setNumber(row, 6, result.fail, 0);
      row++; // eslint-disable-line no-useless-assignment -- keeps each block self-contained
    }

    rocketSheet.setColWidths(15, 15, 15, 8, 8, 8, 8);

    // motor results
    row = 0;
    motorsSheet.setLabel(row,  0, 'Designation');
    motorsSheet.setLabel(row,  1, 'Manufacturer');
    motorsSheet.setLabel(row,  2, 'Diameter', 'mmt');
    motorsSheet.setLabel(row,  3, 'Length', 'length');
    motorsSheet.setLabel(row,  4, 'Type');
    motorsSheet.setLabel(row,  5, 'Propellant');
    motorsSheet.setLabel(row,  6, 'Case');
    motorsSheet.setLabel(row,  7, 'T:W');
    motorsSheet.setLabel(row,  8, 'Weight', 'mass');
    motorsSheet.setLabel(row,  9, 'Liftoff', 'duration');
    motorsSheet.setLabel(row, 10, 'Stable', 'length');
    motorsSheet.setLabel(row, 11, 'Guide', 'velocity');
    motorsSheet.setLabel(row, 12, 'Burnout', 'altitude');
    motorsSheet.setLabel(row, 13, 'Burnout', 'duration');
    motorsSheet.setLabel(row, 14, 'Apogee', 'altitude');
    motorsSheet.setLabel(row, 15, 'Apogee', 'duration');
    motorsSheet.setLabel(row, 16, 'Velocity', 'velocity');
    motorsSheet.setLabel(row, 17, 'Accel', 'acceleration');
    motorsSheet.setLabel(row, 18, 'Optimal Delay', 'duration');
    const recoverCol = result.delaysChecked ? 21 : 19;
    if (result.delaysChecked) {
      motorsSheet.setLabel(row, 19, 'Delay', 'duration');
      motorsSheet.setLabel(row, 20, 'Deploy', 'velocity');
    }
    motorsSheet.setLabel(row, recoverCol, 'Recover', 'mass');
    motorsSheet.setLabel(row, recoverCol + 1, 'Result');
    row++;

    for (let i = 0; i < result.results.length; i++) {
      const r = result.results[i];
      motorsSheet.setString(row,  0, r.motor.designation);
      motorsSheet.setString(row,  1, r.manufacturer.abbrev);
      motorsSheet.setUnit  (row,  2, r.motor.diameter, 'mmt');
      motorsSheet.setUnit  (row,  3, r.motor.length, 'length');
      motorsSheet.setString(row,  4, r.motor.type);
      motorsSheet.setString(row,  5, r.motor.propellantInfo);
      motorsSheet.setString(row,  6, r.motor.caseInfo);

      motorsSheet.setNumber(row,  7, r.thrustWeight, 1);
      if (r.simulation) {
        motorsSheet.setUnit  (row,  8, r.simulation.inputs.loadedInitialMass, 'mass');
        motorsSheet.setNumber(row,  9, r.simulation.liftoffTime, 2);
        motorsSheet.setUnit  (row, 10, r.simulation.stableDist, 'length');
        motorsSheet.setUnit  (row, 11, r.simulation.guideVelocity, 'velocity');
        motorsSheet.setUnit  (row, 12, r.simulation.burnoutAltitude, 'altitude');
        motorsSheet.setNumber(row, 13, r.simulation.burnoutTime, 1);
        motorsSheet.setUnit  (row, 14, r.simulation.maxAltitude, 'altitude');
        motorsSheet.setNumber(row, 15, r.simulation.apogeeTime, 1);
        motorsSheet.setUnit  (row, 16, r.simulation.maxVelocity, 'velocity');
        motorsSheet.setUnit  (row, 17, r.simulation.maxAcceleration, 'acceleration');
      }
      motorsSheet.setNumber(row, 18, r.optimalDelay, 1);
      if (result.delaysChecked) {
        motorsSheet.setNumber(row, 19, r.deployDelay, 1);
        if (r.deployVelocity != null)
          motorsSheet.setUnit(row, 20, r.deployVelocity, 'velocity');
      }
      motorsSheet.setUnit  (row, recoverCol, r.recoveredMass, 'mass');
      motorsSheet.setString(row, recoverCol + 1, r.reason || 'good');
      row++;
    }

    const widths = [15, 15, 15];
    for (let i = 0; i < 11; i++)
      widths.push(10);
    widths.push(20);
    motorsSheet.setColWidths(widths);

    // entire workbook
    const workbook = new spreadsheet.Workbook({
      sheets: [rocketSheet, motorsSheet]
    });
    const data = workbook.produce();

    res.type(workbook.mimeType)
       .append('Last-Modified', result.updatedAt)
       .attachment('motorguide.xlsx')
       .end(data, 'binary');
  });
});

/*
 * /motors/guide/id/spreadsheet.csv.
 * Motor guide result spreadsheet, serves file directly.
 */
router.get('/motors/guide/:id/spreadsheet.csv', function(req, res, next) {
  loadGuideResult(req, res, function(result) {
    const file = new csv.File();

    file.colLabel('Designation');
    file.colLabel('Manufacturer');
    file.colLabel('Diameter', 'mmt');
    file.colLabel('Length', 'length');
    file.colLabel('Type');
    file.colLabel('Propellant');
    file.colLabel('Case');
    file.colLabel('T:W');
    file.colLabel('Weight', 'mass');
    file.colLabel('Liftoff', 'duration');
    file.colLabel('Stable', 'length');
    file.colLabel('Guide', 'velocity');
    file.colLabel('Burnout', 'altitude');
    file.colLabel('Burnout', 'duration');
    file.colLabel('Apogee', 'altitude');
    file.colLabel('Apogee', 'duration');
    file.colLabel('Velocity', 'velocity');
    file.colLabel('Accel', 'acceleration');
    file.colLabel('Optimal Delay', 'duration');
    if (result.delaysChecked) {
      file.colLabel('Delay', 'duration');
      file.colLabel('Deploy', 'velocity');
    }
    file.colLabel('Recover', 'mass');
    file.colLabel('Result');
    file.row();

    for (let i = 0; i < result.results.length; i++) {
      const r = result.results[i];
      file.col(r.motor.designation);
      file.col(r.manufacturer.abbrev);
      file.colUnit(r.motor.diameter, 'mmt');
      file.colUnit(r.motor.length, 'length');
      file.col(r.motor.type);
      file.col(r.motor.propellantInfo);
      file.col(r.motor.caseInfo);

      file.colNumber(r.thrustWeight, 1);
      if (r.simulation) {
        file.colUnit(r.simulation.inputs.loadedInitialMass, 'mass');
        file.colNumber(r.simulation.liftoffTime, 2);
        file.colUnit  (r.simulation.stableDist, 'length');
        file.colUnit  (r.simulation.guideVelocity, 'velocity');
        file.colUnit  (r.simulation.burnoutAltitude, 'altitude');
        file.colNumber(r.simulation.burnoutTime, 1);
        file.colUnit  (r.simulation.maxAltitude, 'altitude');
        file.colNumber(r.simulation.apogeeTime, 1);
        file.colUnit  (r.simulation.maxVelocity, 'velocity');
        file.colUnit  (r.simulation.maxAcceleration, 'acceleration');
      } else
        file.emptyCols(10);
      file.colNumber(r.optimalDelay, 1);
      if (result.delaysChecked) {
        file.colNumber(r.deployDelay, 1);
        file.colUnit(r.deployVelocity, 'velocity');
      }
      file.colUnit(r.recoveredMass, 'mass');
      file.col(r.reason || 'good');
      file.row();
    }

    const text = file.produce();
    res.type(file.mimeType)
       .append('Last-Modified', result.updatedAt)
       .attachment('motorguide.csv')
       .end(text);
  });
});

/*
 * /motors/guidehelp.html
 * Motor guide help page, renders with guide/help.hbs.
 */
router.get('/motors/guidehelp.html', function(req, res, next) {
  res.render('guide/help', locals(req, defaults, "Motor Guide Help"));
});
router.get('/guidehelp.shtml', function(req, res, next) {
  res.redirect(301, '/motors/guidehelp.html');
});


module.exports = router;
