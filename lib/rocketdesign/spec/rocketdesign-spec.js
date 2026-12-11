'use strict';

const designfiles = require('../../../simulate/designfiles');
const rocketdesign = require('..');

describe('rocketdesign', function() {
  const metric = { lengthUnit: 'mm', massUnit: 'g', guideUnit: 'm' };
  const imperial = { lengthUnit: 'in', massUnit: 'oz', guideUnit: 'ft' };

  function parsed(xml, parse) {
    const error = () => {};
    return parse(xml, error);
  }

  it('keeps the launch mount in the first stage and keeps every stage', function() {
    const built = rocketdesign.fromDesign({
      name: 'Alpha',
      bodyDiameter: 0.0248,
      mass: 0.085,
      cd: 0.6,
      guideLength: 0.9144,
      cg: 0.3,
      cp: 0.4204,
      stages: [{
        name: 'Sustainer',
        bodyLength: 0.6,
        cg: 0.3,
        mmts: [{ diameter: 0.018, length: 0.073, count: 2, aft: 0.6, overhang: -0.0025 }],
      }],
    }, Object.assign({ fileName: 'Alpha.ork' }, metric));

    expect(built.missing).toEqual([]);
    expect(built.rocket).toEqual({
      public: true,
      name: 'Alpha',
      bodyDiameter: 24.8,
      bodyDiameterUnit: 'mm',
      weight: 85,
      weightUnit: 'g',
      cd: 0.6,
      guideLength: 0.914,
      guideLengthUnit: 'm',
      bodyLength: 600,
      bodyLengthUnit: 'mm',
      cg: 300,
      cgUnit: 'mm',
      cp: 420.4,
      cpUnit: 'mm',
      stages: [{
        name: 'Sustainer',
        mmts: [{
          mmtDiameter: 18,
          mmtDiameterUnit: 'mm',
          mmtLength: 73,
          mmtLengthUnit: 'mm',
          mmtCount: 2,
          mmtAft: 600,
          mmtAftUnit: 'mm',
          mmtOverhang: -2.5,
          mmtOverhangUnit: 'mm',
        }],
      }],
    });
  });

  it('takes the overall length as read over the stage lengths, and needs every stage length to add them', function() {
    const read = rocketdesign.fromDesign({
      name: 'Alpha', bodyLength: 0.7,
      stages: [{ name: 'A', bodyLength: 0.2, mmts: [] }, { name: 'B', bodyLength: 0.4, mmts: [] }],
    }, metric);
    expect(read.rocket.bodyLength).toBe(700);
    const summed = rocketdesign.fromDesign({
      name: 'Alpha',
      stages: [{ name: 'A', bodyLength: 0.2, mmts: [] }, { name: 'B', bodyLength: 0.4, mmts: [] }],
    }, metric);
    expect(summed.rocket.bodyLength).toBe(600);
    const partial = rocketdesign.fromDesign({
      name: 'Alpha',
      stages: [{ name: 'A', bodyLength: 0.2, mmts: [] }, { name: 'B', mmts: [] }],
    }, metric);
    expect(partial.rocket.bodyLength).toBeUndefined();
  });

  it('keeps a zero overhang and leaves out a missing CG and CP', function() {
    const built = rocketdesign.fromDesign({
      name: 'Alpha',
      stages: [{
        name: 'Sustainer',
        mmts: [{ diameter: 0.018, length: 0.073, count: 1, aft: 0.6, overhang: 0 }],
      }],
    }, imperial);

    expect(built.rocket.cg).toBeUndefined();
    expect(built.rocket.cp).toBeUndefined();
    expect(built.rocket.bodyLength).toBeUndefined();
    expect(built.rocket.cgUnit).toBe('in');
    expect(built.rocket.stages[0].cg).toBeUndefined();
    const mount = built.rocket.stages[0].mmts[0];
    expect(mount.mmtAft).toBe(23.622);
    expect(mount.mmtOverhang).toBe(0);
    expect(mount.mmtOverhangUnit).toBe('in');
    // CG and CP are optional
    expect(built.missing).not.toContain('cg');
  });

  it('uses the caller units for the body, weight, and guide', function() {
    const built = rocketdesign.fromDesign({
      name: 'Alpha',
      bodyDiameter: 0.0248,
      mass: 0.085,
      cd: 0.45,
      guideLength: 0.9144,
      stages: [{
        name: 'Sustainer',
        mmts: [{ diameter: 0.018, length: 0.073, count: 1 }],
      }],
    }, imperial);

    expect(built.missing).toEqual([]);
    expect(built.rocket.bodyDiameter).toBe(0.976);
    expect(built.rocket.bodyDiameterUnit).toBe('in');
    expect(built.rocket.weight).toBeCloseTo(2.998, 3);
    expect(built.rocket.weightUnit).toBe('oz');
    expect(built.rocket.stages[0].mmts[0].mmtDiameter).toBe(18);
    expect(built.rocket.stages[0].mmts[0].mmtDiameterUnit).toBe('mm');
    expect(built.rocket.stages[0].mmts[0].mmtLength).toBe(2.874);
    expect(built.rocket.stages[0].mmts[0].mmtLengthUnit).toBe('in');
    expect(built.rocket.guideLength).toBe(3);
    expect(built.rocket.guideLengthUnit).toBe('ft');
  });

  it('asks for the dry weight an OpenRocket file did not state', function() {
    const built = rocketdesign.fromDesign(parsed(openrocketSingle(), designfiles.parseOpenRocket),
      Object.assign({ fileName: 'Alpha.ork' }, metric));

    expect(built.missing).toEqual(['dry weight']);
    expect(rocketdesign.prompt(built.missing))
      .toBe('The design file did not include the dry weight. Enter it to save the rocket.');
    expect(built.rocket.name).toBe('Alpha');
    expect(built.rocket.stages[0].mmts[0].mmtDiameter).toBe(18);
    expect(built.rocket.stages[0].mmts[0].mmtCount).toBe(2);
    expect(built.rocket.cd).toBe(0.6);
    expect(built.rocket.guideLength).toBe(0.914);
    expect(built.rocket.stages[0].name).toBe('Sustainer');
  });

  it('uses the widest tube of the first stage as the launch mount', function() {
    const built = rocketdesign.fromDesign({
      name: 'Cluster',
      bodyDiameter: 0.05,
      mass: 0.2,
      cd: 0.5,
      guideLength: 1,
      stages: [{
        name: 'Booster',
        mmts: [
          { diameter: 0.018, length: 0.07, count: 2 },
          { diameter: 0.029, length: 0.1, count: 1 },
        ],
      }, {
        name: 'Sustainer',
        mmts: [{ diameter: 0.038, length: 0.2, count: 1 }],
      }],
    }, metric);

    expect(built.missing).toEqual([]);
    expect(built.rocket.stages[0].mmts[0].mmtDiameter).toBe(29);
    expect(built.rocket.stages[0].mmts[0].mmtLength).toBe(100);
    expect(built.rocket.stages[0].mmts[0].mmtCount).toBe(1);
    expect(built.rocket.stages[0].mmts.map(mmt => mmt.mmtDiameter)).toEqual([29, 18]);
    expect(built.rocket.stages[0].mmts[1].mmtCount).toBe(2);
    expect(built.rocket.stages[1].mmts[0].mmtDiameter).toBe(38);
  });

  it('gives a first stage without a tube an empty launch mount with default units', function() {
    const built = rocketdesign.fromDesign({
      name: 'Delta',
      bodyDiameter: 0.05,
      mass: 0.2,
      cd: 0.5,
      stages: [{ name: 'Booster', mmts: [] }, { name: 'Sustainer', mmts: [{ diameter: 0.018, length: 0.07 }] }],
    }, metric);

    expect(built.rocket.mmtDiameterUnit).toBeUndefined();
    expect(built.rocket.mmtLengthUnit).toBeUndefined();
    expect(built.rocket.stages[0].mmts).toEqual([{ mmtDiameterUnit: 'mm', mmtLengthUnit: metric.lengthUnit }]);
    expect(built.rocket.stages[1].mmts[0].mmtDiameter).toBe(18);
    expect(built.missing).toContain('motor mount diameter');
    expect(built.missing).toContain('motor mount length');
  });

  it('uses the tube MMRocket Sim marked as the launch mount over the widest', function() {
    const built = rocketdesign.fromDesign({
      name: 'Core',
      bodyDiameter: 0.05,
      mass: 0.2,
      cd: 0.5,
      guideLength: 1,
      stages: [{
        name: 'Booster',
        mmts: [
          { diameter: 0.029, length: 0.1, count: 1 },
          { diameter: 0.018, length: 0.07, count: 1, launch: true },
        ],
      }],
    }, metric);

    expect(built.rocket.stages[0].mmts[0].mmtDiameter).toBe(18);
    expect(built.rocket.stages[0].mmts[0].mmtLength).toBe(70);
    expect(built.rocket.stages[0].mmts.map(mmt => mmt.mmtDiameter)).toEqual([18, 29]);
    expect(built.rocket.stages[0].mmts.some(mmt => 'launch' in mmt)).toBe(false);
  });

  it('uses the first stage as the main mount and keeps the other tubes', function() {
    const built = rocketdesign.fromDesign(parsed(openrocketStaged(), designfiles.parseOpenRocket), metric);

    expect(built.missing).toEqual(['guide length']);
    expect(built.rocket.name).toBe('Two');
    expect(built.rocket.weight).toBe(500);
    expect(built.rocket.bodyDiameter).toBe(40);
    expect(built.rocket.cd).toBe(0.55);
    expect(built.rocket.stages[0].mmts[0].mmtDiameter).toBe(24);
    expect(built.rocket.stages[0].mmts[0].mmtLength).toBe(100);
    expect(built.rocket.stages[0].mmts[0].mmtCount).toBe(2);
    expect(built.rocket.stages.map(stage => stage.name)).toEqual(['Booster', 'Sustainer']);
    expect(built.rocket.stages[0].mmts[0].mmtDiameter).toBe(24);
    expect(built.rocket.stages[1].mmts[0].mmtDiameter).toBe(18);
    expect(built.rocket.stages[1].mmts[0].mmtCount).toBe(1);
  });

  it('asks for the mount a RASAero file cannot describe', function() {
    const built = rocketdesign.fromDesign(parsed(rasaero(), designfiles.parseRASAero),
      Object.assign({ fileName: 'Gamma.cdx1' }, imperial));

    expect(built.missing).toEqual([
      'dry weight',
      'motor mount diameter',
      'motor mount length',
      'motor mount count',
    ]);
    expect(rocketdesign.prompt(built.missing)).toBe(
      'The design file did not include the dry weight, motor mount diameter, motor mount length, or motor mount count. Enter them to save the rocket.');
    expect(built.rocket.name).toBe('Gamma');
    expect(built.rocket.bodyDiameter).toBe(2.6);
    expect(built.rocket.bodyDiameterUnit).toBe('in');
    expect(built.rocket.cd).toBe(0.45);
    expect(built.rocket.guideLength).toBe(6);
    expect(built.rocket.guideLengthUnit).toBe('ft');
    expect(built.rocket.stages.map(stage => stage.name)).toEqual(['Booster 1', 'Sustainer']);
    expect(built.rocket.stages[0].mmts).toEqual([{ mmtDiameterUnit: 'mm', mmtLengthUnit: 'in' }]);
    expect(built.rocket.mmtDiameter).toBeUndefined();
  });

  it('keeps only stage names and tubes, and adds up the stage lengths for the rocket', function() {
    const built = rocketdesign.fromDesign({
      name: 'Beta',
      bodyDiameter: 0.0416,
      stages: [
        { name: 'Booster', bodyDiameter: 0.0416, bodyLength: 0.1238, mass: 0.0287, cg: 0.2,
          mmts: [{ diameter: 0.024, length: 0.07, count: 1 }] },
        { name: 'Sustainer', bodyDiameter: 0.0248, bodyLength: 0.3, mmts: [{ diameter: 0.018, length: 0.07, count: 1 }] },
      ],
    }, Object.assign({ fileName: 'Beta.rkt' }, metric));

    built.rocket.stages.forEach(stage => expect(Object.keys(stage).sort()).toEqual(['mmts', 'name']));
    expect(built.rocket.bodyLength).toBe(423.8);
    expect(built.rocket.bodyLengthUnit).toBe('mm');
  });

  it('uses the file name when the design has no rocket name', function() {
    const built = rocketdesign.fromDesign({
      bodyDiameter: 0.024,
      cd: 0.5,
    }, Object.assign({ fileName: 'C:\\fakepath\\Estes Alpha III.ork' }, metric));

    expect(built.rocket.name).toBe('Estes Alpha III');
    expect(built.missing).toContain('dry weight');
    expect(built.missing).not.toContain('name');
  });

  it('writes the form mount onto the launch tube and leaves the other tubes', function() {
    const stages = [{
      name: 'Booster',
      mmts: [
        { mmtDiameter: 24, mmtDiameterUnit: 'mm', mmtLength: 100, mmtLengthUnit: 'mm', mmtCount: 2,
          mmtAft: 800, mmtAftUnit: 'mm', mmtOverhang: 3, mmtOverhangUnit: 'mm' },
        { mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 70, mmtLengthUnit: 'mm', mmtCount: 1 },
      ],
    }, {
      name: 'Sustainer',
      mmts: [{ mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: 70, mmtLengthUnit: 'mm', mmtCount: 1 }],
    }];
    const rocket = {
      mmtDiameter: 29,
      mmtDiameterUnit: 'mm',
      mmtLength: 100,
      mmtLengthUnit: 'mm',
      mmtCount: 2,
    };

    rocketdesign.applyImport(rocket, {
      name: 'Two.ork',
      format: 'OpenRocket',
      mimeType: 'application/x-openrocket',
      content: Buffer.from('hello').toString('base64'),
      mmrsimShareLink: 'https://mmrsim.mountainmanrockets.com/#d=1.abc',
      stages,
    });

    expect(rocket.designFile.format).toBe('OpenRocket');
    expect(rocket.designFile.content.toString()).toBe('hello');
    expect(rocket.designFile.mmrsimShareLink).toBe('https://mmrsim.mountainmanrockets.com/#d=1.abc');
    expect(rocket.stages[0].mmts[0].mmtDiameter).toBe(29);
    expect(rocket.stages[0].mmts[0].mmtCount).toBe(2);
    expect(rocket.stages[0].mmts[0].mmtAft).toBe(800);
    expect(rocket.stages[0].mmts[0].mmtOverhang).toBe(3);
    expect(rocket.stages[0].mmts[1].mmtDiameter).toBe(18);
    expect(rocket.stages[1].name).toBe('Sustainer');
    expect(stages[0].mmts[0].mmtDiameter).toBe(24);
  });

  it('keeps a submitted mount when the file had a stage and no tube', function() {
    const rocket = {
      mmtDiameter: 18,
      mmtDiameterUnit: 'mm',
      mmtLength: 70,
      mmtLengthUnit: 'mm',
      mmtCount: 1,
    };

    rocketdesign.applyImport(rocket, {
      name: 'Gamma.cdx1',
      format: 'RASAero II',
      mimeType: 'application/xml',
      content: Buffer.from('<RASAeroDocument/>'),
      stages: [{
        name: 'Sustainer',
        mmts: [],
      }],
    });

    expect(rocket.stages[0].name).toBe('Sustainer');
    expect(rocket.stages[0].mmts[0].mmtDiameter).toBe(18);
    expect(rocket.stages[0].mmts[0].mmtLength).toBe(70);
    expect(rocket.mmtDiameter).toBe(18);
  });

  it('stores the file without stages when the design has no tubes', function() {
    const rocket = {
      mmtDiameter: 24,
      mmtDiameterUnit: 'mm',
      mmtLength: 70,
      mmtLengthUnit: 'mm',
      mmtCount: 1,
    };

    rocketdesign.applyImport(rocket, {
      name: 'Gamma.cdx1',
      format: 'RASAero II',
      mimeType: 'application/xml',
      content: Buffer.from('<RASAeroDocument/>'),
      mmrsimShareLink: 'https://mmrsim.mountainmanrockets.com/#d=1.gamma',
    });

    expect(rocket.stages).toBeUndefined();
    expect(rocket.mmtDiameter).toBe(24);
    expect(rocket.designFile.name).toBe('Gamma.cdx1');
    expect(rocket.designFile.content.toString()).toBe('<RASAeroDocument/>');
    expect(rocket.designFile.mmrsimShareLink).toBe('https://mmrsim.mountainmanrockets.com/#d=1.gamma');
  });

  describe('odd readings', function() {
    it('nothing read asks for everything', function() {
      const built = rocketdesign.fromDesign(null);
      expect(built.rocket.public).toBe(true);
      expect(built.missing).toEqual(['name', 'body diameter', 'dry weight', 'motor mount diameter',
                                     'motor mount length', 'motor mount count', 'drag coefficient', 'guide length']);
    });

    it('skips empty tubes, keeps a tube with only a diameter or a length, and counts at least one', function() {
      const built = rocketdesign.fromDesign({
        name: 'X', bodyDiameter: 0.025, cd: 0.05,
        stages: [{ name: 'S', mmts: [null, {}, { diameter: 0.018 }, { length: 0.1, count: 0 }] }],
      }, metric);
      expect(built.rocket.stages[0].mmts).toEqual([
        { mmtDiameter: 18, mmtDiameterUnit: 'mm', mmtLength: undefined, mmtLengthUnit: 'mm', mmtCount: 1 },
        { mmtDiameter: undefined, mmtDiameterUnit: undefined, mmtLength: 100, mmtLengthUnit: 'mm', mmtCount: 1 },
      ]);
      // a Cd below 0.1 is not believable, so the form asks for it
      expect(built.rocket.cd).toBeUndefined();
      expect(built.missing).toContain('drag coefficient');
      expect(built.missing).toContain('motor mount length');
    });

    it('stages that are not a list are left out', function() {
      expect(rocketdesign.fromDesign({ name: 'X', stages: 'none' }, metric).rocket.stages).toBeUndefined();
    });
  });

  describe('prompt', function() {
    it('lists what is missing', function() {
      expect(rocketdesign.prompt()).toBeUndefined();
      expect(rocketdesign.prompt([])).toBeUndefined();
      expect(rocketdesign.prompt(['dry weight']))
        .toBe('The design file did not include the dry weight. Enter it to save the rocket.');
      expect(rocketdesign.prompt(['dry weight', 'guide length']))
        .toBe('The design file did not include the dry weight or guide length. Enter them to save the rocket.');
      expect(rocketdesign.prompt(['name', 'dry weight', 'guide length']))
        .toBe('The design file did not include the name, dry weight, or guide length. Enter them to save the rocket.');
    });
  });

  describe('applyImport', function() {
    it('nothing to apply', function() {
      expect(rocketdesign.applyImport(null, {})).toBeNull();
      const rocket = { name: 'A' };
      expect(rocketdesign.applyImport(rocket, null)).toBe(rocket);
      expect(rocketdesign.applyImport(rocket, { stages: [] })).toEqual({ name: 'A' });
    });

    it('stores the file from base64 with its share link', function() {
      const rocket = rocketdesign.applyImport({}, {
        name: 'a.ork', format: 'OpenRocket', mimeType: 'application/x-openrocket',
        content: Buffer.from('<openrocket/>').toString('base64'),
        mmrsimShareLink: 'https://mmrsim.mountainmanrockets.com/#d=1.x',
      });
      expect(rocket.designFile.content.toString()).toBe('<openrocket/>');
      expect(rocket.designFile.mmrsimShareLink).toBe('https://mmrsim.mountainmanrockets.com/#d=1.x');
    });

    it('leaves out an empty share link and a file missing its format', function() {
      let rocket = rocketdesign.applyImport({}, {
        name: 'a.ork', format: 'OpenRocket', mimeType: 'application/x-openrocket',
        content: Buffer.from('x'), mmrsimShareLink: '',
      });
      expect(rocket.designFile.mmrsimShareLink).toBeUndefined();
      expect(Buffer.isBuffer(rocket.designFile.content)).toBe(true);
      rocket = rocketdesign.applyImport({}, { name: 'a.ork', content: Buffer.from('x') });
      expect(rocket.designFile).toBeUndefined();
    });

    it('keeps the file stages when the form has no usable mount', function() {
      const rocket = rocketdesign.applyImport({ mmtDiameter: 18 }, {
        stages: [{ name: 'S', mmts: [{ mmtDiameter: 24, mmtLength: 70 }] }, null],
      });
      expect(rocket.stages).toEqual([
        { name: 'S', mmts: [{ mmtDiameter: 24, mmtLength: 70 }] },
        { name: null, mmts: [] },
      ]);
    });
  });

  describe('downloads', function() {
    it('attachmentName keeps only a safe file name', function() {
      expect(rocketdesign.attachmentName('folder/sub\\Alpha "II".ork')).toBe('Alpha II.ork');
      expect(rocketdesign.attachmentName('a\r\nb.ork')).toBe('ab.ork');
      expect(rocketdesign.attachmentName('folder/')).toBe('design');
      expect(rocketdesign.attachmentName(undefined)).toBe('design');
    });

    it('designFileUrl', function() {
      expect(rocketdesign.designFileUrl(null)).toBeUndefined();
      expect(rocketdesign.designFileUrl({ _id: 'r1' })).toBeUndefined();
      expect(rocketdesign.designFileUrl({ _id: 'r1', designFile: { name: ' ' } })).toBeUndefined();
      expect(rocketdesign.designFileUrl({ _id: 'r1', designFile: { name: 'My Rocket #2.ork' } }))
        .toBe('/mystuff/rocket/r1/design/My%20Rocket%20%232.ork');
    });
  });
});

