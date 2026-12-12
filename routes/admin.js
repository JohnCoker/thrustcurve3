/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const express = require('express'),
      router = express.Router(),
      async = require('async'),
      metadata = require('../lib/metadata'),
      units = require("../lib/units"),
      locals = require('./locals.js'),
      authorized = require('./authorized.js'),
      csv = require('../render/csv'),
      helpers = require('../lib/helpers'),
      contributors = require('../lib/contributors'),
      { sameId } = require('../lib/ids');

const defaults = {
  layout: 'admin',
};

const certOrgList = '/admin/certorgs/';
const noteReview = '/admin/notes/';
const deleteContributorLink = '/admin/contributors/delete.html';

/*
 * /health/
 * Report whether the site is live and database is available.
 */
router.get('/health', async function(req, res, next) {
  const healthInfo = {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(), // seconds
    version: process.env.APP_VERSION || '1.0.0',
  };

  // MongoDB Check (Run a lightweight query, don't just check connection state)
  // 0 = disconnected, 1 = connected, 2 = connecting, 3 = disconnecting
  let httpStatus = 200;
  try {
    const dbState = req.db.mongoose.connection.readyState;
    if (dbState === 1) {
      // Execute a trivial admin command to ensure the DB is actually responding
      await req.db.mongoose.connection.db.admin().ping();
    } else {
      throw new Error(`Database in state ${dbState}`);
    }
  } catch (e) {
    healthInfo.status = 'unhealthy';
    httpStatus = 503;
  }

  return res.status(httpStatus).json(healthInfo);
});

/*
 * /admin/certorgs/
 * List the certification organizations, renders with admin/certorglist.hbs template
 */
router.get(certOrgList, authorized('metadata'), function(req, res, next) {
  req.db.CertOrg.find(req.success(function(certorgs) {
    res.render('admin/certorglist', locals(req, defaults, {
      title: 'Certification Organizations',
      certorgs: certorgs,
      newLink: certOrgList + 'new'
    }));
  }));
});


/*
 * /admin/certorgs/:id
 * Edit a certification organizations, renders with admin/certorgedit.hbs template
 */
router.get('/admin/certorgs/:id', authorized('metadata'), function(req, res, next) {
  let id;
  if (req.db.isId(req.params.id))
    id = req.params.id;
  else {
    res.render('admin/certorgedit', locals(req, defaults, {
      title: 'New Certification Org',
      isNew: true,
      submitLink: certOrgList + 'new'
    }));
    return;
  }

  req.db.CertOrg.findOne({ _id: id }, req.success(function(certorg) {
    if (!certorg) {
      res.redirect(302, certOrgList);
      return;
    }
    req.db.Motor.countDocuments({ _certOrg: id }, req.success(function(motors) {
      res.render('admin/certorgedit', locals(req, defaults, {
        title: 'Edit Certification Org',
        certorg: certorg,
        motors: motors,
        isCreated: req.query.result == 'created',
        isSaved: req.query.result == 'saved',
        isUnchanged: req.query.result == 'unchanged',
        submitLink: certOrgList + id
      }));
    }));
  }));
});

router.post('/admin/certorgs/:id', authorized('metadata'), function(req, res, next) {
  let id;
  if (req.db.isId(req.body.id))
    id = req.body.id;
  else if (req.db.isId(req.params.id))
    id = req.params.id;
  req.db.CertOrg.findOne({ _id: id }, req.success(function(certorg) {
    let isNew = false,
        isChanged = false;

    if (certorg == null) {
      if (id != null && id != 'new') {
        res.redirect(303, certOrgList);
        return;
      }
      certorg = {
        aliases: [],
        active: true
      };
      isNew = true;
    }

    ['name', 'abbrev', 'website'].forEach(function(p) {
      if (req.hasBodyProperty(p) && req.body[p] != certorg[p]) {
        certorg[p] = req.body[p];
        isChanged = true;
      }
    });

    if (req.body.aliases) {
      const aliases = req.body.aliases.split(/ *,[ ,]*/);
      if (aliases.join() != certorg.aliases.join()) {
        certorg.aliases = aliases;
        isChanged = true;
      }
    }

    if (req.body.active) {
      if (!certorg.active) {
        certorg.active = true;
        isChanged = true;
      }
    } else {
      if (certorg.active) {
        certorg.active = false;
        isChanged = true;
      }
    }

    if (isNew) {
      req.db.CertOrg.create(new req.db.CertOrg(certorg), req.success(function(updated) {
        metadata.flush();
        res.redirect(303, certOrgList + updated._id + '?result=created');
      }));
    } else if (isChanged) {
      certorg.save(req.success(function() {
        metadata.flush();
        res.redirect(303, certOrgList + certorg._id + '?result=saved');
      }));
    } else {
      res.redirect(303, certOrgList + certorg._id + '?result=unchanged');
    }
  }));
});

