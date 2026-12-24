/*
 * Copyright 2016 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const express = require('express'),
      router = express.Router(),
      passport = require('passport'),
      crypto = require('crypto'),
      sendgrid = require('@sendgrid/mail'),
      https = require('https'),
      config = require('../config/server.js'),
      schema = require('../database/schema'),
      mounts = require('../lib/mounts'),
      units = require('../lib/units'),
      context = require('../lib/context'),
      metadata = require('../lib/metadata'),
      errors = require('../lib/errors'),
      designfiles = require('../simulate/designfiles'),
      rocketdesign = require('../lib/rocketdesign'),
      guiderun = require('../simulate/guiderun'),
      fileUpload = require('express-fileupload'),
      locals = require('./locals.js'),
      authenticated = require('./authenticated.js'),
      contributors = require('../lib/contributors'),
      { sameId } = require('../lib/ids');

const loginLink = '/mystuff/login.html',
      registerLink = '/mystuff/register.html',
      forgotLink = '/mystuff/forgotpasswd.html',
      verifyLink = '/mystuff/verify.html',
      resetLink = '/mystuff/resetpasswd.html',
      favoritesLink = '/mystuff/favorites.html',
      rocketsLink = '/mystuff/rockets.html',
      searchLink = '/mystuff/publicrockets.html',
      preferencesLink = '/mystuff/preferences.html',
      profileLink = '/mystuff/profile.html',
      deleteLink = '/mystuff/delete.html',
      deletedLink = '/mystuff/deleted.html';

const defaults = {
  layout: 'mystuff',
  loginLink: loginLink,
  registerLink: registerLink,
  forgotLink: forgotLink,
};

/**
 * Get the page to go to after logging in or registering, for the form to send back.
 * It is kept in the session for going between the login and register pages, or back to one after an error.
 * @return {string|undefined} undefined to go to the profile page
 */
function getRedirect(req) {
  const referer = req.header('Referer') || '';
  let redirect;

  if (req.session.loginRedirect) {
    // use the defined redirect page
    redirect = req.session.loginRedirect;
    delete req.session.loginRedirect;
  } else if (/(login|register)\.html/.test(referer)) {
    // still on the way to the same page
    redirect = req.session.formRedirect;
  } else if ((/^https?:\/\/(www\.)?thrustcurve\.org\//.test(referer) ||
              /^http:\/\/localhost:\d+\//.test(referer)) &&
             !/\/sw\.js$/.test(referer)) {
    // use the referrer, since it's a page on the site (Safari gives the service worker if there is none)
    redirect = referer;
  }

  if (redirect)
    req.session.formRedirect = redirect;
  else
    delete req.session.formRedirect;
  return redirect;
}

/*
 * /mystuff/login.html
 * Passport login flow, probably redirected from another page requiring a user.
 * Renders with mystuff/login.hbs template.
 */
router.get(loginLink, function(req, res, next) {
  // render the login page
  res.render('mystuff/login', locals(req, defaults, {
    title: 'Log In',
    layout: 'info',
    submitLink: loginLink,
    redirect: getRedirect(req),
  }));
});
router.get('/login.jsp', function(req, res, next) {
  res.redirect(301, loginLink);
});

router.post(loginLink, passport.authenticate('local', {
  failureRedirect: loginLink,
  keepSessionInfo: true
}), function(req, res, next) {
  const redirect = req.body.redirect || req.query.redirect || profileLink;
  res.redirect(redirect);
});

/*
 * /mystuff/register.html
 * Renders with mystuff/register.hbs template.
 */
router.get(registerLink, function(req, res, next) {
  res.render('mystuff/register', locals(req, defaults, {
    title: 'Register',
    layout: 'info',
    info: { showEmail: true },
    submitLink: registerLink,
    redirect: getRedirect(req),
  }));
});
router.get(['/register.jsp'], function(req, res, next) {
  res.redirect(301, registerLink);
});

router.post(registerLink, function(req, res, next) {
  // collect parameters
  const info = {},
      errors = [];

  let v = req.body.name.trim();
  if (v == null || v === '') {
    errors.push('Please enter your name for public display.');
  } else {
    info.name = v;
  }

  v = req.body.email.trim();
  if (v == null || v === '' || !schema.EmailRegex.test(v)) {
    errors.push('Please enter your email address as your login name.');
  } else if (contributors.isDeletedEmail(v)) {
    errors.push('That email address is reserved.');
  } else {
    info.email = v;
  }

  v = req.body.password;
  if (v == null || v === '') {
    errors.push('Please enter a password to protect your account.');
  } else {
    info.password = v;

    v = req.body.password2;
    if (v != info.password)
      errors.push('Please confirm your password by entering it twice.');
  }

  v = req.body.showEmail;
  if (v)
    info.showEmail = true;
  else
    info.showEmail = false;

  function sendErrors() {
    res.render('mystuff/register', locals(req, defaults, {
      title: 'Register',
      layout: 'info',
      info: info,
      errors: errors,
      submitLink: registerLink,
      redirect: req.body.redirect,
    }));
  }
  if (errors.length > 0) {
    sendErrors();
    return;
  }

  // check captcha
  const data = ('secret=' + process.env.RECAPTCHA_SECRET +
              '&response=' + encodeURIComponent(req.body['g-recaptcha-response']));
  const post = https.request({
    hostname: 'www.google.com',
    port: 443,
    path: '/recaptcha/api/siteverify',
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': data.length,
      'Accept': 'application/json',
    }
  }, rsp => {
    rsp.on('data', d => {
      let r;
      try {
        r = JSON.parse(d.toString());
      } catch (e) {
      }
      if (r == null || r.success !== true) {
        errors.push('Please solve the captcha.');
        sendErrors();
      } else {
        // make sure the email isn't already in use
        req.db.Contributor.findOne({ email: info.email }, req.success(function(existing) {
          if (existing) {
            res.render('mystuff/forgotpasswd', {
              title: 'Forgot Password',
              layout: 'info',
              email: info.email,
              errors: ['Email address already registered.'],
              submitLink: forgotLink,
            });
            return;
          }

          // create the user and log them in
          info.lastLogin = new Date();
          const model = new req.db.Contributor(info);
          model.save(req.success(function(updated) {
            req.login(updated, { keepSessionInfo: true }, function(err) {
              if (err)
                return next(err);

              const redirect = req.body.redirect || req.query.redirect || profileLink;
              res.redirect(redirect);
            });
          }));
        }));
      }
    });
  });
  post.on('error', next);
  post.write(data);
  post.end();
});


/*
 * /mystuff/forgotpasswd.html
 * Renders with mystuff/forgotpasswd.hbs template.
 */
router.get(forgotLink, function(req, res, next) {
  res.render('mystuff/forgotpasswd', locals(req, defaults, {
    title: 'Forgot Password',
    submitLink: forgotLink,
  }));
});
router.get('/forgotpasswd.jsp', function(req, res, next) {
  res.redirect(301, forgotLink);
});

