'use strict';

const fs = require('fs'),
      path = require('path'),
      rocketdesign = require('..');

const samples = path.join(__dirname, '../../../simulate/designfiles/spec/samples');

const Estes = { name: 'Estes Industries', abbrev: 'Estes' };
const C6 = {
  designation: 'C6',
  commonName: 'C6',
  type: 'SU',
  diameter: 0.018,
  length: 0.07,
  delays: '3,5,7',
};

function rasp(name, maker) {
  return { format: 'RASP', data: ';\n' + name + ' 18 70 3-5-7 0.0108 0.0231 ' + maker + '\n0.1 10\n0.2 5\n0.3 0\n' };
}

function rocksimEngine(code, mfg) {
  return {
    format: 'RockSim',
    data: '<engine-database><engine-list><engine mfg="' + mfg + '" code="' + code + '" Type="reload" ' +
          'dia="98." len="732." initWt="5000." propWt="3000." delays="P">' +
          '<data><eng-data t="0." f="0." m="5000." cg="366."/><eng-data t="1." f="1600." m="4000." cg="366."/>' +
          '<eng-data t="5." f="0." m="2000." cg="366."/></data></engine></engine-list></engine-database>',
  };
}

function rocket(file, format, mimeType, name) {
  return {
    name: name ?? 'Alpha',
    designFile: { name: file, format, mimeType, content: fs.readFileSync(path.join(samples, file)) },
  };
}

describe('rocketdesign.motorDownload', function() {
  it('engineDataFormat for RASAero and RockSim', function() {
    expect(rocketdesign.engineDataFormat(rocket('Simple.ork', 'OpenRocket'))).toBeUndefined();
    expect(rocketdesign.engineDataFormat(rocket('IonDrive.CDX1', 'RASAero II'))).toBe('RASP');
    expect(rocketdesign.engineDataFormat(rocket('n1.rkt', 'RockSim'))).toBe('RockSim');
    expect(rocketdesign.engineDataFormat({})).toBeUndefined();
    expect(rocketdesign.engineDataFormat()).toBeUndefined();
  });

  it('OpenRocket keeps its extension and stored type', function() {
    const download = rocketdesign.motorDownload(rocket('Simple.ork', 'OpenRocket', 'application/x-openrocket'), Estes, C6, []);
    expect(download.status).toBeUndefined();
    expect(download.name).toBe('Alpha - C6.ork');
    expect(download.type).toBe('application/x-openrocket');
    expect(Buffer.isBuffer(download.content)).toBe(true);
  });

  it('falls back to the format extension and a generic type', function() {
    const r = rocket('Simple.ork', 'OpenRocket');
    r.designFile.name = 'no extension';
    const download = rocketdesign.motorDownload(r, Estes, C6, []);
    expect(download.name).toBe('Alpha - C6.ork');
    expect(download.type).toBe('application/octet-stream');
  });

  it('cleans the rocket name for the header', function() {
    const download = rocketdesign.motorDownload(rocket('Simple.ork', 'OpenRocket', undefined, 'a/b "Big"\r\nOne'), Estes, C6, []);
    expect(download.name).toBe('b BigOne - C6.ork');
  });

  it('RASAero names the motor as its RASP data does, preferring the designation', function() {
    const r = rocket('AeroPac104KStageOne&Two-2.CDX1', 'RASAero II');
    const download = rocketdesign.motorDownload(r, Estes, C6, [rasp('C6-0', 'Estes'), rasp('C6', 'Estes')]);
    expect(download.name).toBe('Alpha - C6.CDX1');
    expect(download.content.toString('utf8')).toContain('<Booster1Engine>C6  (Estes)</Booster1Engine>');
  });

  it('RASAero weighs the rocket with the motor loaded', function() {
    const r = Object.assign(rocket('IonDrive.CDX1', 'RASAero II'), { weight: 4, weightUnit: 'kg', weightMKS: 4 });
    const download = rocketdesign.motorDownload(r, Estes, Object.assign({}, C6, { totalWeight: 0.0245 }), []);
    // (4 + 0.0245) kg in pounds
    expect(download.content.toString('utf8')).toContain('<SustainerLaunchWt>8.87</SustainerLaunchWt>');
  });

  it('RASAero without RASP data uses the maker code', function() {
    const download = rocketdesign.motorDownload(rocket('AeroPac104KStageOne&Two-2.CDX1', 'RASAero II'), Estes, C6, []);
    expect(download.content.toString('utf8')).toContain('<Booster1Engine>C6  (ES)</Booster1Engine>');
  });

  it('RockSim names the engine as its RockSim data does', function() {
    const aerotech = { name: 'AeroTech', abbrev: 'AeroTech' };
    const m1419 = { designation: 'M1419W', commonName: 'M1419', type: 'reload', diameter: 0.098, length: 0.732, delays: 'P' };
    const download = rocketdesign.motorDownload(rocket('Arreaux.RKT', 'RockSim', 'application/xml'), aerotech, m1419,
                                                [rocksimEngine('M1419W-P', 'Aerotech')]);
    expect(download.name).toBe('Alpha - M1419.RKT');
    expect(download.type).toBe('application/xml');
    const text = download.content.toString('utf8');
    expect(text).toContain('<EngineCode>M1419W-P</EngineCode>');
    expect(text).toContain('<EngineMfg>Aerotech</EngineMfg>');
  });

  it('RockSim without RockSim data uses the designation and maker', function() {
    const aerotech = { name: 'AeroTech', abbrev: 'AeroTech' };
    const m1419 = { designation: 'M1419W', commonName: 'M1419', type: 'reload', diameter: 0.098, length: 0.732, delays: 'P' };
    const text = rocketdesign.motorDownload(rocket('Arreaux.RKT', 'RockSim'), aerotech, m1419, []).content.toString('utf8');
    expect(text).toContain('<EngineCode>M1419W</EngineCode>');
    expect(text).toContain('<EngineMfg>AeroTech</EngineMfg>');
  });

  it('a format that cannot take a motor is not found', function() {
    expect(rocketdesign.motorDownload({ name: 'Alpha' }, Estes, C6, [])).toEqual({ status: 404 });
  });

  it('a design that cannot take this motor is unprocessable', function() {
    const r = { name: 'Alpha', designFile: { name: 'x.ork', format: 'OpenRocket', content: Buffer.from('<rocket/>') } };
    const download = rocketdesign.motorDownload(r, Estes, C6, []);
    expect(download.status).toBe(422);
    expect(download.message).toMatch(/not an OpenRocket document/);
  });
});
