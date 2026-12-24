/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const units = require('../lib/units'),
      errors = require('../lib/errors'),
      metadata = require('../lib/metadata'),
      mounts = require('../lib/mounts'),
      parsers = require('./parsers'),
      analyze = require('./analyze'),
      flightsim = require('./flightsim'),
      { isPlugged, flightDelays } = require('./delays');

const MinThrustWeight = 4.5;

// A motor that leaves the loaded rocket's CG too little forward of its CP fails
// as "unstable", without a simulation. Enough is one body diameter (caliber), or
// for a stubby rocket, where a caliber is a large share of its length, a tenth
// of its length; whichever is less. A rocket of unknown length needs a caliber.
const MinStabilityCalibers = 1;
const MinStabilityLength = 0.1;

// The margin in calibers a rocket needs, from its guide inputs.
function minStability(inputs) {
  if (inputs != null && inputs.length > 0 && inputs.bodyDiameter > 0)
    return Math.min(MinStabilityCalibers, MinStabilityLength * inputs.length / inputs.bodyDiameter);
  return MinStabilityCalibers;
}

// Sim-file query order wherever one file is picked for a motor: newest first,
// with _id breaking ties (bulk imports share an updatedAt), so every page and
// the API choose the same file.
const NewestFirst = Object.freeze({ updatedAt: -1, _id: -1 });

// Drag rises from about Mach 0.8 (flightsim.DragRiseMach) and steeply from about
// 0.95, which the flight sim does not model, so results that fast are optimistic.
// Flights peaking just above 0.8 lose little, so the flag starts at 0.9; the
// simulation's transonicDrag gives the share of drag affected. This only flags
// results; it is not a failure.
const TransonicMach = 0.9;

// Fastest a rocket should be going when the ejection charge deploys its recovery system (m/s), unless
// the launch conditions say otherwise. OpenRocket warns about single deployment above the same speed, which is
// reached about two seconds from apogee.
const MaxDeployVelocity = 20;

// Why a motor fails when the rocket depends on its ejection charge.
const DeployReasons = Object.freeze({
  plugged: 'no ejection charge',
  early: 'ejects too early',
  late: 'ejects too late',
});

/** The fastest deployment to allow a rocket by default (m/s); undefined, for no check, if electronics do it. */
function maxDeployVelocity(rocket) {
  return rocket?.electronicDeployment ? undefined : MaxDeployVelocity;
}

/*
 * How the motor's ejection charge deploys the recovery system, with the listed delay that does it slowest.
 * Delays count from simulation.burnEnd:
 *
 * {
 *   deployDelay, deployVelocity, deployPlugged, deployTiming, deployReason
 * }
 *
 * deployVelocity is missing when the rocket lands first, however short the delay.
 * deployPlugged is set when the motor is only sold plugged.
 * deployTiming is "early" or "late" (against apogee) when that is too fast, or too late to deploy at all.
 * deployReason is one of DeployReasons, if the motor fails.
 * Empty when conditions.maxDeployVel is not set, since then the motor does not have to deploy anything, and when
 * the motor's delays are not known or there is no simulation to try them in, which is not a failure.
 */
function judgeDeployment(simulation, motor, conditions) {
  if (!(conditions?.maxDeployVel > 0))
    return {};
  if (isPlugged(motor))
    return { deployPlugged: true, deployReason: DeployReasons.plugged };
  const delays = flightDelays(motor);
  if (delays.length < 1 || simulation == null)
    return {};

  const off = timing => ({ deployTiming: timing, deployReason: DeployReasons[timing] });
  const flown = delays.map(delay => ({ delay, ...flightsim.coastAt(simulation, conditions, simulation.burnEnd + delay) })),
        aloft = flown.filter(at => at.altitude > 0);
  if (aloft.length < 1)
    return { deployDelay: Math.min(...delays), ...off('late') };
  const best = aloft.reduce((a, b) => b.velocity < a.velocity ? b : a);
  return {
    deployDelay: best.delay,
    deployVelocity: best.velocity,
    ...(best.velocity > conditions.maxDeployVel &&
        off(simulation.burnEnd + best.delay < simulation.apogeeTime ? 'early' : 'late')),
  };
}

/** Whether judgeDeployment found how the motor would deploy: with a listed delay, or not at all if plugged. */
function hasDeployDelay(result) {
  return result.deployDelay != null || !!result.deployPlugged;
}

// Same floor the motor guide has long used: 10m times the impulse class (log2 of N·s).
function minAltitude(motor) {
  return 10.0 * (Math.log(motor.totalImpulse) / Math.log(2));
}