function openrocketSingle() {
  return [
    '<openrocket version="1.10">',
    '<rocket>',
    '<name>Alpha</name>',
    '<subcomponents><stage>',
    '<name>Sustainer</name>',
    '<subcomponents>',
    '<nosecone><finish>normal</finish><aftradius>0.0124</aftradius></nosecone>',
    '<bodytube>',
    '<outerradius>0.0124</outerradius>',
    '<subcomponents><innertube>',
    '<length>0.07</length>',
    '<outerradius>0.0095</outerradius>',
    '<thickness>0.0005</thickness>',
    '<clusterconfiguration>double</clusterconfiguration>',
    '<motormount><overhang>0.003</overhang></motormount>',
    '</innertube></subcomponents>',
    '</bodytube>',
    '</subcomponents></stage></subcomponents>',
    '</rocket>',
    '<simulations><simulation><conditions>',
    '<launchrodlength>0.9144</launchrodlength>',
    '</conditions></simulation></simulations>',
    '</openrocket>',
  ].join('');
}

function openrocketStaged() {
  return [
    '<openrocket version="1.10">',
    '<rocket>',
    '<name>Two</name>',
    '<subcomponents>',
    '<stage>',
    '<name>Sustainer</name>',
    '<overridemass>0.2</overridemass>',
    '<overridesubcomponentsmass>true</overridesubcomponentsmass>',
    '<subcomponents><bodytube><outerradius>0.012</outerradius>',
    '<subcomponents><innertube>',
    '<length>0.07</length><outerradius>0.0095</outerradius><thickness>0.0005</thickness>',
    '<motormount><overhang>0</overhang></motormount>',
    '</innertube></subcomponents></bodytube></subcomponents>',
    '</stage>',
    '<stage>',
    '<name>Booster</name>',
    '<overridemass>0.3</overridemass>',
    '<overridesubcomponentsmass>true</overridesubcomponentsmass>',
    '<overridecd>0.55</overridecd>',
    '<overridesubcomponentscd>true</overridesubcomponentscd>',
    '<subcomponents><bodytube><finish>smooth</finish><outerradius>0.02</outerradius>',
    '<subcomponents><podset><instancecount>2</instancecount>',
    '<subcomponents><bodytube>',
    '<length>0.1</length><outerradius>0.0125</outerradius><thickness>0.0005</thickness>',
    '<motormount></motormount>',
    '</bodytube></subcomponents>',
    '</podset></subcomponents></bodytube></subcomponents>',
    '</stage>',
    '</subcomponents>',
    '</rocket>',
    '</openrocket>',
  ].join('');
}

function rasaero() {
  return [
    '<RASAeroDocument>',
    '<Name>Gamma</Name>',
    '<NoseCone>10 2.6 Tangent Ogive 0 0 Black</NoseCone>',
    '<BodyTube>30 2.6 0 0 0 0 0 10 Black</BodyTube>',
    '<Booster1BodyTube>18 2.2 0 0</Booster1BodyTube>',
    '<Surface>Smooth Paint</Surface>',
    '<LaunchSite><RodLength>6</RodLength></LaunchSite>',
    '</RASAeroDocument>',
  ].join('');
}