router.post(forgotLink, function(req, res, next) {
  const email = req.body.username.trim();
  req.db.Contributor.findOne({ email: email }).exec(req.success(function(user) {
    if (user == null) {
      res.render('mystuff/forgotpasswd', locals(req, defaults, {
        title: 'Forgot Password',
        submitLink: forgotLink,
        email: email,
        errors: [ "No user with that email registered." ]
      }));
      return;
    }

    crypto.randomBytes(20, function(err, buf) {
      const token = buf.toString('hex');

      user.resetToken = token;
      user.resetExpires = Date.now() + 30 * 60 * 1000; // 30m
      user.save(req.success(function(updated) {
        const origin = 'https://' + process.env.DOMAIN;
        const link = origin + resetLink + "?t=" + token;

        sendgrid.setApiKey(config.sendGridApiKey);
        sendgrid.send({
          to: email,
          from: 'noreply@thrustcurve.org',
          subject: 'ThrustCurve.org password reset',
          text: `
You (or someone pretending to be you) requested that your ThrustCurve.org password be reset.
Please click this link or paste it into your browser address bar to choose a new password:

${link}

If you did not request this, please ignore this email and your password will remain unchanged.
`,
          html: `
<p>You (or someone pretending to be you) requested that your ThrustCurve.org password be reset.
Please click this link or paste it into your browser address bar to choose a new password:</p>
<p style="font-size: large;"><a href="${link}">${link}</a></p>
<p>If you did not request this, please ignore this email and your password will remain unchanged.</p>
<p><img width="200" height="40" src="${origin}/images/footer-logo.png" alt="ThrustCurve.org"></p>
`,
        }).then(() => {
          res.render('mystuff/forgotpasswd', locals(req, defaults, {
            title: 'Forgot Password',
            submitLink: forgotLink,
            email: email,
            isSent: true,
          }));
        }).catch(e => {
          res.status(e.status || 500);
          res.render('error', {
            title: 'Email Error',
            layout: 'mystuff',
            url: req.url,
            error: e,
          });
        });
      }));
    });
  }));
});

/*
 * /mystuff/resetpasswd.html
 * Renders with mystuff/resetpasswd.hbs template.
 */
function getTokenUser(req, res, next) {
  let token = req.body.token || req.query.token || req.query.t;
  if (token)
    token = token.trim();

  if (token == null || token === '') {
    res.render('mystuff/forgotpasswd', locals(req, defaults, {
      title: 'Forgot Password',
      submitLink: forgotLink,
      errors: [ "Password reset link invalid." ]
    }));
  } else {
    req.db.Contributor.findOne({
      resetToken: token,
      resetExpires: { $gt: Date.now() }
    }).exec(req.success(function(user) {
      if (user == null) {
        res.render('mystuff/forgotpasswd', locals(req, defaults, {
          title: 'Forgot Password',
          submitLink: forgotLink,
          errors: [ "Password reset link expired." ]
        }));
      } else {
        next(token, user);
      }
    }));
  }
}

router.get(resetLink, function(req, res, next) {
  getTokenUser(req, res, function(token, user) {
    res.render('mystuff/resetpasswd', locals(req, defaults, {
      title: 'Reset Password',
      submitLink: resetLink,
      token: token,
    }));
  });
});

router.post(resetLink, function(req, res, next) {
  getTokenUser(req, res, function(token, user) {
    const errors = [];

    const password = req.body.password;
    if (password == null || password === '') {
      errors.push('Please enter a password to protect your account.');
    } else {
      const confirm = req.body.password2;
      if (confirm != password)
        errors.push('Please confirm your password by entering it twice.');
    }

    if (errors.length > 0) {
      res.render('mystuff/resetpasswd', locals(req, defaults, {
        title: 'Reset Password',
        submitLink: resetLink,
        token: token,
        errors: errors
      }));
    } else {
      // update the user and log them in
      user.resetToken = undefined;
      user.resetExpires = undefined;
      user.lastLogin = new Date();
      user.password = password;
      user.save(req.success(function(updated) {
        req.login(updated, { keepSessionInfo: true }, function(err) {
          if (err)
            return next(err);

          res.redirect(profileLink);
        });
      }));
    }
  });
});


/*
 * /mystuff/verify.html
 * Renders with mystuff/verify.hbs template.
 */
router.get(verifyLink, authenticated, function(req, res, next) {
  let token = req.query.token || req.query.t;
  if (token)
    token = token.trim();

  const errors = [];
  if (token != null && token !== '') {
    if (token === req.user.verifyToken && req.user.verifyExpires > Date.now()) {
      req.user.verified = true;
      req.user.verifyToken = null;
      req.user.verifyExpires = null;
      req.user.save(req.success(function(updated) {
        res.redirect(303, profileLink);
      }));
      return;
    }
    errors.push('Email verification link expired.');
  }

  // generate a token and email it
  crypto.randomBytes(20, function(err, buf) {
    const token = buf.toString('hex');

    req.user.verifyToken = token;
    req.user.verifyExpires = Date.now() + 30 * 60 * 1000; // 30m
    req.user.save(req.success(function(updated) {
      const link = 'https://' + req.headers.host + verifyLink + "?t=" + token;

      sendgrid.setApiKey(config.sendGridApiKey);
      sendgrid.send({
        to: req.user.email,
        from: 'noreply@thrustcurve.org',
        subject: 'ThrustCurve.org email verification',
        text: `
You requested that your ThrustCurve.org email address be verified.
Please click this link or paste it into your browser address bar to complete the process:

${link}
`,
        html: `
<p>You requested that your ThrustCurve.org email address be verified.
Please click this link or paste it into your browser address bar to complete the process:</p>
<p style="font-size: large;"><a href="${link}">${link}</a></p>
<p><img width="200" height="40" src="https://www.thrustcurve.org/images/footer-logo.png" alt="ThrustCurve.org"></p>
`,
      }).then(() => {
        res.render('mystuff/verifyemail', locals(req, defaults, {
          title: 'Verify Email',
          email: req.user.email,
          isSent: true,
          errors,
        }));
      }).catch(e => {
        res.status(e.status || 500);
        res.render('error', {
          title: 'Email Error',
          layout: 'mystuff',
          url: req.url,
          error: e,
        });
      });
    }));
  });
});


/*
 * /mystuff/favorites.html
 * Renders with mystuff/favorites.hbs template.
 */
router.get('/mystuff/favorites.html', authenticated, function(req, res, next) {
  req.db.FavoriteMotor.find({ _contributor: req.user._id }).exec(req.success(function(favorites) {
    req.db.MotorView.find({ _contributor: req.user._id }).sort({ updatedAt: -1 }).limit(100).exec(req.success(function(recents) {
      const ids = [];

      // colect IDs of favorite motors
      for (let i = 0; i < favorites.length; i++)
        ids.push(favorites[i]._motor.toString());

      // filter out favorites and de-dup
      if (recents.length > 0) {
        for (let i = 0; i < recents.length; ) {
          const id = recents[i]._motor.toString();
          if (ids.indexOf(id) < 0) {
            // add to motor IDs
            ids.push(id);
            i++;
          } else {
            // remove from recents
            recents.splice(i, 1);
          }
        }
      }

      // fetch needed motors
      req.db.Motor.find({ '_id': { $in: ids } }).populate('_manufacturer', 'abbrev').exec(req.success(function(motors) {
        const map = {};

        // hand-populate favorites and recents
        for (let i = 0; i < motors.length; i++) {
          const id = motors[i]._id.toString();
          map[id] = motors[i];
        }
        for (let i = 0; i < favorites.length; i++) {
          const id = favorites[i]._motor.toString();
          favorites[i]._motor = map[id];
        }
        for (let i = 0; i < recents.length; i++) {
          const id = recents[i]._motor.toString();
          recents[i]._motor = map[id];
        }

        res.render('mystuff/favorites', locals(req, defaults, {
          title: 'Favorite Motors',
          favorites: favorites,
          recents: recents,
        }));
      }));
    }));
  }));
});

