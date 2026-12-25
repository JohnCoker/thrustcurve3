/*
 * Copyright 2015-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const async = require('async'),
      bcrypt = require('bcrypt-nodejs'),
      SALT_WORK_FACTOR = 11,
      units = require('../../lib/units'),
      mounts = require('../../lib/mounts'),
      { isPlugged } = require('../../simulate/delays');

// date-only data type
let DateOnly;

// Mongo object IDs
const IdRegex = /^[0-9a-f]{24}$/i;

// https://gist.github.com/dperini/729294
const UrlRegex = /^(?:(?:https?):\/\/)(?:\S+(?::\S*)?@)?(?:(?!(?:10|127)(?:\.\d{1,3}){3})(?!(?:169\.254|192\.168)(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z\u00a1-\uffff0-9]-*)*[a-z\u00a1-\uffff0-9]+)(?:\.(?:[a-z\u00a1-\uffff0-9]-*)*[a-z\u00a1-\uffff0-9]+)*(?:\.(?:[a-z\u00a1-\uffff]{2,}))\.?)(?::\d{2,5})?(?:[/?#]\S*)?$/i;

// http://www.regular-expressions.info/email.html
const EmailRegex = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

const MotorNameRegex = /^((1\/[248])?A0\.[1-9]|1\/[248]A[1-9]|[A-Z][1-9][0-9]*)$/;
const MotorDesignationRegex = /^[A-Z0-9_./-]+$/;

const MotorTypeEnum = ['SU', 'reload', 'hybrid'];
const MotorAvailabilityEnum = ['regular', 'occasional', 'OOP'];
const MotorAvailableEnum = MotorAvailabilityEnum.slice();
MotorAvailableEnum.splice(2, 1);
Object.freeze(MotorTypeEnum);
Object.freeze(MotorAvailabilityEnum);
Object.freeze(MotorAvailableEnum);

const SimFileFormatEnum = ['RASP', 'RockSim', 'ALT4', 'CompuRoc'];
const SimFileDataSourceEnum = ['cert', 'mfr', 'user'];
const SimFileLicenseEnum = ['PD', 'free', 'other'];
Object.freeze(SimFileFormatEnum);
Object.freeze(SimFileDataSourceEnum);
Object.freeze(SimFileLicenseEnum);

const DesignFileFormatEnum = ['OpenRocket', 'RockSim', 'RASAero II'];
const DesignFileMimeEnum = ['application/x-openrocket', 'application/xml'];
Object.freeze(DesignFileFormatEnum);
Object.freeze(DesignFileMimeEnum);

const MotorViewSourceEnum = ['manufacturer', 'search', 'guide', 'browser', 'popular', 'favorite', 'updates'];
Object.freeze(MotorViewSourceEnum);

const PermissionInfo = [
  {
    key: "editMetadata",
    alias: "metadata",
    desc: "edit certification org and manufacturers"
  },
  {
    key: "editMotors",
    alias: "motors",
    desc: "create and edit motors"
  },
  {
    key: "editSimFiles",
    alias: "simfiles",
    desc: "edit other users' simfiles"
  },
  {
    key: "editNotes",
    alias: "notes",
    desc: "edit any motor or simfile notes"
  },
  {
    key: "editContributors",
    alias: "contributors",
    desc: "edit other users' info"
  },
  {
    key: "editRockets",
    alias: "rockets",
    desc: "edit other users' rockets"
  },
  {
    key: "editPermissions",
    alias: "permissions",
    desc: "change user permissions"
  },
];
Object.freeze(PermissionInfo);

function dateOnly(mongoose) {
  if (DateOnly == null) {
    DateOnly = require('mongoose-dateonly')(mongoose);
    DateOnly.prototype.toISOString = function() {
      function pad(n) {
        let s = String(n);
        if (n < 10)
          s = '0' + n;
        return s;
      }
      return `${this.getFullYear()}-${pad(this.getMonth() + 1)}-${pad(this.getDate())}`;
    };
  }
  return DateOnly;
}

function stdOptions(base) {
  const opts = base || {};
  if (!Object.hasOwn(opts, 'usePushEach'))
    opts.usePushEach = true;
  return opts;
}

function stdHooks(schema) {
  // touch updatedAt timestamp
  schema.pre('save', function(next) {
    if (!this.isNew && this.isModified())
      this.updatedAt = new Date();
    next();
  });
}

function getPermissionKey(name) {
  if (typeof name != 'string')
    return;

  name = name.replace(/^edit/i, '').toLowerCase();
  for (let i = 0; i < PermissionInfo.length; i++) {
    if (PermissionInfo[i].alias == name)
      return PermissionInfo[i].key;
  }
}

function makeManufacturerModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    migratedId: Number,
    name: { type: String, required: true, unique: true },
    abbrev: { type: String, required: true, unique: true },
    aliases: [{ type: String, required: true }],
    website: { type: String, match: UrlRegex },
    active: { type: Boolean, required: true, default: true }
  }, stdOptions());
  stdHooks(schema);
  return mongoose.model('Manufacturer', schema);
}

function makeCertOrgModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    migratedId: Number,
    name: { type: String, required: true, unique: true },
    abbrev: { type: String, required: true, unique: true },
    aliases: [{ type: String, required: true }],
    website: { type: String, match: UrlRegex },
    active: { type: Boolean, required: true, default: true }
  }, stdOptions());
  stdHooks(schema);
  return mongoose.model('CertOrg', schema);
}

function makeMotorModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    migratedId: Number,
    _manufacturer: { type: mongoose.Schema.Types.ObjectId, ref: 'Manufacturer', required: true },
    _relatedMfr: { type: mongoose.Schema.Types.ObjectId, ref: 'Manufacturer' },
    _certOrg: { type: mongoose.Schema.Types.ObjectId, ref: 'CertOrg' },
    designation: { type: String, required: true, uppercase: true, match: MotorDesignationRegex },
    altDesignation: { type: String, uppercase: true, match: MotorDesignationRegex },
    searchDesignation: { type: String },
    commonName: { type: String, required: true, uppercase: true, match: MotorNameRegex },
    altName: { type: String, uppercase: true, match: MotorNameRegex },
    impulseClass: { type: String, required: true, uppercase: true, match: /^[A-O]$/ },
    type: { type: String, required: true, enum: MotorTypeEnum },
    delays: { type: String, required: true },
    delayAdjustable: { type: Boolean, default: false },
    ejection: Boolean,
    certDate: dateOnly(mongoose),
    certDesignation: String,
    diameter: { type: Number, required: true, min: 0.006 },
    length: { type: Number, required: true, min: 0.010 },
    avgThrust: { type: Number, required: true, min: 0.01 },
    maxThrust: { type: Number, min: 0.1 },
    totalImpulse: { type: Number, required: true, min: 0.1 },
    burnTime: { type: Number, min: 0.01 },
    isp: { type: Number, min: 10 },
    totalWeight: { type: Number, min: 0.0005 },
    propellantWeight: { type: Number, min: 0.0001 },
    caseInfo: String,
    propellantInfo: String,
    sparky: { type: Boolean, default: false },
    hazmatExempt: { type: Boolean, default: false },
    csfmApproved: { type: Boolean, default: false },
    nozzleType: String,
    // throat and exit of the nozzle; with several open holes (Medusa), the single diameter with their total area
    nozzleThroatDiameter: { type: Number, min: 0.0001 },
    nozzleExitDiameter: { type: Number, min: 0.001 },
    dataSheet: { type: String, match: UrlRegex },
    availability: { type: String, required: true, enum: MotorAvailabilityEnum }
  }, stdOptions({
    toObject: {
      virtuals: true
    },
    toJSON: {
      virtuals: true
    }
  }));
  schema.index({ _manufacturer: 1, designation: 1 }, { unique: true });
  schema.index({
    designation: 'text',
    altDesignation: 'text',
    searchDesignation: 'text',
    commonName: 'text',
    altName: 'text',
    caseInfo: 'text',
    propellantInfo: 'text'
  }, {
    weights: {
      designation: 10,
      commonName: 10,
      altDesignation: 5,
      altName: 5
    },
    name: 'text'
  });

  // simple availability check
  schema.virtual('isAvailable').get(function() {
    return this.availability != null && MotorAvailableEnum.indexOf(this.availability) >= 0;
  });

  // synthesize derived fields
  schema.pre('save', function(next) {
    // searchDesignation field is derived from both designations
    if (this.isModified('designation') || this.isModified('altDesignation')) {
      this.searchDesignation = designationToSearch(this.designation);
      if (this.altDesignation)
        this.searchDesignation += ' ' + designationToSearch(this.altDesignation);
    }

    // ejection field is derived from delays
    if (this.isModified('delays') || this.isModified('delayAdjustable')) {
      this.ejection = this.delays != null && this.delays !== '' && !isPlugged(this) ||
                      this.delayAdjustable;
    }

    next();
  });

  stdHooks(schema);
  return mongoose.model('Motor', schema);
}

function designationToSearch(desig) {
  if (desig == null || desig === '')
    return '';

  // the whole thing as-is
  let all = desig;

  // underscores as spaces
  if (/_/.test(desig))
    all += ' ' + desig.replace(/_+/g, ' ');

  // dashes as spaces, and as sub-words
  if (/-/.test(desig)) {
    all += ' ' + desig.replace(/-+/g, ' ');

    const parts = desig.split(/-+/);
    if (parts.length > 2) {
      for (let i = 1; i < parts.length - 1; i++) {
	all += ' ' + parts[0];
	for (let j = 1; j <= i; j++)
	  all += '-' + parts[j];
      }
    }
  }

  return all;
}

function makeContributorModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    migratedId: Number,
    email: { type: String, required: true, match: EmailRegex, unique: true },
    password: { type: String },
    name: { type: String, required: true },
    organization: String,
    showEmail: Boolean,
    website: { type: String, match: UrlRegex },
    _representsMfr: { type: mongoose.Schema.Types.ObjectId, ref: 'Manufacturer' },
    lastLogin: Date,
    verified: { type: Boolean, default: false },
    preferences: {
      defaultUnits: { type: String, enum: units.defaults.labels },
      lengthUnit: { type: String, enum: units.length.labels },
      massUnit: { type: String, enum: units.mass.labels },
      forceUnit: { type: String, enum: units.force.labels },
      velocityUnit: { type: String, enum: units.velocity.labels },
      accelerationUnit: { type: String, enum: units.acceleration.labels },
      altitudeUnit: { type: String, enum: units.altitude.labels },
      temperatureUnit: { type: String, enum: units.temperature.labels },
      ignoreTypes: [{ type: String, enum: MotorTypeEnum }],
      ignoreManufacturers: [String],
      tablePageLen: Number,
    },
    permissions: {
      editMetadata: Boolean,
      editMotors: Boolean,
      editSimFiles: Boolean,
      editNotes: Boolean,
      editContributors: Boolean,
      editRockets: Boolean,
      editPermissions: Boolean,
    },
    resetToken: String,
    resetExpires: Date,
    verifyToken: String,
    verifyExpires: Date,
  }, stdOptions());
  stdHooks(schema);

  // http://devsmash.com/blog/password-authentication-with-mongoose-and-bcrypt
  schema.pre('save', function(next) {
    const contributor = this;

    // only hash the password if it has been modified (or is new)
    if (!contributor.isModified('password'))
      return next();

    // generate a salt
    bcrypt.genSalt(SALT_WORK_FACTOR, function(err, salt) {
      if (err)
	return next(err);

      // hash the password using our new salt
      bcrypt.hash(contributor.password, salt, undefined, function(err, hash) {
	if (err)
	  return next(err);

	// override the cleartext password with the hashed one
	contributor.password = hash;
	next();
      });
    });
  });

  schema.methods.comparePassword = function(entered, cb) {
    // missing or explicitly invalid passwords never match
    if (entered == null || entered === '' ||
	!this.password || this.password == '*') {
      cb(null, false);
      return;
    }

    // encrypt and compare with stored hash
    bcrypt.compare(entered, this.password, function(err, isMatch) {
      if (err)
	return cb(err);
      else
	cb(null, isMatch);
    });
  };

  schema.methods.hasPermission = function(perm) {
    return this.permissions != null && this.permissions[perm] === true;
  };
  schema.methods.hasAnyPermission = function() {
    return PermissionInfo.some(info => this.hasPermission(info.key));
  };

  return mongoose.model('Contributor', schema);
}

function makeMotorCertModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    _motor: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor', required: true, index: true },
    _contributor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contributor' },
    _certOrg: { type: mongoose.Schema.Types.ObjectId, ref: 'CertOrg', required: true },
    certDate: { type: dateOnly(mongoose), required: true },
    contentType: { type: String, required: true, match: /^[-\w.]+\/[-\w.+]+$/ },
    fileName: { type: String, required: true },
    content: { type: Buffer, required: true }
  }, stdOptions());
  stdHooks(schema);
  return mongoose.model('MotorCert', schema);
}

function makeMotorNoteModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    migratedId: Number,
    _motor: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor', required: true, index: true },
    _contributor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contributor' },
    subject: { type: String, required: true },
    content: { type: String, required: true },
    approved: { type: Boolean, default: false },
  }, stdOptions());
  stdHooks(schema);
  return mongoose.model('MotorNote', schema);
}

function makeSimFileModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    migratedId: Number,
    _motor: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor', required: true, index: true },
    _contributor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contributor', index: true },
    format: { type: String, required: true, enum: SimFileFormatEnum },
    dataSource: { type: String, required: true, enum: SimFileDataSourceEnum },
    license: { type: String, enum: SimFileLicenseEnum },
    // when the motor was tested, if known; not when the file was made, which is often long after
    measuredDate: dateOnly(mongoose),
    data: { type: String, required: true }
  }, stdOptions());
  stdHooks(schema);
  return mongoose.model('SimFile', schema);
}

function makeSimFileNoteModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    migratedId: Number,
    _simFile: { type: mongoose.Schema.Types.ObjectId, ref: 'SimFile', required: true, index: true },
    _contributor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contributor' },
    subject: { type: String, required: true },
    content: { type: String, required: true },
    approved: { type: Boolean, default: false },
  }, stdOptions());
  stdHooks(schema);
  return mongoose.model('SimFileNote', schema);
}

function makeRocketModel(mongoose) {
  // the MMT fields appear at the top level as a duplicate of the booster's first MMT
  const MMT = {
    mmtDiameter: Number,
    mmtDiameterUnit: { type: String, enum: units.length.labels },
    mmtDiameterMKS: Number,
    mmtLength: Number,
    mmtLengthUnit: { type: String, enum: units.length.labels },
    mmtLengthMKS: Number,
    mmtCount: { type: Number, min: 1, default: 1 },
    adapters: [{
      mmtDiameter: Number,
      mmtDiameterUnit: { type: String, enum: units.length.labels },
      mmtLength: Number,
      mmtLengthUnit: { type: String, enum: units.length.labels },
      weight: Number,
      weightUnit: { type: String, enum: units.mass.labels },
    }]
  };

  // where the launch tube ends, aft from the nose tip of the whole rocket, and how
  // far a motor's aft end sits behind that (negative when forward of it); the motor
  // ends at their sum. Saving keeps these only on the launch tube (mounts.keepPositions).
  const MountPosition = {
    mmtAft: Number,
    mmtAftUnit: { type: String, enum: units.length.labels },
    mmtAftMKS: Number,
    mmtOverhang: Number,
    mmtOverhangUnit: { type: String, enum: units.length.labels },
    mmtOverhangMKS: Number,
  };

  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    migratedId: Number,
    _contributor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contributor', required: true },
    name: { type: String, required: true },
    public: Boolean,
    bodyDiameter: Number,
    bodyDiameterUnit: { type: String, enum: units.length.labels },
    bodyDiameterMKS: Number,
    weight: Number,
    weightUnit: { type: String, enum: units.mass.labels },
    weightMKS: Number,
    // overall length, nose tip to aft end, and the dry CG and CP of the whole
    // rocket, aft from its nose tip; optional, for the motor guide's stability check
    bodyLength: Number,
    bodyLengthUnit: { type: String, enum: units.length.labels },
    bodyLengthMKS: Number,
    cg: Number,
    cgUnit: { type: String, enum: units.length.labels },
    cgMKS: Number,
    cp: Number,
    cpUnit: { type: String, enum: units.length.labels },
    cpMKS: Number,
    ...MMT,
    // Only what the site reads is kept from a design file; the file itself is
    // stored, so later features read it again rather than trust old copies.
    stages: [{
      name: String,
      mmts: [{ ...MMT, ...MountPosition }],
    }],
    cd: { type: Number, min: 0.1 },
    // electronics deploy the recovery system, so the motor guide ignores ejection charges and delays
    electronicDeployment: Boolean,
    guideLength: Number,
    guideLengthUnit: { type: String, enum: units.length.labels },
    guideLengthMKS: Number,
    website: { type: String, match: UrlRegex },
    comments: String,
    designFile: {
      type: new mongoose.Schema({
        name: { type: String, required: true },
        format: { type: String, enum: DesignFileFormatEnum, required: true },
        mimeType: { type: String, enum: DesignFileMimeEnum, required: true },
        content: { type: Buffer, required: true },
        mmrsimShareLink: { type: String, match: UrlRegex },
        // MMRocket Sim's error code when it refused the file itself; not asked again
        mmrsimError: String
      }, { _id: false }),
      required: false
    },
  }, stdOptions());
  stdHooks(schema);

  function applyMKS(target, names, type) {
    names.forEach(which => {
      const unit = which + 'Unit', mks = which + 'MKS';
      if (target[which] > 0 && target[unit] != null)
        target[mks] = units.convertUnitToMKS(target[which], type, target[unit]);
      else
        target[mks] = null;
    });
  }

  // for a length that can be zero or negative
  function applySignedMKS(target, names) {
    names.forEach(which => {
      const unit = which + 'Unit', mks = which + 'MKS';
      if (Number.isFinite(target[which]) && target[unit] != null)
        target[mks] = units.convertUnitToMKS(target[which], 'length', target[unit]);
      else
        target[mks] = null;
    });
  }

  // Root mount fields are a copy of stages[0].mmts[0], the launch mount, kept for
  // older clients. A rocket saved without stages, such as one saved before
  // launchmounts.mongo ran, gets a first stage whose tube holds its root mount
  // fields and adapters. When the first stage has no tube the root fields are cleared.
  function copyLaunchMount(doc) {
    if (!mounts.hasStages(doc))
      mounts.ensureLaunchMount(doc);
    mounts.keepPositions(doc, doc.$locals.launchTube);

    doc.stages.forEach(stage => {
      if (stage == null || !Array.isArray(stage.mmts))
        return;
      stage.mmts.forEach(mmt => {
        applyMKS(mmt, ['mmtDiameter', 'mmtLength', 'mmtAft'], 'length');
        applySignedMKS(mmt, ['mmtOverhang']);
      });
    });

    const mmt = Array.isArray(doc.stages[0].mmts) ? doc.stages[0].mmts[0] : null;
    mounts.LaunchMountFields.forEach(name => {
      doc[name] = mmt == null || mmt[name] == null ? null : mmt[name];
    });
    doc.adapters = mmt == null || mmt.adapters == null ? [] : mmt.adapters.map(mounts.adapterFields);
  }

  // The launch tube as loaded or last saved, so saving can tell when an edit made it
  // another tube, whose position is then unknown. A new rocket starts with none;
  // its creator may set $locals.launchTube to the tube a design file measured.
  function rememberLaunchTube(doc) {
    doc.$locals.launchTube = mounts.tubeOf(mounts.launchMount(doc));
  }
  schema.post('init', function() {
    rememberLaunchTube(this);
  });
  schema.post('save', function() {
    rememberLaunchTube(this);
  });

  schema.pre('save', function(next) {
    copyLaunchMount(this);
    applyMKS(this, ['bodyDiameter', 'bodyLength', 'mmtDiameter', 'mmtLength', 'guideLength', 'cg', 'cp'], 'length');
    applyMKS(this, ['weight'], 'mass');
    next();
  });
  return mongoose.model('Rocket', schema);
}

// A dropped design file held while the add form asks about it. The session keeps
// only the id and token. MongoDB removes entries a day old.
function makeRocketImportModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true, expires: 24 * 60 * 60 },
    _contributor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contributor', required: true },
    token: { type: String, required: true },
    note: String,
    name: { type: String, required: true },
    format: { type: String, enum: DesignFileFormatEnum, required: true },
    mimeType: { type: String, enum: DesignFileMimeEnum, required: true },
    content: { type: Buffer, required: true },
    stages: mongoose.Schema.Types.Mixed,
    mmrsimShareLink: String,
    notes: mongoose.Schema.Types.Mixed,
  }, stdOptions());
  return mongoose.model('RocketImport', schema);
}

function makeMotorViewModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true, index: true },
    _motor: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor', required: true, index: true },
    _contributor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contributor', index: true },
    source: { type: String, enum: MotorViewSourceEnum }
  }, stdOptions());
  stdHooks(schema);
  return mongoose.model('MotorView', schema);
}

/*
 * Usage logs keep what visitors do, to learn how to improve the site; nothing identifies who did it. Entries expire
 * after LogDays, so the collections stay bounded, and their strings are cut short rather than rejected.
 */
