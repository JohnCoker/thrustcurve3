/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const errors = require('../../lib/errors'),
      units = require('../../lib/units'),
      analyze = require('../analyze');

// https://en.wikipedia.org/wiki/Standard_gravity
const GravityMSL = 9.80665;

// https://en.wikipedia.org/wiki/Density_of_air
const RhoMSL = 1.2041;

const DefaultConditions = {
  // ground temperature (°C)
  temp: 20,
  // launch altitude aboce MSL (m)
  baseAlt: 0,
  // stable guide velocity (m/s)
  stableVel: 15,
};
Object.freeze(DefaultConditions);

// Drag rises sharply from about this Mach number, which this simulation does not model.
const DragRiseMach = 0.8;

function simulateRocket(rocket, motor, data, conditions, error) {
  if (arguments.length == 4 && typeof conditions == 'function') {
    error = conditions;
    conditions = undefined;
  }

  const inputs = {
    rocketMass: units.convertUnitToMKS(rocket.weight, 'mass', rocket.weightUnit),
    bodyDiameter: units.convertUnitToMKS(rocket.bodyDiameter, 'length', rocket.bodyDiameterUnit),
    cd: rocket.cd,
    guideLength: units.convertUnitToMKS(rocket.guideLength, 'length', rocket.guideLengthUnit),
    motorInitialMass: motorInitialMass(motor),
    motorBurnoutMass: motorBurnoutMass(motor),
  };

  return simulate(inputs, data, conditions, error);
}

