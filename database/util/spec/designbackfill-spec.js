'use strict';

const fs = require('fs'),
      path = require('path'),
      units = require('../../../lib/units'),
      rocketdesign = require('../../../lib/rocketdesign'),
      designfiles = require('../../../simulate/designfiles'),
      { plan, options, backfill, summary } = require('../designbackfill');

const samples = path.join(__dirname, '..', '..', '..', 'simulate', 'designfiles', 'spec', 'samples');

// A rocket as the import saved it before the readers kept its length, CG, or
// launch tube position: names and tubes only, the design's guide setting, the file's weight.
function oldImport(extracted, overrides) {
  const built = rocketdesign.fromDesign(extracted, { lengthUnit: 'in', massUnit: 'lb', guideUnit: 'ft' }).rocket;
  const rocket = {
    name: built.name,
    bodyDiameter: built.bodyDiameter,
    bodyDiameterUnit: 'in',
    weight: built.weight,
    weightUnit: 'lb',
    weightMKS: units.convertUnitToMKS(built.weight, 'mass', 'lb'),
    guideLength: 3,
    guideLengthUnit: 'ft',
    guideLengthMKS: 0.9144,
    designFile: { format: extracted.format },
    stages: built.stages.map(stage => ({
      name: stage.name,
      mmts: stage.mmts.map(mmt => ({
        mmtDiameter: mmt.mmtDiameter,
        mmtDiameterUnit: 'mm',
        mmtDiameterMKS: mmt.mmtDiameter / 1000,
        mmtLength: mmt.mmtLength,
        mmtLengthUnit: 'in',
        mmtCount: mmt.mmtCount,
      })),
    })),
  };
  return Object.assign(rocket, overrides);
}

// Apply a plan's $set to a copy, as the update would.
function applied(rocket, set) {
  const copy = JSON.parse(JSON.stringify(rocket));
  Object.keys(set).forEach(key => {
    const parts = key.split('.');
    let target = copy;
    parts.slice(0, -1).forEach(part => { target = target[part]; });
    target[parts[parts.length - 1]] = set[key];
  });
  return copy;
}

