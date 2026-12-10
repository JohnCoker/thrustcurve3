'use strict';

const designfiles = require('../');

describe('designfiles MMRocket Sim', function() {
  const savedKey = process.env.MMRSIM_API_KEY;

  beforeEach(function() {
    spyOn(console, 'error');
  });

  afterEach(function() {
    if (savedKey === undefined)
      delete process.env.MMRSIM_API_KEY;
    else
      process.env.MMRSIM_API_KEY = savedKey;
  });

  it('returns null without calling out when MMRSIM_API_KEY is unset', function() {
    delete process.env.MMRSIM_API_KEY;
    let called = false;
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      fetch: function() {
        called = true;
        return Promise.resolve();
      },
    }).then(result => {
      expect(result).toBeNull();
      expect(called).toBe(false);
    });
  });

  it('returns null when the passed key is blank', function() {
    process.env.MMRSIM_API_KEY = 'present';
    let called = false;
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: '  ',
      fetch: function() {
        called = true;
        return Promise.resolve();
      },
    }).then(result => {
      expect(result).toBeNull();
      expect(called).toBe(false);
    });
  });

  it('returns null when the service does not answer', function() {
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      timeoutMs: 30,
      fetch: function(url, init) {
        return new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason));
        });
      },
    }).then(result => {
      expect(result).toBeNull();
    });
  });

  it('returns null on an error response', function() {
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve({
          ok: false,
          status: 503,
          headers: { get: () => 'application/json' },
          text: () => Promise.resolve('{"error":{"code":"KERNEL_UNAVAILABLE","message":"down"}}'),
        });
      },
    }).then(result => {
      expect(result).toBeNull();
    });
  });

  it('maps a describe response onto the local reader shape', function() {
    let request;
    return designfiles.describe(Buffer.from('<openrocket/>'), 'folder/Three stage.ork', {
      key: 'test-key',
      fetch: function(url, init) {
        request = { url: String(url), init };
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      expect(request.url).toBe(
        'https://api.mmrsim.mountainmanrockets.com/describe?filename=Three+stage.ork');
      expect(request.url).not.toContain('test-key');
      expect(request.init.method).toBe('POST');
      expect(request.init.headers.Authorization).toBe('Bearer test-key');
      expect(request.init.headers['User-Agent']).toBe(
        'thrustcurve-server/1.0 (+https://www.thrustcurve.org)');
      expect(result).toEqual({
        format: 'OpenRocket',
        mimeType: 'application/x-openrocket',
        name: 'Three-staged rocket',
        bodyDiameter: 0.025,
        mass: 0.07989,
        bodyLength: 0.56,
        cg: 0.316,
        cp: 0.4321,
        cd: 1.5298,
        cdInferred: true,
        mmrsimShareLink: 'https://mmrsim.mountainmanrockets.com/#d=1.secret',
        stages: [
          {
            name: 'Booster stage',
            mmts: [{ count: 1, diameter: 0.018 }],
          },
          {
            name: 'Sustainer',
            mmts: [{ count: 1, diameter: 0.018 }],
          },
        ],
      });
      expect(result.link).toBeUndefined();
      expect(result.fragment).toBeUndefined();
    });
  });

  it('returns the share link that opens the design', function() {
    const link = describedBody().link;
    return designfiles.designLink(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      expect(result).toEqual({ link });
    });
  });

  it('leaves the share link off when it is not from MMRocket Sim', function() {
    const body = describedBody();
    body.link = 'https://example.com/#d=1.nope';
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.mass).toBeCloseTo(0.07989);
      expect(result.mmrsimShareLink).toBeUndefined();
    });
  });

  it('returns null when the share link is not from MMRocket Sim', function() {
    const body = describedBody();
    body.link = 'https://example.com/#d=1.nope';
    return designfiles.designLink(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result).toEqual({ error: null, fileError: false });
    });
  });

  it('returns the code of a refused file so it is not sent again', function() {
    return designfiles.designLink(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(errorResponse(422, 'DESIGN_BUILD_FAILED'));
      },
    }).then(result => {
      expect(result).toEqual({ error: 'DESIGN_BUILD_FAILED', fileError: true });
    });
  });

  it('does not treat a busy service as a refused file', function() {
    return designfiles.designLink(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(errorResponse(503, 'KERNEL_BUSY'));
      },
    }).then(result => {
      expect(result).toEqual({ error: 'KERNEL_BUSY', fileError: false });
    });
  });

  it('logs the status and code of a failure without the key', function() {
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'secret-key',
      fetch: function() {
        return Promise.resolve(errorResponse(401, 'API_KEY_INVALID'));
      },
    }).then(result => {
      const logged = console.error.calls.allArgs().map(args => args[0]);
      expect(result).toBeNull();
      expect(logged.length).toBe(1);
      expect(logged[0]).toContain('HTTP 401 API_KEY_INVALID');
      expect(logged[0]).toContain('Alpha.ork');
      expect(logged[0]).not.toContain('secret-key');
    });
  });

  it('returns only the analysis notes', function() {
    const body = describedBody();
    body.notes = {
      import: { text: 'Loaded “Alpha”.\nMotor “C6” loaded as Estes C6.', severity: 'warn' },
      analysis: ['The dry figures include a motor the file could not separate.'],
      export: ['Motor selections were removed from the link.'],
    };
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.mmrsimNotes).toEqual([
        'The dry figures include a motor the file could not separate.',
      ]);
    });
  });

  it('has no notes when the response has no analysis notes', function() {
    const body = describedBody();
    body.notes = { import: { text: 'Loaded “Alpha”.', severity: 'info' }, analysis: [], export: [] };
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.mmrsimNotes).toBeUndefined();
    });
  });

  it('carries the notes when a figure came from MMRocket Sim', function() {
    const body = describedBody();
    body.notes = { analysis: ['The CP is the most forward over roll angles.'] };
    return designfiles.read(localReading({ cd: 0.55, cdInferred: false }), Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.mass).toBeCloseTo(0.07989);
      expect(result.mmrsimNotes).toEqual(['The CP is the most forward over roll angles.']);
    });
  });

  it('drops the notes when no figure came from MMRocket Sim', function() {
    const body = describedBody();
    body.analysis.dryMassKg = 0;
    body.analysis.dryCgM = null;
    body.analysis.cpM = null;
    body.analysis.cdEstimate.value = null;
    body.mounts = [];
    body.notes = { analysis: ['The CP is the most forward over roll angles.'] };
    const local = localReading({ cd: 0.55, cdInferred: false });
    delete local.stages[0].mmts[0].length;
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.mmrsimShareLink).toBe(describedBody().link);
      expect(result.mmrsimNotes).toBeUndefined();
    });
  });

  it('leaves out the dry mass and CG when they include a motor it could not back out', function() {
    const body = threeStageBody();
    body.notes = { analysis: [
      'A mass override in this file states that it includes a motor the import could not back out, ' +
      'so the dry mass and CG include that motor.',
    ] };
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.dryIncludesMotor).toBe(true);
      expect(result.mass).toBeUndefined();
      expect(result.cg).toBeUndefined();
      result.stages.forEach(stage => {
        expect(stage.mass).toBeUndefined();
        expect(stage.cg).toBeUndefined();
      });
      // the rest is not about the motor
      expect(result.cp).toBeCloseTo(0.4321);
      expect(result.cd).toBeCloseTo(1.5298);
      expect(result.stages[0].bodyLength).toBe(0.08);
      expect(result.stages[0].mmts[0].aft).toBe(0.56);
    });
  });

  it('shows why the dry mass and CG were left out even when nothing else is used', function() {
    const local = localReading({ cd: 0.55, cdInferred: false, cp: 0.4 });
    const body = describedBody();
    body.notes = { analysis: ['The dry figures include a motor the file could not separate.'] };
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.mass).toBeUndefined();
      expect(result.cg).toBeUndefined();
      expect(result.mmrsimNotes).toEqual(['The dry figures include a motor the file could not separate.']);
    });
  });

  it('keeps the dry mass and CG when a note mentions a motor for another reason', function() {
    const body = describedBody();
    body.notes = { analysis: ['No motor can be placed in the design: it has no motor mount.'] };
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.dryIncludesMotor).toBeUndefined();
      expect(result.mass).toBeCloseTo(0.07989);
      expect(result.cg).toBeCloseTo(0.316);
    });
  });

  describe('notes that the dry figures include a motor', function() {
    function withheld(note) {
      const body = describedBody();
      body.notes = { analysis: [note] };
      return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
        key: 'test-key',
        fetch: function() {
          return Promise.resolve(jsonResponse(body));
        },
      }).then(result => result.dryIncludesMotor === true);
    }

    [
      'The dry figures include a motor the file could not separate.',
      'The dry mass of 1.2 kg includes the motor.',
      'The dry mass and CG include motors the file could not separate.',
      'A mass override includes the motor, so the figures are off.',
      'Dry mass includes the custom motor.',
      'Mass override with motor installed.',
      'The dry mass and CG are with the motor loaded.',
      'The mass override is the loaded weight, with motor.',
    ].forEach(note => {
      it('withholds them for "' + note + '"', function() {
        return withheld(note).then(result => expect(result).toBe(true));
      });
    });

    [
      'The dry mass does not include the motor.',
      'The dry mass doesn\'t include any motor.',
      'Dry mass includes motor retainer and mount hardware.',
      'Dry mass excludes the motor; CG includes the motor mount.',
      'The motor includes its own delay. The dry mass is 1.2 kg.',
      'The dry mass is 1.2 kg; it was simulated with an F67 motor.',
      'Dry mass override without motor.',
      'Dry mass with motor mount hardware.',
      'The dry mass is not with the motor.',
    ].forEach(note => {
      it('keeps them for "' + note + '"', function() {
        return withheld(note).then(result => expect(result).toBe(false));
      });
    });
  });

  it('drops the file\'s own dry mass and CGs when its override includes a motor', function() {
    const local = localReading({
      mass: 0.25,
      cg: 0.3,
      stages: [{ name: 'Sustainer', mass: 0.25, cg: 0.3, bodyLength: 0.6,
                 mmts: [{ diameter: 0.018, length: 0.07, count: 1 }] }],
    });
    const body = describedBody();
    body.notes = { analysis: ['A mass override in this file states that it includes a motor, ' +
                              'so the dry mass and CG include that motor.'] };
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.mass).toBeUndefined();
      expect(result.cg).toBeUndefined();
      expect(result.stages[0].mass).toBeUndefined();
      expect(result.stages[0].cg).toBeUndefined();
      expect(result.stages[0].bodyLength).toBe(0.6);
      expect(local.mass).toBe(0.25);
      expect(result.mmrsimNotes.length).toBe(1);
    });
  });

  it('puts the launch mount and its stage first', function() {
    const body = describedBody();
    body.mounts = [
      { key: 'm1', stageIndex: 0, stageName: 'Core', diameterM: 0.029, maxMotorLengthM: null, count: 1 },
      { key: 'm2', stageIndex: 1, stageName: 'Strap-on', diameterM: 0.018, maxMotorLengthM: null, count: 4 },
    ];
    body.launchMount = 'm1';
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.stages.map(stage => stage.name)).toEqual(['Core', 'Strap-on']);
      expect(result.stages[0].mmts[0]).toEqual({ count: 1, diameter: 0.029, launch: true });
      expect(result.stages[1].mmts[0].launch).toBeUndefined();
    });
  });

  it('fills a missing dry weight and a Cd the file did not state', function() {
    const local = localReading({ cd: 0.6, cdInferred: true });
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      expect(result.name).toBe('Alpha');
      expect(result.bodyDiameter).toBe(0.025);
      expect(result.guideLength).toBe(0.9144);
      expect(result.stages).toBe(local.stages);
      expect(result.mass).toBeCloseTo(0.07989);
      expect(result.cd).toBeCloseTo(1.5298);
      expect(result.cdInferred).toBe(true);
      expect(result.mmrsimShareLink).toBe(describedBody().link);
    });
  });

  it('keeps a stated Cd and fills a missing dry weight', function() {
    const local = localReading({ cd: 0.55, cdInferred: false });
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      expect(result.cd).toBe(0.55);
      expect(result.cdInferred).toBe(false);
      expect(result.bodyDiameter).toBe(0.0248);
      expect(result.mass).toBeCloseTo(0.07989);
      expect(result.guideLength).toBe(0.9144);
      expect(result.stages).toBe(local.stages);
    });
  });

  it('does not call out when the file already has the figures MMRocket Sim returns', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false, cg: 0.3, cp: 0.4 });
    let called = false;
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        called = true;
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      expect(called).toBe(false);
      expect(result).toBe(local);
    });
  });

  it('fills a name and the motor mounts a file left out', function() {
    const local = {
      format: 'RASAero II',
      mimeType: 'application/xml',
      bodyDiameter: 0.069342,
      guideLength: 0.1016,
      cd: 0.3,
      cdInferred: true,
    };
    const body = describedBody();
    body.mounts[0].maxMotorLengthM = 0.07;
    body.mounts[1].maxMotorLengthM = 0.2;
    return designfiles.read(local, Buffer.from('<RASAeroDocument/>'), 'Show-off.cdx1', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.name).toBe('Three-staged rocket');
      expect(result.bodyDiameter).toBe(0.025);
      expect(result.guideLength).toBe(0.1016);
      expect(result.format).toBe('RASAero II');
      expect(result.mass).toBeCloseTo(0.07989);
      expect(result.cd).toBeCloseTo(1.5298);
      expect(result.cdInferred).toBe(true);
      expect(result.stages.map(stage => stage.name)).toEqual(['Booster stage', 'Sustainer']);
      expect(result.stages[0].mmts[0]).toEqual({ count: 1, diameter: 0.018, length: 0.2 });
      expect(result.stages[1].mmts[0]).toEqual({ count: 1, diameter: 0.018, length: 0.07 });
    });
  });

  it('fills a missing mount length and keeps the file diameter and count', function() {
    const local = localReading({ cd: 0.6, cdInferred: true });
    delete local.stages[0].mmts[0].length;
    const body = describedBody();
    body.mounts = [{
      stageIndex: 0,
      stageName: 'Sustainer',
      diameterM: 0.024,
      maxMotorLengthM: 0.2,
      count: 3,
    }];
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.stages[0].name).toBe('Sustainer');
      expect(result.stages[0].mmts).toEqual([
        { diameter: 0.018, count: 1, length: 0.2 },
      ]);
      expect(result.bodyDiameter).toBe(0.025);
    });
  });

  it('still calls when the file stated weight and Cd but no motor mount', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    delete local.stages;
    let called = false;
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        called = true;
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      expect(called).toBe(true);
      expect(result.mass).toBe(0.085);
      expect(result.cd).toBe(0.55);
      expect(result.cdInferred).toBe(false);
      expect(result.name).toBe('Alpha');
      expect(result.stages[0].name).toBe('Booster stage');
      expect(result.stages[0].mmts[0].diameter).toBe(0.018);
      expect(result.stages[0].mmts[0].length).toBeUndefined();
    });
  });

  it('keeps the file stage diameters, body lengths, and masses when the mounts come from the service', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    local.stages = [
      { name: 'Booster 1', bodyDiameter: 0.03, bodyLength: 0.2, mass: 0.02, mmts: [] },
      { name: 'Sustainer', bodyDiameter: 0.025, mmts: [] },
    ];
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      expect(result.stages.map(stage => stage.name)).toEqual(['Booster stage', 'Sustainer']);
      expect(result.stages[0].bodyDiameter).toBe(0.03);
      expect(result.stages[0].mass).toBe(0.02);
      expect(result.stages[0].bodyLength).toBe(0.2);
      expect(result.stages[0].mmts[0].diameter).toBe(0.018);
      expect(result.stages[1].bodyDiameter).toBe(0.025);
      expect(result.stages[1].mass).toBeUndefined();
    });
  });

  it('takes the service stages alone when the file without mounts has a different number', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    local.stages = [{ name: 'Sustainer', bodyDiameter: 0.025, bodyLength: 0.4, mmts: [] }];
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      // which file stage matches which service stage is unknown, so none is guessed
      expect(result.stages.map(stage => stage.name)).toEqual(['Booster stage', 'Sustainer']);
      result.stages.forEach(stage => {
        expect(stage.bodyDiameter).toBeUndefined();
        expect(stage.bodyLength).toBeUndefined();
      });
    });
  });

  it('keeps the file stage diameters when the service fills a mount length', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    local.stages[0].bodyDiameter = 0.0248;
    delete local.stages[0].mmts[0].length;
    const body = describedBody();
    body.mounts[1].maxMotorLengthM = 0.07;
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.stages).not.toBe(local.stages);
      expect(result.stages[0].mmts[0].length).toBe(0.07);
      expect(result.stages[0].bodyDiameter).toBe(0.0248);
    });
  });

  it('fills a missing body diameter from the reference diameter', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    delete local.bodyDiameter;
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      expect(result.bodyDiameter).toBe(0.025);
      expect(result.stages).toBe(local.stages);
      expect(result.mass).toBe(0.085);
      expect(result.cd).toBe(0.55);
    });
  });

  it('calls out for CG and CP when the file has every other figure', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(describedBody()));
      },
    }).then(result => {
      expect(result.mass).toBe(0.085);
      expect(result.cg).toBeCloseTo(0.316);
      expect(result.cp).toBeCloseTo(0.4321);
    });
  });

  it('maps stages, CG, CP, and mount positions', function() {
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Three stage.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(threeStageBody()));
      },
    }).then(result => {
      expect(result.cg).toBeCloseTo(0.316);
      expect(result.cp).toBeCloseTo(0.4321);
      expect(result.stages).toEqual([
        {
          name: 'Booster 2', bodyDiameter: 0.025, bodyLength: 0.08, mass: 0.0152, cg: 0.5207,
          mmts: [{ count: 1, diameter: 0.018, aft: 0.56, overhang: 0, launch: true }],
        },
        {
          name: 'Booster 1', bodyDiameter: 0.025, bodyLength: 0.08, mass: 0.0166, cg: 0.4499,
          mmts: [{ count: 1, diameter: 0.018, aft: 0.48, overhang: 0 }],
        },
        {
          name: 'Sustainer', bodyDiameter: 0.025, bodyLength: 0.4, mass: 0.0481, cg: 0.205,
          mmts: [{ count: 1, diameter: 0.018, aft: 0.4, overhang: 0.003 }],
        },
      ]);
    });
  });

  it('leaves out a position the service could not work out', function() {
    const body = threeStageBody();
    body.analysis.cpM = null;
    body.stages[0].dryCgM = null;
    body.mounts[0].aftM = null;
    body.mounts[0].motorOverhangM = null;
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Three stage.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.cp).toBeUndefined();
      expect(result.cg).toBeCloseTo(0.316);
      const sustainer = result.stages[2];
      expect(sustainer.cg).toBeUndefined();
      expect(sustainer.mass).toBeCloseTo(0.0481);
      expect(sustainer.mmts[0]).toEqual({ count: 1, diameter: 0.018 });
    });
  });

  it('keeps a stage without a motor mount and folds strap-ons into their stage', function() {
    const body = parallelBody();
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Parallel.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.stages.map(stage => stage.name)).toEqual(['Core Stage', 'Payload Fairing']);
      const core = result.stages[0];
      expect(core.mass).toBeCloseTo(0.2486 + 0.0383);
      expect(core.cg).toBeCloseTo((0.6799 * 0.2486 + 0.6314 * 0.0383) / (0.2486 + 0.0383));
      expect(core.mmts.map(mmt => mmt.count)).toEqual([1, 3]);
      expect(result.stages[1]).toEqual({
        name: 'Payload Fairing', bodyDiameter: 0.06, bodyLength: 0.2578, mass: 0.0509, cg: 0.1608, mmts: [],
      });
    });
  });

  it('does not add strap-ons to a stage mass that already includes them', function() {
    const body = parallelBody();
    body.stages[1].massIncludesStrapOns = true;
    body.stages[2].dryMassKg = null;
    body.stages[2].dryCgM = null;
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Parallel.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.stages[0].mass).toBe(0.2486);
      expect(result.stages[0].cg).toBe(0.6799);
    });
  });

  it('leaves out a stage mass and CG when a strap-on set has none', function() {
    const body = parallelBody();
    body.stages[2].dryMassKg = null;
    return designfiles.describe(Buffer.from('<openrocket/>'), 'Parallel.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.stages[0].mass).toBeUndefined();
      expect(result.stages[0].cg).toBeUndefined();
    });
  });

  it('fills stage masses, CGs, and mount positions the file left out when the stages line up', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    local.stages = [
      { name: 'Booster 2', bodyDiameter: 0.025, mmts: [{ diameter: 0.018, length: 0.07, count: 1 }] },
      { name: 'Booster 1', mass: 0.02, mmts: [{ diameter: 0.018, length: 0.07, count: 1 }] },
      { name: 'Sustainer', mmts: [{ diameter: 0.018, length: 0.078, count: 1, overhang: 0.01 }] },
    ];
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(threeStageBody()));
      },
    }).then(result => {
      expect(result.cg).toBeCloseTo(0.316);
      expect(result.stages[0].mass).toBeCloseTo(0.0152);
      expect(result.stages[0].cg).toBeCloseTo(0.5207);
      expect(result.stages[0].bodyLength).toBe(0.08);
      expect(result.stages[0].mmts[0]).toEqual({ diameter: 0.018, length: 0.07, count: 1, aft: 0.56, overhang: 0, launch: true });
      expect(result.stages[1].mass).toBe(0.02);
      expect(result.stages[1].cg).toBeCloseTo(0.4499);
      expect(result.stages[2].mmts[0].overhang).toBe(0.01);
      expect(result.stages[2].mmts[0].aft).toBe(0.4);
    });
  });

  it('fills mount positions but not stage measures when the stages do not line up', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(threeStageBody()));
      },
    }).then(result => {
      expect(result.stages.length).toBe(1);
      expect(result.stages[0].mass).toBeUndefined();
      expect(result.stages[0].cg).toBeUndefined();
      expect(result.stages[0].mmts[0].aft).toBe(0.56);
    });
  });

  it('takes a tube\'s position from the tube of its size, whatever the order', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    local.stages = [{ name: 'Core', mmts: [
      { diameter: 0.018, length: 0.07, count: 2 },
      { diameter: 0.029, length: 0.15, count: 1 },
    ] }];
    const body = describedBody();
    body.launchMount = 'core';
    body.mounts = [
      { key: 'core', stageIndex: 0, stageName: 'Core', diameterM: 0.029, maxMotorLengthM: 0.15, count: 1,
        aftM: 0.9, motorOverhangM: 0.01 },
      { key: 'pods', stageIndex: 0, stageName: 'Core', diameterM: 0.018, maxMotorLengthM: 0.07, count: 2,
        aftM: 0.8, motorOverhangM: 0 },
    ];
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.stages[0].mmts).toEqual([
        { diameter: 0.018, length: 0.07, count: 2, aft: 0.8, overhang: 0 },
        { diameter: 0.029, length: 0.15, count: 1, aft: 0.9, overhang: 0.01, launch: true },
      ]);
    });
  });

  it('fills positions only in the launch stage when the stages do not line up', function() {
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
    local.stages = [
      { name: 'Booster', mmts: [{ diameter: 0.018, length: 0.07, count: 1 }] },
      { name: 'Sustainer', mmts: [{ diameter: 0.018, length: 0.07, count: 1 }] },
    ];
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(threeStageBody()));
      },
    }).then(result => {
      expect(result.stages.length).toBe(2);
      expect(result.stages[0].mmts[0].aft).toBe(0.56);
      expect(result.stages[1].mmts[0].aft).toBeUndefined();
      expect(result.stages[1].mmts[0].overhang).toBeUndefined();
    });
  });

  it('keeps the local reading when the service does not answer in time', function() {
    const local = localReading({ cd: 0.6, cdInferred: true });
    return designfiles.read(local, Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      timeoutMs: 30,
      fetch: function(url, init) {
        return new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason));
        });
      },
    }).then(result => {
      expect(result).toBe(local);
    });
  });
});

