/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const units = require('../units');

/**
 * <p>The <b>mounts</b> module finds a rocket's launch motor mount: the first
 * tube of its first stage, <code>stages[0].mmts[0]</code>.</p>
 *
 * <p>The rocket's own mount fields (mmtDiameter, mmtLength, mmtCount, adapters)
 * are only a copy of that tube that saving writes for older clients; they are
 * never read. Objects built from a form or a request, which are never saved,
 * have no stages and hold those fields themselves.</p>
 *
 * @module mounts
 */

// the fields of a motor mount tube, other than its adapters and MKS values
const LaunchMountFields = ['mmtDiameter', 'mmtDiameterUnit', 'mmtLength', 'mmtLengthUnit', 'mmtCount'];

// the dotted path to the launch mount, for MongoDB queries
const LaunchMountPath = 'stages.0.mmts.0.';

function adapterFields(adapter) {
  const fields = {
    mmtDiameter: adapter.mmtDiameter,
    mmtDiameterUnit: adapter.mmtDiameterUnit,
    mmtLength: adapter.mmtLength,
    mmtLengthUnit: adapter.mmtLengthUnit,
    weight: adapter.weight,
    weightUnit: adapter.weightUnit,
  };
  if (adapter._id != null)
    fields._id = adapter._id;
  return fields;
}

function mountFields(mount) {
  const fields = {};
  if (mount != null) {
    LaunchMountFields.forEach(name => {
      if (mount[name] != null)
        fields[name] = mount[name];
    });
  }
  return fields;
}

function mountMKS(mount) {
  if (mount == null)
    return {};
  return {
    mmtDiameter: units.convertUnitToMKS(mount.mmtDiameter, 'length', mount.mmtDiameterUnit),
    mmtLength: units.convertUnitToMKS(mount.mmtLength, 'length', mount.mmtLengthUnit),
  };
}

function withoutIds(value) {
  if (Array.isArray(value))
    return value.map(withoutIds);
  // only arrays and plain objects; IDs, dates and buffers are values
  if (value == null || Object.getPrototypeOf(value) !== Object.prototype)
    return value;
  const copy = {};
  Object.keys(value).forEach(key => {
    if (key !== '_id')
      copy[key] = withoutIds(value[key]);
  });
  return copy;
}


function hasStages(rocket) {
  return Array.isArray(rocket.stages) && rocket.stages.length > 0 && rocket.stages[0] != null;
}

function hasLaunchMount(rocket) {
  return hasStages(rocket) && Array.isArray(rocket.stages[0].mmts) && rocket.stages[0].mmts.length > 0;
}

function launchMount(rocket) {
  if (rocket == null)
    return;
  if (hasLaunchMount(rocket))
    return rocket.stages[0].mmts[0];
  // once a rocket has stages its own mount fields are never read
  return hasStages(rocket) ? {} : rocket;
}

function ensureLaunchMount(rocket) {
  if (rocket == null)
    return;
  if (hasLaunchMount(rocket))
    return rocket.stages[0].mmts[0];

  // the rocket's own mount fields are only a copy, so the new tube starts empty
  if (!Array.isArray(rocket.stages) || rocket.stages.length < 1)
    rocket.stages = [{ mmts: [] }];
  else if (rocket.stages[0] == null)
    rocket.stages.splice(0, 1, { mmts: [] });
  if (!Array.isArray(rocket.stages[0].mmts))
    rocket.stages[0].mmts = [];
  rocket.stages[0].mmts.push({});
  return rocket.stages[0].mmts[0];
}

module.exports = {
  /**
   * The names of a mount tube's own fields (not adapters or MKS values).
   * @member {string[]}
   */
  LaunchMountFields,

  /**
   * The dotted path to the launch mount for MongoDB queries, ending in a dot
   * so a field name can be appended.
   * @member {string}
   */
  LaunchMountPath,

  /**
   * Copy an adapter's own fields and its ID, if it has one.
   * @function
   * @param {object} adapter
   * @return {object}
   */
  adapterFields,

  /**
   * Copy a mount's own fields (LaunchMountFields) that have values.
   * @function
   * @param {object} mount
   * @return {object}
   */
  mountFields,

  /**
   * A mount's diameter and length in meters.
   * @function
   * @param {object} mount
   * @return {object} { mmtDiameter, mmtLength }
   */
  mountMKS,

  /**
   * Deep copy of plain objects and arrays (such as a rocket's toObject()),
   * leaving out every _id so saving the copy gives it new ones. Other values,
   * such as references to other documents, are shared.
   * @function
   * @param {*} value
   * @return {*}
   */
  withoutIds,

  /**
   * Whether the rocket has stages at all; an object without them is a form
   * or request that holds its own mount fields.
   * @function
   * @param {object} rocket
   * @return {boolean}
   */
  hasStages,

  /**
   * The launch mount of a rocket model or plain object: stages[0].mmts[0], or
   * an empty mount when its first stage has no tube. Only an object without
   * stages (a form, or a rocket saved before stages existed) is its own mount.
   * Does not change the rocket.
   * @function
   * @param {object} rocket
   * @return {object} mount with mmtDiameter, mmtLength, mmtCount and adapters
   */
  launchMount,

  /**
   * The launch mount to change, created empty (with a first stage if needed)
   * when the rocket has none. The rocket's own mount fields are not read.
   * @function
   * @param {object} rocket
   * @return {object} mount
   */
  ensureLaunchMount,
};