describe('designbackfill', function() {
  const content = fs.readFileSync(path.join(samples, 'Comanche 3.rkt'), 'utf8');
  const extracted = designfiles.parseRockSim(content);

  it('fills the length and CG, and corrects the guide', function() {
    const rocket = oldImport(extracted);
    const result = plan(rocket, extracted, content);
    expect(result.skipped).toEqual([]);
    expect(result.set.guideLength).toBe(8);
    expect(result.set.guideLengthMKS).toBeCloseTo(2.4384, 4);
    expect(result.set.bodyLengthMKS).toBeCloseTo(2.99212, 4);
    expect(result.set.cgMKS).toBeCloseTo(1.90754, 3);
    expect(Object.keys(result.set).some(key => key.startsWith('stages.'))).toBe(false);
  });

  it('changes nothing the second time', function() {
    const rocket = oldImport(extracted);
    const again = plan(applied(rocket, plan(rocket, extracted, content).set), extracted, content);
    expect(again.set).toEqual({});
    expect(again.changes).toEqual([]);
  });

  it('leaves values a user entered', function() {
    const rocket = oldImport(extracted, {
      guideLength: 4, guideLengthMKS: 1.2192,
      cg: 70, cgUnit: 'in', cgMKS: 1.778,
    });
    const set = plan(rocket, extracted, content).set;
    expect(set.guideLength).toBeUndefined();
    expect(set.cg).toBeUndefined();
    expect(set.bodyLength).toBeGreaterThan(0);
  });

  it('skips the CG once the dry weight changed', function() {
    const rocket = oldImport(extracted);
    rocket.weightMKS *= 1.1;
    const result = plan(rocket, extracted, content);
    expect(result.set.cg).toBeUndefined();
    expect(result.set.bodyLength).toBeGreaterThan(0);
    expect(result.skipped).toEqual(['CG: dry weight changed since import']);
  });

  it('fills only the rocket when the file reads with no stages', function() {
    const rocket = oldImport(extracted);
    const result = plan(rocket, Object.assign({}, extracted, { stages: [] }), content);
    expect(result.set.cg).toBeGreaterThan(0);
    expect(Object.keys(result.set).some(key => key.startsWith('stages.'))).toBe(false);
  });

  describe('launch mount position', function() {
    const positioned = {
      format: 'OpenRocket',
      bodyDiameter: 0.1,
      mass: 2,
      stages: [{
        bodyDiameter: 0.1,
        mmts: [
          { diameter: 0.0722, length: 0.6, count: 1, aft: 2.4, overhang: 0.01, launch: true },
          { diameter: 0.029, length: 0.2, count: 4, aft: 2.3, overhang: -0.02 },
        ],
      }],
    };

    it('places the launch mount the form corrected to a motor size, and no other tube', function() {
      const rocket = oldImport(positioned);
      rocket.stages[0].mmts[0].mmtDiameter = 75;
      rocket.stages[0].mmts[0].mmtDiameterMKS = 0.075;
      const result = plan(rocket, positioned, '');
      expect(result.skipped).toEqual([]);
      expect(result.set['stages.0.mmts.0.mmtAftMKS']).toBeCloseTo(2.4, 3);
      expect(result.set['stages.0.mmts.0.mmtOverhangMKS']).toBeCloseTo(0.01, 3);
      expect(Object.keys(result.set).some(key => key.startsWith('stages.0.mmts.1.'))).toBe(false);
    });

    it('leaves the launch mount alone once the form made it another tube', function() {
      const rocket = oldImport(positioned);
      rocket.stages[0].mmts[0].mmtDiameter = 54;
      rocket.stages[0].mmts[0].mmtDiameterMKS = 0.054;
      const result = plan(rocket, positioned, '');
      expect(Object.keys(result.set).some(key => key.startsWith('stages.'))).toBe(false);
      expect(result.skipped).toEqual(['launch mount position: it is no longer the file\'s launch tube']);
    });

    it('leaves a position already there', function() {
      const rocket = oldImport(positioned);
      rocket.stages[0].mmts[0].mmtAft = 90;
      rocket.stages[0].mmts[0].mmtAftUnit = 'in';
      expect(plan(rocket, positioned, '').set).toEqual({});
    });
  });
});