function localReading(extra) {
  return Object.assign({
    format: 'OpenRocket',
    name: 'Alpha',
    bodyDiameter: 0.0248,
    guideLength: 0.9144,
    stages: [
      { name: 'Sustainer', mmts: [{ diameter: 0.018, length: 0.07, count: 1 }] },
    ],
  }, extra);
}

// the shape of a live response for "Three-stage rocket.ork", rounded
function threeStageBody() {
  const body = describedBody();
  body.stages = [
    { kind: 'stage', stageIndex: 0, name: 'Sustainer', count: 1, foreM: 0, lengthM: 0.4, maxDiameterM: 0.025,
      dryMassKg: 0.0481, dryCgM: 0.205, massIncludesStrapOns: false },
    { kind: 'stage', stageIndex: 1, name: 'Booster 1', count: 1, foreM: 0.4, lengthM: 0.08, maxDiameterM: 0.025,
      dryMassKg: 0.0166, dryCgM: 0.4499, massIncludesStrapOns: false },
    { kind: 'stage', stageIndex: 2, name: 'Booster 2', count: 1, foreM: 0.48, lengthM: 0.08, maxDiameterM: 0.025,
      dryMassKg: 0.0152, dryCgM: 0.5207, massIncludesStrapOns: false },
  ];
  body.launchMount = 'm3';
  body.mounts = [
    { key: 'm1', stageIndex: 0, stageName: 'Sustainer', diameterM: 0.018, maxMotorLengthM: null,
      aftM: 0.4, motorOverhangM: 0.003, count: 1 },
    { key: 'm2', stageIndex: 1, stageName: 'Booster 1', diameterM: 0.018, maxMotorLengthM: null,
      aftM: 0.48, motorOverhangM: 0, count: 1 },
    { key: 'm3', stageIndex: 2, stageName: 'Booster 2', diameterM: 0.018, maxMotorLengthM: null,
      aftM: 0.56, motorOverhangM: 0, count: 1 },
  ];
  return body;
}

