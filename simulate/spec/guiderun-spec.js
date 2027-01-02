"use strict";

const guiderun = require('../guiderun'),
      flightsim = require('../flightsim');

const curve =
  '; test\n' +
  'C6 18 70 0 0.010 0.020 Estes\n' +
  '0.02 40\n' +
  '0.15 40\n' +
  '0.4 15\n' +
  '0.6 0\n';

const motor = {
  _id: 'motor-1',
  diameter: 0.018,
  length: 0.07,
  avgThrust: 6,
  totalImpulse: 8,
  totalWeight: 0.02,
  propellantWeight: 0.01,
};

const simfiles = [{ _motor: 'motor-1', format: 'RASP', data: curve }];

function rocket(extra) {
  return Object.assign({
    name: 'Alpha',
    bodyDiameter: 1,
    bodyDiameterUnit: 'in',
    weight: 3,
    weightUnit: 'oz',
    cd: 0.6,
    guideLength: 3,
    guideLengthUnit: 'ft',
    mmtDiameter: 18,
    mmtDiameterUnit: 'mm',
    mmtLength: 100,
    mmtLengthUnit: 'mm',
    mmtCount: 1,
  }, extra);
}

describe('judgeResult', function() {
  it('passes a strong simulation', function() {
    const result = guiderun.judgeResult({
      thrustWeight: 8,
      simulation: { guideVelocity: 20, maxAltitude: 100 },
    }, motor);
    expect(result.pass).toBe(true);
    expect(result.reason).toBeUndefined();
  });

  it('fails a slow guide departure', function() {
    const result = guiderun.judgeResult({
      thrustWeight: 8,
      simulation: { guideVelocity: 5, maxAltitude: 100 },
    }, motor);
    expect(result.pass).toBe(false);
    expect(result.reason).toBe('slow off guide');
  });

  it('fails a low apogee using simulation.maxAltitude', function() {
    const result = guiderun.judgeResult({
      thrustWeight: 8,
      simulation: { guideVelocity: 20, maxAltitude: 1 },
    }, motor);
    expect(result.pass).toBe(false);
    expect(result.reason).toBe('apogee too low');
  });

  it('fails low thrust-to-weight without a simulation', function() {
    const result = guiderun.judgeResult({ thrustWeight: 2 }, motor);
    expect(result.pass).toBe(false);
    expect(result.reason).toBe('thrust:weight');
  });

  it('flags a transonic simulation without failing it', function() {
    const fast = guiderun.judgeResult({
      thrustWeight: 8,
      simulation: { guideVelocity: 20, maxAltitude: 1000, maxMach: guiderun.TransonicMach },
    }, motor);
    expect(fast.pass).toBe(true);
    expect(fast.transonic).toBe(true);

    const slow = guiderun.judgeResult({
      thrustWeight: 8,
      simulation: { guideVelocity: 20, maxAltitude: 1000, maxMach: 0.5 },
    }, motor);
    expect(slow.transonic).toBe(false);
    expect(guiderun.judgeResult({ thrustWeight: 8 }, motor).transonic).toBe(false);
  });

  it('passes enough thrust without a simulation unless one is required', function() {
    const open = guiderun.judgeResult({ thrustWeight: 8 }, motor);
    expect(open.pass).toBe(true);
    const required = guiderun.judgeResult({ thrustWeight: 8 }, motor, null, { requireSimulation: true });
    expect(required.pass).toBe(false);
    expect(required.reason).toBe('no simulation');
  });
});