/*
 * /admin/propellants/
 * List the propellant types by manufactuer, renders with admin/propellants.hbs template.
 */
const propellantsLink = '/admin/propellants/';

function loadPropellants(req, cb) {
  metadata.getManufacturers(req, function(manufacturers) {
    // load propellant info from DB
    const unique = {};
    req.db.PropellantInfo.find({}, req.success(function(info) {
      info.forEach(info => {
        const mfr = manufacturers.byId(info._manufacturer).abbrev;
        const key = mfr + ' ' + info.name;
        unique[key] = {
          key: key.replace(/\s+/g, '-'),
          mfr,
          name: info.name,
          total: 0,
          available: 0,
          flameColor: info.flameColor,
          smokeColor: info.smokeColor,
          sparky: info.sparky || false,
          _id: info._id,
        };
      });

      // augment with all unique propellants
      req.db.Motor.find({ propellantInfo: { $ne: null } }).exec(req.success(function(motors) {
        motors.forEach(motor => {
          if (motor.propellantInfo == null || motor.propellantInfo === '')
            return;
          const mfr = manufacturers.byId(motor._manufacturer).abbrev;
          const key = mfr + ' ' + motor.propellantInfo;
          let entry = unique[key];
          if (entry == null) {
            entry = unique[key] = {
              key: key.replace(/\s+/g, '-'),
              mfr,
              name: motor.propellantInfo,
              total: 0,
              available: 0,
              sparky: false,
            };
          }
          entry.total++;
          if (motor.isAvailable)
            entry.available++;
        });
        const names = Object.keys(unique);
        names.forEach(n => {
          const entry = unique[n];
          entry.few = entry.total <= 1;
        });
        names.sort((a, b) => a.localeCompare(b));
        cb(names.map(n => unique[n]));
      }));
    }));
  });
}

router.get(propellantsLink, function(req, res, next) {
  loadPropellants(req, function(list) {
    res.render('admin/propellants', locals(req, defaults, {
        title: 'Propellant Types',
        propellants: list,
    }));
  });
});

router.get(propellantsLink + "propellants.csv", function(req, res, next) {
  loadPropellants(req, function(list) {
    const file = new csv.File();
    file.colLabel('Manufacturer');
    file.colLabel('Propellant');
    file.colLabel('Total');
    file.colLabel('Available');
    file.colLabel('Flame Color');
    file.colLabel('Smoke Color');
    file.colLabel('Sparky');
    file.row();

    list.forEach(info => {
      file.col(info.mfr);
      file.col(info.name);
      file.col(info.total);
      file.col(info.available);
      file.col(info.flameColor);
      file.col(info.smokeColor);
      file.col(info.sparky ? "TRUE" : "");
      file.row();
    });

    const text = file.produce();
    res.type(file.mimeType)
       .attachment('propellants.csv')
       .end(text);
  });
});

router.post(propellantsLink, authorized('metadata'), function(req, res, next) {
  function trim(s) {
    if (s != null) {
      s = s.trim();
      if (s !== '')
        return s;
    }
  }

  const mfrName = trim(req.body.manufacturer),
      name = trim(req.body.name),
      flameColor = trim(req.body.flameColor),
      smokeColor = trim(req.body.smokeColor),
      sparky = req.body.sparky || false;

  if (mfrName == null || name == null) {
    res.status(400).send('Missing manufacturer/propellant name');
    return;
  }

  metadata.getManufacturers(req, function(manufacturers) {
    const mfr = manufacturers.byName(mfrName);
    if (mfr == null) {
      res.status(400).send('Invalid manufacturer');
      return;
    }

    function done() {
      metadata.flush();
      res.redirect(303, propellantsLink);
    }

    if (flameColor == null && smokeColor == null && !sparky) {
      // delete the entry if any
      req.db.PropellantInfo.deleteMany({
        _manufacturer: mfr._id,
        name,
      }, req.success(done));
    } else {
      // upsert the entry with values
      req.db.PropellantInfo.findOneAndUpdate({
        _manufacturer: mfr._id,
        name,
      }, {
        flameColor,
        smokeColor,
        sparky,
      }, {
        upsert: true,
      }, req.success(done));
    }
  });
});