function addFavorite(req, res, motor) {
  if (!req.db.isId(motor)) {
    // invalid motor ID
    res.status(404).send('Invalid motor ID');
  } else {
    req.db.FavoriteMotor.findOne({ _contributor: req.user._id, _motor: motor }, req.success(function(favorite) {
      if (favorite) {
        // already a favorite
        res.redirect(favoritesLink);
      } else {
        favorite = new req.db.FavoriteMotor({
          _contributor: req.user._id,
          _motor: motor
        });
        favorite.save(req.success(function(saved) {
          // now is a favorite
          res.redirect(favoritesLink);
        }));
      }
    }));
  }
}

router.get('/mystuff/addfavorite.html', authenticated, function(req, res, next) {
  addFavorite(req, res, req.query.motor);
});
router.post('/mystuff/addfavorite.html', authenticated, function(req, res, next) {
  addFavorite(req, res, req.body.motor);
});

function removeFavorite(req, res, motor) {
  if (!req.db.isId(motor)) {
    // invalid motor ID
    res.redirect(favoritesLink);
  } else {
    req.db.FavoriteMotor.deleteMany({ _contributor: req.user._id, _motor: motor }, req.success(function() {
      res.redirect(favoritesLink);
    }));
  }
}

router.get('/mystuff/removefavorite.html', authenticated, function(req, res, next) {
  removeFavorite(req, res, req.query.motor);
});
router.post('/mystuff/removefavorite.html', authenticated, function(req, res, next) {
  removeFavorite(req, res, req.body.motor);
});


const MaxDesignFile = 5 * 1024 * 1024;

/*
 * /mystuff/rockets.html
 * Renders with mystuff/rockets.hbs template.
 * A dropped design file starts a rocket: the add form opens with what the file
 * contained and asks for anything it left out. Nothing is saved until the form is.
 * When MMRSIM_API_KEY is set, MMRocket Sim is given a few seconds to fill any
 * measurement the file left out. A timeout or an unavailable service keeps the
 * local reading.
 */
function renderRockets(req, res, extra) {
  req.db.Rocket.find({ _contributor: req.user._id }, schema.RocketListFields, req.success(function(rockets) {
    const lengthUnit = units.getUnitPref('length').label,
          massUnit = units.getUnitPref('mass').label;
    res.render('mystuff/rockets', locals(req, defaults, Object.assign({
      title: 'My Rockets',
      rockets: rockets,
      isDeleted: req.query.result == 'deleted',
      lengthUnits: units.length,
      massUnits: units.mass,
      bodyDiameterUnit: lengthUnit,
      mmtDiameterUnit: 'mm',
      weightUnit: massUnit,
      searchLink,
    }, extra || {})));
  }));
}

router.get(rocketsLink, authenticated, function(req, res, next) {
  renderRockets(req, res);
});

function designUpload() {
  return context.keep(fileUpload({
    limits: { fileSize: MaxDesignFile },
  }));
}

router.post(rocketsLink, authenticated, designUpload(), function(req, res, next) {
  let file = req.files && req.files.file;
  if (Array.isArray(file)) {
    if (file.length !== 1) {
      renderRockets(req, res, { errors: ['Drop a single design file.'] });
      return;
    }
    file = file[0];
  }
  if (file == null) {
    renderRockets(req, res, { errors: ['Drop a single design file.'] });
    return;
  }
  if (file.truncated) {
    renderRockets(req, res, { errors: ['That design file is larger than 5 MB.'] });
    return;
  }

  readDesignFile(file).then(function(read) {
    acceptDesignFile(req, res, file, read);
  }).catch(next);
});

function acceptDesignFile(req, res, file, read) {
  if (read.extracted == null) {
    renderRockets(req, res, { errors: read.errors });
    return;
  }

  const built = rocketdesign.fromDesign(read.extracted, {
    lengthUnit: units.getUnitPref('length').label,
    massUnit: units.getUnitPref('mass').label,
    guideUnit: units.defaultGuideLength().unit,
    fileName: file.name,
  });
  const imported = new req.db.RocketImport({
    _contributor: req.user._id,
    token: crypto.randomBytes(16).toString('hex'),
    note: rocketdesign.prompt(built.missing),
    name: designFileName(file, read.extracted.format),
    format: read.extracted.format,
    mimeType: read.extracted.mimeType,
    content: read.content,
    stages: built.rocket.stages,
    mmrsimShareLink: read.extracted.mmrsimShareLink,
    notes: read.extracted.mmrsimNotes,
  });

  imported.save(req.success(function(saved) {
    holdRocketImport(req, saved);
    showEditRocket(req, res, {
      title: 'Add Rocket',
      isNew: true,
      rocket: built.rocket,
      designImport: saved.token,
      designNote: saved.note,
      designNotes: saved.notes,
      designFileName: saved.name,
      submitLink: '/mystuff/rocket/new/edit.html',
      cancelLink: rocketsLink,
    });
  }));
}


/*
 * /mystuff/publicrockets.html
 * Renders with mystuff/publicrockets.hbs template.
 */
router.get(searchLink, authenticated, function(req, res, next) {
  const q = { public: true, _contributor: { $ne: req.user._id } };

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

  const title = "Search Public Rockets",
        template = 'mystuff/publicrockets';

  if (criteria > 0) {
    req.db.Rocket.find(q, schema.RocketListFields, { sort: { updatedAt: -1 } })
                 .populate('_contributor').exec(req.success(function(rockets) {
      rockets.forEach(r => r.copyLink = '/mystuff/rocket/' + r._id + '/copy.html');
      res.render(template, locals(req, defaults, {
        title,
        publicCount: rockets.length,
        publicRockets: rockets,
        searched: true,
      }));
    }));
  } else {
    res.render(template, locals(req, defaults, {
      title,
      publicCount: 0,
      searched: false,
    }));
  }
});


/*
 * /mystuff/rocket/id/
 * Renders with mystuff/rocketdetails.hbs template.
 */
