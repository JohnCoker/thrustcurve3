/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const units = require('../lib/units'),
      errors = require('../lib/errors'),
      metadata = require('../lib/metadata'),
      parsers = require('./parsers'),
      analyze = require('./analyze'),
      flightsim = require('./flightsim');

const MinThrustWeight = 4.5;

// Same floor the motor guide has long used: 10m times the impulse class (log2 of N·s).
function minAltitude(motor) {
  return 10.0 * (Math.log(motor.totalImpulse) / Math.log(2));
}

/*
 * Fill reason / pass / fail on a guide result that already has thrustWeight and
 * optionally simulation. conditions.stableVel defaults to the flight-sim default.
 * When requireSimulation is set, a motor with enough thrust but no usable curve
 * fails as "no simulation"; the full guide leaves those as a pass.
 */
function judgeResult(result, motor, conditions, options) {
  conditions = conditions || flightsim.DefaultConditions;
  options = options || {};
  const minVel = conditions.stableVel > 0
    ? conditions.stableVel
    : flightsim.DefaultConditions.stableVel;

  delete result.reason;
  if (result.simulation) {
    if (result.simulation.guideVelocity < minVel)
      result.reason = 'slow off guide';
    else if (!(result.simulation.maxAltitude > minAltitude(motor)))
      result.reason = 'apogee too low';
  } else if (!(result.thrustWeight >= MinThrustWeight)) {
    result.reason = 'thrust:weight';
  } else if (options.requireSimulation) {
    result.reason = 'no simulation';
  }

  result.pass = result.reason == null;
  result.fail = !result.pass;
  return result;
}

/*
 * Parse a motor's simfiles once for reuse across several rockets. Returns the
 * successfully parsed thrust curves in file order. Pass the result to
 * guideOneMotor / simulateMotor instead of the raw simfile docs.
 */
function prepareCurves(simfiles, motor) {
  const curves = [];
  simfilesFor(motor, simfiles).forEach(file => {
    const data = parsers.parseData(file.format, file.data, new errors.Collector());
    if (data != null)
      curves.push(data);
  });
  return curves;
}

function isPreparedCurves(list) {
  return Array.isArray(list) &&
         (list.length < 1 || (list[0] != null && Array.isArray(list[0].points)));
}

/*
 * Run the first usable curve for a motor. curvesOrFiles may be prepareCurves
 * output or raw simfile docs. cluster > 1 scales a copy of the curve; the
 * masses on simInputs are left as the caller set them.
 * Returns { simulation, optimalDelay } or {}.
 */
function simulateMotor(simInputs, motor, curvesOrFiles, conditions, cluster) {
  conditions = conditions || flightsim.DefaultConditions;
  if (!(cluster > 1))
    cluster = 1;

  const curves = isPreparedCurves(curvesOrFiles)
    ? curvesOrFiles
    : prepareCurves(curvesOrFiles, motor);

  for (let i = 0; i < curves.length; i++) {
    let data = curves[i];
    if (cluster > 1)
      data = analyze.scale(data, cluster);
    const simulation = flightsim.simulate(simInputs, data, conditions, new errors.Collector());
    if (simulation == null)
      continue;
    const out = { simulation };
    if (simulation.apogeeTime > simulation.burnoutTime)
      out.optimalDelay = simulation.apogeeTime - simulation.burnoutTime;
    return out;
  }
  return {};
}

/*
 * The motor guide's single-motor run, for the mount stored on the rocket.
 * Stage tubes are not considered. The main mount is used when the motor fits
 * it; otherwise the first adapter that fits. Launch conditions are the guide
 * defaults (sea level, 20°C, 15m/s off the guide).
 *
 * curvesOrFiles may be prepareCurves output (preferred when simulating the
 * same motor for many rockets) or raw simfile docs.
 *
 * {
 *   pass, fail, reason, mmt, thrustWeight,
 *   simulation, optimalDelay
 * }
 */