function simulate(inputs, data, conditions, error) {
  if (arguments.length == 3 && typeof conditions == 'function') {
    error = conditions;
    conditions = undefined;
  }
  if (conditions == null)
    conditions = DefaultConditions;
  if (error == null)
    error = function() {};

  // validate inputs
  if (typeof inputs.rocketMass != 'number' || isNaN(inputs.rocketMass) || inputs.rocketMass <= 0) {
    error(errors.BAD_ROCKET_INFO, 'missing dry weight for rocket');
    return;
  }
  if (typeof inputs.bodyDiameter != 'number' || isNaN(inputs.bodyDiameter) || inputs.bodyDiameter <= 0) {
    error(errors.BAD_ROCKET_INFO, 'missing body diameter for rocket');
    return;
  }
  if (typeof inputs.cd != 'number' || isNaN(inputs.cd) || inputs.cd <= 0) {
    error(errors.BAD_ROCKET_INFO, 'missing coefficient of drag for rocket');
    return;
  }
  if (typeof inputs.guideLength != 'number' || isNaN(inputs.guideLength) || inputs.guideLength <= 0) {
    error(errors.BAD_ROCKET_INFO, 'missing launch guide length');
    return;
  }
  if (typeof inputs.motorInitialMass != 'number' || isNaN(inputs.motorInitialMass) || inputs.motorInitialMass <= 0) {
    error(errors.BAD_MOTOR_INFO, 'missing motor initial weight');
    inputs.motorInitialMass = 0;
  }
  if (typeof inputs.motorBurnoutMass != 'number' || isNaN(inputs.motorBurnoutMass) || inputs.motorBurnoutMass <= 0) {
    error(errors.BAD_MOTOR_INFO, 'missing motor burnout weight');
    inputs.motorBurnoutMass = 0;
  }

  // get thrust curve function
  const stats = analyze.stats(data, error);
  const curve = analyze.fit(data, error);
  if (stats == null || curve == null) {
    error(errors.BAD_MOTOR_DATA, 'invalid thrust curve in simulator data file');
    return;
  }
  inputs.motorTotalImpulse = stats.totalImpulse;

  // sample at a higher frequency (at least 100Hz)
  const tBurnout = stats.maxTime;
  let dt = Math.min(0.01, tBurnout / 100.0);

  // start with the liftoff mass and delta
  let mass = inputs.rocketMass + inputs.motorInitialMass;
  let dm;
  if (inputs.motorBurnoutMass < inputs.motorInitialMass) {
    // mass delta (positive) is the mass lost in the burn over the number of steps
    dm = (inputs.motorInitialMass - inputs.motorBurnoutMass) / (tBurnout / dt);
  } else {
    // no mass delta
    dm = 0;
  }
  inputs.loadedInitialMass = mass;

  // calculate drag at launch; per step only the air changes (½·A·Cd is fixed)
  // bounded once, so a bad altitude means the default ground and not altitude 0 at every step
  const baseAlt = boundAltitude(conditions.baseAlt);
  let params = airParams(baseAlt, conditions.temp);
  const dragArea = standardDrag(inputs.bodyDiameter, inputs.cd, { rho: 1 });
  inputs.standardDrag = standardDrag(inputs.bodyDiameter, inputs.cd, params);

  // simulate through motor burn
  let acc;
  let vel = 0;
  let alt = 0;
  let liftoff = false;
  let accMax = 0;
  let velGuide = 0;
  let velMax = 0;
  let altMax = 0;
  let impulse = 0;

  // energy lost to drag, overall and above the drag-rise Mach number,
  // and the highest Mach number (against the speed of sound where the rocket is)
  let dragWork = 0, transonicWork = 0, machMax = 0;
  function addDragWork(f, v, step, a) {
    if (v > 0) {
      const w = f * v * step, mach = v / a;
      dragWork += w;
      if (mach >= DragRiseMach)
        transonicWork += w;
      if (mach > machMax)
        machMax = mach;
    }
  }
  let tLiftoff, tApogee, stableDist, t;
  for (t = dt; t <= tBurnout; t += dt) {
    // drag force is proportional to velocity squared and opposes motion
    // (the rocket can descend before burnout if a weak tail can't hold it up)
    if (alt > 0)
      params = airParams(baseAlt + alt, conditions.temp, baseAlt);
    const fDrag = (vel * Math.abs(vel)) * params.rho * dragArea;
    addDragWork(fDrag, vel, dt, params.a);

    // get instantaneous thrust
    const fThrust = curve(t);
    impulse += fThrust * dt;

    // calculate acceleration, velocity and altitude
    acc = ((fThrust - fDrag) / mass) - params.G;
    if (!liftoff) {
      // detect liftoff with first positive acceleration
      if (acc <= 0) {
        // acceleration can't be negative
        acc = 0;
      } else {
        // liftoff detected
        liftoff  = true;
        tLiftoff = t;
      }
    }
    vel += acc * dt;
    alt += vel * dt;

    // thrust below weight after liftoff can't push the rocket below the ground
    if (alt < 0) {
      alt = 0;
      vel = 0;
    }

    // track velocity at end of launch guide
    if (vel > 0) {
      if (alt >= inputs.guideLength && velGuide <= 0)
        velGuide = vel;
      if (stableDist == null && conditions.stableVel > 0 && vel >= conditions.stableVel)
        stableDist = alt;
    }

    // keep track of maximum values
    if (acc > accMax)
        accMax = acc;
    if (vel > velMax)
        velMax = vel;
    if (alt > altMax) {
        altMax = alt;
        tApogee = t;
    }

    // reduce mass by delta
    mass -= dm;
  }
  const altBurnout = alt;
  if (tApogee == null)
    tApogee = t;

  // continue until apogee (at 20Hz)
  dt = 0.05;
  while (vel > 0) {
    // continue with larger time delta
    t += dt;

    // drag force is proportional to velocity squared
    params = airParams(baseAlt + alt, conditions.temp, baseAlt);
    const fDrag = (vel * vel) * params.rho * dragArea;
    addDragWork(fDrag, vel, dt, params.a);

    // calculate acceleration, velocity and altitude
    acc = (-fDrag / mass) - params.G;
    vel += acc * dt;
    alt += vel * dt;

    // keep track of maximum altitude
    if (alt > altMax) {
      altMax = alt;
      tApogee = t;
    }
  }

  return {
    inputs: inputs,
    liftoffTime: tLiftoff,
    burnoutTime: tBurnout,
    burnEnd: stats.burnEnd,
    apogeeTime: tApogee,
    guideVelocity: velGuide,
    stableDist,
    maxAcceleration: accMax,
    maxVelocity: velMax,
    maxMach: machMax,
    transonicDrag: dragWork > 0 ? transonicWork / dragWork : 0,
    burnoutAltitude: altBurnout,
    maxAltitude: altMax,
    integratedImpulse: impulse,
  };
}