describe('designbackfill run', function() {
  const content = fs.readFileSync(path.join(samples, 'Comanche 3.rkt'));
  const extracted = designfiles.parseRockSim(content.toString('utf8'));

  // A collection with the rockets find() returns and the updates made.
  function collection(rockets, matched) {
    const updates = [];
    return {
      updates,
      find(query) {
        expect(query).toEqual({ 'designFile.content': { $ne: null } });
        return rockets;
      },
      updateOne(filter, update) {
        updates.push({ filter, update });
        return Promise.resolve({ matchedCount: matched === false ? 0 : 1 });
      },
    };
  }

  function stored(overrides, fileContent) {
    return oldImport(extracted, Object.assign({
      _id: 'r1',
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      designFile: { format: 'RockSim', name: 'Comanche 3.rkt', content: fileContent || content },
    }, overrides));
  }

  function run(rockets, opts, matched) {
    const lines = [];
    const rocketsCollection = collection(rockets, matched);
    return backfill(rocketsCollection, Object.assign({ log: line => lines.push(line) }, opts))
      .then(totals => ({ totals, lines, updates: rocketsCollection.updates }));
  }

  describe('options', function() {
    it('defaults to a dry run on the local database', function() {
      expect(options([], {})).toEqual({ apply: false, withRemote: false, uri: 'mongodb://127.0.0.1/thrustcurve' });
    });

    it('takes the database from the arguments, then MONGODB_URI', function() {
      expect(options(['--apply', 'mongodb://db/x'], { MONGODB_URI: 'mongodb://env/y' }).uri).toBe('mongodb://db/x');
      expect(options(['--apply'], { MONGODB_URI: 'mongodb://env/y' })).toEqual({
        apply: true, withRemote: false, uri: 'mongodb://env/y',
      });
    });

    it('needs a key for MMRocket Sim', function() {
      expect(() => options(['--mmrsim'], {})).toThrowError('--mmrsim needs MMRSIM_API_KEY');
      expect(options(['--mmrsim'], { MMRSIM_API_KEY: 'k' }).withRemote).toBe(true);
    });

    it('refuses an unknown option', function() {
      expect(() => options(['--apply', '--force', '--yes'], {})).toThrowError('unknown option --force --yes');
    });
  });

  it('a dry run lists the changes and saves nothing', function() {
    return run([stored()], { apply: false }).then(({ totals, lines, updates }) => {
      expect(totals).toEqual({ files: 1, changed: 1, unreadable: 0, raced: 0 });
      expect(lines[0]).toBe('r1 ' + JSON.stringify(extracted.name) + ' (RockSim):');
      expect(lines.slice(1).every(line => line.startsWith('  '))).toBe(true);
      expect(lines.some(line => /^ {2}length /.test(line))).toBe(true);
      expect(updates).toEqual([]);
    });
  });

  it('applies the changes only while the rocket is unchanged', function() {
    const rocket = stored();
    return run([rocket], { apply: true }).then(({ totals, updates }) => {
      expect(totals.changed).toBe(1);
      expect(updates.length).toBe(1);
      expect(updates[0].filter).toEqual({ _id: 'r1', updatedAt: rocket.updatedAt });
      expect(updates[0].update.$set).toEqual(plan(rocket, extracted, content).set);
    });
  });

  it('counts a rocket edited meanwhile', function() {
    return run([stored()], { apply: true }, false).then(({ totals, lines }) => {
      expect(totals.raced).toBe(1);
      expect(lines[lines.length - 1]).toBe('  not applied: the rocket changed meanwhile');
    });
  });

  it('reports a file it cannot read and goes on', function() {
    const bad = stored({ _id: 'r0' }, Buffer.from('not a design'));
    return run([bad, stored()], { apply: false }).then(({ totals, lines }) => {
      expect(totals).toEqual({ files: 2, changed: 1, unreadable: 1, raced: 0 });
      expect(lines[0]).toMatch(/^r0 .* \(RockSim\): unreadable: design file is not a RockSim document$/);
    });
  });

  it('reads content stored as BSON binary', function() {
    // the driver returns stored bytes as a Binary, whose buffer holds them
    return run([stored({}, { buffer: content })], { apply: false }).then(({ totals }) => {
      expect(totals.changed).toBe(1);
      expect(totals.unreadable).toBe(0);
    });
  });

  it('says nothing about a rocket with nothing to change', function() {
    const rocket = stored();
    const done = JSON.parse(JSON.stringify(rocket));
    Object.assign(done, { bodyLength: 1, cg: 1, cp: 1, guideLength: 8, guideLengthMKS: 2.4384 });
    done.designFile.content = content;
    return run([done], { apply: true }).then(({ totals, lines, updates }) => {
      expect(totals).toEqual({ files: 1, changed: 0, unreadable: 0, raced: 0 });
      expect(lines).toEqual([]);
      expect(updates).toEqual([]);
    });
  });

  it('summary', function() {
    expect(summary({ files: 3, changed: 2, unreadable: 0, raced: 0 }, false))
      .toBe('3 rockets with design files, 2 to update (dry run; add --apply to save).');
    expect(summary({ files: 3, changed: 2, unreadable: 1, raced: 1 }, true))
      .toBe('3 rockets with design files, 2 updated, 1 skipped as changed meanwhile, 1 unreadable.');
  });
});