/*
 * Fill reason / pass / fail on a guide result that already has thrustWeight and
 * optionally simulation. conditions.stableVel defaults to the flight-sim default.
 * When requireSimulation is set, a motor with enough thrust but no usable curve
 * fails as "no simulation"; the full guide leaves those as a pass.
 * transonic is set when the simulation reached TransonicMach.
 * With conditions.maxDeployVel, the result also gets what judgeDeployment finds, except for an unstable
 * rocket; its reason is only the result's when nothing else is wrong.
 */
function judgeResult(result, motor, conditions, options) {
  conditions = conditions || flightsim.DefaultConditions;
  options = options || {};
  const minVel = conditions.stableVel > 0
    ? conditions.stableVel
    : flightsim.DefaultConditions.stableVel;

  delete result.reason;
  if (result.stability < (result.minStability > 0 ? result.minStability : MinStabilityCalibers)) {
    result.reason = 'unstable';
  } else if (result.simulation) {
    if (result.simulation.guideVelocity < minVel)
      result.reason = 'slow off guide';
    else if (!(result.simulation.maxAltitude > minAltitude(motor)))
      result.reason = 'apogee too low';
  } else if (!(result.thrustWeight >= MinThrustWeight)) {
    result.reason = 'thrust:weight';
  } else if (options.requireSimulation) {
    result.reason = 'no simulation';
  }

  if (result.reason !== 'unstable') {
    const { deployReason, ...deployment } = judgeDeployment(result.simulation, motor, conditions);
    Object.assign(result, deployment);
    result.reason ??= deployReason;
  }

  result.pass = result.reason == null;
  result.fail = !result.pass;
  result.transonic = result.simulation != null && result.simulation.maxMach >= TransonicMach;
  return result;
}

/*
 * The data file that stands for a motor wherever one is needed: the guide and
 * motor-page simulations, the motor's thrust-curve graph, and curve comparison
 * and merging. Today that is the first of the motor's files, in the order given
 * (query with NewestFirst), that parses into a thrust curve the simulator can
 * use. Change the rule here to change it everywhere. (The per-manufacturer
 * download skips this and takes the newest file of its format, unparsed.)
 *
 * simfiles may include other motors' files, which are skipped; _motor may be
 * an id or a populated doc. Files are parsed only until one is usable, since
 * parsing (RockSim XML especially) costs more than a simulation. When none is
 * usable and error (a Collector) is given, it gets the first file's errors.
 *
 * Returns { file, data } or undefined.
 */
function representativeDataFile(motor, simfiles, error) {
  let firstErrors;
  for (const file of simfilesFor(motor, simfiles)) {
    const e = new errors.Collector();
    const data = parsers.parseData(file.format, file.data, e);
    if (data != null && analyze.stats(data, e) != null)
      return { file, data };
    if (firstErrors == null)
      firstErrors = e.errors;
  }
  if (error != null && firstErrors != null)
    firstErrors.forEach(info => error.errors.push(info));
  return undefined;
}

/*
 * Simulate a motor's thrust curve. dataOrFiles is either the parsed curve
 * (representativeDataFile().data, when simulating one motor for many rockets)
 * or simfile docs to pick it from. Given files, the first one (in the order
 * given) that parses and simulates is used: the same file as
 * representativeDataFile, unless the simulator rejects that file's curve, in
 * which case the next file is tried. cluster > 1 scales a copy of the curve;
 * the masses on simInputs are left as the caller set them.
 * optimalDelay is the time from simulation.burnEnd to apogee.
 * Returns { simulation, optimalDelay } or {}.
 */
function simulateMotor(simInputs, motor, dataOrFiles, conditions, cluster) {
  conditions = conditions || flightsim.DefaultConditions;
  if (!(cluster > 1))
    cluster = 1;

  function run(data) {
    if (cluster > 1)
      data = analyze.scale(data, cluster);
    const e = new errors.Collector();
    return { simulation: flightsim.simulate(simInputs, data, conditions, e), e };
  }

  let simulation;
  if (Array.isArray(dataOrFiles)) {
    // parse lazily; the simulator checks the curve itself (no separate stats pass)
    for (const file of simfilesFor(motor, dataOrFiles)) {
      const data = parsers.parseData(file.format, file.data, new errors.Collector());
      if (data == null)
        continue;
      const tried = run(data);
      simulation = tried.simulation;
      // only a bad curve is worth trying the next file for; bad rocket info fails them all
      if (simulation != null || !tried.e.errors.some(info => info.code === errors.BAD_MOTOR_DATA))
        break;
    }
  } else if (dataOrFiles != null) {
    simulation = run(dataOrFiles).simulation;
  }
  if (simulation == null)
    return {};
  const out = { simulation };
  if (simulation.apogeeTime > simulation.burnEnd)
    out.optimalDelay = simulation.apogeeTime - simulation.burnEnd;
  return out;
}

