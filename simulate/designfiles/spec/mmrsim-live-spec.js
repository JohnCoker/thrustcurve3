'use strict';

const fs = require('fs'),
      path = require('path'),
      errors = require('../../../lib/errors'),
      designfiles = require('../');

// Calls the real MMRocket Sim API, so it runs only when MMRSIM_API_KEY is set,
// and makes a single request to keep from spending API credits. mmrsim-mock-spec.js
// uses a stub fetch and checks the mapping in detail; this one
// checks the contract: the endpoint, the auth header, and that the response
// still has the shape and units (meters, kilograms) the mapping expects.
describe('designfiles MMRocket Sim live API', function() {
  const key = process.env.MMRSIM_API_KEY;
  const file = 'Simple.ork';
  const data = fs.readFileSync(path.join(__dirname, 'samples', file));
  let local, result;

  beforeAll(function() {
    if (typeof key !== 'string' || key.trim() === '')
      return;
    const error = errors.Collector();
    local = designfiles.parseOpenRocket(data, error);
    // the API suggests allowing two minutes, including time spent queued
    return designfiles.describe(data, file, { timeoutMs: 120000 }).then(r => {
      result = r;
    });
  }, 130000);

  beforeEach(function() {
    if (typeof key !== 'string' || key.trim() === '')
      pending('MMRSIM_API_KEY is not set');
  });

  it('describes a sample design in the local reader shape', function() {
    // null means the call failed; the logged status and API code say why
    expect(result).not.toBeNull();
    if (result == null)
      return;

    expect(result.format).toBe('OpenRocket');
    expect(result.mimeType).toBe('application/x-openrocket');
    expect(result.name).toBe(local.name);

    // same units as the local reader: a 56 mm body, not 5.6 or 56
    expect(result.bodyDiameter).toBeCloseTo(local.bodyDiameter, 3);
    expect(result.bodyLength).toBeGreaterThan(0.1);
    expect(result.bodyLength).toBeLessThan(5);

    // Simple.ork states no mass or Cd, so these come from MMRocket Sim
    expect(result.mass).toBeGreaterThan(0.005);
    expect(result.mass).toBeLessThan(5);
    expect(result.cd).toBeGreaterThan(0.1);
    expect(result.cd).toBeLessThan(2);
    expect(result.cdInferred).toBe(true);

    // positions are aft of the nose tip, within the body
    expect(result.cg).toBeGreaterThan(0);
    expect(result.cg).toBeLessThan(result.bodyLength);
    expect(result.cp).toBeGreaterThan(0);
    expect(result.cp).toBeLessThan(result.bodyLength);

    expect(result.mmrsimShareLink).toMatch(/^https:\/\/mmrsim\.mountainmanrockets\.com\/#d=1\./);

    expect(result.stages.length).toBe(1);
    const mmt = result.stages[0].mmts[0];
    expect(mmt.count).toBe(1);
    expect(mmt.diameter).toBeCloseTo(local.stages[0].mmts[0].diameter, 3);
  });
});
