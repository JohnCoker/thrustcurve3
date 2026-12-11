'use strict';

// What each design file reader reports for files it cannot use, and the smaller
// readings it still makes of an odd file.

const zlib = require('zlib'),
      errors = require('../../../lib/errors'),
      designfiles = require('../');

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

function parse(format, data) {
  const error = errors.Collector();
  const result = designfiles.parseData(format, data, error);
  return { result, messages: error.errors.map(e => e.message), codes: error.errors.map(e => e.code) };
}

function rewrite(format, data) {
  const error = errors.Collector();
  const result = designfiles.withMotor(format, data, C6, error);
  return { result, messages: error.errors.map(e => e.message) };
}

function openrocket(inner, version) {
  return '<openrocket version="' + (version || '1.10') + '"><rocket><name>A</name>' +
         '<subcomponents><stage><name>S</name><subcomponents>' + inner +
         '</subcomponents></stage></subcomponents></rocket></openrocket>';
}

function mountTube(extra) {
  return '<bodytube><outerradius>0.0124</outerradius><subcomponents><innertube>' +
         '<length>0.07</length><outerradius>0.0095</outerradius><thickness>0.0005</thickness>' +
         (extra || '') + '<motormount/></innertube></subcomponents></bodytube>';
}

function rocksim(parts) {
  return '<RockSimDocument><DesignInformation><RocketDesign><Name>B</Name>' + parts +
         '</RocketDesign></DesignInformation></RockSimDocument>';
}