// the shape of a live response for "Parallel Staging Example.ork", rounded;
// the strap-on set shares its core's stage index, and so do its mounts
function parallelBody() {
  const body = describedBody();
  body.stages = [
    { kind: 'stage', stageIndex: 0, name: 'Payload Fairing', count: 1, foreM: 0, lengthM: 0.2578,
      maxDiameterM: 0.06, dryMassKg: 0.0509, dryCgM: 0.1608, massIncludesStrapOns: false },
    { kind: 'stage', stageIndex: 1, name: 'Core Stage', count: 1, foreM: 0.2578, lengthM: 0.522,
      maxDiameterM: 0.048, dryMassKg: 0.2486, dryCgM: 0.6799, massIncludesStrapOns: false },
    { kind: 'strapOn', stageIndex: 1, name: 'Booster Set (Booster Stage)', count: 3, foreM: 0.4798, lengthM: 0.3,
      maxDiameterM: 0.02, dryMassKg: 0.0383, dryCgM: 0.6314, massIncludesStrapOns: false },
  ];
  body.launchMount = 'm1';
  body.mounts = [
    { key: 'm1', stageIndex: 1, stageName: 'Core Stage', diameterM: 0.047, maxMotorLengthM: null,
      aftM: 0.7798, motorOverhangM: 0, count: 1 },
    { key: 'm2', stageIndex: 1, stageName: 'Core Stage', diameterM: 0.018, maxMotorLengthM: null,
      aftM: 0.7798, motorOverhangM: 0, count: 3 },
  ];
  return body;
}