describe('representativeDataFile', function() {
  const newer = { _motor: 'motor-1', format: 'RASP', data: curve.replace('0.15 40', '0.15 60') };
  const junk = { _motor: 'motor-1', format: 'RASP', data: 'junk' };
  const other = { _motor: 'other', format: 'RASP', data: curve };

  it('picks the first usable file for the motor, in the order given', function() {
    const chosen = guiderun.representativeDataFile(motor, [other, junk, newer, simfiles[0]]);
    expect(chosen.file).toBe(newer);
    expect(chosen.data.points.length).toBeGreaterThan(1);
  });

  it('accepts a populated _motor', function() {
    const populated = Object.assign({}, newer, { _motor: { _id: 'motor-1', designation: 'C6' } });
    expect(guiderun.representativeDataFile(motor, [populated]).file).toBe(populated);
  });

  it('stops parsing at the first usable file', function() {
    const parsers = require('../parsers');
    spyOn(parsers, 'parseData').and.callThrough();
    guiderun.representativeDataFile(motor, [junk, newer, simfiles[0]]);
    expect(parsers.parseData).toHaveBeenCalledTimes(2);
  });

  it('reports the first file\'s errors when none is usable', function() {
    const errors = require('../../lib/errors');
    const e = new errors.Collector();
    expect(guiderun.representativeDataFile(motor, [junk, other], e)).toBeUndefined();
    expect(e.hasErrors()).toBe(true);
    expect(guiderun.representativeDataFile(motor, [])).toBeUndefined();
  });

  it('gives a curve to simulate for many rockets', function() {
    const data = guiderun.representativeDataFile(motor, simfiles).data;
    const first = guiderun.guideOneMotor(rocket(), motor, data);
    const second = guiderun.guideOneMotor(rocket({ name: 'Beta', weight: 4 }), motor, data);
    expect(first.pass).toBe(true);
    expect(second.pass).toBe(true);
    expect(second.simulation.maxAltitude).not.toBe(first.simulation.maxAltitude);
    expect(first.simulation.maxAltitude).toBe(guiderun.guideOneMotor(rocket(), motor, simfiles).simulation.maxAltitude);
  });
});

describe('simfilesByMotor', function() {
  const newer = { _motor: 'motor-1', format: 'RASP', data: curve.replace('0.15 40', '0.15 60') };
  const other = { _motor: 'other', format: 'RASP', data: curve };

  it('groups files by motor in their original order', function() {
    const filesFor = guiderun.simfilesByMotor([newer, other, null, simfiles[0]]);
    expect(filesFor(motor)).toEqual([newer, simfiles[0]]);
    expect(filesFor({ _id: 'other' })).toEqual([other]);
    expect(filesFor({ _id: 'none' })).toEqual([]);
    expect(filesFor(null)).toEqual([]);
  });

  it('simulates only the first (newest) usable file', function() {
    const filesFor = guiderun.simfilesByMotor([{ _motor: 'motor-1', format: 'RASP', data: 'junk' }, newer, simfiles[0]]);
    const inputs = { rocketMass: 0.085, bodyDiameter: 0.0254, cd: 0.6, guideLength: 0.9,
                     motorInitialMass: 0.02, motorBurnoutMass: 0.01 };
    const run = guiderun.simulateMotor(inputs, motor, filesFor(motor));
    const expected = guiderun.simulateMotor(inputs, motor, [newer]);
    const older = guiderun.simulateMotor(inputs, motor, [simfiles[0]]);
    expect(run.simulation.maxAltitude).toBe(expected.simulation.maxAltitude);
    expect(run.simulation.maxAltitude).not.toBe(older.simulation.maxAltitude);
  });

  it('falls back to the next file when the simulator rejects a curve', function() {
    const parsers = require('../parsers');
    // parses, but has no thrust to simulate
    const flat = { _motor: 'motor-1', format: 'RASP', data: 'C6 18 70 0 0.010 0.020 Estes\n0.02 0\n0.15 0\n' };
    const inputs = { rocketMass: 0.085, bodyDiameter: 0.0254, cd: 0.6, guideLength: 0.9,
                     motorInitialMass: 0.02, motorBurnoutMass: 0.01 };
    const run = guiderun.simulateMotor(inputs, motor, [flat, simfiles[0]]);
    expect(run.simulation.maxAltitude)
      .toBe(guiderun.simulateMotor(inputs, motor, [simfiles[0]]).simulation.maxAltitude);

    // bad rocket info fails every file, so only the first is tried
    spyOn(parsers, 'parseData').and.callThrough();
    expect(guiderun.simulateMotor(Object.assign({}, inputs, { rocketMass: 0 }), motor,
                                  [newer, simfiles[0]])).toEqual({});
    expect(parsers.parseData).toHaveBeenCalledTimes(1);
  });
});