/*
 * Run one motor in one mount: the shared core of the motor guide, the
 * single-motor run and the API guide. inputs are rocketInputs().inputs (MKS);
 * the mount's weight (an adapter's) is added once per cluster motor and the
 * motor's masses and thrust curve are scaled by cluster. options.requireSimulation
 * is passed to judgeResult. stability is the margin in calibers with the motor
 * loaded, when the rocket's CG and CP are known (loadedStability), and
 * minStability the margin it needs (minStability()); under that the motor
 * fails as "unstable" and is not simulated.
 *
 * {
 *   thrustWeight, recoveredMass, stability, minStability, simulation, optimalDelay,
 *   deployDelay, deployVelocity, deployPlugged, deployTiming, pass, fail, reason, transonic
 * }
 */
function runMotor(inputs, cluster, mmt, motor, dataOrFiles, conditions, options) {
  conditions = conditions || flightsim.DefaultConditions;
  if (!(cluster > 1))
    cluster = 1;

  const simInputs = Object.assign({}, inputs, {
    rocketMass: inputs.rocketMass + cluster * ((mmt && mmt.weight) || 0),
    motorInitialMass: cluster * flightsim.motorInitialMass(motor),
    motorBurnoutMass: cluster * flightsim.motorBurnoutMass(motor),
  });
  const result = {
    thrustWeight: (cluster * motor.avgThrust / flightsim.GravityMSL) /
                  (simInputs.rocketMass + simInputs.motorInitialMass),
    recoveredMass: simInputs.rocketMass + simInputs.motorBurnoutMass,
  };
  const stability = loadedStability(inputs, cluster, mmt, motor);
  if (stability != null) {
    result.stability = stability;
    result.minStability = minStability(inputs);
  }
  // an unstable rocket is not worth flying, so there is nothing to simulate
  if (!(stability < result.minStability))
    Object.assign(result, simulateMotor(simInputs, motor, dataOrFiles, conditions, cluster));
  return judgeResult(result, motor, conditions, options);
}

/*
 * The stability margin in calibers at liftoff with this motor (cluster copies)
 * loaded: CP less the loaded CG, over the body diameter. Burning propellant
 * moves the CG forward, so liftoff is the least stable moment.
 *
 * The motor's aft end is at inputs.motorAft and its own CG is taken to be at
 * the middle of its length. An adapter's weight goes at the middle of its
 * length, from the same aft end. Undefined unless the inputs have cg, cp and
 * motorAft (see rocketInputs) and the motor's weight is known.
 */
function loadedStability(inputs, cluster, mmt, motor) {
  if (inputs == null || motor == null)
    return;
  if (!(inputs.cg > 0) || !(inputs.cp > 0) || !(inputs.motorAft > 0) ||
      !(inputs.bodyDiameter > 0) || !(inputs.rocketMass > 0))
    return;
  const motorMass = (cluster > 1 ? cluster : 1) * flightsim.motorInitialMass(motor);
  if (!(motorMass > 0) || !(motor.length > 0))
    return;

  let mass = inputs.rocketMass + motorMass;
  let moment = inputs.rocketMass * inputs.cg + motorMass * (inputs.motorAft - motor.length / 2);
  const adapterMass = (cluster > 1 ? cluster : 1) * ((mmt && mmt.weight) || 0);
  if (adapterMass > 0) {
    mass += adapterMass;
    moment += adapterMass * (inputs.motorAft - ((mmt.length > 0 ? mmt.length : motor.length) / 2));
  }
  return (inputs.cp - moment / mass) / inputs.bodyDiameter;
}

// The rocket's dry CG and CP and where a motor in its launch mount ends, all aft
// from the nose tip in meters, when they are known, and its length when that is.
// The motor ends at the mount's aft end plus its overhang, or else flush with
// the rocket's aft end.
function stabilityInputs(rocket, mount) {
  const cg = lengthMKS(rocket, 'cg');
  const cp = lengthMKS(rocket, 'cp');
  if (cg == null || cp == null)
    return;

  const length = lengthMKS(rocket, 'bodyLength');
  let motorAft = length;
  const aft = lengthMKS(mount, 'mmtAft');
  if (aft != null) {
    const overhang = units.convertUnitToMKS(mount.mmtOverhang, 'length', mount.mmtOverhangUnit);
    motorAft = aft + (Number.isFinite(overhang) ? overhang : 0);
  }
  if (!(motorAft > 0))
    return;
  const inputs = { cg, cp, motorAft };
  if (length > 0)
    inputs.length = length;
  return inputs;
}