const LogDays = 90;

// a string field cut short at a number of characters
const logString = max => ({ type: String, set: s => s == null ? s : String(s).substring(0, max) });
const LogString = logString(200);

// a quoted value with a file path in it, Windows or a Unix home directory; no motor or manufacturer name has these
const QuotedPathRegex = /"[^"]*(?:\\|\/(?:users|home)\/)[^"]*"/gi;

/*
 * The schema of a usage log with these fields plus an expiring createdAt. Its static record(entry) saves an entry,
 * returning a promise that never rejects: a failure is only reported on the console, naming the entries by describe.
 * Callers need not wait for it, so what is logged never fails or slows down for want of its entry.
 */
function logSchema(mongoose, fields, describe) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true, expires: LogDays * 24 * 60 * 60 },
    ...fields,
  }, stdOptions());
  schema.statics.record = function(entry) {
    return new this(entry).save().catch(err => console.error(`unable to record ${describe}`, err));
  };
  return schema;
}

/*
 * One free-text motor search, kept to learn how people type searches: the text as typed, the criteria it was run
 * with (those it was read as, plus any others given) and how many motors matched.
 */
function makeSearchLogModel(mongoose) {
  const schema = logSchema(mongoose, {
    text: { ...LogString, required: true },
    criteria: mongoose.Schema.Types.Mixed,
    matches: { type: Number, required: true, min: 0 },
  }, 'search');
  return mongoose.model('SearchLog', schema);
}