/*
 * /admin/propellants/guess.csv
 * Download a spreadsheet of the guessed colors from the propellant names.
 */
const FLAME = ['red', 'orange', 'yellow', 'blue', 'green', 'pink'];
const SMOKE = ['white', 'black'];

function guessColor(name, colors) {
  if (name == null || name === '' || name == 'black powder')
    return;
  const words = name.toLowerCase().split(/[^\w]+/);

  // find a word that is a color name
  let color = words.reduce((found, word) => {
    if (found != null)
      return found;
    return colors.find(c => word == c);
  }, null);
  if (color == null) {
    // find a word that starts with a color name
    color = words.reduce((found, word) => {
      if (found != null)
        return found;
      return colors.find(c => word.startsWith(c));
    }, null);
  }
  return color;
}

router.get(propellantsLink + "guess.csv", function(req, res, next) {
  metadata.getManufacturers(req, function(manufacturers) {
    req.db.Motor.find({ propellantInfo: { $ne: null } }).exec(req.success(function(motors) {
      const unique = {};
      motors.forEach(motor => {
        if (motor.propellantInfo == null || motor.propellantInfo === '')
          return;
        const mfr = manufacturers.byId(motor._manufacturer).abbrev;
        const key = mfr + ' ' + motor.propellantInfo;
        let entry = unique[key];
        if (entry == null) {
          entry = unique[key] = {
            key: key.replace(/\s+/g, '-'),
            mfr,
            name: motor.propellantInfo,
            total: 0,
            available: 0,
            flameColor: guessColor(motor.propellantInfo, FLAME),
            smokeColor: guessColor(motor.propellantInfo, SMOKE),
            sparky: false,
          };
        }
        entry.total++;
        if (motor.isAvailable)
          entry.available++;
        if (motor.sparky)
          entry.sparky = true;
      });

      const file = new csv.File();
      file.colLabel('Manufacturer');
      file.colLabel('Propellant');
      file.colLabel('Flame Color');
      file.colLabel('Smoke Color');
      file.colLabel('Sparky');
      file.row();

      const names = Object.keys(unique);
      names.sort((a, b) => a.localeCompare(b));
      names.forEach(n => {
        const info = unique[n];
        file.col(info.mfr);
        file.col(info.name);
        file.col(info.flameColor);
        file.col(info.smokeColor);
        file.col(info.sparky ? "TRUE" : "");
        file.row();
      });

      const text = file.produce();
      res.type(file.mimeType)
         .attachment('guess.csv')
         .end(text);
    }));
  });
});

/*
 * /admin/cases/
 * List the case types by manufactuer, renders with admin/cases.hbs template.
 */
router.get('/admin/cases/', function(req, res, next) {
  metadata.getManufacturers(req, function(manufacturers) {
    req.db.Motor.find({ caseInfo: { $ne: null }, type: { $ne: 'SU' } }).exec(req.success(function(motors) {
      const unique = {};
      motors.forEach(motor => {
        if (motor.caseInfo == null || motor.caseInfo === '')
          return;
        const mfr = manufacturers.byId(motor._manufacturer).abbrev;
        const key = mfr + ' ' + motor.caseInfo;
        let entry = unique[key];
        if (entry == null) {
          entry = unique[key] = {
            mfr,
            name: motor.caseInfo,
            total: 0,
            available: 0,
            diameters: [],
          };
        }
        entry.total++;
        if (motor.isAvailable)
          entry.available++;
        const d = units.formatMMTFromMKS(motor.diameter);
        if (entry.diameters.indexOf(d) < 0)
          entry.diameters.push(d);
      });
      const names = Object.keys(unique);
      names.forEach(n => {
        const entry = unique[n];
        entry.few = entry.total <= 1;
      });
      names.sort(helpers.nameCompare);
      res.render('admin/cases', locals(req, defaults, {
        title: 'Motor Cases',
        cases: names.map(n => {
          const o = unique[n];
          o.diameters.sort();
          o.diameter = o.diameters.sort().join();
          return o;
        }),
      }));
    }));
  });
});