router.get('/mystuff/rocket/:id/', authenticated, function(req, res, next) {
  const id = req.params.id;
  if (req.db.isId(id)) {
    req.db.Rocket.findOne({ _contributor: req.user._id, _id: id }, req.success(function(rocket) {
      if (rocket == null) {
        res.redirect(303, rocketsLink);
        return;
      }

      const mount = mounts.launchMount(rocket);
      const { mmtDiameter, mmtLength } = mounts.mountMKS(mount);
      fillSimLink(req, rocket);

      metadata.getRocketMotors(req, rocket, function(fit) {
        if (fit.count > 0) {
          const prefs = req.user.preferences || {};
          const types = fit.types.map(t => {
            return {
              value: t,
              checked: prefs.ignoreTypes == null || prefs.ignoreTypes.indexOf(t) < 0,
            };
          });
          const manufacturers = fit.manufacturers.map(m => {
            return {
              _id: m._id,
              name: m.name,
              abbrev: m.abbrev,
              checked: prefs.ignoreManufacturers == null || prefs.ignoreManufacturers.indexOf(m.abbrev) < 0,
            };
          });
          res.render('mystuff/rocketdetails', locals(req, defaults, {
            title: rocket.name,
            rocket: rocket,
            mount: mount,
            mmtDiameter: mmtDiameter,
            mmtLength: mmtLength,
            fit: fit,

            motorCount: fit.count,

            classes: fit.impulseClasses,
            classCount: fit.impulseClasses.length,
            classRange: fit.classRange,

            types: types,
            typeCount: fit.types.length,
            singleType: fit.types.length == 1 ? fit.types[0] : undefined,

            manufacturers: manufacturers,
            manufacturerCount: fit.manufacturers.length,
            singleManufacturer: fit.manufacturers.length == 1 ? fit.manufacturers[0] : undefined,

            result: req.query.result,
            isCreated: req.query.result == 'created',
            isSaved: req.query.result == 'saved',
            isUnchanged: req.query.result == 'unchanged',
            editLink: '/mystuff/rocket/' + id + '/edit.html',
            deleteLink: '/mystuff/rocket/' + id + '/delete.html',
            copyLink: '/mystuff/rocket/' + id + '/copy.html',
            designFileUrl: rocketdesign.designFileUrl(rocket),
            stabilityMissing: stabilityMissing(rocket),
            guideLink: '/motors/guide.html',
          }));
        } else {
          res.render('mystuff/rocketdetails', locals(req, defaults, {
            title: rocket.name,
            rocket: rocket,
            mount: mount,
            fit: fit,
            result: req.query.result,
            isCreated: req.query.result == 'created',
            isSaved: req.query.result == 'saved',
            isUnchanged: req.query.result == 'unchanged',
            editLink: '/mystuff/rocket/' + id + '/edit.html',
            deleteLink: '/mystuff/rocket/' + id + '/delete.html',
            copyLink: '/mystuff/rocket/' + id + '/copy.html',
            designFileUrl: rocketdesign.designFileUrl(rocket),
            stabilityMissing: stabilityMissing(rocket),
          }));
        }
      });
    }));
  } else {
    res.redirect(303, rocketsLink);
  }
});

// What the rocket lacks for the motor guide's stability check, as a phrase for
// the details page ("CG, CP and length"), or undefined when the check runs.
function stabilityMissing(rocket) {
  if (guiderun.rocketInputs(rocket).inputs.cg != null)
    return;
  const missing = [];
  if (!(rocket.cg > 0))
    missing.push('CG');
  if (!(rocket.cp > 0))
    missing.push('CP');
  if (!(mounts.launchMount(rocket).mmtAft > 0) && !(rocket.bodyLength > 0))
    missing.push('length');
  if (missing.length < 1)
    return;
  return missing.length === 1 ? missing[0] : missing.slice(0, -1).join(', ') + ' and ' + missing[missing.length - 1];
}

// Nobody waits on this request, so it gets the API's suggested two minutes.
const SimLinkTimeoutMs = 120 * 1000;
const simLinksPending = new Set();

// The share link is stored on the design file. A file whose upload did not get
// one is described in the background when its owner views it, and the link shows
// on a later view. One request per rocket is in flight at a time, and a file
// MMRocket Sim refused is not sent again.
function fillSimLink(req, rocket) {
  const file = rocket && rocket.designFile;
  if (file == null || file.content == null || file.mmrsimShareLink || file.mmrsimError)
    return;

  const key = process.env.MMRSIM_API_KEY;
  if (typeof key !== 'string' || key.trim() === '')
    return;

  const id = rocket._id.toString();
  if (simLinksPending.has(id))
    return;
  simLinksPending.add(id);

  designfiles.designLink(file.content, file.name, { timeoutMs: SimLinkTimeoutMs }).then(function(reply) {
    let update;
    if (reply.link != null)
      update = { 'designFile.mmrsimShareLink': reply.link };
    else if (reply.fileError)
      update = { 'designFile.mmrsimError': reply.error };
    if (update == null)
      return;
    // only the one field, so a save from the edit form in the meantime is kept
    return req.db.Rocket.updateOne({ _id: rocket._id, designFile: { $ne: null } }, { $set: update });
  }).catch(function(err) {
    console.error('unable to store MMRocket Sim link for rocket ' + id + ': ' + (err && err.message));
  }).finally(function() {
    simLinksPending.delete(id);
  });
}

/*
 * /mystuff/rocket/:id/design/:file
 * Download the design file stored on the rocket.
 */
router.get('/mystuff/rocket/:id/design/:file', function(req, res, next) {
  const id = req.params.id;
  if (!req.db.isId(id)) {
    res.status(404).end();
    return;
  }
  req.db.Rocket.findOne({ _id: id }, req.success(function(rocket) {
    const file = rocket && rocket.designFile;
    const isOwner = req.user != null && rocket != null &&
                    sameId(req.user._id, rocket._contributor);
    if (file == null || file.content == null) {
      res.status(404).end();
      return;
    }
    if (!rocket.public && !isOwner) {
      res.status(403).end();
      return;
    }
    res.attachment(rocketdesign.attachmentName(file.name))
       .type(file.mimeType || 'application/octet-stream')
       .send(file.content);
  }));
});

/*
 * /mystuff/rocket/id/edit.html
 * Renders with mystuff/editrocket.hbs template.
 */
router.get('/mystuff/rocket/:id/edit.html', authenticated, function(req, res, next) {
  const id = req.params.id;
  metadata.getAllMotors(req, function(metadata) {
    if (req.db.isId(id)) {
      req.db.Rocket.findOne({ _contributor: req.user._id, _id: id }, req.success(function(rocket) {
        if (rocket == null) {
          res.redirect(303, rocketsLink);
          return;
        }
        const mount = mounts.launchMount(rocket);
        res.render('mystuff/editrocket', locals(req, defaults, {
          title: 'Edit Rocket',
          isNew: false,
          rocket: rocket,
          mount: mount,
          ...positionUnits(rocket),
          lengthUnits: units.length,
          massUnits: units.mass,
          finishes: metadata.CdFinishes,
          mmtDiametersMM: metadata.diametersMM(),
          mmtDiameterIsMM: mount.mmtDiameterUnit === 'mm',
          submitLink: '/mystuff/rocket/' + id + '/edit.html',
          adapterLink: '/mystuff/rocket/' + id + '/adapter.html',
          cancelLink: '/mystuff/rocket/' + id + '/',
          designFileUrl: rocketdesign.designFileUrl(rocket),
        }));
      }));
    } else {
      // add new rocket
      const lengthUnit = units.getUnitPref('length').label,
          massUnit = units.getUnitPref('mass').label,
          guideDefault = units.defaultGuideLength();
      const mount = {
        mmtDiameter: 18,
        mmtDiameterUnit: 'mm',
        mmtLengthUnit: lengthUnit,
        mmtCount: 1,
      };

      res.render('mystuff/editrocket', locals(req, defaults, {
        title: 'Add Rocket',
        isNew: true,
        rocket: {
          'public': true,
          bodyDiameterUnit: lengthUnit,
          weightUnit: massUnit,
          cd: 0.6,
          guideLength: guideDefault.value,
          guideLengthUnit: guideDefault.unit,
        },
        mount: mount,
        bodyLengthUnit: lengthUnit,
        cgUnit: lengthUnit,
        cpUnit: lengthUnit,
        lengthUnits: units.length,
        massUnits: units.mass,
        finishes: metadata.CdFinishes,
        mmtDiametersMM: metadata.diametersMM(),
        mmtDiameterIsMM: true,
        submitLink: '/mystuff/rocket/new/edit.html',
        cancelLink: '/mystuff/rockets.html',
      }));
    }
  });
});
router.get('/updaterocket.jsp', function(req, res, next) {
  const id = req.query.id;
  if (id && /^[1-9][0-9]*$/.test(id)) {
    // old-style MySQL row ID; go to rocket edit
    req.db.Rocket.findOne({ migratedId: parseInt(id) }, req.success(function(found) {
      if (found)
        res.redirect(301, '/mystuff/rocket/' + found._id + '/edit.html');
      else
        res.redirect(303, rocketsLink);
    }));
  } else {
    res.redirect(301, rocketsLink);
  }
});

