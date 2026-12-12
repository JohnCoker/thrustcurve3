/*
 * Copyright 2015-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const process = require('process'),
      crypto = require('crypto'),
      fs = require('fs'),
      mongoose = require('mongoose'),
      express = require('express'),
      exphbs = require('exphbs'),
      path = require('path'),
      favicon = require('serve-favicon'),
      logger = require('morgan'),
      cookieParser = require('cookie-parser'),
      bodyParser = require('body-parser'),
      morgan = require('morgan'),
      session = require('express-session'),
      SessionMongoStore = require('connect-mongo')(session),
      passport = require('passport'),
      passportLocal = require('passport-local').Strategy,
      compression = require('compression'),
      config = require('./config/server.js'),
      schema = require('./database/schema'),
      crawlers = require('./lib/crawlers'),
      helpers = require('./lib/helpers'),
      context = require('./lib/context'),
      cache = require('./lib/cache');

// fail if initial connection is impossible
mongoose.Promise = global.Promise;
mongoose.connect(config.mongoUrl, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
  useCreateIndex: true,
  useFindAndModify: false
}, function(err) {
  if (err) {
    console.error('unable to connect to MongoDB');
    console.error(err);
    process.exit(1);
  }

  // clean up old motor guide results (older than 60 days)
  if (db && db.GuideResult) {
    const before = new Date();
    before.setDate(before.getDate() - 60);
    before.setHours(0);
    before.setMinutes(0);
    before.setSeconds(0);
    db.GuideResult.deleteMany({ updatedAt: { $lt: before }}, function(err, _result) {
      if (err)
        console.error('unable to delete old guide results', err);
    });
  }

  // clean up old motor view records (older than a year)
  if (db && db.MotorView) {
    const before = new Date();
    before.setDate(before.getDate() - 365);
    before.setDate(1);
    before.setHours(0);
    before.setMinutes(0);
    before.setSeconds(0);
    db.MotorView.deleteMany({ updatedAt: { $lt: before }}, function(err, _result) {
      if (err)
        console.error('unable to delete old motor views', err);
    });
  }
});

// site routes grouped by area
const index = require('./routes/index'),
      info = require('./routes/info'),
      motors = require('./routes/motors'),
      manufacturers = require('./routes/manufacturers'),
      simfiles = require('./routes/simfiles'),
      outbox = require('./routes/outbox'),
      contributors = require('./routes/contributors'),
      guide = require('./routes/guide'),
      browser = require('./routes/browser'),
      mystuff = require('./routes/mystuff'),
      notes = require('./routes/notes'),
      admin = require('./routes/admin'),
      util = require('./routes/util'),
      api_v1 = require('./routes/api_v1');

const app = express();

// gives an array for any repeated value, however many, such as motors to compare
app.set('query parser', 'simple');

// make sure Cloudflare can cache permanent redirects
app.use((req, res, next) => {
  const redirect = res.redirect;
  res.redirect = function(status) {
    if (status === 301)
      res.set('Cache-Control', cache['301']);
    return redirect.apply(this, arguments);
  };

  // Express adds Vary: Accept and compression adds Vary: Accept-Encoding, but neither changes the redirect Location
  const writeHead = res.writeHead;
  res.writeHead = function() {
    if (this.statusCode === 301)
      this.removeHeader('Vary');
    return writeHead.apply(this, arguments);
  };
  next();
});

if (config.originVerifySecret) {
  // reject requests that didn't come through Cloudflare (which adds this header)
  const expected = Buffer.from(config.originVerifySecret);
  app.use((req, res, next) => {
    const actual = Buffer.from(req.header('x-origin-verify') || '');
    if (actual.length === expected.length && crypto.timingSafeEqual(actual, expected))
      next();
    else
      res.status(403).type('text').send('Forbidden');
  });
}

if (process.env.NODE_ENV === 'production' && process.env.DOMAIN) {
  // force SSL and canonical domain in production (except for API)
  app.use((req, res, next) => {
    const host = req.header('host');
    if (!/^\/(servlets|api)\//.test(req.url) &&
        (host != null && host != process.env.DOMAIN || req.header('x-forwarded-proto') !== 'https'))
      res.redirect(301, `https://${process.env.DOMAIN}${req.url}`);
    else
      next();
  });
}

// view engine setup using Handlebars
require('handlebars-helper').help(exphbs.handlebars);
helpers.help(exphbs.handlebars);
app.use(compression());
app.set('views', path.join(__dirname, 'views'));
app.engine('hbs', exphbs);
app.set('view engine', 'hbs');
app.locals.operatorEmail = config.operatorEmail;
// most motors to compare or merge at once, which keeps the URL well under the limit of 8KB or so
app.locals.maxMotorChoices = 100;
// only visits to the real site are counted
app.locals.useAnalytics = process.env.NODE_ENV === 'production';

// public/ is cached for a month, so the site's own script and styles carry a
// content hash in their URL. A deploy that changes them gets a new URL.
function assetVersion(file) {
  const content = fs.readFileSync(path.join(__dirname, 'public', file));
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 12);
}
app.locals.mainJsVersion = assetVersion('javascripts/main.js');
app.locals.mainCssVersion = assetVersion('stylesheets/main.css');

// other Express configuration
app.use(logger('dev'));
app.use(morgan('combined'));
app.use(cookieParser());
app.use(favicon(__dirname + '/public/favicon.ico', { maxAge: cache.public_ms }));
// No dot in the filename, so mime treats "api-catalog" itself as the extension.
express.static.mime.define({ 'application/linkset+json': ['api-catalog'] });
app.use(express.static(path.join(__dirname, 'public'), { maxAge: cache.public_ms }));
if (!config.sessionSecret && process.env.NODE_ENV === 'production')
  console.error('SESSION_SECRET is not set; using insecure default');
app.use(session({
  secret: config.sessionSecret || 'ThrustCurve.org',
  resave: false,
  saveUninitialized: false,
  store: new SessionMongoStore({
    mongooseConnection: mongoose.connection,
    autoRemove: 'disabled'
  })
}));
mongoose.connection.once('open', function() {
  // TTL index that connect-mongo would otherwise create with deprecated ensureIndex
  mongoose.connection.collection('sessions')
    .createIndex({ expires: 1 }, { expireAfterSeconds: 0 })
    .catch(err => console.error('unable to create sessions index', err));
});
app.use(passport.initialize());
app.use(passport.session());

/*
 * Many of the routes need access to the database and other stuff,
 * so we add some properties to the req instance.
 *
 * isBot: test if this session is a known robot user agent.
 *
 * db: this object includes the Mongoose handle and various
 * instantiated models plus a few convenience functions.
 *
 * success: this a function used as the callback to all
 * Mongoose functions.  It handles database errors by
 * rendering a standard error page and only makes the
 * callback on success.
 *
 * The success function also provides a chance to catch exceptions
 * during production of the resulting page.  Otherwise, the
 * Node.js instance prints an error and exits, which isn't good
 * error handling for a server.
 *
 * helpers: the helpers module with useful formatting functions.
 */
