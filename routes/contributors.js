/*
 * Copyright 2016 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const express = require('express'),
      router = express.Router(),
      metadata = require('../lib/metadata'),
      number = require('../lib/number'),
      schema = require('../database/schema'),
      mounts = require('../lib/mounts'),
      locals = require('./locals.js'),
      contributors = require('../lib/contributors');

const defaults = {
  layout: 'info',
};

const listLink = '/contributors/';

function designFileUrl(rocket) {
  const file = rocket && rocket.designFile;
  if (file == null || typeof file.name !== 'string' || file.name.trim() === '')
    return;
  return '/mystuff/rocket/' + rocket._id + '/design/' + encodeURIComponent(file.name);
}

/*
 * /contributors/list.html
 * List of all contributors, renders with contributors/list.hbs template.
 */
router.get(listLink, function(req, res, next) {
  req.db.SimFile.find(req.success(function(simfiles) {
    const ids = [], map = {}, total = simfiles.length;
    simfiles.forEach(simfile => {
      const id = String(simfile._contributor);
      if (!Object.hasOwn(map, id)) {
        map[id] = 1;
        ids.push(simfile._contributor);
      } else
        map[id]++;
    });
    req.db.Contributor.find({ _id: { $in: ids } }).exec(req.success(function(found) {
      found = found.filter(c => !contributors.isDeletedUser(c));
      for (let i = 0; i < found.length; i++)
        found[i].count = map[found[i]._id.toString()];
      found.sort(function(a, b) {
        if (a.count > b.count)
          return -1;
        if (a.count < b.count)
          return 1;
        if (a.name < b.name)
          return -1;
        if (a.name > b.name)
          return 1;
        return 0;
      });
      res.render('contributors/list', locals(req, defaults, {
        path: listLink,
        title: 'Data Contributors',
        contributors: found,
        total: total,
        isUnknown: req.query.result == 'unknown',
      }));
    }));
  }));
});


/*
 * /contributors/:id/
 * Details of a contributor, renders with contributors/details.hbs template.
 * Redirects to the list, which says so, if there is no such contributor, such as after deleting an account.
 */
router.get(listLink + ':id/', function(req, res, next) {
  let id;
  if (req.db.isId(req.query.id))
    id = req.query.id;
  else if (req.db.isId(req.params.id))
    id = req.params.id;
  else {
    res.redirect(302, listLink + '?result=unknown');
    return;
  }

  metadata.getManufacturers(req, function(mfrs) {
    req.db.Contributor.findOne({ _id: id }, req.success(function(contributor) {
      if (contributor && contributors.isDeletedUser(contributor)) {
        res.render('contributors/deleted', locals(req, defaults, {
          title: 'Deleted User',
        }));
        return;
      }
      if (contributor) {
        req.db.SimFile.find({ _contributor: contributor._id }).populate('_motor').exec(req.success(function(simfiles) {
          for (let i = 0; i < simfiles.length; i++) {
            const m = mfrs.byId(simfiles[i]._motor._manufacturer);
            if (m != null)
              simfiles[i]._motor._manufacturer = m;
          }
          req.db.Rocket.find({ _contributor: contributor._id, public: true }, schema.RocketListFields, req.success(function(rockets) {
            res.render('contributors/details', locals(req, defaults, {
              path: req.helpers.contributorLink(contributor),
              title: contributor.name,
              contributor: contributor,
              simfiles: simfiles,
              rockets: rockets
            }));
          }));
        }));
      } else {
        res.redirect(302, listLink + '?result=unknown');
      }
    }));
  });
});
router.get('/contribsearch.jsp', function(req, res, next) {
  if (number.isPosInt(req.query.id)) {
    req.db.Contributor.findOne({ migratedId: parseInt(req.query.id) })
                      .exec(req.success(function(contrib) {
      if (contrib != null) {
        // redirect to individual contributor
        res.redirect(301, listLink + contrib._id + "/");
      } else {
        // redirect to list
        res.redirect(301, listLink);
      }
    }));
  } else {
    // redirect to list
    res.redirect(301, listLink);
  }
});

/*
 * /contributors/:id/rockets/:id
 * Details of a public rocket, renders with mystuff/rocketdetails.hbs template.
 */
router.get('/contributors/:cid/rockets/:rid', function(req, res, next) {
  if (req.db.isId(req.params.cid) && req.db.isId(req.params.rid)) {
    req.db.Rocket.findOne({ _contributor: req.params.cid, _id: req.params.rid, public: true }).populate('_contributor').exec(req.success(function(rocket) {
      if (rocket == null) {
        res.redirect(302, listLink);
        return;
      }
      const mount = mounts.launchMount(rocket);
      metadata.getRocketMotors(req, rocket, function(fit) {
        res.render('mystuff/rocketdetails', locals(req, defaults, {
          title: rocket.name,
          rocket: rocket,
          mount: mount,
          ...mounts.mountMKS(mount),
          public: true,

          fit: fit,

          motorCount: fit.count,

          classes: fit.impulseClasses,
          classCount: fit.impulseClasses.length,
          classRange: fit.classRange,

          types: fit.types,
          typeCount: fit.types.length,
          singleType: fit.types.length == 1 ? fit.types[0] : undefined,

          manufacturers: fit.manufacturers,
          manufacturerCount: fit.manufacturers.length,
          singleManufacturer: fit.manufacturers.length == 1 ? fit.manufacturers[0] : undefined,

          designFileUrl: designFileUrl(rocket),
          guideLink: '/motors/guide.html'
        }));
      });
    }));
  } else {
    res.redirect(302, listLink);
  }
});

module.exports = router;