function showEditRocket(req, res, options) {
  metadata.getAllMotors(req, function(info) {
    const rocket = options.rocket;
    const mount = mounts.launchMount(rocket);
    const diameters = info.diametersMM();
    res.render('mystuff/editrocket', locals(req, defaults, {
      title: options.title,
      isNew: options.isNew,
      rocket: rocket,
      mount: mount,
      ...positionUnits(rocket),
      lengthUnits: units.length,
      massUnits: units.mass,
      finishes: metadata.CdFinishes,
      mmtDiametersMM: diameters,
      mmtDiameterIsMM: mmtMenu(mount, diameters),
      errors: options.errors,
      designImport: options.designImport,
      designNote: options.designNote,
      designNotes: options.designNotes,
      designFileName: options.designFileName,
      copyFrom: options.copyFrom,
      designFileUrl: options.isNew ? undefined : rocketdesign.designFileUrl(rocket),
      submitLink: options.submitLink,
      adapterLink: options.adapterLink,
      cancelLink: options.cancelLink,
    }));
  });
}

// The diameter menu only lists motor diameters. Anything else is typed in.
function mmtMenu(mount, diameters) {
  if (mount == null || mount.mmtDiameterUnit !== 'mm' || !(Number(mount.mmtDiameter) > 0))
    return false;
  return diameters.some(d => Number(d) === Number(mount.mmtDiameter));
}

// The length, CG and CP unit menus start at the rocket's own units, or else its body diameter's.
function positionUnits(rocket) {
  const fallback = (rocket && rocket.bodyDiameterUnit) || units.getUnitPref('length').label;
  return {
    bodyLengthUnit: (rocket && rocket.bodyLengthUnit) || fallback,
    cgUnit: (rocket && rocket.cgUnit) || fallback,
    cpUnit: (rocket && rocket.cpUnit) || fallback,
  };
}

// Design files held for add forms not yet saved, one entry per dropped file so
// forms in several tabs each keep their own. The records expire after a day.
const MaxHeldImports = 5;

function heldImports(req) {
  const held = req.session && req.session.rocketImports;
  return Array.isArray(held) ? held : [];
}

function holdRocketImport(req, saved) {
  const held = heldImports(req).concat([{ id: saved._id.toString(), token: saved.token }]);
  while (held.length > MaxHeldImports)
    removeRocketImport(req, held.shift());
  req.session.rocketImports = held;
}

// A new rocket's starting point when copying another: everything but its
// identity and timestamps, with stages, tubes and adapters getting new IDs.
function copyOf(source) {
  const copy = mounts.withoutIds(source.toObject());
  [ '_contributor', 'createdAt', 'updatedAt', 'migratedId', '__v' ].forEach(name => delete copy[name]);
  return copy;
}

// Calls done(source), the rocket the submitted form copies (one the user owns or
// a public one), or undefined when it copies none or that rocket is gone.
function loadCopySource(req, done) {
  const id = req.body.copyFrom;
  if (!req.db.isId(id)) {
    done();
    return;
  }
  req.db.Rocket.findOne({ $or: [ { _contributor: req.user._id }, { public: true } ], _id: id },
                        req.success(source => done(source || undefined)));
}

// Calls done(pending, missing). pending is the held design file the submitted form
// names. missing is true when the form names one that is no longer held, because
// it expired or was pushed out by newer drops.
function loadRocketImport(req, done) {
  const token = req.body && req.body.designImport;
  if (typeof token !== 'string' || token === '') {
    done();
    return;
  }
  const entry = heldImports(req).find(held => held.token === token);
  if (entry == null || !req.db.isId(entry.id)) {
    done(undefined, true);
    return;
  }
  req.db.RocketImport.findOne({ _id: entry.id, _contributor: req.user._id }, req.success(function(found) {
    if (found != null && found.token === token)
      done(found);
    else
      done(undefined, true);
  }));
}

// Forget the held design file for a saved form and delete its record.
function clearRocketImport(req, pending) {
  if (pending == null)
    return;
  const id = pending._id.toString();
  req.session.rocketImports = heldImports(req).filter(held => held.id !== id);
  removeRocketImport(req, { id });
}

function removeRocketImport(req, held) {
  if (held == null || !req.db.isId(held.id))
    return;
  req.db.RocketImport.deleteOne({ _id: held.id, _contributor: req.user._id }).catch(function(err) {
    console.error('unable to remove held design file ' + held.id + ': ' + (err && err.message));
  });
}

function readDesignFile(file) {
  const content = fileContents(file);
  const local = readLocalDesign(content, file);
  if (local.extracted == null)
    return Promise.resolve({ errors: local.errors });
  return designfiles.read(local.extracted, content, file && file.name).then(function(extracted) {
    return { extracted, content };
  });
}

function readLocalDesign(content, file) {
  const error = new errors.Collector();
  let format = designfiles.guessFormat(content);
  if (format == null)
    format = formatFromName(file && file.name);
  if (format == null)
    return { errors: ['That file is not an OpenRocket, RockSim, or RASAero design.'] };

  const data = format === 'OpenRocket' ? content : content.toString('utf8');
  const extracted = designfiles.parseData(format, data, error);
  if (extracted == null) {
    const messages = error.errors.map(entry => entry.message);
    return { errors: messages.length > 0 ? messages : ['Unable to read that design file.'] };
  }
  return { extracted };
}

function formatFromName(name) {
  if (typeof name !== 'string')
    return;
  const match = /\.([^.]+)$/.exec(name.trim());
  if (match == null)
    return;
  const info = designfiles.formatInfo(match[1]);
  return info && info.format;
}

function designFileName(file, format) {
  const name = file && typeof file.name === 'string' ? file.name.trim() : '';
  if (name !== '')
    return name;
  const info = designfiles.formatInfo(format);
  return 'design' + (info && info.extension ? info.extension : '');
}