describe('guideOneMotor', function() {
  it('simulates a motor that fits the rocket mount', function() {
    const run = guiderun.guideOneMotor(rocket(), motor, simfiles);
    expect(run.pass).toBe(true);
    expect(run.fail).toBe(false);
    expect(run.reason).toBeUndefined();
    expect(run.mmt).toBe('18\u00A0mm MMT');
    expect(run.simulation.maxAltitude).toBeGreaterThan(0);
    expect(run.simulation.maxVelocity).toBeGreaterThan(0);
    expect(run.thrustWeight).toBeGreaterThan(guiderun.MinThrustWeight);
    expect(run.simulation.maxMach).toBeCloseTo(run.simulation.maxVelocity / 343.2, 2);
    expect(run.transonic).toBe(false);
  });

  it('uses an adapter when the motor does not fit the mount', function() {
    const run = guiderun.guideOneMotor(rocket({
      mmtDiameter: 29,
      mmtLength: 200,
      adapters: [{
        mmtDiameter: 18,
        mmtDiameterUnit: 'mm',
        mmtLength: 3,
        mmtLengthUnit: 'in',
        weight: 0.2,
        weightUnit: 'oz',
      }],
    }), motor, simfiles);
    expect(run.pass).toBe(true);
    expect(run.mmt).toBe('18\u00A0mm adapter');
    expect(run.simulation.maxAltitude).toBeGreaterThan(0);
  });

  it('ignores a stage tube that is not the launch mount', function() {
    const run = guiderun.guideOneMotor(rocket({
      stages: [{
        mmts: [
          { mmtDiameter: 29, mmtDiameterUnit: 'mm', mmtLength: 200, mmtLengthUnit: 'mm' },
          { mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 100, mmtLengthUnit: 'mm' },
        ],
      }],
    }), motor, simfiles);
    expect(run.pass).toBe(false);
    expect(run.reason).toBe('motor does not fit');
    expect(run.simulation).toBeUndefined();
  });

  it('uses the launch mount over the root mount fields', function() {
    const run = guiderun.guideOneMotor(rocket({
      mmtDiameter: 29,
      mmtLength: 200,
      stages: [{
        mmts: [{ mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 100, mmtLengthUnit: 'mm' }],
      }],
    }), motor, simfiles);
    expect(run.pass).toBe(true);
    expect(run.mmt).toBe('18\u00A0mm MMT');
  });

  it('reports a rocket that cannot be simulated', function() {
    const run = guiderun.guideOneMotor(rocket({ weight: undefined }), motor, simfiles);
    expect(run.pass).toBe(false);
    expect(run.reason).toBe('No rocket dry weight specified.');
    expect(run.simulation).toBeUndefined();
  });

  it('scales thrust and motor mass for a cluster', function() {
    const single = guiderun.guideOneMotor(rocket(), motor, simfiles);
    const pair = guiderun.guideOneMotor(rocket({ mmtCount: 2 }), motor, simfiles);
    const dry = single.simulation.inputs.rocketMass;

    expect(pair.simulation.inputs.rocketMass).toBeCloseTo(dry, 9);
    expect(pair.simulation.inputs.motorInitialMass).toBeCloseTo(2 * 0.02, 9);
    expect(pair.simulation.inputs.motorBurnoutMass).toBeCloseTo(2 * 0.01, 9);
    expect(pair.thrustWeight).toBeCloseTo((2 * motor.avgThrust / 9.80665) / (dry + 2 * 0.02), 9);
    expect(pair.thrustWeight).toBeGreaterThan(single.thrustWeight);
    expect(pair.simulation.integratedImpulse).toBeCloseTo(2 * single.simulation.integratedImpulse, 6);
    expect(pair.simulation.maxAltitude).toBeGreaterThan(single.simulation.maxAltitude);
  });

  it('recovers a cluster with the measured burnout weight of each motor', function() {
    const measured = guiderun.guideOneMotor(rocket({ mmtCount: 2 }), { ...motor, burnoutWeight: 0.008 }, simfiles);
    const { rocketMass, motorBurnoutMass } = measured.simulation.inputs;
    expect(motorBurnoutMass).toBeCloseTo(2 * 0.01, 9);
    expect(measured.recoveredMass).toBeCloseTo(rocketMass + 2 * 0.008, 9);
  });

  it('counts an adapter once per cluster motor', function() {
    const adapter = { mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 3, mmtLengthUnit: 'in',
                      weight: 10, weightUnit: 'g' };
    const run = guiderun.guideOneMotor(rocket({ mmtDiameter: 29, mmtLength: 200, mmtCount: 3,
                                                adapters: [adapter] }), motor, simfiles);
    const dry = guiderun.guideOneMotor(rocket(), motor, simfiles).simulation.inputs.rocketMass;
    expect(run.mmt).toBe('18 mm adapter');
    expect(run.simulation.inputs.rocketMass).toBeCloseTo(dry + 3 * 0.010, 9);
    expect(run.simulation.inputs.motorInitialMass).toBeCloseTo(3 * 0.02, 9);
  });

  it('reports a motor with no data file', function() {
    const run = guiderun.guideOneMotor(rocket(), motor, []);
    expect(run.pass).toBe(false);
    expect(run.reason).toBe('no simulation');
  });
});

