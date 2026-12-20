'use strict';

const mounts = require('..');

describe('mounts', function() {
  describe('launchMount', function() {
    it('is the first tube of the first stage', function() {
      const tube = { mmtDiameter: 29 };
      expect(mounts.launchMount({ stages: [{ mmts: [tube, { mmtDiameter: 18 }] }] })).toBe(tube);
    });

    it('is the rocket itself when it has no stages', function() {
      const plain = { mmtDiameter: 18, stages: [] };
      expect(mounts.launchMount(plain)).toBe(plain);
      expect(plain.stages).toEqual([]);
    });

    it('is empty, not the rocket fields, when the first stage has no tube', function() {
      const empty = { mmtDiameter: 18, stages: [{ mmts: [] }] };
      expect(mounts.launchMount(empty)).toEqual({});
      expect(empty.stages[0].mmts).toEqual([]);
    });

    it('is undefined without a rocket', function() {
      expect(mounts.launchMount(undefined)).toBeUndefined();
      expect(mounts.launchMount(null)).toBeUndefined();
    });
  });

  describe('ensureLaunchMount', function() {
    it('returns an existing launch tube', function() {
      const tube = { mmtDiameter: 29, adapters: [] };
      const staged = { mmtDiameter: 24, stages: [{ name: 'Booster', mmts: [tube, { mmtDiameter: 18 }] }] };
      expect(mounts.ensureLaunchMount(staged)).toBe(tube);
      expect(staged.stages[0].mmts.length).toBe(2);
    });

    it('moves the rocket fields and adapters into a new first stage when there are no stages', function() {
      const plain = {
        mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtCount: 1,
        adapters: [{ _id: 'a1', mmtDiameter: 13, mmtDiameterUnit: 'mm' }, null],
        stages: [],
      };
      const added = mounts.ensureLaunchMount(plain);
      expect(added).toBe(plain.stages[0].mmts[0]);
      expect(added).toEqual({
        mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtCount: 1,
        adapters: [{
          _id: 'a1', mmtDiameter: 13, mmtDiameterUnit: 'mm',
          mmtLength: undefined, mmtLengthUnit: undefined, weight: undefined, weightUnit: undefined,
        }],
      });
      expect(plain.stages.length).toBe(1);

      const fresh = {};
      expect(mounts.ensureLaunchMount(fresh)).toEqual({});
      expect(fresh.stages.length).toBe(1);
    });

    it('fills in a missing first stage without dropping the others', function() {
      const sustainer = { name: 'Sustainer', mmts: [{ mmtDiameter: 18 }] };
      const rocket = { stages: [null, sustainer] };
      const mount = mounts.ensureLaunchMount(rocket);
      expect(rocket.stages).toEqual([{ mmts: [mount] }, sustainer]);
    });

    it('adds an empty tube, not the stale rocket fields, when the first stage has none', function() {
      const rocket = {
        mmtDiameter: 24,
        mmtDiameterUnit: 'mm',
        adapters: [{ mmtDiameter: 18 }],
        stages: [{ name: 'Booster', mmts: [] }, { name: 'Sustainer', mmts: [{ mmtDiameter: 18 }] }],
      };
      const mount = mounts.ensureLaunchMount(rocket);
      expect(mount).toEqual({});
      expect(rocket.stages[0].mmts).toEqual([mount]);
      expect(rocket.stages[1].mmts.length).toBe(1);
    });

    it('is undefined without a rocket', function() {
      expect(mounts.ensureLaunchMount(undefined)).toBeUndefined();
    });
  });

  describe('launch tube positions', function() {
    const position = { mmtAft: 40, mmtAftUnit: 'in', mmtAftMKS: 1.016, mmtOverhang: 0, mmtOverhangUnit: 'in' };
    const tube = (diameter, count, extra) =>
      Object.assign({ mmtDiameter: diameter, mmtDiameterUnit: 'mm', mmtCount: count }, extra);

    it('measures a tube in meters with its count', function() {
      expect(mounts.tubeOf(tube(29, 2))).toEqual({ diameter: 0.029, count: 2 });
      expect(mounts.tubeOf({ mmtDiameter: 1.5, mmtDiameterUnit: 'in' }).count).toBe(1);
      expect(mounts.tubeOf(undefined)).toBeUndefined();
    });

    it('treats a correction to a motor size as the same tube, and not another size or count', function() {
      const before = { diameter: 0.0722, count: 1 };
      expect(mounts.sameTube(before, { diameter: 0.075, count: 1 })).toBe(true);
      expect(mounts.sameTube(before, { diameter: 0.054, count: 1 })).toBe(false);
      expect(mounts.sameTube(before, { diameter: 0.0722, count: 3 })).toBe(false);
      expect(mounts.sameTube(before, { count: 1 })).toBe(false);
      expect(mounts.sameTube(undefined, { diameter: 0.054, count: 1 })).toBe(true);
      expect(mounts.sameTube({ count: 1 }, { diameter: 0.054, count: 1 })).toBe(true);
    });

    it('keeps the position only on the launch tube while it is the same tube', function() {
      const rocket = {
        stages: [
          { mmts: [tube(75, 1, position), tube(29, 4, position)] },
          { mmts: [tube(38, 1, position)] },
        ],
      };
      expect(mounts.keepPositions(rocket, { diameter: 0.0722, count: 1 })).toBe(true);
      expect(rocket.stages[0].mmts[0].mmtAft).toBe(40);
      expect(rocket.stages[0].mmts[1].mmtAft).toBeUndefined();
      expect(rocket.stages[0].mmts[1].mmtOverhang).toBeUndefined();
      expect(rocket.stages[1].mmts[0].mmtAftMKS).toBeUndefined();

      expect(mounts.keepPositions(rocket, { diameter: 0.054, count: 1 })).toBe(true);
      expect(rocket.stages[0].mmts[0].mmtAft).toBeUndefined();
      expect(mounts.keepPositions(rocket, undefined)).toBe(false);
      expect(mounts.keepPositions({}, undefined)).toBe(false);
    });
  });

  describe('rocketTypes', function() {
    const labels = rocket => mounts.rocketTypes(rocket).map(type => `${type.icon}: ${type.label}`);
    const stage = (...counts) => ({ mmts: counts.map(mmtCount => ({ mmtCount })) });

    it('is empty for one stage with one motor, or no tube', function() {
      expect(labels({ stages: [stage(1)] })).toEqual([]);
      expect(labels({ stages: [stage(undefined)] })).toEqual([]);
      expect(labels({ stages: [{ mmts: [] }] })).toEqual([]);
      expect(labels({ mmtDiameter: 18 })).toEqual([]);
    });

    it('is a cluster when a tube is repeated', function() {
      expect(labels({ stages: [stage(3)] })).toEqual(['cluster: cluster of 3']);
      expect(labels({ mmtCount: 2 })).toEqual(['cluster: cluster of 2']);
    });

    it('is a mixed cluster when a stage has more than one tube', function() {
      expect(labels({ stages: [stage(1, 4)] })).toEqual(['mixed-cluster: mixed cluster']);
    });

    it('counts the stages, and can be clustered as well', function() {
      expect(labels({ stages: [stage(1), stage(1)] })).toEqual(['two-stage: 2 stages']);
      expect(labels({ stages: [stage(3), stage(1), stage(1)] })).toEqual(['two-stage: 3 stages', 'cluster: cluster of 3']);
    });

    it('is empty without a rocket', function() {
      expect(mounts.rocketTypes(undefined)).toEqual([]);
    });
  });

  it('copies adapter fields with the ID', function() {
    expect(mounts.adapterFields({ _id: 'x', mmtDiameter: 18, weight: 5, weightUnit: 'g' })).toEqual({
      _id: 'x',
      mmtDiameter: 18,
      mmtDiameterUnit: undefined,
      mmtLength: undefined,
      mmtLengthUnit: undefined,
      weight: 5,
      weightUnit: 'g',
    });
    expect('_id' in mounts.adapterFields({ mmtDiameter: 18 })).toBe(false);
  });

  it('copies the mount fields that have values', function() {
    expect(mounts.mountFields({ mmtDiameter: 29, mmtDiameterUnit: 'mm', mmtLength: null, adapters: [{}], mmtDiameterMKS: 0.029 }))
      .toEqual({ mmtDiameter: 29, mmtDiameterUnit: 'mm' });
    expect(mounts.mountFields(undefined)).toEqual({});
  });

  it('converts a mount to meters', function() {
    const mks = mounts.mountMKS({ mmtDiameter: 29, mmtDiameterUnit: 'mm', mmtLength: 10, mmtLengthUnit: 'in' });
    expect(mks.mmtDiameter).toBeCloseTo(0.029);
    expect(mks.mmtLength).toBeCloseTo(0.254);
  });

  it('copies plain objects without IDs', function() {
    const ref = new Date(0), content = Buffer.from('x');
    const rocket = {
      _id: 'r',
      when: ref,
      designFile: { name: 'a.ork', content },
      stages: [{ _id: 's', name: 'Booster', mmts: [{ _id: 'm', mmtDiameter: 29, adapters: [{ _id: 'a', mmtDiameter: 24 }] }] }],
    };
    const copy = mounts.withoutIds(rocket);
    expect(copy).toEqual({
      when: ref,
      designFile: { name: 'a.ork', content },
      stages: [{ name: 'Booster', mmts: [{ mmtDiameter: 29, adapters: [{ mmtDiameter: 24 }] }] }],
    });
    expect(copy.when).toBe(ref);
    expect(copy.designFile.content).toBe(content);
    expect(copy.stages[0].mmts).not.toBe(rocket.stages[0].mmts);
    expect(mounts.withoutIds(undefined)).toBeUndefined();
  });

  it('builds query paths to the launch mount', function() {
    expect(mounts.LaunchMountPath + 'mmtDiameterMKS').toBe('stages.0.mmts.0.mmtDiameterMKS');
  });
});