// A vertical coast through air of constant density has an exact solution, worked out from apogee in both
// directions. Within several seconds of apogee, using the air there is off by no more than a few percent.
function coastAt(simulation, conditions, time) {
  const { inputs, maxAltitude, maxVelocity } = simulation,
        baseAlt = boundAltitude(conditions?.baseAlt),
        params = airParams(baseAlt + maxAltitude, conditions?.temp, baseAlt),
        mass = inputs.rocketMass + Math.min(inputs.motorBurnoutMass, inputs.motorInitialMass),
        terminal = Math.sqrt(mass * params.G / standardDrag(inputs.bodyDiameter, inputs.cd, params)),
        turn = params.G * Math.abs(time - simulation.apogeeTime) / terminal;

  if (time > simulation.apogeeTime) {
    return {
      velocity: terminal * Math.tanh(turn),
      altitude: Math.max(0, maxAltitude - terminal * terminal / params.G * Math.log(Math.cosh(turn))),
    };
  }
  // no faster than the simulation got; the solution has no limit going back in time
  const velocity = turn < Math.PI / 2 ? Math.min(maxVelocity, terminal * Math.tan(turn)) : maxVelocity;
  return {
    velocity,
    altitude: Math.max(simulation.burnoutAltitude, maxAltitude - terminal * terminal / params.G * Math.log(Math.hypot(1, velocity / terminal))),
  };
}

// constrain to Troposphere
const EarthRadius = 6400000,
      MinAltitude = -60,
      MaxAltitude = 11000,
      MinTemperature = -50,
      MaxTemperature = 60;

function sqr(n) {
  return n * n;
}

// standard tropospheric lapse rate (℃ per meter of altitude)
// https://en.wikipedia.org/wiki/Lapse_rate#Environmental_lapse_rate
const LapseRate = 0.0065;

// coldest air we expect in the troposphere (the standard tropopause is -56.5℃)
const MinAirTemperature = -60;

// G, ρ and the speed of sound (a): called every simulation step.
// temperature is measured at groundAlt (default: altitude itself, so no lapse);
// air above the ground is colder by LapseRate.
function airParams(altitude, temperature, groundAlt) {
  altitude = boundAltitude(altitude);
  groundAlt = groundAlt == null ? altitude : boundAltitude(groundAlt);

  let T = boundTemperature(temperature) - LapseRate * (altitude - groundAlt);
  if (T < MinAirTemperature)
    T = MinAirTemperature;
  T += 273.15;

  // G is calculated from just altitude
  const G = GravityMSL * (sqr(EarthRadius) / sqr(EarthRadius + altitude));

  // https://en.wikipedia.org/wiki/Barometric_formula
  const Pd = 101325 * Math.pow(1 - 2.25577e-5 * altitude, 5.25588);
  const rho = (Pd * 0.0289644) / (8.31447 * T);

  // speed of sound in dry air
  // https://en.wikipedia.org/wiki/Speed_of_sound#Speed_of_sound_in_ideal_gases_and_air
  return { G: G, rho: rho, a: Math.sqrt(1.4 * 287.05 * T) };
}

function boundAltitude(altitude) {
  if (typeof altitude != 'number' || isNaN(altitude))
    return DefaultConditions.baseAlt;
  return Math.min(MaxAltitude, Math.max(MinAltitude, altitude));
}

function boundTemperature(temperature) {
  if (typeof temperature != 'number' || isNaN(temperature))
    return DefaultConditions.temp;
  return Math.min(MaxTemperature, Math.max(MinTemperature, temperature));
}

function calculateParams(altitude, temperature, groundAlt) {
  return airParams(altitude, temperature, groundAlt);
}

function motorInitialMass(motor) {
  if (motor.totalWeight > 0)
    return motor.totalWeight;
  if (motor.burnoutWeight > 0 && motor.propellantWeight > 0)
    return motor.burnoutWeight + motor.propellantWeight;
  if (motor.propellantWeight > 0)
    return 2 * motor.propellantWeight;
  return 0;
}

function motorBurnoutMass(motor) {
  if (motor.totalWeight > 0 && motor.propellantWeight > 0)
    return motor.totalWeight - motor.propellantWeight;
  if (motor.burnoutWeight > 0)
    return motor.burnoutWeight;
  if (motor.totalWeight > 0)
    return motor.totalWeight / 2;
  if (motor.propellantWeight > 0)
    return motor.propellantWeight;
  return 0;
}