function fileContents(file) {
  if (file == null || file.data == null)
    return Buffer.alloc(0);
  if (Buffer.isBuffer(file.data))
    return file.data;
  return Buffer.from(file.data);
}

// pending is the held design file for a new rocket, from loadRocketImport(), and
// importMissing is true when the form named one that is no longer held, and
// source is the rocket a new one copies, from copy.html
function doSubmitRocket(req, res, rocket, pending, importMissing, source) {
  let isNew = false;
  let isChanged = false;
  const errors = [];

  if (rocket == null) {
    rocket = Object.assign(source != null ? copyOf(source) : {}, {
      _contributor: req.user._id
    });
    isNew = true;
  }

  // the launch tube a design file measured (an import's, or a copied rocket's), so
  // saving drops where it ends if the form makes it another tube; an existing
  // rocket remembers its own
  const launchTube = isNew
    ? mounts.tubeOf(mounts.launchMount(pending != null ? { stages: pending.stages } : rocket))
    : undefined;

  // non-numeric values
  [ 'name',
    'website',
    'comments',
  ].forEach(function(p) {
    if (req.hasBodyProperty(p)) {
      const s = req.body[p].trim();
      if (s === '') {
        if (rocket[p] != null) {
          rocket[p] = undefined;
          isChanged = true;
        }
      } else {
        if (rocket[p] == null || req.body[p] != rocket[p].toString()) {
          rocket[p] = req.body[p];
          isChanged = true;
        }
      }
    }
  });
  if (rocket.name == null || rocket.name === '') {
    errors.push('Rocket name is required.');
  }
  if (rocket.website != null && !schema.UrlRegex.test(rocket.website)) {
    errors.push('Web page is not a valid URL.');
  }

  // check boxes, which are only sent when checked
  [ 'public',
    'electronicDeployment',
  ].forEach(function(p) {
    const v = req.body[p] == 'on' || req.body[p] == 'true';
    if (!!rocket[p] !== v) {
      rocket[p] = v;
      isChanged = true;
    }
  });

  // the motor mount fields go to the launch mount, which saving copies onto the rocket
  const mount = mounts.ensureLaunchMount(rocket);

  // dimensions with units
  [ 'bodyDiameter',
    'weight',
    'mmtDiameter',
    'mmtLength',
    'guideLength',
  ].forEach(function(valueProp) {
    const unitProp = valueProp + 'Unit',
        target = mounts.LaunchMountFields.includes(valueProp) ? mount : rocket;

    if (req.hasBodyProperty(valueProp)) {
      const v = parseFloat(req.body[valueProp]);
      let u = req.body[unitProp];

      if (valueProp == 'weight')
        u = units.mass.get(u);
      else
        u = units.length.get(u);

      if (isNaN(v) || v <= 0 || u == null)
        errors.push('Rocket ' + valueProp + ' (with unit) is required.');
      else if (target[valueProp] != v || target[unitProp] != u.label) {
        target[valueProp] = v;
        target[unitProp] = u.label;
        isChanged = true;
      }
    }
  });

  // optional length, and positions aft from the nose tip; blank clears one
  [ [ 'bodyLength', 'length' ],
    [ 'cg', 'CG' ],
    [ 'cp', 'CP' ],
  ].forEach(function([valueProp, label]) {
    const unitProp = valueProp + 'Unit';
    if (!req.hasBodyProperty(valueProp))
      return;
    const s = String(req.body[valueProp]).trim();
    if (s === '') {
      if (rocket[valueProp] != null) {
        rocket[valueProp] = undefined;
        rocket[unitProp] = undefined;
        isChanged = true;
      }
      return;
    }
    const v = parseFloat(s),
          u = units.length.get(req.body[unitProp]);
    if (isNaN(v) || v <= 0 || u == null)
      errors.push('Rocket ' + label + ' must be a positive length (with unit), or left blank.');
    else if (rocket[valueProp] != v || rocket[unitProp] != u.label) {
      rocket[valueProp] = v;
      rocket[unitProp] = u.label;
      isChanged = true;
    }
  });

  // simple numeric values
  [ 'mmtCount',
    'cd',
  ].forEach(function(p) {
    const target = mounts.LaunchMountFields.includes(p) ? mount : rocket;
    if (req.hasBodyProperty(p)) {
      const v = parseFloat(req.body[p]);
      if (isNaN(v) || v <= 0)
        errors.push('Rocket ' + p + ' is required.');
      else if (target[p] != v) {
        target[p] = v;
        isChanged = true;
      }
    }
  });

  if (isNew && importMissing)
    errors.push('The design file is no longer held (files wait a day for the form to be saved). ' +
                'Drop it again, or save the rocket without it.');

  let url;
  if (isNew)
    url = '/mystuff/rocket/new/edit.html';
  else
    url = '/mystuff/rocket/' + rocket._id + '/edit.html';

  if (errors.length > 0) {
    // nothing is saved on this path
    showEditRocket(req, res, {
      title: isNew ? 'Add Rocket' : 'Edit Rocket',
      isNew: isNew,
      rocket: rocket,
      errors: errors,
      designImport: pending && pending.token,
      designNote: pending && pending.note,
      designNotes: pending && pending.notes,
      designFileName: pending ? pending.name : rocket.designFile && rocket.designFile.name,
      copyFrom: source != null ? source._id : undefined,
      submitLink: url,
      adapterLink: !isNew && rocket._id != null ? '/mystuff/rocket/' + rocket._id + '/adapter.html' : undefined,
      cancelLink: !isNew && rocket._id != null ? '/mystuff/rocket/' + rocket._id + '/' : rocketsLink,
    });
  } else if (isNew) {
    if (pending)
      rocketdesign.applyImport(rocket, pending);
    const created = new req.db.Rocket(rocket);
    created.$locals.launchTube = launchTube;
    req.db.Rocket.create(created, req.success(function(updated) {
      clearRocketImport(req, pending);
      url = '/mystuff/rocket/' + updated._id + '/';
      res.redirect(303, url + '?result=created');
    }));
  } else {
    url = '/mystuff/rocket/' + rocket._id + '/';
    if (isChanged) {
      rocket.save(req.success(function(updated) {
        res.redirect(303, url + '?result=saved');
      }));
    } else {
      res.redirect(303, url + '?result=unchanged');
    }
  }
}

router.post('/mystuff/rocket/:id/edit.html', authenticated, function(req, res, next) {
  const id = req.params.id;

  if (req.db.isId(id)) {
    req.db.Rocket.findOne({ _contributor: req.user._id, _id: id }, req.success(function(rocket) {
      if (rocket == null)
        res.redirect(303, rocketsLink);
      else
        doSubmitRocket(req, res, rocket);
    }));
  } else {
    loadRocketImport(req, function(pending, missing) {
      loadCopySource(req, function(source) {
        doSubmitRocket(req, res, undefined, pending, missing, source);
      });
    });
  }
});

/*
 * /mystuff/rocket/id/copy.html
 * Renders with mystuff/editrocket.hbs template.
 */
