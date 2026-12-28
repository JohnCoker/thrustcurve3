/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const express = require('express'),
    router = express.Router(),
    metadata = require('../lib/metadata'),
    locals = require('./locals.js'),
    authorized = require('./authorized.js');

const defaults = {
  layout: 'info',
};

const listLink = '/manufacturers/';

function mfrQuery(req) {
  if (req.db.isId(req.query.id))
    return { _id: req.query.id };

  if (req.db.isId(req.params.id))
    return { _id: req.params.id };

  let name = req.params.name;
  if (!name)
    name = 'none';
  return { $or: [ { name: name }, { abbrev: name } ] };
}

/*
 * Address of a manufacturer's motor list, optionally for a single impulse class and including unavailable motors.
 * The parameters are always in the same order, so that each list has only one address.
 */
function motorsLink(mfr, { impulseClass, unavailable } = {}) {
  const params = [impulseClass && 'impulseClass=' + impulseClass, unavailable && 'unavailable'].filter(Boolean);
  const query = params.length > 0 ? '?' + params.join('&') : '';
  return '/manufacturers/' + encodeURIComponent(mfr.abbrev) + '/motors.html' + query;
}

/*
 * /manufacturers/
 * Manufacturer list, renders with manufacturers/list.hbs template.
 */
router.get([listLink, '/manufacturers/list.html'], function(req, res, next) {
  req.db.Manufacturer.find({}, undefined, { sort: { name: 1 } }, req.success(function(results) {
    for (let i = 0; i < results.length; i++) {
      results[i].motorsLink = req.helpers.manufacturerLink(results[i]);
      results[i].editLink = '/manufacturers/' + results[i]._id + '/edit.html';
    }
    res.render('manufacturers/list', locals(req, defaults, {
      path: listLink,
      title: 'Motor Manufacturers',
      manufacturers: results,
      newLink: '/manufacturers/new/edit.html'
    }));
  }));
});


/*
 * /manufacturers/:name/details.html
 * General info for a manufacturer, renders with manufacturers/details.hbs template.
 */
router.get('/manufacturers/:name/details.html', function(req, res, next) {
  req.db.Manufacturer.findOne(mfrQuery(req), req.success(function(manufacturer) {
    if (!manufacturer) {
      res.redirect(303, listLink);
      return;
    }

    // always find by manufacturer
    const motorsQuery = {
      $or: [ { _manufacturer: manufacturer._id }, { _relatedMfr: manufacturer._id } ]
    };

    // only for available motors unless requested
    let unavailable = false;
    if (req.hasQueryProperty('unavailable')) {
      if (req.query.unavailable === '' || req.query.unavailable == 'true')
        unavailable = true;
    } else {
      if (!manufacturer.active)
        unavailable = true;
    }
    if (!unavailable)
        motorsQuery.availability = { $in: req.db.schema.MotorAvailableEnum };

    req.db.Motor.find(motorsQuery)
                .select('impulseClass')
                .exec(req.success(function(motors) {
      const classes = metadata.countClasses(motors).map(cls => ({
        ...cls,
        motorsLink: motorsLink(manufacturer, { impulseClass: cls.letter, unavailable }),
      }));
      let range;
      if (classes.length > 0) {
        range = classes[0].letter;
        if (classes.length == 2)
          range += ', ' + classes[1].letter;
        else if (classes.length > 2)
          range += ' … ' + classes[classes.length - 1].letter;
      }

      // an inactive manufacturer's page includes unavailable motors without asking
      const detailsLink = req.helpers.manufacturerLink(manufacturer),
            unavailableLink = detailsLink + '?unavailable';
      res.render('manufacturers/details', locals(req, defaults, {
        path: unavailable && manufacturer.active ? unavailableLink : detailsLink,
        title: manufacturer.name,
        manufacturer: manufacturer,
        impulseRange: range,
        impulseClasses: classes,
        totalCount: motors.length,
        unavailable: unavailable,
        unavailableLink,
        motorsLink: motorsLink(manufacturer, { unavailable }),
        editLink: '/manufacturers/' + manufacturer._id + '/edit.html',
        addMotorLink: '/motors/' + encodeURIComponent(manufacturer.abbrev) + '/new/edit.html',
      }));
    }));
  }));
});


/*
 * /manufacturers/:name/motors.html
 * Motor list for a manufacturer, renders with manufacturers/motors.hbs template.
 */
