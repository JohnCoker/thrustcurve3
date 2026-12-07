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

    it('adds a first stage with an empty tube, not the rocket fields, when there are no stages', function() {
      const plain = { mmtDiameter: 18, mmtCount: 1, adapters: [{ mmtDiameter: 13 }], stages: [] };
      const added = mounts.ensureLaunchMount(plain);
      expect(plain.stages).toEqual([{ mmts: [{}] }]);
      expect(added).toBe(plain.stages[0].mmts[0]);

      const fresh = { mmtDiameter: 24 };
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