router.get('/mystuff/rocket/:id/copy.html', authenticated, function(req, res, next) {
  const id = req.params.id;
  if (req.db.isId(id)) {
    req.db.Rocket.findOne({ $or: [ { _contributor: req.user._id }, { public: true } ], _id: id },
                          req.success(function(rocket) {
      if (rocket == null) {
        res.redirect(303, rocketsLink);
        return;
      }
      metadata.getAllMotors(req, function(metadata) {
        const copy = copyOf(rocket);
        const mount = mounts.launchMount(copy);
        res.render('mystuff/editrocket', locals(req, defaults, {
          title: 'Copy Rocket',
          isNew: true,
          rocket: copy,
          mount: mount,
          ...positionUnits(copy),
          copyFrom: id,
          designFileName: copy.designFile && copy.designFile.name,
          lengthUnits: units.length,
          massUnits: units.mass,
          finishes: metadata.CdFinishes,
          mmtDiametersMM: metadata.diametersMM(),
          mmtDiameterIsMM: mount.mmtDiameterUnit === 'mm',
          submitLink: '/mystuff/rocket/new/edit.html',
          cancelLink: '/mystuff/rocket/' + id + '/',
        }));
      });
    }));
  } else {
    res.redirect(303, rocketsLink);
  }
});

/*
 * /mystuff/rocket/id/adapter.html
 * Redirects to rocket edit page.
 */
router.post('/mystuff/rocket/:id/adapter.html', authenticated, function(req, res, next) {
  const id = req.params.id;

  if (req.db.isId(id)) {
    req.db.Rocket.findOne({ _contributor: req.user._id, _id: id }, req.success(function(rocket) {
      let isChanged = false;
      const errors = [];

      if (rocket == null) {
        res.redirect(303, rocketsLink);
        return;
      }
      const adapters = mounts.ensureLaunchMount(rocket).adapters;

      // get the existing adapter
      let index, adapter;
      if (req.body.index) {
        index = parseInt(req.body.index);
        if (isNaN(index) || index < 0)
          index = -1;
        else
          adapter = adapters[index];
      }
      let isNew;
      if (adapter == null) {
        adapter = {};
        isNew = true;
      }

      // dimensions with units
      [
        'mmtDiameter',
        'mmtLength',
        'weight',
      ].forEach(function(valueProp) {
        const unitProp = valueProp + 'Unit';

        if (req.hasBodyProperty(valueProp)) {
          const v = parseFloat(req.body[valueProp]);
          let u = req.body[unitProp];

          if (valueProp == 'weight')
            u = units.mass.get(u);
          else
            u = units.length.get(u);

          if (isNaN(v) || v <= 0 || u == null)
            errors.push('Adapter ' + valueProp + ' (with unit) is required.');
          else if (adapter[valueProp] != v || adapter[unitProp] != u.label) {
            adapter[valueProp] = v;
            adapter[unitProp] = u.label;
            isChanged = true;
          }
        }
      });

      if (req.hasBodyProperty('remove')) {
        // remove an adapter
        if (index >= 0 && index < adapters.length) {
          adapters.splice(index, 1);
          isChanged = true;
        }
      } else {
        // add/update an adapter
        if (isNew && isChanged)
          adapters.push(adapter);
      }

      if (!isChanged) {
        res.redirect('/mystuff/rocket/' + rocket._id + '/edit.html?result=unchanged');
        return;
      }

      rocket.save(req.success(function(updated) {
        res.redirect('/mystuff/rocket/' + updated._id + '/edit.html?result=updated');
      }));
    }));
  } else {
    res.redirect(303, rocketsLink);
  }
});

/*
 * /mystuff/rocket/id/delete.html
 * Redirects to rocket list.
 */
router.get('/mystuff/rocket/:id/delete.html', authenticated, function(req, res, next) {
  const id = req.params.id;
  if (req.db.isId(id)) {
    req.db.Rocket.deleteMany({ _contributor: req.user._id, _id: id }, req.success(function() {
      res.redirect(303, rocketsLink + '?result=deleted');
    }));
  } else {
    res.redirect(303, rocketsLink);
  }
});


/*
 * /mystuff/prefs.html
 * Renders with mystuff/prefs.hbs template.
 */
router.get([preferencesLink, '/mystuff/prefs.html'], authenticated, function(req, res, next) {
  metadata.getAvailableMotors(req, function(cache) {

    // normalize preferences
    const prefs = {};
    let unitSet;

    // first get the default units
    if (req.user.preferences.defaultUnits)
      unitSet = units.defaults.get(req.user.preferences.defaultUnits);
    if (unitSet == null)
      unitSet = units.defaults[0];
    prefs.defaultUnits = unitSet.label;

    // resolve each specific unit preference
    [ 'length',
      'mass',
      'force',
      'velocity',
      'acceleration',
      'altitude',
      'temperature'
    ].forEach(function(unit) {
      const prefName = unit + 'Unit';
      const prefValue = req.user.preferences[prefName];
      let value;

      if (prefValue)
        value = units[unit].get(prefValue);
      if (value == null)
        value = units[unit].get(unitSet[unit]);
      prefs[prefName] = value.label;
    });

    // list available motor types
    prefs.ignoreTypes = req.user.preferences.ignoreTypes || [];
    const chooseTypes = [];
    cache.types.forEach(v => {
      chooseTypes.push({
        value: v,
        selected: !(prefs.ignoreTypes != null && prefs.ignoreTypes.indexOf(v) >= 0),
      });
    });

    // list available manufacturers
    prefs.ignoreManufacturers = req.user.preferences.ignoreManufacturers || [];
    const chooseManufacturers = [];
    cache.manufacturers.forEach(mfr => {
      chooseManufacturers.push({
        name: mfr.name,
        value: mfr.abbrev,
        selected: !(prefs.ignoreManufacturers && prefs.ignoreManufacturers.indexOf(mfr.abbrev) >= 0),
      });
    });

    // list table page lengths
    const tablePageLens = [
      { label: "auto (10 or 20)", value: null },
      { label: "10 rows", value: 10 },
      { label: "20 rows", value: 20 },
      { label: "50 rows", value: 50 },
      { label: "all rows", value: -1 },
    ];
    if (typeof req.user.preferences.tablePageLen === 'number')
      prefs.tablePageLen = req.user.preferences.tablePageLen;

    res.render('mystuff/preferences', locals(req, defaults, {
      title: 'Preferences',
      units: units,
      defaults: units.defaults,
      prefs: prefs,
      chooseTypes,
      chooseManufacturers,
      tablePageLens,
      submitLink: preferencesLink,
    }));
  });
});

