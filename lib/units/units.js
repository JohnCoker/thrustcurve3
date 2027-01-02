/*
 * Copyright 2015-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const prefs = require('../prefs'),
      number = require('../number');

const SEP = '\u00A0';

const LengthUnits = [
  {
    label: 'mm',
    description: 'millimeters',
    digits: 0,
    toMKS: 0.001
  },
  {
    label: 'cm',
    description: 'centimeters',
    digits: 1,
    toMKS: 0.01
  },
  {
    label: 'm',
    description: 'meters',
    digits: 3,
    toMKS: 1
  },
  {
    label: 'in',
    description: 'inches',
    digits: 2,
    toMKS: 0.0254
  },
  {
    label: 'ft',
    description: 'feet',
    digits: 2,
    toMKS: 0.3048
  }
];

/*
 * The smallest motors weigh only a few grams, so small values get more digits. The limit is where
 * they would round up to the next whole size (10.0 g, 0.0100 kg, 1.00 oz, 0.1000 lb).
 */
const MassUnits = [
  {
    label: 'g',
    description: 'grams',
    digits: 0,
    small: { below: 9.95, digits: 1 },
    toMKS: 0.001
  },
  {
    label: 'kg',
    description: 'kilograms',
    digits: 3,
    small: { below: 0.00995, digits: 4 },
    toMKS: 1
  },
  {
    label: 'oz',
    description: 'ounces',
    digits: 1,
    small: { below: 0.995, digits: 2 },
    toMKS: 0.0283495
  },
  {
    label: 'lb',
    description: 'pounds',
    digits: 2,
    small: { below: 0.09995, digits: 4 },
    toMKS: 0.453592
  }
];

/*
 * Also used for impulse, where the smallest motors are a fraction of a newton-second. Below about 2 N,
 * the usual digits would leave only one or two significant ones, so there is one more.
 */
const ForceUnits = [
  {
    label: 'N',
    description: 'newtons',
    digits: 1,
    small: { below: 1.995, digits: 2 },
    toMKS: 1
  },
  {
    label: 'lbf',
    description: 'pounds-force',
    digits: 2,
    small: { below: 0.4995, digits: 3 },
    toMKS: 4.4482216
  }
];

const VelocityUnits = [
  {
    label: 'm/s',
    description: 'meters per second',
    digits: 1,
    toMKS: 1
  },
  {
    label: 'kph',
    description: 'kilometers per hour',
    digits: 3,
    toMKS: 0.27778
  },
  {
    label: 'ft/s',
    description: 'feet per second',
    digits: 1,
    toMKS: 0.3048
  },
  {
    label: 'mph',
    description: 'miles per hour',
    digits: 3,
    toMKS: 0.44704
  }
];

const AccelerationUnits = [
  {
    label: 'm/s²',
    description: 'meters per sq sec',
    digits: 1,
    toMKS: 1
  },
  {
    label: 'ft/s²',
    description: 'feet per sq sec',
    digits: 1,
    toMKS: 0.3048
  },
  {
    label: 'G',
    description: 'standard gravity',
    digits: 2,
    toMKS: 9.80665
  }
];

const AltitudeUnits = [
  {
    label: 'm',
    description: 'meters',
    digits: 0,
    toMKS: 1
  },
  {
    label: 'km',
    description: 'kilometers',
    digits: 2,
    toMKS: 1000
  },
  {
    label: 'ft',
    description: 'feet',
    digits: 0,
    toMKS: 0.3048
  },
  {
    label: 'mi',
    description: 'miles',
    digits: 2,
    toMKS: 1609.34
  }
];

const TemperatureUnits = [
  {
    label: '℃',
    description: 'degrees Celcius',
    digits: 1,
    toMKS: 1
  },
  {
    label: '℉',
    description: 'degrees Farenheit',
    digits: 0,
    toMKS: function(n) { return (n - 32) * 5/9; },
    fromMKS: function(n) { return n * 9/5 + 32; }
  }
];

const VolumeUnits = [
  {
    label: 'cc',
    description: 'cubic centimeters',
    digits: 0,
    toMKS: 0.000001
  },
  {
    label: 'L',
    description: 'liters',
    digits: 3,
    toMKS: 0.001
  },
  {
    label: 'in³',
    description: 'cubic inches',
    digits: 1,
    toMKS: 0.000016387064
  }
];

/*
 * Add a way to look up the items of a list by label, and the list of labels, and freeze it.
 */
function labeled(list) {
  list.get = label => list.find(item => item.label == label);
  list.labels = Object.freeze(list.map(item => item.label));
  return Object.freeze(list);
}

