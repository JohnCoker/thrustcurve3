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
 * are only a copy of that tube that saving writes for older clients; once a
 * rocket has stages they are never read. Only an object without stages holds
 * its mount in those fields: a form or a request, or a rocket saved before
 * rockets had stages (until database/util/launchmounts.mongo has run).</p>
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

// A tube's diameter in meters and its count, which tell whether a change made it
// another tube.
function tubeOf(mount) {
  if (mount == null)
    return;
  return {
    diameter: units.convertUnitToMKS(mount.mmtDiameter, 'length', mount.mmtDiameterUnit),
    count: mount.mmtCount > 0 ? mount.mmtCount : 1,
  };
}

// A diameter within this share of the one before is the same tube, corrected to a
// motor size (72.2 mm to 75 mm, say); motor sizes are a fifth or more apart, so a
// larger change is another tube.
const SameTubeShare = 0.1;

function sameTube(before, after) {
  if (before == null || !(before.diameter > 0))
    return true;
  return after != null && after.diameter > 0 && after.count === before.count &&
         Math.abs(after.diameter - before.diameter) <= SameTubeShare * Math.max(after.diameter, before.diameter);
}

const PositionFields = ['mmtAft', 'mmtAftUnit', 'mmtAftMKS', 'mmtOverhang', 'mmtOverhangUnit', 'mmtOverhangMKS'];

function clearPosition(mount) {
  let cleared = false;
  PositionFields.forEach(name => {
    if (mount[name] != null) {
      mount[name] = undefined;
      cleared = true;
    }
  });
  return cleared;
}

function keepPositions(rocket, before) {
  if (rocket == null || !hasStages(rocket))
    return false;
  let cleared = false;
  rocket.stages.forEach((stage, i) => {
    const tubes = stage != null && Array.isArray(stage.mmts) ? stage.mmts : [];
    tubes.forEach((mmt, j) => {
      if (mmt != null && (i > 0 || j > 0 || !sameTube(before, tubeOf(mmt))))
        cleared = clearPosition(mmt) || cleared;
    });
  });
  return cleared;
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

  // without stages the rocket's own fields are its mount (see launchMount), so
  // they move into the new tube; saving a rocket not yet migrated keeps them
  if (!Array.isArray(rocket.stages) || rocket.stages.length < 1) {
    const tube = mountFields(rocket);
    if (Array.isArray(rocket.adapters) && rocket.adapters.length > 0)
      tube.adapters = rocket.adapters.filter(adapter => adapter != null).map(adapterFields);
    rocket.stages = [{ mmts: [tube] }];
    return rocket.stages[0].mmts[0];
  }

  // a first stage without a tube makes the root fields a stale copy, so it starts empty
  if (rocket.stages[0] == null)
    rocket.stages.splice(0, 1, { mmts: [] });
  if (!Array.isArray(rocket.stages[0].mmts))
    rocket.stages[0].mmts = [];
  rocket.stages[0].mmts.push({});
  return rocket.stages[0].mmts[0];
}

function rocketTypes(rocket) {
  if (rocket == null)
    return [];
  const stages = hasStages(rocket) ? rocket.stages.filter(stage => stage != null) : [{ mmts: [rocket] }];
  const tubes = stages.map(stage => Array.isArray(stage.mmts) ? stage.mmts.filter(mmt => mmt != null) : []);
  const count = Math.max(1, ...tubes.flat().map(mmt => mmt.mmtCount > 0 ? mmt.mmtCount : 1));

  const types = [];
  if (stages.length > 1)
    types.push({ icon: 'two-stage', label: `${stages.length} stages` });
  if (tubes.some(mmts => mmts.length > 1))
    types.push({ icon: 'mixed-cluster', label: 'mixed cluster' });
  else if (count > 1)
    types.push({ icon: 'cluster', label: `cluster of ${count}` });
  return types;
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
   * A tube's diameter in meters and its count, to compare with sameTube().
   * @function
   * @param {object} mount
   * @return {object} { diameter, count }, or undefined without a mount
   */
  tubeOf,

  /**
   * Whether a tube is still the one it was (tubeOf() before and after): the
   * same count and a diameter within a tenth, as correcting it to a motor size
   * changes it. True when the diameter before is unknown.
   * @function
   * @param {object} before
   * @param {object} after
   * @return {boolean}
   */
  sameTube,

  /**
   * Keep where a motor mount ends (mmtAft, mmtOverhang) only on the launch
   * tube, the one the motor guide reads, and only while it is still the tube
   * that was measured: before is its tubeOf() then, or undefined when unknown.
   * Clears the rest. Saving a rocket does this.
   * @function
   * @param {object} rocket
   * @param {object} before
   * @return {boolean} whether anything was cleared
   */
  keepPositions,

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
   * The launch mount to change, created when the rocket has none. A rocket
   * without stages gets a first stage whose tube takes over its own mount
   * fields and adapters; a first stage without a tube gets an empty one.
   * @function
   * @param {object} rocket
   * @return {object} mount
   */
  ensureLaunchMount,

  /**
   * What sets a rocket apart by its stages and motors, each with the name of its icon and a label.
   * A rocket can be both staged and clustered. A cluster is a tube repeated for motors of the same size,
   * and a mixed cluster is a stage with more than one tube.
   * @function
   * @param {object} rocket
   * @return {object[]} { icon, label }, empty for one stage with one motor
   */
  rocketTypes,
};