router.post(preferencesLink, authenticated, function(req, res, next) {
  metadata.getAvailableMotors(req, function(cache) {
    let change = false;

    [ 'defaultUnits',
      'lengthUnit',
      'massUnit',
      'forceUnit',
      'velocityUnit',
      'accelerationUnit',
      'altitudeUnit',
      'temperatureUnit'
    ].forEach(function(pref) {
      const value = req.body[pref];
      if (value != null && value !== '' && value != req.user.preferences[pref]) {
        req.user.preferences[pref] = value;
        change = true;
      }
    });

    [ 'Types',
      'Manufacturers'
    ].forEach(suffix => {
      let all = cache[suffix.toLowerCase()];
      if (suffix == 'Manufacturers')
        all = all.map(mfr => mfr.abbrev);

      let chosen = req.body['choose' + suffix];
      if (chosen == null)
        chosen = [];
      else if (typeof chosen === 'string')
        chosen = [chosen];

      const ignored = [];
      all.forEach(opt => {
        if (chosen.indexOf(opt) < 0)
          ignored.push(opt);
      });

      const prefName = 'ignore' + suffix;
      if (req.user.preferences[prefName] == null || req.user.preferences[prefName].length < 1) {
        if (ignored.length > 0) {
          req.user.preferences[prefName] = ignored;
          change = true;
        }
      } else {
        if (ignored.join() != req.user.preferences[prefName].join()) {
          req.user.preferences[prefName] = ignored;
          change = true;
        }
      }
    });

    let tablePageLen = null;
    if (req.body.tablePageLen != null) {
      tablePageLen = parseInt(req.body.tablePageLen);
      if (!isFinite(tablePageLen))
        tablePageLen = null;
    }
    if ((tablePageLen == null && req.user.preferences.tablePageLen != null) ||
        (tablePageLen != null && tablePageLen != req.user.preferences.tablePageLen)) {
      req.user.preferences.tablePageLen = tablePageLen;
      change = true;
    }

    if (change) {
      req.user.save(req.success(function(updated) {
        res.redirect(preferencesLink + '?result=saved');
      }));
    } else {
      res.redirect(preferencesLink + '?result=unchanged');
    }
  });
});


/*
 * /mystuff/profile.html
 * Renders with mystuff/profile.hbs template.
 */
router.get(profileLink, authenticated, function(req, res, next) {
  const perms = [];

  if (req.user && req.user.permissions) {
    for (let i = 0; i < schema.PermissionInfo.length; i++) {
      const key = schema.PermissionInfo[i].key;
      if (req.user.permissions[key] === true)
	perms.push(schema.PermissionInfo[i]);
    }
  }
  res.render('mystuff/profile', locals(req, defaults, {
    title: 'My Profile',
    info: req.user,
    perms: perms,
    submitLink: profileLink,
  }));
});
router.get(['/updatecontrib.jsp'], function(req, res, next) {
  res.redirect(301, profileLink);
});

router.post(profileLink, authenticated, function(req, res, next) {
  // collect parameters
  const info = req.user;
  const errors = [];
  let change = false;
  let changeEmail = false;

  if (req.hasBodyProperty('name')) {
    const v = req.body.name.trim();
    if (v === '') {
      errors.push('Please enter your name for public display.');
    } else {
      if (v != info.name) {
        info.name = v;
        change = true;
      }
    }
  }

  if (req.hasBodyProperty('email')) {
    let v = req.body.email.trim();
    if (v === '' || !schema.EmailRegex.test(v)) {
      errors.push('Please enter your email address as your login name.');
    } else if (contributors.isDeletedEmail(v)) {
      errors.push('That email address is reserved.');
    } else {
      if (v != info.email) {
        info.email = v;
        change = changeEmail = true;
      }
    }

    v = req.body.showEmail == 'true' || req.body.showEmail == 'on';
    if (v != info.showEmail) {
      info.showEmail = v;
      change = true;
    }
  }

  if (req.hasBodyProperty('organization')) {
    const v = req.body.organization.trim();
    if (v == null || v === '' || v == '-') {
      if (info.organization != null) {
        info.organization = undefined;
        change = true;
      }
    } else if (v != info.organization) {
      info.organization = v;
      change = true;
    }
  }

  if (req.hasBodyProperty('website')) {
    const v = req.body.website.trim();
    if (v == null || v === '' || v == '-') {
      if (info.website != null) {
        info.website = undefined;
        change = true;
      }
    } else if (!schema.UrlRegex.test(v)) {
      errors.push('Please enter a valid URL for your web site.');
    } else {
      if (v != info.website) {
        info.website = v;
        change = true;
      }
    }
  }

  if (req.hasBodyProperty('password')) {
    let v = req.body.password;
    if (v == null || v === '') {
      errors.push('A password is required to protect your account.');
    } else {
      info.password = v;
      change = true;

      v = req.body.password2;
      if (v != info.password)
        errors.push('Please confirm your password by entering it twice.');
    }
  }

  // if no changes, don't do anything
  if (!change && errors.length < 1) {
    res.render('mystuff/profile', locals(req, defaults, {
      title: 'My Profile',
      info: info,
      errors: errors,
      result: 'unchanged',
      submitLink: profileLink,
    }));
    return;
  }

  // error handling and update
  const submit = function() {
    if (errors.length > 0) {
      res.render('mystuff/profile', locals(req, defaults, {
        title: 'My Profile',
        info: info,
        errors: errors,
        submitLink: profileLink,
      }));
    } else {
      info.save(req.success(function(updated) {
        res.render('mystuff/profile', locals(req, defaults, {
          title: 'My Profile',
          info: updated,
          errors: errors,
          result: 'saved',
          submitLink: profileLink,
        }));
      }));
    }
  };

  if (changeEmail && errors.length < 1) {
    // email will no longer be verified
    info.verified = false;
    // make sure the email isn't already in use
    req.db.Contributor.findOne({ email: info.email }, req.success(function(existing) {
      if (existing && !sameId(existing._id, info._id))
        errors.push('That new email address is already registered.');
      submit();
    }));
  } else {
    submit();
  }
});

/*
 * /mystuff/delete.html
 * Permanently delete the logged-in account.
 */
router.get(deleteLink, authenticated, function(req, res, next) {
  contributors.accountSummary(req.db, req.user, req.success(function(summary) {
    res.render('mystuff/delete', locals(req, defaults, {
      title: 'Delete Account',
      summary: summary,
      submitLink: deleteLink,
    }));
  }));
});

router.post(deleteLink, authenticated, function(req, res, next) {
  function showError(message) {
    contributors.accountSummary(req.db, req.user, req.success(function(summary) {
      res.render('mystuff/delete', locals(req, defaults, {
        title: 'Delete Account',
        summary: summary,
        submitLink: deleteLink,
        errors: [message],
      }));
    }));
  }

  const password = req.body.password;
  if (password == null || password === '') {
    showError('Enter your password to delete your account.');
    return;
  }

  req.user.comparePassword(password, function(err, isMatch) {
    if (err)
      return next(err);
    if (!isMatch) {
      showError('Password is incorrect.');
      return;
    }

    contributors.deleteAccount(req.db, req.user, req.success(function() {
      req.logout({ keepSessionInfo: true }, function(err) {
        if (err)
          return next(err);
        res.redirect(deletedLink);
      });
    }));
  });
});

/*
 * /mystuff/deleted.html
 * Shown after an account has been deleted and the session ended.
 */
router.get(deletedLink, function(req, res, next) {
  res.render('mystuff/deleted', locals(req, defaults, {
    title: 'Account Deleted',
    layout: 'info',
  }));
});

/*
 * /mystuff/logout.html
 * Log the current user out, redirects to index.
 */
router.get('/mystuff/logout.html', function(req, res, next) {
  req.logout({ keepSessionInfo: true }, function(err) {
    if (err)
      return next(err);
    res.redirect('/');
  });
});


module.exports = router;