router.get('/manufacturers/:name/motors.html', function(req, res, next) {
  req.db.Manufacturer.findOne(mfrQuery(req), req.success(function(manufacturer) {
    if (!manufacturer) {
      res.redirect(303, listLink);
      return;
    }

    // always find by manufacturer
    const motorsQuery = {
      $or: [ { _manufacturer: manufacturer._id }, { _relatedMfr: manufacturer._id } ]
    };

    // optionally for a single impulse class
    let impulseClass;
    if (req.hasQueryProperty('impulseClass') && /^[A-Z]$/i.test(req.query.impulseClass)) {
      impulseClass = req.query.impulseClass.toUpperCase();
      motorsQuery.impulseClass = impulseClass;
    }

    // only for available motors unless requested
    let unavailable = false;
    if (req.hasQueryProperty('unavailable')) {
      if (req.query.unavailable === '' || req.query.unavailable == 'true')
        unavailable = true;
    }
    if (!unavailable)
        motorsQuery.availability = { $in: req.db.schema.MotorAvailableEnum };

    // a related manufacturer's motors have their pages under their own manufacturer
    req.db.Motor.find(motorsQuery, undefined, { sort: { totalImpulse: 1, designation: 1 } })
                .populate('_manufacturer', 'abbrev')
                .exec(req.success(function(motors) {
      if (motors.length < 1)
        res.set('X-Robots-Tag', 'noindex');
      res.render('manufacturers/motors', locals(req, defaults, {
        path: motorsLink(manufacturer, { impulseClass, unavailable: unavailable && motors.some(motor => !motor.isAvailable) }),
        title: manufacturer.abbrev + (impulseClass ? ' ' + impulseClass : '') + ' Motors',
        manufacturer: manufacturer,
        motors: motors,
        impulseClass: impulseClass,
        unavailable: unavailable,
        unavailableLink: motorsLink(manufacturer, { impulseClass, unavailable: true })
      }));
    }));
  }));
});


/*
 * /manufacturers/:name/edit.html
 * Edit manufacturer info, renders with manufacturers/edit.hbs template.
 */
router.get('/manufacturers/:id/edit.html', authorized('metadata'), function(req, res, next) {
  req.db.Manufacturer.findOne(mfrQuery(req), req.success(function(result) {
    if (result) {
      res.render('manufacturers/edit', locals(req, defaults, {
        title: 'Edit ' + result.abbrev,
        manufacturer: result,
        isEdit: true,
        submitLink: '/manufacturers/' + result._id + '/edit.html',
        isCreated: req.query.result == 'created',
        isSaved: req.query.result == 'saved',
        isUnchanged: req.query.result == 'unchanged'
      }));
    } else {
      res.render('manufacturers/edit', locals(req, defaults, {
        title: 'New Manufacturer',
        manufacturer: { active: true },
        isNew: true,
        submitLink: '/manufacturers/new/edit.html'
      }));
    }
  }));
});

router.post('/manufacturers/:id/edit.html', authorized('metadata'), function(req, res, next) {
  req.db.Manufacturer.findOne(mfrQuery(req), req.success(function(manufacturer) {
    let isNew = false,
        isChanged = false;

    if (manufacturer == null) {
      manufacturer = {
        aliases: [],
        active: true
      };
      isNew = true;
    }

    ['name', 'abbrev', 'website'].forEach(function(p) {
      if (req.hasBodyProperty(p) && req.body[p] != manufacturer[p]) {
        manufacturer[p] = req.body[p];
        isChanged = true;
      }
    });

    if (req.body.aliases) {
      const aliases = req.body.aliases.split(/ *,[ ,]*/);
      if (aliases.join() != manufacturer.aliases.join()) {
        manufacturer.aliases = aliases;
        isChanged = true;
      }
    }

    if (req.body.active) {
      if (!manufacturer.active) {
        manufacturer.active = true;
        isChanged = true;
      }
    } else {
      if (manufacturer.active) {
        manufacturer.active = false;
        isChanged = true;
      }
    }

    if (isNew) {
      req.db.Manufacturer.create(new req.db.Manufacturer(manufacturer), req.success(function(updated) {
        metadata.flush();
        res.redirect(303, '/manufacturers/' + updated._id + '/edit.html?result=created');
      }));
    } else if (isChanged) {
      manufacturer.save(req.success(function() {
        metadata.flush();
        res.redirect(303, '/manufacturers/' + manufacturer._id + '/edit.html?result=saved');
      }));
    } else {
      res.redirect(303, '/manufacturers/' + manufacturer._id + '/edit.html?result=unchanged');
    }
  }));
});


/*
 * Old site compatibility:
 * /manufacturers.shtml and /mfrsearch.jsp
 * Either manufacturer list or details for a manufacturer.
 */
router.get(['/manufacturers.shtml', '/mfrsearch.jsp'], function(req, res, next) {
  const id = req.query.id;
  if (id && /^[1-9][0-9]?$/.test(id)) {
    // old-style MySQL row ID; go to its details
    req.db.Manufacturer.findOne({ migratedId: id }, req.success(function(result) {
      if (result)
        res.redirect(301, req.helpers.manufacturerLink(result));
      else
        res.redirect(303, listLink);
    }));
  } else {
    res.redirect(301, listLink);
  }
});

module.exports = router;