function motorRecoveredMass(motor) {
  return motor.burnoutWeight > 0 ? motor.burnoutWeight : motorBurnoutMass(motor);
}

function standardDrag(diameter, cd, params) {
  // drag multiplier:
  // 1/2 * air-density * area (sq. m) * Cd
  const radius = diameter / 2.0;
  return (0.5 *
          params.rho *
          Math.PI * (radius * radius) *
          cd);
}

/**
 * <p>The <b>flightsim</b> module implements a quick-and-dirty rocket flight simulator based on
 * simple assumptions, notably sub-Mach flight in the troposphere (no transonic drag rise).
 * The intention is not to replace full flight simulation products, but to perform
 * quick simulations to ensure that a motor can safely be used in a rocket.</p>
 *
 * <p>The arguments to the <em>simulate</em> function are:</p>
 * <ul>
 * <li>key rocket measurements (loaded from <em>rockets</em>)</li>
 * <li>official motor information (loaded from <em>motors</em>)</li>
 * <li>parsed motor data (parsed from <em>simfiles</em>)</li>
 * <li>simulation parameters (optional)</li>
 * <li>error reporter (optional)</li>
 * </ul>
 *
 * <p>The simulation conditions reflect the launch site:<p>
 * <ul>
 * <li>temp: ground temperature (°C)</li>
 * <li>baseAlt: launch altitude above MSL (m)</li>
 * </ul>
 *
 * <p>All input and output measurements are in MKS units.</p>
 *
 * <p>The output from a simulation run is an object containing calculated input values and
 * statistics:</p>
 * <ul>
 * <li>inputs: calculated input values (see below)</li>
 * <li>liftoffTime: time to first movement</li>
 * <li>burnoutTime: time to complete motor burnout, at the end of the data</li>
 * <li>burnEnd: time the standard burn time ends, when thrust falls to 5% of its maximum;
 *     NFPA 1125 (7.8.4 in the 2007 edition) also measures delays from here</li>
 * <li>apogeeTime: time to apogee</li>
 * <li>guideVelocity: velocity at end of launch guide</li>
 * <li>maxAcceleration: maximum accleration</li>
 * <li>maxVelocity: maximum velocity</li>
 * <li>maxMach: maximum Mach number (against the speed of sound at the rocket's altitude)</li>
 * <li>transonicDrag: fraction of the energy lost to drag while above DragRiseMach,
 *     where the simulation underestimates drag</li>
 * <li>burnoutAltitude: altitude at burnout</li>
 * <li>maxAltitude: altitude of apogee</li>
 * <li>integratedImpulse: total impulse as seen by simulation</li>
 * </ul>
 *
 * <p>The <i>inputs</i> object contains values calculated for the simulation:</p>
 * <ul>
 * <li>rocketMass: total lift-off weight (rocket and motor)</li>
 * <li>bodyDiameter: nominal rocket body diameter</li>
 * <li>cd: declared rocket coefficient of drag</li>
 * <li>guideLength: length of launch guide</li>
 * <li>motorInitialMass: loaded weight of motor</li>
 * <li>motorBurnoutMass: weight of motor at burnout</li>
 * </ul>
 *
 * <p>Simulation of a 6" HPR rocket on an AeroTech M1939 might produce:</p>
 * <pre>
 * {
 *   inputs: {
 *     rocketMass: 12.246984,
 *     bodyDiameter: 0.15748,
 *     cd: 0.5,
 *     guideLength: 3.6576000000000004,
 *     motorInitialMass: 8.988,
 *     motorBurnoutMass: 3.2689999999999992,
 *     motorTotalImpulse: 10339.815,
 *     loadedInitialMass: 21.234983999999997,
 *     standardDrag: 0.005863236091312633
 *   },
 *   liftoffTime: 0.02,
 *   burnoutTime: 7,
 *   burnEnd: 6.527,
 *   apogeeTime: 26.760000000000158,
 *   guideVelocity: 23.722338709676258,
 *   stableDist: 1.6073079188812884,
 *   maxAcceleration: 88.17180520561018,
 *   maxVelocity: 365.3096427904222,
 *   maxMach: 1.0792409782236467,
 *   transonicDrag: 0.7295738868661212,
 *   burnoutAltitude: 1688.7713866792546,
 *   maxAltitude: 4085.347986013097,
 *   integratedImpulse: 10339.808350000132
 * }
 * </pre>
 *
 * @module flightsim
 */