/*
 * One API request that was rejected (status 400), kept to learn how clients, people and agents alike, misread the
 * API: the endpoint, the names of the parameters sent, the error messages and the whole user agent. The messages
 * quote the bad values, except that one with a file path is replaced by "(path)", since it may name a person.
 */
function makeApiErrorModel(mongoose) {
  const schema = logSchema(mongoose, {
    endpoint: { type: String, required: true },
    params: [LogString],
    messages: [{ ...LogString, set: s => LogString.set(s?.replace(QuotedPathRegex, '"(path)"')) }],
    userAgent: logString(500),
  }, 'API error');
  return mongoose.model('ApiError', schema);
}

function makeMotorRankingModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    asOf: { type: dateOnly(mongoose), required: true, unique: true },
    overall: {
      trendAvg: { type: Number, required: true },
      trendSD: { type: Number, required: true },
      motors: [ {
        _motor: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor', required: true, index: true },
        views: { type: Number, required: true, min: 1 },
        trendRatio: { type: Number, required: true },
        trendSigma: { type: Number, required: true }
      } ]
    },
    categories: [ {
      label: { type: String, required: true },
      classes: { type: String, required: true, match: /^[A-O]+$/ },
      trendAvg: { type: Number, required: true },
      trendSD: { type: Number, required: true },
      motors: [ {
        _motor: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor', required: true, index: true },
        views: { type: Number, required: true, min: 1 },
        trendRatio: { type: Number, required: true },
        trendSigma: { type: Number, required: true }
      } ],
    } ]
  }, stdOptions());
  stdHooks(schema);
  return mongoose.model('MotorRanking', schema);
}

function makeFavoriteMotorModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    _contributor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contributor', required: true, index: true },
    _motor: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor', required: true, index: true },
  }, stdOptions());
  schema.index({ _contributor: 1, _motor: 1 }, { unique: true });

  stdHooks(schema);
  return mongoose.model('FavoriteMotor', schema);
}

function makeGuideResultModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    _contributor: { type: mongoose.Schema.Types.ObjectId, ref: 'Contributor' },
    _rocket: { type: mongoose.Schema.Types.ObjectId, ref: 'Rocket' },
    public: { type: Boolean, required: true },
    inputs: {
      rocketMass: { type: Number, required: true },
      bodyDiameter: { type: Number, required: true },
      cd: { type: Number, required: true },
      guideLength: { type: Number, required: true },
      cluster: { type: Number, min: 2 },
      // dry CG, CP and the motor's aft end, aft from the nose tip, for the stability check
      cg: { type: Number },
      cp: { type: Number },
      motorAft: { type: Number },
      length: { type: Number },
    },
    mmts: [ {
      name: { type: String, required: true },
      adapter: { type: Boolean, required: true },
      diameter: { type: Number, required: true },
      length: { type: Number, required: true },
      weight: { type: Number },
      fit: { type: Number, required: true },
      sim: { type: Number, required: true },
      pass: { type: Number, required: true },
      fail: { type: Number, required: true }
    } ],
    conditions: {
      temp: { type: Number },
      baseAlt: { type: Number },
      stableVel: { type: Number },
      // fastest the ejection charge may deploy; missing if the delays were not checked
      maxDeployVel: { type: Number },
    },
    warnings: [ { type: String, required: true } ],
    filters: { type: Number, required: true },
    filtered: { type: Number, required: true },
    fit: { type: Number, required: true },
    sim: { type: Number, required: true },
    pass: { type: Number, required: true },
    fail: { type: Number, required: true },
    results: [ {
      _motor: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor' },
      mmt: { type: String, required: true },
      thrustWeight: { type: Number, required: true },
      recoveredMass: { type: Number, required: true },
      // margin in calibers at liftoff with the motor loaded
      stability: { type: Number },
      // the margin it needed: one caliber, or a tenth of the length when that is less
      minStability: { type: Number },
      simulation: { type: mongoose.Schema.Types.Mixed },
      optimalDelay: { type: Number },
      // the listed delay that deploys slowest; missing if there is none to judge
      deployDelay: { type: Number },
      // how fast the rocket is going then; missing if it lands first
      deployVelocity: { type: Number },
      // only sold plugged, so there is no ejection charge
      deployPlugged: { type: Boolean },
      // which side of apogee that delay is on, when it is too far from it
      deployTiming: { type: String, enum: ['early', 'late'] },
      pass: { type: Boolean, required: true },
      reason: { type: String },
      transonic: { type: Boolean },
    } ]
  }, stdOptions());

  /** Whether motors had to deploy the recovery system, so the results say how their delays would. */
  schema.virtual('delaysChecked').get(function() {
    return this.conditions?.maxDeployVel > 0;
  });

  stdHooks(schema);
  return mongoose.model('GuideResult', schema);
}