describe('designfiles bad files', function() {
  describe('OpenRocket', function() {
    it('missing data', function() {
      [null, '', Buffer.alloc(0)].forEach(data => {
        expect(parse('OpenRocket', data)).toEqual({
          result: undefined, messages: ['missing data'], codes: [errors.DATA_FILE_EMPTY],
        });
      });
    });

    it('not XML, gzip, or a zip archive', function() {
      ['hello', Buffer.from('hello')].forEach(data => {
        expect(parse('OpenRocket', data).messages).toEqual(['design file is not OpenRocket XML or a zip archive']);
      });
    });

    it('a broken gzip file', function() {
      expect(parse('OpenRocket', Buffer.from([0x1f, 0x8b, 1, 2, 3])).messages)
        .toEqual(['invalid gzip OpenRocket file']);
    });

    it('a zip archive it cannot read', function() {
      expect(parse('OpenRocket', Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0])).messages)
        .toEqual(['OpenRocket archive has no rocket.ork entry']);
    });

    it('another kind of XML document', function() {
      expect(parse('OpenRocket', '<RockSimDocument/>').messages)
        .toEqual(['design file is not an OpenRocket document']);
    });

    it('no rocket', function() {
      expect(parse('OpenRocket', '<openrocket version="1.10"></openrocket>').messages)
        .toEqual(['OpenRocket document has no rocket']);
    });

    it('no body diameter', function() {
      expect(parse('OpenRocket', openrocket('')).messages).toEqual(['OpenRocket design has no body diameter']);
    });

    it('a motor mount without a diameter and length is left out', function() {
      const { result, messages } = parse('OpenRocket', openrocket(
        '<bodytube><outerradius>0.0124</outerradius><subcomponents><innertube><motormount/></innertube>' +
        '</subcomponents></bodytube>'));
      expect(result.bodyDiameter).toBeCloseTo(0.0248, 6);
      expect(result.stages[0].mmts).toEqual([]);
      expect(messages).toEqual(['OpenRocket motor mount has no diameter and length']);
    });

    it('an unknown cluster configuration counts as one tube', function() {
      const { result, messages } = parse('OpenRocket', openrocket(mountTube('<clusterconfiguration>7-ring</clusterconfiguration>')));
      expect(result.stages[0].mmts.map(mmt => mmt.count)).toEqual([1]);
      expect(messages).toEqual(['unknown OpenRocket cluster configuration "7-ring"']);
    });

    it('an "auto" radius continues the part in front', function() {
      const { result, messages } = parse('OpenRocket', openrocket(
        '<nosecone><aftradius>0.0124</aftradius></nosecone>' +
        '<bodytube><radius>auto</radius><length>0.3</length><motormount/></bodytube>'));
      expect(messages).toEqual([]);
      expect(result.stages[0].mmts).toEqual([{ diameter: 0.0248, length: 0.3, count: 1 }]);
    });

    it('a byte order mark', function() {
      const { result, messages } = parse('OpenRocket', '﻿' + openrocket(mountTube()));
      expect(messages).toEqual([]);
      expect(result.name).toBe('A');
    });

    describe('withMotor', function() {
      it('another kind of document', function() {
        expect(rewrite('OpenRocket', '<foo/>')).toEqual({
          result: undefined, messages: ['design file is not an OpenRocket document'],
        });
      });

      it('no motor mount in the launch stage', function() {
        expect(rewrite('OpenRocket', openrocket('<bodytube><outerradius>0.0124</outerradius></bodytube>'))).toEqual({
          result: undefined, messages: ['OpenRocket design has no motor mount in the launch stage'],
        });
      });

      it('bad data', function() {
        expect(rewrite('OpenRocket', Buffer.from([0x1f, 0x8b, 1])).messages).toEqual(['invalid gzip OpenRocket file']);
      });

      it('a file with no configurations gets one', function() {
        const { result, messages } = rewrite('OpenRocket', openrocket(mountTube()));
        expect(messages).toEqual([]);
        const text = result.toString('utf8');
        // 1.8 and later list the stages that fly and when the motor lights
        expect(text).toMatch(/<motorconfiguration configid="[^"]+" default="true">\s*<stage number="0" active="true"\/>/);
        expect(text).toContain('<designation>C6</designation>');
        expect(parse('OpenRocket', result).messages).toEqual([]);
      });

      it('an old file gets a plain configuration', function() {
        const text = rewrite('OpenRocket', openrocket(mountTube(), '1.5')).result.toString('utf8');
        expect(text).toMatch(/<motorconfiguration configid="[^"]+" default="true"\/>/);
        expect(text).not.toContain('<stage number=');
      });

      it('a gzip file stays gzip', function() {
        const out = rewrite('OpenRocket', zlib.gzipSync(openrocket(mountTube()))).result;
        expect([out[0], out[1]]).toEqual([0x1f, 0x8b]);
        expect(zlib.gunzipSync(out).toString('utf8')).toContain('<designation>C6</designation>');
      });
    });
  });

  describe('RASAero II', function() {
    it('missing data', function() {
      expect(parse('RASAero II', '').messages).toEqual(['missing data']);
      expect(parse('RASAero II', Buffer.from('<RASAeroDocument/>')).messages).toEqual(['missing data']);
    });

    it('another kind of document', function() {
      expect(parse('RASAero II', '<foo/>').messages).toEqual(['design file is not a RASAero II document']);
    });

    it('no body diameter', function() {
      expect(parse('RASAero II', '<RASAeroDocument><Name>x</Name></RASAeroDocument>').messages)
        .toEqual(['RASAero design has no body diameter']);
    });

    it('withMotor', function() {
      expect(rewrite('RASAero II', Buffer.from('')).messages).toEqual(['missing data']);
      expect(rewrite('RASAero II', '<foo/>').messages).toEqual(['design file is not a RASAero II document']);
      expect(rewrite('RASAero II', '<RASAeroDocument><BodyTube>30 2.6 0 0</BodyTube>')).toEqual({
        result: undefined, messages: ['RASAero II document is not complete'],
      });
    });
  });

  describe('RockSim', function() {
    it('missing data', function() {
      expect(parse('RockSim', ' ').messages).toEqual(['missing data']);
    });

    it('another kind of document', function() {
      expect(parse('RockSim', '<foo/>').messages).toEqual(['design file is not a RockSim document']);
    });

    it('no rocket design', function() {
      expect(parse('RockSim', '<RockSimDocument><DesignInformation/></RockSimDocument>').messages)
        .toEqual(['RockSim document has no rocket design']);
    });

    it('no body diameter', function() {
      expect(parse('RockSim', rocksim('')).messages).toEqual(['RockSim design has no body diameter']);
    });

    it('a motor mount without a diameter and length is left out', function() {
      const { result, messages } = parse('RockSim', rocksim(
        '<Stage3Parts><BodyTube><OD>24.8</OD><Len>200</Len><IsMotorMount>1</IsMotorMount></BodyTube></Stage3Parts>'));
      expect(result.bodyDiameter).toBeCloseTo(0.0248, 6);
      expect(result.stages[0].mmts).toEqual([]);
      expect(messages).toEqual(['RockSim motor mount has no diameter and length']);
    });

    it('withMotor', function() {
      expect(rewrite('RockSim', Buffer.from(' ')).messages).toEqual(['missing data']);
      expect(rewrite('RockSim', '<foo/>').messages).toEqual(['design file is not a RockSim document']);
      expect(rewrite('RockSim', rocksim('<Stage3Parts><BodyTube><OD>24.8</OD></BodyTube></Stage3Parts>'))).toEqual({
        result: undefined, messages: ['RockSim design has no motor mount in the launch stage'],
      });
    });
  });

  describe('any format', function() {
    it('an unknown format', function() {
      expect(parse('WinRoc', 'x')).toEqual({
        result: undefined, messages: ['unknown design file format "WinRoc"'], codes: [errors.DATA_FILE_FORMAT],
      });
      expect(rewrite('WinRoc', 'x')).toEqual({
        result: undefined, messages: ['unable to add a motor to design file format "WinRoc"'],
      });
    });

    it('needs no error function', function() {
      expect(designfiles.parseData('WinRoc', 'x')).toBeUndefined();
      expect(designfiles.withMotor('WinRoc', 'x', C6)).toBeUndefined();
    });

    it('guessFormat', function() {
      expect(designfiles.guessFormat(Buffer.from([0x1f, 0x8b]))).toBe('OpenRocket');
      expect(designfiles.guessFormat(Buffer.from('﻿<openrocket>'))).toBe('OpenRocket');
      expect(designfiles.guessFormat(Buffer.from('<RockSimDocument>'))).toBe('RockSim');
      expect(designfiles.guessFormat(7)).toBeUndefined();
      expect(designfiles.guessFormat('<foo/>')).toBeUndefined();
    });
  });
});
