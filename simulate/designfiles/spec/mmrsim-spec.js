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
    body.notes = { analysis: ['The dry figures include a motor.'] };
    return designfiles.read(localReading({ cd: 0.55, cdInferred: false }), Buffer.from('<openrocket/>'), 'Alpha.ork', {
      key: 'test-key',
      fetch: function() {
        return Promise.resolve(jsonResponse(body));
      },
    }).then(result => {
      expect(result.mass).toBeCloseTo(0.07989);
      expect(result.mmrsimNotes).toEqual(['The dry figures include a motor.']);
    });
  });

  it('drops the notes when no figure came from MMRocket Sim', function() {
    const body = describedBody();
    body.analysis.dryMassKg = 0;
    body.analysis.cdEstimate.value = null;
    body.mounts = [];
    body.notes = { analysis: ['The dry figures include a motor.'] };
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
    const local = localReading({ mass: 0.085, cd: 0.55, cdInferred: false });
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
      referenceDiameterM: 0.025,
      dryMassKg: 0.07989,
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