const Units = {
  length: LengthUnits,
  mass: MassUnits,
  force: ForceUnits,
  velocity: VelocityUnits,
  acceleration: AccelerationUnits,
  altitude: AltitudeUnits,
  temperature: TemperatureUnits,
  volume: VolumeUnits,
};
const unitTypes = Object.freeze(Object.keys(Units));
Object.values(Units).forEach(list => {
  // turn conversion factors into functions
  list.filter(unit => typeof unit.toMKS == 'number').forEach(unit => {
    const factor = unit.toMKS;
    unit.toMKS = n => n * factor;
    unit.fromMKS = n => n / factor;
  });
  labeled(list);
});
Object.freeze(Units);

const UnitDefaults = [
  {
    label: 'mm/g',
    description: 'millimeters & grams',
    length: 'mm',
    mass: 'g',
    force: 'N',
    velocity: 'm/s',
    acceleration: 'm/s²',
    altitude: 'm',
    temperature: '℃',
    volume: 'cc'
  },
  {
    label: 'in/oz',
    description: 'inches & ounces',
    length: 'in',
    mass: 'oz',
    force: 'N',
    velocity: 'ft/s',
    acceleration: 'ft/s²',
    altitude: 'ft',
    temperature: '℉',
    volume: 'in³'
  },
  {
    label: 'in/lb',
    description: 'inches & pounds',
    length: 'in',
    mass: 'lb',
    force: 'N',
    velocity: 'ft/s',
    acceleration: 'ft/s²',
    altitude: 'ft',
    temperature: '℉',
    volume: 'in³'
  },
  {
    label: 'CGS',
    description: 'centimeters & grams',
    length: 'cm',
    mass: 'g',
    force: 'N',
    velocity: 'm/s',
    acceleration: 'm/s²',
    altitude: 'm',
    temperature: '℃',
    volume: 'cc',
  },
  {
    label: 'MKS',
    description: 'meters & kilograms',
    length: 'm',
    mass: 'kg',
    force: 'N',
    velocity: 'm/s',
    acceleration: 'm/s²',
    altitude: 'm',
    temperature: '℃',
    volume: 'L',
  }
];
UnitDefaults.forEach(set => Object.freeze(set));
labeled(UnitDefaults);

const FakeUnit = {
  label: '?',
  digits: 3,
  toMKS: function(n) { return n; },
  fromMKS: function(n) { return n; }
};
Object.freeze(FakeUnit);

function getUnit(type, u) {
  return Units[type]?.get(u) ?? FakeUnit;
}

function prefValue(data, name) {
  if (data != null)
    return data[name];
  return prefs.get(name);
}

function getDefaultsPref(data) {
  return UnitDefaults.get(prefValue(data, 'defaultUnits')) ?? UnitDefaults[0];
}

function getUnitPref(type, data) {
  if (typeof type == 'object' && typeof type.label == 'string' && typeof type.toMKS == 'function')
    return type;

  // the specific unit preference, or that of the default units
  return Units[type]?.get(prefValue(data, type + 'Unit')) ?? getUnit(type, getDefaultsPref(data)[type]);
}

function setDefaultsPref(set) {
  if (set == null)
    prefs.set('defaultUnits', undefined);
  else
    prefs.set('defaultUnits', set.label);
}

function toMKS(n, unit) {
  return unit.toMKS(typeof n == 'number' ? n : parseFloat(n));
}

function fromMKS(n, unit) {
  return unit.fromMKS(typeof n == 'number' ? n : parseFloat(n));
}

function convertPrefToMKS(n, type) {
  return toMKS(n, getUnitPref(type));
}

function convertPrefFromMKS(n, type) {
  return fromMKS(n, getUnitPref(type));
}

function formatPrefFromMKS(n, type, fixed, data) {
  const unit = getUnitPref(type, data),
      v = convertPrefFromMKS(n, unit);
  return formatUnit(v, type, unit.label, fixed);
}

function formatUnit(v, type, u, fixed) {
  const unit = getUnit(type, u);
  let d = unit.digits;

  if (typeof v != 'number' || isNaN(v) || !Number.isFinite(v))
    return "";

  // get maximum number of digits and fixed precision
  if (typeof d != 'number')
    d = 0;
  if (unit.small && v > 0 && v < unit.small.below)
    d = unit.small.digits;
  if (typeof fixed == 'number') {
    d = fixed;
    fixed = true;
  }

  // keep four digits of precision, if not fixed precision
  if (d > 0 && !fixed) {
    if (d > 2 && v >= 10.0)
      d = 2;
    if (d > 1 && v >= 100.0)
      d = 1;
    if (d > 0 && v >= 1000.0)
      d = 0;
  }

  let s = number.formatFixed(v, d, true);
  if (!fixed)
    s = number.trimZeros(s);
  return s + SEP + unit.label;
}

