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

  it('passes enough thrust without a simulation unless one is required', function() {
    const open = guiderun.judgeResult({ thrustWeight: 8 }, motor);
    expect(open.pass).toBe(true);
    const required = guiderun.judgeResult({ thrustWeight: 8 }, motor, null, { requireSimulation: true });
    expect(required.pass).toBe(false);
    expect(required.reason).toBe('no simulation');
  });
});

describe('prepareCurves', function() {
  it('parses usable simfiles once for reuse', function() {
    const curves = guiderun.prepareCurves(simfiles, motor);
    expect(curves.length).toBe(1);
    expect(curves[0].points.length).toBeGreaterThan(1);

    const first = guiderun.guideOneMotor(rocket(), motor, curves);
    const second = guiderun.guideOneMotor(rocket({ name: 'Beta', weight: 4 }), motor, curves);
    expect(first.pass).toBe(true);
    expect(second.pass).toBe(true);
    expect(second.simulation.maxAltitude).not.toBe(first.simulation.maxAltitude);
  });

  it('ignores files for other motors', function() {
    const curves = guiderun.prepareCurves([
      { _motor: 'other', format: 'RASP', data: curve },
      simfiles[0],
    ], motor);
    expect(curves.length).toBe(1);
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

  it('ignores a stage tube that is not the rocket mount', function() {
    const run = guiderun.guideOneMotor(rocket({
      mmtDiameter: 29,
      mmtLength: 200,
      stages: [{
        mmts: [{ mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 100, mmtLengthUnit: 'mm' }],
      }],
    }), motor, simfiles);
    expect(run.pass).toBe(false);
    expect(run.reason).toBe('motor does not fit');
    expect(run.simulation).toBeUndefined();
  });

  it('reports a rocket that cannot be simulated', function() {
    const run = guiderun.guideOneMotor(rocket({ weight: undefined }), motor, simfiles);
    expect(run.pass).toBe(false);
    expect(run.reason).toBe('No rocket dry weight specified.');
    expect(run.simulation).toBeUndefined();
  });

  it('reports a motor with no data file', function() {
    const run = guiderun.guideOneMotor(rocket(), motor, []);
    expect(run.pass).toBe(false);
    expect(run.reason).toBe('no simulation');
  });
});