function makePropellantInfoModel(mongoose) {
  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    updatedAt: { type: Date, default: Date.now, required: true },
    _manufacturer: { type: mongoose.Schema.Types.ObjectId, ref: 'Motor', required: true },
    name: { type: String, required: true, index: true },
    flameColor: String,
    smokeColor: String,
    sparky: Boolean,
  }, stdOptions());
  schema.index({ _manufacturer: 1, name: 1 }, { unique: true });
  stdHooks(schema);
  return mongoose.model('PropellantInfo', schema);
}

function makeIntIdMapModel(mongoose) {
  const counterSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    seq: { type: Number, required: true }
  });
  const counterModel = mongoose.model('IntIdSeq', counterSchema);

  const schema = new mongoose.Schema({
    createdAt: { type: Date, default: Date.now, required: true },
    collName: { type: String, required: true },
    oid: { type: mongoose.Schema.Types.ObjectId, required: true },
    int: { type: Number, required: true, min: 1 }
  }, stdOptions());
  schema.index({ collName: 1, oid: 1 }, { unique: true });
  schema.index({ collName: 1, int: 1 }, { unique: true });
  stdHooks(schema);

  const model = mongoose.model('IntIdMap', schema);

  // look up a single document through a pre-mapped int ID
  model.lookupOne = function(m, int, next) {
    model.findOne({ collName: m.collection.collectionName, int: int }, function(err, map) {
      if (err)
        next(err);
      else if (map)
        m.findById(map.oid, next);
      else
        next(null, undefined);
    });
  };

  // look up a set of documents through a pre-mapped int IDs
  model.lookup = function(m, ints, next) {
    model.find({ collName: m.collection.collectionName, int: { $in: ints } }, function(err, maps) {
      if (err)
        next(err);
      else {
        const ids = [];
        for (let i = 0; i < maps.length; i++)
          ids.push(maps[i].oid);
        if (ids.length > 0)
          m.find({ _id: { $in: ids } }, next);
        else
          next(null, []);
      }
    });
  };

  // get the int ID for a single document
  model.mapOne = function(doc, next) {
    const collName = doc.constructor.collection.collectionName;
    model.findOne({ collName: collName, oid: doc._id }, function(err, map) {
      if (err)
        return next(err);
      if (map) {
        next(null, map.int);
      } else if (doc.migratedId > 0) {
        model.create({ collName: collName, oid: doc._id, int: doc.migratedId }, function(err, map) {
          if (err)
            return next(err);
          next(null, map.int);
        });
      } else {
        counterModel.findByIdAndUpdate(collName, { $inc: { seq: 1 } }, { new: true, upsert: true }, function(err, seq) {
          if (err)
            return next(err);
          model.create({ collName: collName, oid: doc._id, int: 1000000 + seq.seq }, function(err, map) {
            if (err)
              return next(err);
            next(null, map.int);
          });
        });
      }
    });
  };

  // get the int IDs for a set of documents
  model.map = function(docs, next) {
    const ints = [];
    async.eachOf(docs,
                 function(doc, i, cb) {
                   model.mapOne(doc, function(err, int) {
                     if (err)
                       return cb(err);
                     ints[i] = int;
                     cb(null);
                   });
                 },
                 function(err) {
                   next(err, ints);
                 });
  };

  return model;
}