function convertUnitToMKS(n, type, unit) {
  return toMKS(n, getUnit(type, unit));
}

function convertUnitFromMKS(n, type, unit) {
  return fromMKS(n, getUnit(type, unit));
}

function convertMMTToMKS(n) {
  return n / 1000;
}

function convertMMTFromMKS(n) {
  return number.round(n * 1000, 1);
}

function formatMMTFromMKS(n) {
  if (typeof n != 'number' || isNaN(n))
    return "";

  const v = convertMMTFromMKS(n);
  if (isNaN(v) || !Number.isFinite(v) || v < 1)
    return "";

  return number.toFixed(v, v > 12 ? 0 : -1) + SEP + 'mm';
}

function formatMMT(v, u, fixed) {
  const s = u === 'mm' ? formatMMTFromMKS(convertMMTToMKS(v)) : '';
  return s || formatUnit(v, 'length', u, fixed);
}

function defaultGuideLength() {
  const unit = getUnitPref('length');
  if (unit.label == 'in' || unit.label == 'ft')
    return { value: 3, unit: 'ft', mks: convertUnitToMKS(3, 'length', 'ft') };
  else
    return { value: 1, unit: 'm', mks: 1 };
}

/**
 * <p>The units module contains metadata on possible known known measurement types
 * and the possible unit choices for each.
 * For example, length measurements can be made in a variety of units such as
 * inches, or centimeters and mass measurements can be made in ounces or grams.</p>
 *
 * <p>It also contains methods to convert units since all calculations are done in MKS,
 * but display is done in whatever units the user prefers.</p>
 *
 * <p>The measurement types are:</p>
 * <ul>
 * <li>length: measurements of lengths of your rocket</li>
 * <li>mass: measurements of weight</li>
 * <li>force: measurements instantaneous force</li>
 * <li>velocity: measurements of speed</li>
 * <li>acceleration: measurements of change in speed</li>
 * <li>altitude: measurements of achieved height</li>
 * <li>volume: measurements of a hybrid motor's oxidizer</li>
 * </ul>
 *
 * <p>Each unit choice has the following properties:</p>
 * <ul>
 * <li>label: identifying label such as "mm"</li>
 * <li>description: full name such as "millimeters"</li>
 * <li>digits: number of significant digits in measurements</li>
 * <li>small: digits to use instead for positive values below a limit (optional)</li>
 * <li>toMKS: conversion function from this unit to the MKS equivalent</li>
 * <li>fromMKS: conversion function from the MKS equivalent to this unit</li>
 * </ul>
 *
 * <p>In addition to units, there are also sets of defaults:</p>
 * <ul>
 * <li>mm/g: international model rocket units</li>
 * <li>in/oz: imperial model and mid-power units</li>
 * <li>in/lb: imperial high-power units</li>
 * <li>CGS: centimeters/grams/seconds standard units</li>
 * <li>MKS: meters/kilograms/seconds standard units</li>
 * </ul>
 *
 * <p>Each default has the following properties:</p>
 * <ul>
 * <li>label: identifying label such as "mm/g"</li>
 * <li>description: full name such as "millimeters & grams"</li>
 * <li>length: chosen length unit such as "mm"</li>
 * <li>mass: chosen mass unit such as "g"</li>
 * <li>force: chosen force unit such as "N"</li>
 * <li>velocity: chosen velocity unit such as "m/s"</li>
 * <li>acceleration: chosen acceleration unit such as "m/s²"</li>
 * <li>altitude: chosen altitude unit such as "m"</li>
 * <li>temperature: chosen temperature unit such as "℃"</li>
 * <li>volume: chosen volume unit such as "cc"</li>
 * </ul>
 *
 * @module units
 */
