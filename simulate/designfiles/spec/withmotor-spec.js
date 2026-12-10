'use strict';

const fs = require('fs'),
      path = require('path'),
      zlib = require('zlib'),
      errors = require('../../../lib/errors'),
      designfiles = require('../');

const samples = path.join(__dirname, 'samples');

const H128W = {
  manufacturer: 'AeroTech',
  manufacturerAbbrev: 'AeroTech',
  designation: 'H128W',
  commonName: 'H128',
  type: 'reload',
  diameter: 0.029,
  length: 0.194,
  delays: '6,10,14',
};

const C6 = {
  manufacturer: 'Estes Industries',
  manufacturerAbbrev: 'Estes',
  designation: 'C6',
  commonName: 'C6',
  type: 'SU',
  diameter: 0.018,
  length: 0.07,
  delays: '3,5,7',
};

const M1419W = {
  manufacturer: 'AeroTech',
  manufacturerAbbrev: 'AeroTech',
  designation: 'M1419W',
  commonName: 'M1419',
  type: 'reload',
  diameter: 0.098,
  length: 0.732,
  delays: 'P',
};

function sample(name) {
  return fs.readFileSync(path.join(samples, name));
}

function count(text, pattern) {
  return (text.match(pattern) || []).length;
}

// Every entry of a zip archive, checked against its stored CRC.
function unzip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocd).toBeGreaterThan(0);
  const entries = {};
  let offset = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < buf.readUInt16LE(eocd + 10); i++) {
    expect(buf.readUInt32LE(offset)).toBe(0x02014b50);
    const method = buf.readUInt16LE(offset + 10);
    const crc = buf.readUInt32LE(offset + 16);
    const compSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const local = buf.readUInt32LE(offset + 42);
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const stored = buf.subarray(start, start + compSize);
    const data = method === 8 ? zlib.inflateRawSync(stored) : stored;
    expect(zlib.crc32(data) >>> 0).toBe(crc);
    entries[name] = data;
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function rewrite(format, data, motor) {
  const error = errors.Collector();
  const out = designfiles.withMotor(format, data, motor, error);
  expect(error.errors).toEqual([]);
  expect(Buffer.isBuffer(out)).toBe(true);
  return out;
}

describe('designfiles withMotor', function() {
  it('canAddMotor', function() {
    expect(designfiles.canAddMotor('OpenRocket')).toBe(true);
    expect(designfiles.canAddMotor('RockSim')).toBe(true);
    expect(designfiles.canAddMotor('RASAero II')).toBe(true);
    expect(designfiles.canAddMotor('WinRoc')).toBe(false);
    expect(designfiles.canAddMotor()).toBe(false);
  });

  it('delay', function() {
    const motorfit = require('../motorfit');
    expect(motorfit.delaySeconds({ delays: '0,3,5,7' })).toBe(3);
    expect(motorfit.delaySeconds({ delays: '0,3,5,7' }, true)).toBe(0);
    expect(motorfit.delaySeconds({ delays: '6,10,14' }, true)).toBe(6);
    expect(motorfit.delaySeconds({ delays: '0' })).toBe(0);
    expect(motorfit.delaySeconds({ delays: 'P' })).toBeUndefined();
    expect(motorfit.delaySeconds({ delays: 'S,M,L' })).toBeUndefined();
  });

  it('unknown format', function() {
    const error = errors.Collector();
    expect(designfiles.withMotor('WinRoc', 'x', C6, error)).toBeUndefined();
    expect(error.errors.length).toBe(1);
  });

  describe('OpenRocket', function() {
    function check(name, motor) {
      const original = sample(name);
      const out = rewrite('OpenRocket', original, motor);
      const before = unzip(original);
      const after = unzip(out);
      expect(Object.keys(after)).toEqual(Object.keys(before));
      Object.keys(before).forEach(key => {
        if (key !== 'rocket.ork')
          expect(after[key].equals(before[key])).toBe(true);
      });
      const text = after['rocket.ork'].toString('utf8');

      // the same design, read the same way
      expect(designfiles.parseOpenRocket(out, () => {}).stages)
        .toEqual(designfiles.parseOpenRocket(original, () => {}).stages);

      // one motor in one default configuration, no simulations
      expect(count(text, /<motor\b/g)).toBe(1);
      expect(count(text, /<motorconfiguration\b/g)).toBe(1);
      expect(count(text, /<simulation\b/g)).toBe(0);
      expect(count(text, /<(deployment|separation)configuration\b/g)).toBe(0);
      const id = /<motorconfiguration configid="([^"]+)" default="true"\/?>/.exec(text)[1];
      expect(new RegExp('<motor configid="' + id + '">').test(text)).toBe(true);
      expect(text).toContain('<designation>' + motor.designation + '</designation>');
      return { text, id };
    }

    it('Clustered rocket design.ork replaces five configurations and keeps the decal', function() {
      const { text } = check('Clustered rocket design.ork', C6);
      expect(text).toContain('<delay>3.0</delay>');
      expect(text).toContain('<manufacturer>Estes</manufacturer>');
      expect(text).toContain('<type>single</type>');
      // version 1.6 relies on the mount's automatic ignition
      expect(count(text, /<ignitionconfiguration\b/g)).toBe(0);
      expect(text).toMatch(/<motorconfiguration configid="[^"]+" default="true"\/>/);
    });

    it('Simple.ork had no motor', function() {
      const { text, id } = check('Simple.ork', H128W);
      expect(text).toContain('<manufacturer>AeroTech</manufacturer>');
      expect(text).toContain('<type>reload</type>');
      expect(text).toContain('<ignitionconfiguration configid="' + id + '">');
      // 1.8 and later list the stages that fly
      expect(text).toMatch(new RegExp('<motorconfiguration configid="' + id + '" default="true">\\s*<stage number="0" active="true"/>\\s*</motorconfiguration>'));
    });

    it('Pods--powered with recovery deployment.ork drops per-configuration events', function() {
      const { text, id } = check('Pods--powered with recovery deployment.ork', C6);
      // the mounts default to never, so the motor says when it lights
      expect(count(text, /<ignitionconfiguration\b/g)).toBe(1);
      expect(text).toMatch(new RegExp('<ignitionconfiguration configid="' + id + '">\\s*<ignitionevent>launch'));
    });

    it('Three-stage rocket.ork puts the motor in the booster', function() {
      const { text } = check('Three-stage rocket.ork', C6);
      // the booster is the last stage in the file, so its mount is the last one
      const motorAt = text.indexOf('<motor ');
      const lastMount = text.lastIndexOf('<motormount');
      expect(motorAt).toBeGreaterThan(lastMount);
    });

    it('plugged motor', function() {
      const { text } = check('Simple.ork', Object.assign({}, H128W, { delays: 'P' }));
      expect(text).toContain('<delay>none</delay>');
    });

    it('gzip and plain XML stay that way', function() {
      const xmlText = unzip(sample('Simple.ork'))['rocket.ork'];
      const gz = rewrite('OpenRocket', zlib.gzipSync(xmlText), C6);
      expect(gz[0]).toBe(0x1f);
      expect(zlib.gunzipSync(gz).toString('utf8')).toContain('<designation>C6</designation>');
      const plain = rewrite('OpenRocket', xmlText, C6);
      expect(plain.toString('utf8')).toMatch(/^<\?xml/);
      expect(plain.toString('utf8')).toContain('<designation>C6</designation>');
    });

    it('every sample', function() {
      fs.readdirSync(samples).filter(name => name.endsWith('.ork')).forEach(name => {
        const out = rewrite('OpenRocket', sample(name), C6);
        expect(count(unzip(out)['rocket.ork'].toString('utf8'), /<motor\b/g)).toBe(1);
      });
    });

    it('not OpenRocket', function() {
      const error = errors.Collector();
      expect(designfiles.withMotor('OpenRocket', '<rocket/>', C6, error)).toBeUndefined();
      expect(error.errors.length).toBe(1);
    });
  });

  describe('RockSim', function() {
    function check(name, motor) {
      const original = sample(name).toString('utf8');
      const text = rewrite('RockSim', sample(name), motor).toString('utf8');
      expect(designfiles.parseRockSim(text, () => {})).toEqual(designfiles.parseRockSim(original, () => {}));
      expect(count(text, /<SimulationResultsList>/g)).toBe(1);
      expect(count(text, /<SimulationResults>/g)).toBe(1);
      expect(count(text, /<EngineSet>/g)).toBe(1);
      expect(text).toContain('<EngineCode>' + motor.designation + '</EngineCode>');
      return text;
    }

    function engineStage(text) {
      return /<Stage(\d)Engines>\s*<EngineSet>/.exec(text)[1];
    }

    function mountSerial(text) {
      return /<MountSerialNo>([^<]+)<\/MountSerialNo>/.exec(text)[1];
    }

    it('Arreaux.RKT replaces four simulations', function() {
      const text = check('Arreaux.RKT', M1419W);
      expect(engineStage(text)).toBe('3');
      expect(mountSerial(text)).toBe('6');
      expect(text).toContain('<EjectionDelay>100.</EjectionDelay>');
      expect(text).toContain('<EngineOverhang>12.7</EngineOverhang>');
      expect(text).toContain('<LaunchGuideLen>1.8288001207008</LaunchGuideLen>');
      expect(text).not.toContain('M2000R');
    });

    it('Comanche 3.rkt puts the motor in the first stage', function() {
      const text = check('Comanche 3.rkt', H128W);
      expect(engineStage(text)).toBe('1');
      expect(text).toContain('<EjectionDelay>6.</EjectionDelay>');
    });

    it('the engine as RockSim names it', function() {
      const motor = Object.assign({}, M1419W, { rocksimCode: 'M1419W-P', rocksimMfg: 'Aerotech' });
      const text = rewrite('RockSim', sample('Arreaux.RKT'), motor).toString('utf8');
      expect(text).toContain('<EngineCode>M1419W-P</EngineCode>');
      expect(text).toContain('<EngineMfg>Aerotech</EngineMfg>');
    });

    it('100k-V8.rkt replaces seventeen simulations', function() {
      const text = check('100k-V8.rkt', H128W);
      expect(engineStage(text)).toBe('2');
    });

    it('a file without simulations gets one', function() {
      const original = sample('Arreaux.RKT').toString('utf8')
        .replace(/\s*<SimulationResultsList>[\s\S]*<\/SimulationResultsList>/, '');
      expect(original).not.toContain('SimulationResults');
      const text = rewrite('RockSim', original, M1419W).toString('utf8');
      expect(text).toMatch(/<\/DesignInformation>\s*<SimulationResultsList>/);
      expect(count(text, /<EngineSet>/g)).toBe(1);
      expect(mountSerial(text)).toBe('6');
    });

    it('every sample', function() {
      fs.readdirSync(samples).filter(name => /\.rkt$/i.test(name)).forEach(name => check(name, C6));
    });
  });

  describe('RASAero II', function() {
    function check(name, motor) {
      const original = sample(name).toString('utf8');
      const text = rewrite('RASAero II', sample(name), motor).toString('utf8');
      expect(designfiles.parseRASAero(text, () => {})).toEqual(designfiles.parseRASAero(original, () => {}));
      expect(count(text, /<Simulation>/g)).toBe(1);
      // ours, plus the file's own for each upper stage
      const boosters = count(original, /<Booster>/g);
      expect(count(text, /Engine>/g)).toBe(2 * (Math.min(boosters, 2) + 1));
      return text;
    }

    const AeroPac = 'AeroPac104KStageOne&Two-2.CDX1';

    function field(text, name) {
      const found = new RegExp('<' + name + '>([^<]*)</' + name + '>').exec(text);
      return found && found[1];
    }

    it('IonDrive.CDX1 weighs the rocket with this motor loaded', function() {
      const motor = Object.assign({}, C6, { totalWeight: 1.474, dryMass: 4 });
      const text = check('IonDrive.CDX1', motor);
      // (4 + 1.474) kg in pounds
      expect(field(text, 'SustainerLaunchWt')).toBe('12.07');
      // the CG moves for the motor's weight; the nozzle stays; the K550W results are cleared
      expect(field(text, 'SustainerCG')).not.toBe('39.5');
      expect(field(text, 'SustainerNozzleDiameter')).toBe('0');
      expect(field(text, 'MaxAltitude')).toBe('0');
      expect(field(text, 'TimetoApogee')).toBe('0');
      expect(field(text, 'Booster1LaunchWt')).toBe('0');
      expect(text).not.toContain('<Booster1Engine>');
    });

    describe('launch CG', function() {
      // IonDrive's own K550W: 11.37 lb at 39.5 in with a 3.67 kg airframe
      const K550W = { designation: 'K550W', commonName: 'K550', type: 'reload', diameter: 0.054,
                      length: 0.41, delays: '6', totalWeight: 1.48736, dryMass: 3.67 };
      const cg = motor => Number(field(check('IonDrive.CDX1', motor), 'SustainerCG'));

      it('stays put for the file motor\'s weight', function() {
        expect(cg(K550W)).toBe(39.5);
      });

      it('moves aft for a heavier motor', function() {
        expect(cg(Object.assign({}, K550W, { totalWeight: 3, length: 0.6 }))).toBe(42.41);
      });

      it('moves forward for a lighter motor', function() {
        expect(cg(Object.assign({}, K550W, { totalWeight: 0.75 }))).toBe(38.43);
      });

      it('stays put without the airframe weight', function() {
        expect(cg(Object.assign({}, K550W, { totalWeight: 3, dryMass: undefined }))).toBe(39.5);
      });

      it('stays put when the airframe would weigh more than the file\'s rocket', function() {
        expect(cg(Object.assign({}, K550W, { dryMass: 6 }))).toBe(39.5);
      });

      it('moves the stack CG with a booster motor', function() {
        const motor = Object.assign({}, K550W, { length: 1.05, totalWeight: 12.2828, dryMass: 18 });
        const text = check(AeroPac, motor);
        expect(field(text, 'Booster1CG')).toBe('78.56');
        expect(field(text, 'SustainerCG')).toBe('37.9');
      });
    });

    it('keeps the file launch weight without the rocket and motor weights', function() {
      const text = check('IonDrive.CDX1', C6);
      expect(field(text, 'SustainerLaunchWt')).toBe('11.37');
    });

    it('AeroPac104KStageOne&Two-2.CDX1 weighs the stack and keeps the sustainer', function() {
      const motor = Object.assign({}, H128W, { totalWeight: 9, dryMass: 4 });
      const text = check(AeroPac, motor);
      // the booster's figures are the whole stack on the pad
      expect(field(text, 'Booster1LaunchWt')).toBe('28.66');
      expect(field(text, 'Booster1NozzleDiameter')).toBe('1.75');
      // the sustainer keeps the file's motor, weight, CG, and timing; RA II won't fly
      // a stage without a motor
      expect(field(text, 'SustainerEngine')).toBe('M685W-Proto  (AT)');
      expect(field(text, 'SustainerLaunchWt')).toBe('22.79');
      expect(field(text, 'SustainerCG')).toBe('37.9');
      expect(field(text, 'SustainerIgnitionDelay')).toBe('6');
    });

    it('lists the fields in the order RASAero II writes them', function() {
      const original = sample('IonDrive.CDX1').toString('utf8');
      const text = rewrite('RASAero II', original, Object.assign({}, C6, { totalWeight: 1, dryMass: 4 })).toString('utf8');
      const names = list => /<Simulation>([\s\S]*?)<\/Simulation>/.exec(list)[1].match(/<(\w+)>/g);
      expect(names(text)).toEqual(names(original));
    });

    it('AeroPac104KStageOne&Two-2.CDX1 flies the booster', function() {
      const text = check(AeroPac, H128W);
      expect(text).toContain('<Booster1Engine>H128W  (AT)</Booster1Engine>');
      expect(text).toContain('<IncludeBooster1>True</IncludeBooster1>');
      // the file's N1048 is replaced; its M685W stays in the sustainer
      expect(text).not.toContain('N1048');
      expect(text).toContain('<SustainerEngine>M685W-Proto  (AT)</SustainerEngine>');
    });

    it('a second booster flies, replacing an empty list', function() {
      const original = sample(AeroPac).toString('utf8')
        .replace(/(<Booster>[\s\S]*?<\/Booster>)/, '$1$1')
        .replace(/<SimulationList>[\s\S]*?<\/SimulationList>/, '<SimulationList />');
      const text = rewrite('RASAero II', original, C6).toString('utf8');
      expect(designfiles.parseRASAero(text, () => {})).toEqual(designfiles.parseRASAero(original, () => {}));
      expect(text).toContain('<Booster2Engine>C6  (ES)</Booster2Engine>');
      expect(text).toContain('<IncludeBooster2>True</IncludeBooster2>');
      expect(text).not.toContain('<SimulationList />');
    });

    it('IonDrive.CDX1 flies a sustainer alone', function() {
      const text = check('IonDrive.CDX1', C6);
      expect(text).toContain('<SustainerEngine>C6  (ES)</SustainerEngine>');
      expect(text).toContain('<IncludeBooster1>False</IncludeBooster1>');
      expect(text).not.toContain('K550W');
    });

    it('the motor as its RASP data names it', function() {
      const motor = Object.assign({}, C6, { raspName: 'C6', raspMfg: 'Estes' });
      const text = check(AeroPac, motor);
      expect(text).toContain('<Booster1Engine>C6  (Estes)</Booster1Engine>');
    });

    it('an unknown maker goes by its abbreviation', function() {
      const motor = Object.assign({}, C6, { manufacturer: 'Loki Research', manufacturerAbbrev: 'Loki' });
      const text = check(AeroPac, motor);
      expect(text).toContain('C6  (Loki)');
    });

    it('every sample', function() {
      fs.readdirSync(samples).filter(name => /\.cdx1$/i.test(name)).forEach(name => check(name, C6));
    });
  });
});