describe('stability', function() {
  const inch = 0.0254;
  const dryMass = 3 * 0.028349523125;

  // the loaded CG with the motor's CG at the middle of its length
  function margin(cg, cp, motorAft, extraMass, extraCg) {
    let mass = dryMass + 0.02, moment = dryMass * cg + 0.02 * (motorAft - 0.035);
    if (extraMass) {
      mass += extraMass;
      moment += extraMass * extraCg;
    }
    return (cp - moment / mass) / inch;
  }

  it('has no stability inputs without both CG and CP', function() {
    const inputs = guiderun.rocketInputs(rocket({ cg: 10, cgUnit: 'in', bodyLength: 15, bodyLengthUnit: 'in' })).inputs;
    expect(inputs.cg).toBeUndefined();
    expect(inputs.motorAft).toBeUndefined();
    const run = guiderun.guideOneMotor(rocket({ cg: 10, cgUnit: 'in', bodyLength: 15, bodyLengthUnit: 'in' }), motor, simfiles);
    expect(run.stability).toBeUndefined();
    expect(run.pass).toBe(true);
  });

  it('has no stability inputs without a motor position', function() {
    const inputs = guiderun.rocketInputs(rocket({ cg: 10, cgUnit: 'in', cp: 13, cpUnit: 'in' })).inputs;
    expect(inputs.cg).toBeUndefined();
    expect(inputs.cp).toBeUndefined();
  });

  it('puts the motor flush with the aft end of the rocket', function() {
    const inputs = guiderun.rocketInputs(rocket({
      cg: 10, cgUnit: 'in', cp: 13, cpUnit: 'in', bodyLength: 15, bodyLengthUnit: 'in',
    })).inputs;
    expect(inputs.cg).toBeCloseTo(10 * inch, 9);
    expect(inputs.cp).toBeCloseTo(13 * inch, 9);
    expect(inputs.motorAft).toBeCloseTo(15 * inch, 9);
  });

  it('puts the motor at the launch mount aft end plus its overhang', function() {
    const inputs = guiderun.rocketInputs(rocket({
      cg: 10, cgUnit: 'in', cp: 13, cpUnit: 'in', bodyLength: 15, bodyLengthUnit: 'in',
      stages: [{
        mmts: [{
          mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 100, mmtLengthUnit: 'mm',
          mmtAft: 14, mmtAftUnit: 'in', mmtOverhang: -5, mmtOverhangUnit: 'mm',
        }],
      }],
    })).inputs;
    expect(inputs.motorAft).toBeCloseTo(14 * inch - 0.005, 9);
  });

  it('passes a motor that leaves the rocket stable and simulates it', function() {
    const run = guiderun.guideOneMotor(rocket({
      cg: 10, cgUnit: 'in', cp: 13, cpUnit: 'in', bodyLength: 15, bodyLengthUnit: 'in',
    }), motor, simfiles);
    expect(run.stability).toBeCloseTo(margin(10 * inch, 13 * inch, 15 * inch), 6);
    expect(run.stability).toBeGreaterThan(guiderun.MinStabilityCalibers);
    expect(run.pass).toBe(true);
    expect(run.simulation).toBeDefined();
  });

  it('fails a motor that moves the CG within a caliber of the CP, without simulating', function() {
    const run = guiderun.guideOneMotor(rocket({
      cg: 10, cgUnit: 'in', cp: 11, cpUnit: 'in', bodyLength: 15, bodyLengthUnit: 'in',
    }), motor, simfiles);
    expect(run.stability).toBeCloseTo(margin(10 * inch, 11 * inch, 15 * inch), 6);
    expect(run.stability).toBeGreaterThan(0);
    expect(run.stability).toBeLessThan(guiderun.MinStabilityCalibers);
    expect(run.pass).toBe(false);
    expect(run.reason).toBe('unstable');
    expect(run.simulation).toBeUndefined();
    expect(run.thrustWeight).toBeGreaterThan(0);
  });

  it('counts every motor of a cluster and the adapters', function() {
    const inputs = { rocketMass: dryMass, bodyDiameter: inch, cg: 10 * inch, cp: 13 * inch, motorAft: 15 * inch };
    const mmt = { diameter: 0.018, length: 0.08, weight: 0.01 };
    const pair = guiderun.loadedStability(inputs, 2, mmt, motor);
    const mass = dryMass + 2 * 0.02 + 2 * 0.01;
    const moment = dryMass * 10 * inch + 2 * 0.02 * (15 * inch - 0.035) + 2 * 0.01 * (15 * inch - 0.04);
    expect(pair).toBeCloseTo((13 * inch - moment / mass) / inch, 9);
    expect(pair).toBeLessThan(guiderun.loadedStability(inputs, 1, mmt, motor));
  });

  it('needs a caliber, or a tenth of the length when that is less', function() {
    expect(guiderun.minStability({ bodyDiameter: 0.05, length: 1.0 })).toBe(1);
    expect(guiderun.minStability({ bodyDiameter: 0.05, length: 0.25 })).toBeCloseTo(0.5, 9);
    expect(guiderun.minStability({ bodyDiameter: 0.05 })).toBe(1);
  });

  it('passes a stubby rocket with less than a caliber when it has a tenth of its length', function() {
    // 5 in long on a 1 in body needs half a caliber
    const stubby = rocket({ cg: 2, cgUnit: 'in', cp: 3, cpUnit: 'in', bodyLength: 5, bodyLengthUnit: 'in' });
    const run = guiderun.guideOneMotor(stubby, motor, simfiles);
    expect(run.minStability).toBeCloseTo(0.5, 9);
    expect(run.stability).toBeLessThan(1);
    expect(run.stability).toBeGreaterThan(0.5);
    expect(run.reason).not.toBe('unstable');
    expect(run.simulation).toBeDefined();
  });

  it('needs a caliber when the length is unknown', function() {
    const run = guiderun.guideOneMotor(rocket({
      cg: 2, cgUnit: 'in', cp: 3, cpUnit: 'in',
      stages: [{
        mmts: [{ mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 100, mmtLengthUnit: 'mm',
                 mmtAft: 5, mmtAftUnit: 'in' }],
      }],
    }), motor, simfiles);
    expect(run.minStability).toBe(1);
    expect(run.stability).toBeGreaterThan(0.5);
    expect(run.reason).toBe('unstable');
  });

  it('skips the check when the motor weight is unknown', function() {
    const inputs = { rocketMass: dryMass, bodyDiameter: inch, cg: 10 * inch, cp: 11 * inch, motorAft: 15 * inch };
    expect(guiderun.loadedStability(inputs, 1, null, { length: 0.07 })).toBeUndefined();
  });
});