function errorResponse(status, code) {
  return {
    ok: false,
    status,
    headers: { get: () => 'application/json' },
    text: () => Promise.resolve(JSON.stringify({ error: { code, message: code } })),
  };
}

function jsonResponse(body) {
  return {
    ok: true,
    status: 200,
    headers: {
      get: function(name) {
        return String(name).toLowerCase() === 'content-type' ? 'application/json' : null;
      },
    },
    text: function() {
      return Promise.resolve(JSON.stringify(body));
    },
  };
}

function describedBody() {
  return {
    api: '1',
    name: 'Three-staged rocket',
    sourceFormat: 'ork',
    analysis: {
      lengthM: 0.56,
      referenceDiameterM: 0.025,
      dryMassKg: 0.07989,
      dryCgM: 0.316,
      cpM: 0.4321,
      cdEstimate: { value: 1.5298 },
    },
    mounts: [
      {
        key: 'm1',
        stageIndex: 0,
        stageName: 'Sustainer',
        diameterM: 0.018,
        maxMotorLengthM: null,
        count: 1,
      },
      {
        key: 'm2',
        stageIndex: 1,
        stageName: 'Booster stage',
        diameterM: 0.018,
        maxMotorLengthM: null,
        count: 1,
      },
    ],
    link: 'https://mmrsim.mountainmanrockets.com/#d=1.secret',
    fragment: '#d=1.secret',
  };
}