module.exports = {
  /**
   * The possible units for measuring length.
   * @member {object[]}
   */
  length: LengthUnits,

  /**
   * The possible units for measuring mass.
   * @member {object[]}
   */
  mass: MassUnits,

  /**
   * The possible units for measuring force.
   * @member {object[]}
   */
  force: ForceUnits,

  /**
   * The possible units for measuring velocity.
   * @member {object[]}
   */
  velocity: VelocityUnits,

  /**
   * The possible units for measuring acceleration.
   * @member {object[]}
   */
  acceleration: AccelerationUnits,

  /**
   * The possible units for measuring altitude.
   * @member {object[]}
   */
  altitude: AltitudeUnits,

  /**
   * The possible units for measuring temperature.
   * @member {object[]}
   */
  temperature: TemperatureUnits,

  /**
   * The possible units for measuring volume.
   * @member {object[]}
   */
  volume: VolumeUnits,

  /**
   * The names of the measurement types above, such as "length". The preference for each is its name and "Unit".
   * @member {string[]}
   */
  types: unitTypes,

  /**
   * The list of default sets.  Each set has a name and a choice for
   * each of the measurement types.
   * For example, the "mm/g" default set chooses millimeters for length
   * and grams for mass (among others such as meters for altitude).
   * @member {object[]}
   */
  defaults: UnitDefaults,

  /**
   * Get the default set chosen as the user preference.
   * @function
   * @param {object} [data] saved preferences, instead of the current ones
   * @return {object}
   */
  getDefaultsPref: getDefaultsPref,

  /**
   * Change the default set chosen as the user preference.
   * @function
   * @param {object} chosen default set
   */
  setDefaultsPref: setDefaultsPref,

  /**
   * Get the preferred unit for a certain measurement.
   * @function
   * @param {string} measurement type label, such as "length"
   * @return {object} unit information
   */
  getUnitPref: getUnitPref,

  /**
   * Convert a measurement from the preferred units to MKS.
   * @function
   * @param {number} n value to convert
   * @param {string} measurement type label, such as "length"
   * @return {number} value in MKS
   */
  convertPrefToMKS: convertPrefToMKS,

  /**
   * Convert a measurement from MKS to the preferred unit.
   * @function
   * @param {number} n value to convert
   * @param {string} measurement type label, such as "length"
   * @return {number} value in preferred unit
   */
  convertPrefFromMKS: convertPrefFromMKS,

  /**
   * Format a measurement for display, including the units.
   * The value is in MKS, but the formatted value will be converted
   * the preferred units.
   * @function
   * @param {number} n value to format
   * @param {string} measurement type label, such as "length"
   * @return {string} formatted value in preferred unit
   */
  formatPrefFromMKS: formatPrefFromMKS,

  /**
   * Format a measurement for display, including the units.
   * The value is in the specified, and will not be converted for display.
   * @function
   * @param {number} n value to format
   * @param {string} measurement type label, such as "length"
   * @param {string} unit measurement unit, such as "in"
   * @return {string} formatted value in specified unit
   */
  formatUnit: formatUnit,

  /**
   * Convert a measurement from a specified unit to MKS.
   * @function
   * @param {number} n value to convert
   * @param {string} measurement type label, such as "length"
   * @param {string} unit value unit, such as "in"
   * @return {number} value in MKS
   */
  convertUnitToMKS: convertUnitToMKS,

  /**
   * Convert a measurement from MKS to a specified unit.
   * @function
   * @param {number} n value to convert
   * @param {string} measurement type label, such as "length"
   * @param {string} unit value unit, such as "in"
   * @return {number} value in specified unit
   */
  convertUnitFromMKS: convertUnitFromMKS,

  /**
   * Convert a motor mount tube diameter to MKS.
   * Motor diameters are always in millimeters, regardless of the unit preferences.
   * @function
   * @param {number} n value to convert
   * @return {number} diameter in meters
   */
  convertMMTToMKS: convertMMTToMKS,

  /**
   * Convert a motor mount tube diameter from MKS.
   * Motor diameters are always in millimeters, regardless of the unit preferences.
   * @function
   * @param {number} n value to convert
   * @return {number} diameter in millimeters
   */
  convertMMTFromMKS: convertMMTFromMKS,

  /**
   * Format a motor mount tube diameter in MKS.
   * Motor diameters are always in millimeters, regardless of the unit preferences.
   * @function
   * @param {number} n value to convert
   * @return {string} formatted value
   */
  formatMMTFromMKS: formatMMTFromMKS,

  /**
   * Format a motor mount tube diameter in the unit it was entered, without converting it.
   * Millimeters are shown as motor diameters are: to a tenth up to 12 mm and whole above that.
   * @function
   * @param {number} v value to format
   * @param {string} u length unit, such as "mm"
   * @param {boolean} [fixed] whether to keep trailing zeros, in units other than millimeters
   * @return {string} formatted value, empty if not a number
   */
  formatMMT: formatMMT,

  /**
   * Get a default rocket guide length.
   * @function
   * @return {object} length and unit
   */
  defaultGuideLength: defaultGuideLength,

  /**
   * Separator (non-breaking space) between the number and unit.
   */
  SEP,
};