/**
 * <p>The <b>schema</b> module contains the Mongoose schema used by the site.
 * This is largely a copy of the previous MySQL schema, taking some advantage
 * of nested structure available in MongoDB documents.</p>
 *
 * <p>Aside from a few convenienct regular expressions for matching valid content,
 * this module contains functions and produce Mongoose models.  Note that these
 * are produced on a connected Mongoose instance, so all take the <b>mongoose</b>
 * module instance as an argument.</p>
 *
 * @module schema
 */
module.exports = {
  /**
   * A regex that matches valid database primary keys.
   * @member {regex}
   */
  IdRegex: IdRegex,

  /**
   * A regex that matches valid HTTP URLs (web sites).
   * @member {regex}
   */
  UrlRegex: UrlRegex,

  /**
   * Projection for rocket queries that list or summarize rockets; it leaves out
   * the stored design file bytes, which can be several megabytes per rocket.
   * Documents read this way are not for saving.
   * @member {string}
   */
  RocketListFields: '-designFile.content',

  /**
   * A regex that matches valid email addresses.
   * @member {regex}
   */
  EmailRegex: EmailRegex,

  /**
   * A regex that matches valid motor common names (G100, M1939, 1/2A3, A0.8, etc).
   * @member {regex}
   */
  MotorNameRegex: MotorNameRegex,

  /**
   * A regex that matches valid motor designations (HP114G100-14A, M1939W, etc).
   * @member {regex}
   */
  MotorDesignationRegex: MotorDesignationRegex,

  /**
   * Produce a Mongoose model for the <em>manufacturers</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  ManufacturerModel: makeManufacturerModel,

  /**
   * Produce a Mongoose model for the <em>certorgs</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  CertOrgModel: makeCertOrgModel,

  /**
   * Produce a Mongoose model for the <em>motors</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  MotorModel: makeMotorModel,

  /**
   * Produce a Mongoose model for the <em>contributors</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  ContributorModel: makeContributorModel,

  /**
   * Produce a Mongoose model for the <em>motorcerts</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  MotorCertModel: makeMotorCertModel,

  /**
   * Produce a Mongoose model for the <em>motornotes</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  MotorNoteModel: makeMotorNoteModel,

  /**
   * Produce a Mongoose model for the <em>simfiles</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  SimFileModel: makeSimFileModel,

  /**
   * Produce a Mongoose model for the <em>simfilenotes</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  SimFileNoteModel: makeSimFileNoteModel,

  /**
   * Produce a Mongoose model for the <em>rockets</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  RocketModel: makeRocketModel,

  /**
   * Produce a Mongoose model for the <em>rocketImports</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  RocketImportModel: makeRocketImportModel,

  /**
   * Produce a Mongoose model for the <em>motorViews</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  MotorViewModel: makeMotorViewModel,

  /**
   * Produce a Mongoose model for the <em>searchLogs</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  SearchLogModel: makeSearchLogModel,

  /**
   * Produce a Mongoose model for the <em>apiErrors</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  ApiErrorModel: makeApiErrorModel,

  /**
   * Produce a Mongoose model for the <em>motorRankings</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  MotorRankingModel: makeMotorRankingModel,

  /**
   * Produce a Mongoose model for the <em>favoriteMotors</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  FavoriteMotorModel: makeFavoriteMotorModel,

  /**
   * Produce a Mongoose model for the <em>guideResults</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  GuideResultModel: makeGuideResultModel,

  /**
   * Produce a Mongoose model for the <em>propellantInfo</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  PropellantInfoModel: makePropellantInfoModel,

  /**
   * Produce a Mongoose model for the <em>intIdMap</em> collection.
   * @function
   * @param {object} mongoose connected Mongoose module
   * @return {object} Mongoose model
   */
  IntIdMapModel: makeIntIdMapModel,

  /**
   * The legal values for Motor.type.
   * @member {string[]}
   */
  MotorTypeEnum: MotorTypeEnum,

  /**
   * The legal values for Motor.availability.
   * @member {string[]}
   */
  MotorAvailabilityEnum: MotorAvailabilityEnum,

  /**
   * The values for Motor.availability that indicate available.
   * @member {string[]}
   */
  MotorAvailableEnum: MotorAvailableEnum,

  /**
   * The legal values for SimFile.format.
   * @member {string[]}
   */
  SimFileFormatEnum: SimFileFormatEnum,

  /**
   * The legal values for SimFile.dataSource
   * @member {string[]}
   */
  SimFileDataSourceEnum: SimFileDataSourceEnum,

  /**
   * The legal values for SimFile.license.
   * @member {string[]}
   */
  SimFileLicenseEnum: SimFileLicenseEnum,

  /**
   * The legal values for MotorView.source.
   * @member {string[]}
   */
  MotorViewSourceEnum: MotorViewSourceEnum,

  /**
   * An array of objects containing Contributor.permissions keys, short lower-case aliases
   * and descriptions.
   * @member {object[]}
   */
  PermissionInfo: PermissionInfo,

  /**
   * Map a permission name to a Contributor.permissions key.
   * @param {string} perm permission name
   * @return {string} member key
   */
  getPermissionKey: getPermissionKey,
};
