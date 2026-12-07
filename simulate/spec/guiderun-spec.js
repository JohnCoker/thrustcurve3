"use strict";

const guiderun = require('../guiderun');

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