function guideOneMotor(rocket, motor, curvesOrFiles) {
  const built = rocketInputs(rocket);
  const mmt = mountForMotor(rocket, motor);
  const result = {
    mmt: mmt == null ? undefined : mmt.name,
    thrustWeight: undefined,
    simulation: undefined,
  };

  if (built.errors.length > 0 || mmt == null || motor == null) {
    result.reason = built.errors.length > 0 ? built.errors[0] : 'motor does not fit';
    result.pass = false;
    result.fail = true;
    return result;
  }

  const cluster = built.cluster;
  const rocketMass = built.inputs.rocketMass + cluster * (mmt.weight || 0);
  const motorInitialMass = cluster * flightsim.motorInitialMass(motor);
  const motorBurnoutMass = cluster * flightsim.motorBurnoutMass(motor);
  const simInputs = {
    rocketMass: rocketMass,
    bodyDiameter: built.inputs.bodyDiameter,
    cd: built.inputs.cd,
    guideLength: built.inputs.guideLength,
    motorInitialMass: motorInitialMass,
    motorBurnoutMass: motorBurnoutMass,
  };

  result.thrustWeight = (cluster * motor.avgThrust / flightsim.GravityMSL) /
                         (rocketMass + motorInitialMass);
  Object.assign(result, simulateMotor(simInputs, motor, curvesOrFiles,
                                      flightsim.DefaultConditions, cluster));
  return judgeResult(result, motor, flightsim.DefaultConditions, { requireSimulation: true });
}

function rocketInputs(rocket) {
  const inputs = {};
  const problems = [];

  inputs.rocketMass = units.convertUnitToMKS(rocket.weight, 'mass', rocket.weightUnit);
  if (!(inputs.rocketMass > 0))
    problems.push('No rocket dry weight specified.');

  inputs.bodyDiameter = units.convertUnitToMKS(rocket.bodyDiameter, 'length', rocket.bodyDiameterUnit);
  if (!(inputs.bodyDiameter > 0))
    problems.push('No rocket body diameter specified.');

  inputs.cd = rocket.cd;
  if (!(inputs.cd >= 0.1))
    problems.push('No rocket coefficient of drag specified.');

  inputs.guideLength = units.convertUnitToMKS(rocket.guideLength, 'length', rocket.guideLengthUnit);
  if (!(inputs.guideLength > 0))
    inputs.guideLength = units.defaultGuideLength().mks;

  let cluster = 1;
  if (rocket.mmtCount > 1.5) {
    cluster = Math.round(rocket.mmtCount);
    inputs.cluster = cluster;
  }

  return { inputs, cluster, errors: problems };
}

function mountForMotor(rocket, motor) {
  if (rocket == null || motor == null)
    return;

  const main = measureMount(rocket.mmtDiameter, rocket.mmtDiameterUnit,
                             rocket.mmtLength, rocket.mmtLengthUnit, 0);
  if (main != null && motorFits(motor, main)) {
    main.name = units.formatUnit(rocket.mmtDiameter, 'length', rocket.mmtDiameterUnit) + ' MMT';
    return main;
  }

  const adapters = Array.isArray(rocket.adapters) ? rocket.adapters : [];
  for (let i = 0; i < adapters.length; i++) {
    const adapter = adapters[i];
    if (adapter == null)
      continue;
    const weight = units.convertUnitToMKS(adapter.weight, 'mass', adapter.weightUnit);
    const mount = measureMount(adapter.mmtDiameter, adapter.mmtDiameterUnit,
                                adapter.mmtLength, adapter.mmtLengthUnit,
                                weight > 0 ? weight : 0);
    if (mount != null && motorFits(motor, mount)) {
      mount.name = units.formatUnit(adapter.mmtDiameter, 'length', adapter.mmtDiameterUnit) + ' adapter';
      return mount;
    }
  }
}

function measureMount(diameter, diameterUnit, length, lengthUnit, weight) {
  const d = units.convertUnitToMKS(diameter, 'length', diameterUnit);
  const l = units.convertUnitToMKS(length, 'length', lengthUnit);
  if (!(d > 0) || !(l > 0))
    return;
  return { diameter: d, length: l, weight: weight || 0 };
}

function motorFits(motor, mount) {
  const tol = metadata.MotorDiameterTolerance;
  return motor.diameter > mount.diameter - tol &&
         motor.diameter < mount.diameter + tol &&
         motor.length < mount.length + tol;
}

function simfilesFor(motor, simfiles) {
  if (!Array.isArray(simfiles) || motor == null || motor._id == null)
    return Array.isArray(simfiles) ? simfiles : [];
  const id = motor._id.toString();
  return simfiles.filter(file => file != null && file._motor != null && file._motor.toString() === id);
}

module.exports = {
  MinThrustWeight,
  minAltitude,
  judgeResult,
  prepareCurves,
  simulateMotor,
  guideOneMotor,
};