function lengthMKS(target, name) {
  if (target == null)
    return;
  const value = units.convertUnitToMKS(target[name], 'length', target[name + 'Unit']);
  return value > 0 ? value : undefined;
}

/*
 * The motor guide's single-motor run, for the mount stored on the rocket.
 * Stage tubes are not considered. The main mount is used when the motor fits
 * it; otherwise the first adapter that fits. Launch conditions are the guide
 * defaults (sea level, 20°C, 15m/s off the guide, and maxDeployVelocity for the rocket).
 *
 * dataOrFiles is a parsed curve (representativeDataFile().data, preferred when
 * simulating the same motor for many rockets) or raw simfile docs.
 *
 * {
 *   pass, fail, reason, transonic, mmt, thrustWeight, recoveredMass, stability,
 *   simulation, optimalDelay, deployDelay, deployVelocity, deployPlugged, deployTiming
 * }
 */
function guideOneMotor(rocket, motor, dataOrFiles) {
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

  return Object.assign(result, runMotor(built.inputs, built.cluster, mmt, motor, dataOrFiles,
                                        { ...flightsim.DefaultConditions, maxDeployVel: maxDeployVelocity(rocket) },
                                        { requireSimulation: true }));
}

/*
 * Collect a rocket's guide inputs in MKS from its stored or entered values.
 * A missing guide length falls back to the default, with a warning.
 * When the rocket's CG, CP and motor position are known, the inputs also have
 * cg, cp and motorAft, which runMotor uses to fail unstable motors.
 *
 * { inputs, cluster, errors, warnings }
 */
function rocketInputs(rocket) {
  const inputs = {};
  const problems = [];
  const warnings = [];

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
  if (!(inputs.guideLength > 0)) {
    const g = units.defaultGuideLength();
    inputs.guideLength = g.mks;
    warnings.push('No guide length specified; using ' + units.formatUnit(g.value, 'length', g.unit) + '.');
  }

  let cluster = 1;
  const mount = mounts.launchMount(rocket);
  if (mount.mmtCount > 1.5) {
    cluster = Math.round(mount.mmtCount);
    inputs.cluster = cluster;
  }

  // with these, motors that would make the rocket unstable fail before simulation
  Object.assign(inputs, stabilityInputs(rocket, mount));

  return { inputs, cluster, errors: problems, warnings };
}

function mountForMotor(rocket, motor) {
  if (rocket == null || motor == null)
    return;

  const mount = mounts.launchMount(rocket);
  const main = measureMount(mount.mmtDiameter, mount.mmtDiameterUnit,
                             mount.mmtLength, mount.mmtLengthUnit, 0);
  if (main != null && motorFits(motor, main)) {
    main.name = units.formatUnit(mount.mmtDiameter, 'length', mount.mmtDiameterUnit) + ' MMT';
    return main;
  }

  const adapters = Array.isArray(mount.adapters) ? mount.adapters : [];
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

/*
 * Index simfile docs by motor once, for loops over many motors. Returns a
 * function taking a motor and giving its files in their original order
 * (sort the query newest first so the guide simulates the newest curve).
 * Filtering the whole list per motor is O(motors × files) and dominated the
 * guide's run time.
 */
// a simfile's motor id as a string, whether _motor is an id or a populated doc
function fileMotorId(file) {
  if (file == null || file._motor == null)
    return undefined;
  return (file._motor._id != null ? file._motor._id : file._motor).toString();
}

function simfilesByMotor(simfiles) {
  const byMotor = new Map();
  if (Array.isArray(simfiles)) {
    simfiles.forEach(file => {
      const id = fileMotorId(file);
      if (id == null)
        return;
      let list = byMotor.get(id);
      if (list == null)
        byMotor.set(id, list = []);
      list.push(file);
    });
  }
  return motor => (motor == null || motor._id == null) ? [] : (byMotor.get(motor._id.toString()) || []);
}

function simfilesFor(motor, simfiles) {
  if (!Array.isArray(simfiles) || motor == null || motor._id == null)
    return Array.isArray(simfiles) ? simfiles : [];
  const id = motor._id.toString();
  return simfiles.filter(file => fileMotorId(file) === id);
}

module.exports = {
  MinThrustWeight,
  MinStabilityCalibers,
  MinStabilityLength,
  minStability,
  TransonicMach,
  MaxDeployVelocity,
  DeployReasons,
  maxDeployVelocity,
  judgeDeployment,
  hasDeployDelay,
  NewestFirst,
  minAltitude,
  judgeResult,
  representativeDataFile,
  simfilesByMotor,
  simulateMotor,
  rocketInputs,
  loadedStability,
  runMotor,
  guideOneMotor,
};