module.exports = {
  /**
   * <p>The acceleration due to gravity (G) at sea level (~9.8m/s²).</p>
   * @member {number} GravityMSL
   */
  GravityMSL: GravityMSL,

  /**
   * <p>The basic atmospheric density (ρ) at sea level (~1.2kg/m³).</p>
   * @member {number} RhoMSL
   */
  RhoMSL: RhoMSL,

  /**
   * <p>The Mach number from which drag rises sharply (0.8); this simulation does not model it.</p>
   * @member {number} DragRiseMach
   */
  DragRiseMach: DragRiseMach,

  /**
   * <p>The default launch conditions (20℃ at sea level).</p>
   * @member {object} DefaultConditions
   */
  DefaultConditions: DefaultConditions,

  /**
   * <p>Calculate simulation parameters (G, ρ and the speed of sound a) from altitude
   * and temperature, using the barometric formula with the temperature falling
   * 6.5℃ per km above the ground.</p>
   * <p>If unspecified, altitude is taken as 0m (MSL), temperature as 20℃ and the
   * ground as the given altitude (no lapse). Individual values are bounded by conditions
   * found on Earth: altitude to the troposphere (-60m to 11km), ground temperature
   * to -50℃ to 60℃ and the air no colder than -60℃.</p>
   * @function
   * @param {number} altitude altitude above MSL in meters
   * @param {number} temperature ground temperature in ℃
   * @param {number} [groundAlt] altitude above MSL where temperature was measured
   * @return {object} simulation parameters
   */
  calculateParams: calculateParams,

  /**
   * Run a single flight simulation on a saved rocket and motor.
   * @function
   * @param {object} rocket entered rocket info with units
   * @param {object} motor information on the motor
   * @param {object} data parsed thrust curve
   * @param {object} [conditions] launch conditions
   * @param {function} [error] error reporter
   * @return {object} simulation results
   */
  simulateRocket: simulateRocket,

  /**
   * Run a single flight simulation with loaded info.
   * @function
   * @param {object} input rocket information in MKS
   * @param {number} input.rocketMass dry weight (Kg)
   * @param {number} input.bodyDiameter nominal body diameter (m)
   * @param {number} input.cd coefficient of drag
   * @param {number} input.guideLength launch guide length (m)
   * @param {number} input.motorInitialMass launch weight of motor (Kg)
   * @param {number} input.motorBurnoutMass post-burn weight of motor (Kg)
   * @param {object} data parsed thrust curve
   * @param {object} [conditions] launch conditions
   * @param {function} [error] error reporter
   * @return {object} simulation results
   */
  simulate: simulate,

  /**
   * The speed and height of a simulated rocket at a time while coasting, before or after apogee, falling nose
   * first with nothing deployed. Any thrust left in the tail of a data file is ignored. The flight is vertical, so
   * a rocket that turns into the wind is going faster.
   * @function
   * @param {object} simulation result of simulate
   * @param {object} [conditions] launch conditions it was run with
   * @param {number} time seconds since ignition
   * @return {object} velocity (m/s, never negative) and altitude (m above ground, 0 once it has landed)
   */
  coastAt: coastAt,

  /**
   * Calculate the motor's initial (lift-off) mass.
   * @function
   * @param {object} motor model
   * @return {number} mass (Kg)
   */
  motorInitialMass: motorInitialMass,

  /**
   * Calculate the motor's mass at burnout, as it coasts. The delay and ejection charge are still in it, so the
   * measured burnout weight, taken after they are gone, is used only if the total or propellant weight is missing.
   * @function
   * @param {object} motor model
   * @return {number} mass (Kg)
   */
  motorBurnoutMass: motorBurnoutMass,

  /**
   * Calculate the motor's mass when recovered, after the delay and ejection charge are gone: the measured burnout
   * weight, or the mass at burnout if it is unknown.
   * @function
   * @param {object} motor model
   * @return {number} mass (Kg)
   */
  motorRecoveredMass: motorRecoveredMass,
};