const db = Object.create(null, {
  mongoose: { value: mongoose },
  schema: { value: schema },
  Manufacturer: { value: schema.ManufacturerModel(mongoose) },
  CertOrg: { value: schema.CertOrgModel(mongoose) },
  Motor: { value: schema.MotorModel(mongoose) },
  Contributor: { value: schema.ContributorModel(mongoose) },
  MotorCert: { value: schema.MotorCertModel(mongoose) },
  MotorNote: { value: schema.MotorNoteModel(mongoose) },
  SimFile: { value: schema.SimFileModel(mongoose) },
  SimFileNote: { value: schema.SimFileNoteModel(mongoose) },
  Rocket: { value: schema.RocketModel(mongoose) },
  RocketImport: { value: schema.RocketImportModel(mongoose) },
  MotorView: { value: schema.MotorViewModel(mongoose) },
  MotorRanking: { value: schema.MotorRankingModel(mongoose) },
  FavoriteMotor: { value: schema.FavoriteMotorModel(mongoose) },
  GuideResult: { value: schema.GuideResultModel(mongoose) },
  PropellantInfo: { value: schema.PropellantInfoModel(mongoose) },
  IntIdMap: { value: schema.IntIdMapModel(mongoose) },
  isId: { value: function(v) {
    if (v == null)
      return false;
    return schema.IdRegex.test(v);
  } }
});
app.use(function(req, res, next) {
  // determine if this is a robot/crawler/spider
  req.isBot = function() {
    if (req.user)
      return false;

    if (!Object.hasOwn(req.session, "bot")) {
      req.session.bot = crawlers.match(req.header('User-Agent'));
      req.session.touch();
    }
    return req.session.bot;
  };

  // check if a property is specified in the body/query
  req.hasBodyProperty = function(p) {
    return this.body != null && Object.hasOwn(this.body, p);
  };
  req.hasQueryProperty = function(p) {
    return this.query != null && Object.hasOwn(this.query, p);
  };
  req.hasParamsProperty = function(p) {
    return this.params != null && Object.hasOwn(this.params, p);
  };

  // request-scoped context for Handlebars helpers and unit prefs
  const store = {
    req,
    prefs: req.user ? req.user.preferences : {},
    perms: req.user ? req.user.permissions : {},
  };
  context.run(store, function() {
    const origRender = res.render.bind(res);
    res.render = function(view, options, callback) {
      if (typeof options === 'function') {
        callback = options;
        options = {};
      } else if (options == null || typeof options !== 'object') {
        options = {};
      }
      // Kept on the template data because drawing the layout can run outside
      // this request's async context.
      options._loggedIn = req.user != null;
      if (req.user && req.user.email)
        options._userEmail = req.user.email;
      const args = typeof callback === 'function' ? [view, options, callback] : [view, options];
      return context.run(store, () => origRender.apply(res, args));
    };

    // easy access to database state
    req.db = db;
    req.success = function(cb) {
      return function(err, result) {
        context.run(store, function() {
	  if (err) {
	    res.status(err.status || 500);
	    res.render('error', {
	      title: 'Database Error',
	      layout: 'home',
	      url: req.url,
	      status: err.status,
	      message: err.message,
	      error: err
	    });
	  } else {
	    try {
	      cb(result);
	    } catch (e) {
	      res.status(500);
	      res.render('error', {
		title: 'Server Error',
		layout: 'home',
		url: req.url,
		status: 500,
		message: e.message,
		error: e
	      });
	    }
	  }
        });
      };
    };

    // add helpers directly
    req.helpers = helpers;

    // render notfound (404) page
    res.notfound = function() {
      res.status(404);
      res.render('notfound', {
	title: 'Page Not Found',
	layout: 'home',
	url: req.url,
	path: req.path
      });
    };

    next();
  });
});