describe('deployment', function() {
  const plugged = { ...motor, delays: 'P' };

  /** The plugged motor, flown under these launch conditions whether or not the rocket relies on its ejection charge. */
  function flyPlugged(conditions) {
    return guiderun.runMotor(guiderun.rocketInputs(rocket()).inputs, 1, null, plugged, simfiles, conditions);
  }

  /** The motor with these delays, flown in a rocket that relies on its ejection charge. */
  function fly(delays, extra) {
    return guiderun.guideOneMotor(rocket(extra), { ...motor, delays }, simfiles);
  }

  it('uses the listed delay that deploys slowest', function() {
    const { optimalDelay } = fly('P');
    const near = Math.round(optimalDelay);
    const run = fly(`${near + 4},0,${near},${near + 2}`);
    expect(run.pass).toBe(true);
    expect(run.deployDelay).toBe(near);
    expect(run.deployVelocity).toBeLessThan(10);
    expect(run.deployTiming).toBeUndefined();
  });

  it('uses a zero delay when the rocket hardly coasts, and ignores plugged in a list', function() {
    const { simulation } = fly('P');
    const heavy = { ...simulation, burnEnd: simulation.apogeeTime - 0.5 };
    const conditions = { maxDeployVel: guiderun.MaxDeployVelocity };
    const deployment = guiderun.judgeDeployment(heavy, { delays: '0,3,P' }, conditions);
    expect(deployment.deployDelay).toBe(0);
    expect(deployment.deployVelocity).toBeLessThan(6);
    expect(deployment.deployReason).toBeUndefined();
    // with a normal coast, the zero is far too early
    expect(guiderun.judgeDeployment(simulation, { delays: '0,3,P' }, conditions).deployDelay).toBe(3);
  });

  it('counts delays from the end of the standard burn time, not of a long tail', function() {
    const tail = [{ ...simfiles[0], data: curve.replace('0.6 0\n', '0.6 1\n2.6 0\n') }];
    const run = guiderun.guideOneMotor(rocket(), { ...motor, delays: '4' }, tail);
    expect(run.simulation.burnoutTime).toBe(2.6);
    expect(run.simulation.burnEnd).toBeLessThan(0.7);
    expect(run.optimalDelay).toBeCloseTo(run.simulation.apogeeTime - run.simulation.burnEnd, 6);
    const { velocity } = flightsim.coastAt(run.simulation, undefined, run.simulation.burnEnd + 4);
    expect(run.deployVelocity).toBeCloseTo(velocity, 6);
  });

  it('fails a motor whose best delay is still too fast', function() {
    const run = fly('0');
    expect(run.reason).toBe('ejects too early');
    expect(run.deployTiming).toBe('early');
    expect(run.deployDelay).toBe(0);
    expect(guiderun.hasDeployDelay(run)).toBe(true);
    expect(run.deployVelocity).toBeGreaterThan(guiderun.MaxDeployVelocity);
  });

  it('fails a motor that ejects after landing', function() {
    const run = fly('60,90');
    expect(run.reason).toBe('ejects too late');
    expect(run.deployTiming).toBe('late');
    expect(run.deployDelay).toBe(60);
    expect(run.deployVelocity).toBeUndefined();
  });

  it('fails a delay long after apogee as late even when the rocket is still up', function() {
    const { optimalDelay } = fly('P');
    const run = fly(String(Math.round(optimalDelay) + 3));
    expect(run.reason).toBe('ejects too late');
    expect(run.deployVelocity).toBeGreaterThan(guiderun.MaxDeployVelocity);
  });

  it('fails a plugged motor, with or without a simulation', function() {
    const run = fly('P');
    expect(run.reason).toBe('no ejection charge');
    expect(run.deployPlugged).toBe(true);
    expect(guiderun.hasDeployDelay(run)).toBe(true);
    const conditions = { stableVel: 15, maxDeployVel: 20 };
    expect(guiderun.judgeResult({ thrustWeight: 8 }, plugged, conditions).reason).toBe('no ejection charge');
  });

  it('passes motors whose delays are not known', function() {
    for (const delays of ['S,M,L', 'S,M,L,P', '0-14', undefined]) {
      const run = fly(delays);
      expect([delays, run.pass, run.deployDelay, run.deployPlugged]).toEqual([delays, true, undefined, undefined]);
      expect(guiderun.hasDeployDelay(run)).toBe(false);
      expect(run.optimalDelay).toBeGreaterThan(0);
    }
  });

  it('ignores delays with electronic deployment or without a maximum velocity', function() {
    const electronic = fly('P', { electronicDeployment: true });
    expect(electronic.pass).toBe(true);
    expect(electronic.deployDelay).toBeUndefined();
    expect(flyPlugged().pass).toBe(true);
  });

  it('keeps an earlier reason to fail', function() {
    expect(flyPlugged({ stableVel: 1000, maxDeployVel: 20 }).reason).toBe('slow off guide');
  });
});