/*
 * /admin/certdocs
 * Overall summary of certification documents.
 */
router.get('/admin/certdocs/', authorized('motors'), function(req, res, next) {
  req.db.MotorCert.countDocuments(req.success(function(count) {
    res.render('admin/certdocs', locals(req, defaults, {
      title: 'Certification Docs',
      totalCount: count,
      loadLink: '/admin/certdocs/loadlinks.html',
    }));
  }));
});

/*
 * /admin/certdocs/loadlinks.html
 * Find links to certification letters and load them into the DB.
 */
function download(url, cb, forward) {
  let http;
  if (/^https:\/\//.test(url))
    http = require('https');
  else if (/^http:\/\//.test(url))
    http = require('http');
  else
    return cb(null);

  const fileName = decodeURI(url.replace(/^.*\//, '').replace(/#.*$/, ''));

  http.get(url, res => {
    if (res.statusCode >= 300 && res.statusCode < 400) {
      if (forward == null)
        forward = 0;
      if (forward < 3 && res.headers.location)
        download(res.headers.location, cb, forward + 1);
      else
        cb(null);
      res.destroy();
      return;
    }
    if (res.statusCode != 200) {
      res.destroy();
      return cb(null);
    }

    const chunks = [];
    res.on('data', function(chunk) {
      chunks.push(chunk);
    }).on('end', function() {
      const content = Buffer.concat(chunks);
      let contentType = res.headers['content-type'];
      if (contentType != null)
        contentType = contentType.replace(/;.*$/, '').trim();
      if (contentType === 'application/pdf' ||
          contentType === 'application/msword' ||
          contentType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        cb({ fileName, contentType, content });
      } else {
        return cb({ fileName, contentType });
      }
    });
  }).on('error', function(err) {
    cb(null);
  });
}

router.get('/admin/certdocs/loadlinks.html', authorized('motors'), function(req, res, next) {
  req.db.Motor.find({ dataSheet: { $ne: null } }).exec(req.success(function(motors) {
    const downloads = [];
    let invalid = 0;
    let cleared = 0;
    let dups = 0;
    const added = [];
    motors.forEach((motor, i) => {
      downloads.push(cb => {
        download(motor.dataSheet, file => {
          if (file == null) {
            invalid++;
            motor.dataSheet = null;
            motor.save();
            cleared++;
            return cb(null, { motor });
          }
          if (motor.certDate != null && file.fileName != null && file.contentType != null && file.content != null) {
            req.db.MotorCert.find({ _motor: motor._id }, req.success(function(existing) {
              const dup = existing.find(c => Buffer.compare(file.content, c.content) == 0);
              if (dup != null) {
                dups++;
                return cb(null, { motor });
              }
              const cert = new req.db.MotorCert({
                _motor: motor,
                _contributor: req.user,
                _certOrg: motor._certOrg,
                certDate: motor.certDate,
                contentType: file.contentType,
                fileName: file.fileName,
                content: file.content,
              });
              added.push(cert);
              cb(null, { motor, file });
            }));
          } else {
            invalid++;
            cb(null, { motor });
          }
        });
      });
    });
    async.parallel(downloads, req.success(results => {
      if (added.length > 0) {
        req.db.MotorCert.insertMany(added, req.success(updated => {
          res.render('admin/certdocs_loadlinks', locals(req, defaults, {
            title: 'Load Certification Docs',
            downloadCount: downloads.length,
            invalidCount: invalid,
            addedCount: updated.length,
            added: updated,
            dupCount: dups,
            clearedCount: cleared,
          }));
        }));
      } else {
        res.render('admin/certdocs_loadlinks', locals(req, defaults, {
          title: 'Load Certification Docs',
          downloadCount: downloads.length,
          invalidCount: invalid,
          addedCount: 0,
          added: [],
          dupCount: dups,
          clearedCount: cleared,
        }));
      }
    }));
  }));
});


/*
 * What the review page shows for a note. The author is omitted if not known, when
 * marking the note as spam deletes only the note.
 */
function noteToReview(note) {
  const author = contributors.isDeletedUser(note._contributor) ? null : note._contributor;
  return {
    _id: note._id,
    subject: note.subject,
    content: note.content,
    author: author && author.name,
    canBeSpam: author == null || !author.hasAnyPermission(),
  };
}

/*
 * /admin/notes
 * Review new notes and approve or delete as spam.
 */
router.get(noteReview, authorized('motors'), function(req, res, next) {
  const unreviewed = model => model.find({ '$or': [ { approved: false }, { approved: null } ] })
                                   .populate('_contributor', 'name email permissions');
  unreviewed(req.db.MotorNote).exec(req.success(function(motorNotes) {
    unreviewed(req.db.SimFileNote).exec(req.success(function(simFileNotes) {
      res.render('admin/notes', locals(req, defaults, {
        title: 'Review Notes',
        motorNotes: motorNotes.map(noteToReview),
        simFileNotes: simFileNotes.map(noteToReview),
        noNotes: motorNotes.length + simFileNotes.length == 0,
      }));
    }));
  }));
});

router.post(noteReview + ':kind/:id/spam', authorized('motors'), function(req, res, next) {
  if (!req.db.isId(req.params.id))
    return res.sendStatus(400);

  const model = req.params.kind === 'motor' ? req.db.MotorNote : req.db.SimFileNote;
  model.findOne({ _id: req.db.mongoose.Types.ObjectId(req.params.id) }, req.success(function(note) {
    if (note == null)
      return res.sendStatus(404);
    contributors.deleteSpam(req.db, note, req.success(function() {
      res.sendStatus(200);
    }));
  }));
});

/*
 * /admin/contributors/delete.html
 * Delete an account by email, for requests from people who cannot log in.
 * Requires the editContributors permission.
 */
router.get(deleteContributorLink, authorized('contributors'), function(req, res, next) {
  res.render('admin/deletecontributor', locals(req, defaults, {
    title: 'Delete Account',
    submitLink: deleteContributorLink,
  }));
});

router.post(deleteContributorLink, authorized('contributors'), function(req, res, next) {
  const email = (req.body.email || '').trim();
  const confirming = req.hasBodyProperty('confirmEmail');
  const confirmEmail = (req.body.confirmEmail || '').trim();

  function show(extra) {
    res.render('admin/deletecontributor', locals(req, defaults, Object.assign({
      title: 'Delete Account',
      submitLink: deleteContributorLink,
      email: email,
    }, extra)));
  }

  if (!req.db.schema.EmailRegex.test(email)) {
    show({ errors: ['Please enter the account email address.'] });
    return;
  }
  if (contributors.isDeletedEmail(email)) {
    show({ errors: ['The Deleted User account cannot be deleted.'] });
    return;
  }

  req.db.Contributor.findOne({ email: email }, req.success(function(contributor) {
    if (contributor == null) {
      show({ errors: ['No account with that email address.'] });
      return;
    }
    if (sameId(contributor._id, req.user._id)) {
      show({ errors: ['Use My Profile to delete the account you are logged in as.'] });
      return;
    }

    contributors.accountSummary(req.db, contributor, req.success(function(summary) {
      if (!confirming || confirmEmail.toLowerCase() !== email.toLowerCase()) {
        const errors = confirming ? ['Type the email address exactly to confirm.'] : undefined;
        show({
          contributor: contributor,
          summary: summary,
          errors: errors,
        });
        return;
      }

      contributors.deleteAccount(req.db, contributor, req.success(function() {
        show({
          deleted: true,
          name: contributor.name,
        });
      }));
    }));
  }));
});

router.post(noteReview + ':kind/:id/approve', authorized('motors'), function(req, res, next) {
  if (!req.db.isId(req.params.id))
    return res.sendStatus(400);

  const model = req.params.kind === 'motor' ? req.db.MotorNote : req.db.SimFileNote;
  model.updateOne({ _id: req.db.mongoose.Types.ObjectId(req.params.id) },
                  { approved: true },
                  req.success(function(info) {
                    res.sendStatus(info.n == 1 ? 200 : 404);
                  }));
});

module.exports = router;