/*
 * Most pages work without a login, although their behavior might differ
 * due to user preferences.  Some pages do require a user be logged in.
 *
 * Passport is used to authenticate users (contributors), using the local
 * strategy with encrypted passwords stored in the database.
 */
passport.use(new passportLocal(function(email, password, done) {
  db.Contributor.findOne({ email: email }, function(err, contributor) {
    if (err)
      return done(err);
    if (!contributor)
      return done(null, false, { message: 'Unregistered email address.' });
    contributor.comparePassword(password, function(err, isMatch) {
      if (err)
	return done(err);
      if (!isMatch)
	return done(null, false, { message: 'Login incorrect.' });
      done(null, contributor);
    });
  });
}));
passport.serializeUser(function(contributor, done) {
  done(null, contributor.id);
});
passport.deserializeUser(function(id, done) {
  db.Contributor.findById(id, function(err, contributor) {
    done(err, contributor);
  });
});

// API routes are special
app.use('/', api_v1);
app.use('/', util);

// inject URL and template info
app.use((req, res, next) => {
  const _render = res.render;
  res.render = function (view, options, callback) {
    const url = new URL(`${req.protocol}://${req.get('host')}${req.originalUrl}`);
    options = options || {};
    options.url = url.toString();
    options.origin = url.origin;
    options.templateName = view;
    options.templateFolder = view.includes('/') ? view.split('/')[0] : '';
    _render.call(this, view, options, callback);
  };
  next();
});

// UI routes
app.use(bodyParser.urlencoded({ extended: false }));
app.use('/', index);
app.use('/', info);
app.use('/', motors);
app.use('/', simfiles);
app.use('/', outbox);
app.use('/', manufacturers);
app.use('/', contributors);
app.use('/', guide);
app.use('/', browser);
app.use('/', mystuff);
app.use('/', notes);
app.use('/', admin);

// handle other routes as 404
app.use(function(req, res, next) {
  res.status(404);
  res.render('notfound', {
    title: 'Page Not Found',
    layout: 'home',
    url: req.url,
    path: req.path
  });
});

// handle internal errors
app.use(function(err, req, res, next) {
  res.status(err.status || 500);
  res.render('error', {
    title: 'Server Error',
    layout: 'home',
    url: req.url,
    status: err.status,
    message: err.message,
    error: err
  });
});


module.exports = app;
