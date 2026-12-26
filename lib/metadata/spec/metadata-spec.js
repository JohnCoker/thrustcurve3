"use strict";

const metadata = require('..');

describe("metadata", function() {

  describe("burnTimeGroups", function() {
    it("defined", function() {
      const g = metadata.burnTimeGroups;
      expect(g).toBeDefined();
      expect(Array.isArray(g)).toBe(true);
      expect(g.length).toBeGreaterThan(6);
    });
  });

  describe("burnTimeGroup", function() {
    it("invalid", function() {
      expect(metadata.burnTimeGroup()).toBeUndefined();
      expect(metadata.burnTimeGroup(null)).toBeUndefined();
      expect(metadata.burnTimeGroup(0/0)).toBeUndefined();
      expect(metadata.burnTimeGroup(0)).toBeUndefined();
    });
    it("1/4", function() {
      const g = metadata.burnTimeGroup(0.25);
      expect(g).toBeDefined();
      expect(g.nominal).toBe(0.25);
      expect(g.label).toBe('¼\u00A0s');
      expect(metadata.burnTimeGroup(0.1).nominal).toBe(0.25);
      expect(metadata.burnTimeGroup(0.29).nominal).toBe(0.25);
    });
    it("1/2", function() {
      const g = metadata.burnTimeGroup(0.5);
      expect(g).toBeDefined();
      expect(g.nominal).toBe(0.5);
      expect(g.label).toBe('½\u00A0s');
      expect(metadata.burnTimeGroup(0.4).nominal).toBe(0.5);
      expect(metadata.burnTimeGroup(0.59).nominal).toBe(0.5);
    });
    it("3/4", function() {
      const g = metadata.burnTimeGroup(0.75);
      expect(g).toBeDefined();
      expect(g.nominal).toBe(0.75);
      expect(g.label).toBe('¾\u00A0s');
      expect(metadata.burnTimeGroup(0.71).nominal).toBe(0.75);
      expect(metadata.burnTimeGroup(0.79).nominal).toBe(0.75);
    });
    it("1", function() {
      const g = metadata.burnTimeGroup(1.0);
      expect(g).toBeDefined();
      expect(g.nominal).toBe(1.0);
      expect(g.label).toBe('1\u00A0s');
      expect(metadata.burnTimeGroup(0.89).nominal).toBe(1.0);
      expect(metadata.burnTimeGroup(1.4).nominal).toBe(1.0);
    });
    it("3", function() {
      const g = metadata.burnTimeGroup(3.0);
      expect(g).toBeDefined();
      expect(g.nominal).toBe(3.0);
      expect(g.label).toBe('3\u00A0s');
      expect(metadata.burnTimeGroup(2.8).nominal).toBe(3.0);
      expect(metadata.burnTimeGroup(3.2).nominal).toBe(3.0);
    });
    it("7", function() {
      const g = metadata.burnTimeGroup(7.0);
      expect(g).toBeDefined();
      expect(g.nominal).toBe(7.0);
      expect(g.label).toBe('7\u00A0s+');
      expect(metadata.burnTimeGroup(6.9).nominal).toBe(7.0);
      expect(metadata.burnTimeGroup(7.1).nominal).toBe(7.0);
    });
    it("20", function() {
      const g = metadata.burnTimeGroup(20.0);
      expect(g).toBeDefined();
      expect(g.nominal).toBe(7.0);
      expect(g.label).toBe('7\u00A0s+');
    });
  });

  describe("search values that aren't strings", function() {
    it("numbers are text", function() {
      expect(metadata.toDesignation(1234)).toBe('1234');
      expect(metadata.toCommonName(6)).toBeUndefined();
      expect(metadata.toImpulseClass(5)).toBeUndefined();
    });
    ['toDesignation', 'toCommonName', 'toImpulseClass'].forEach(convert => {
      it("others are invalid for " + convert, function() {
        [true, {}, { $gt: '' }, [], ['C6', 'D12']].forEach(v => expect(metadata[convert](v)).toBeUndefined());
      });
    });
  });
  describe("toDesignation", function() {
    it("missing", function() {
      expect(metadata.toDesignation()).toBeUndefined();
    });
    it("empty", function() {
      expect(metadata.toDesignation('')).toBeUndefined();
    });
    it("C6", function() {
      expect(metadata.toDesignation('C6')).toBe('C6');
    });
    it("a3", function() {
      expect(metadata.toDesignation('a3')).toBe('A3');
    });
    it("micro maxx ii", function() {
      expect(metadata.toDesignation('micro maxx ii')).toBe('MICRO_MAXX_II');
    });
  });
  describe("toCommonName", function() {
    it("missing", function() {
      expect(metadata.toCommonName()).toBeUndefined();
    });
    it("empty", function() {
      expect(metadata.toCommonName('')).toBeUndefined();
    });
    it("C6", function() {
      expect(metadata.toCommonName('C6')).toBe('C6');
    });
    it("g80w", function() {
      expect(metadata.toCommonName('g80w')).toBe('G80');
    });
    it("41F36-11A", function() {
      expect(metadata.toCommonName('41F36-11A')).toBe('F36');
    });
    it("41-F36-11A", function() {
      expect(metadata.toCommonName('41-F36-11A')).toBe('F36');
    });
    it("fractional classes", function() {
      ['1/2A6', '1/2a6', '1/2A6-2', '1/2A6T'].forEach(s => expect(metadata.toCommonName(s)).toBe('1/2A6'));
      expect(metadata.toCommonName('1/4A3')).toBe('1/4A3');
      expect(metadata.toCommonName('1/8A0.3')).toBe('1/8A0.3');
    });
    it("not a common name", function() {
      ['1/2A', '1/3A6', '1/2B6', '/2A6', 'foo'].forEach(s => expect(metadata.toCommonName(s)).toBeUndefined());
    });
  });
  describe("isCommonName", function() {
    it("missing", function() {
      expect(metadata.isCommonName()).toBe(false);
    });
    it("empty", function() {
      expect(metadata.isCommonName('')).toBe(false);
    });
    it("C6", function() {
      expect(metadata.isCommonName('C6')).toBe(true);
    });
    it("g80w", function() {
      expect(metadata.isCommonName('g80w')).toBe(false);
    });
    it("g80", function() {
      expect(metadata.isCommonName('g80')).toBe(false);
    });
    it("G80", function() {
      expect(metadata.isCommonName('G80')).toBe(true);
    });
    it("41F36-11A", function() {
      expect(metadata.isCommonName('41F36-11A')).toBe(false);
    });
    it("fractional classes", function() {
      expect(metadata.isCommonName('1/2A6')).toBe(true);
      expect(metadata.isCommonName('1/2B6')).toBe(false);
    });
  });
  describe("toImpulseClass", function() {
    it("missing", function() {
      expect(metadata.toImpulseClass()).toBeUndefined();
    });
    it("empty", function() {
      expect(metadata.toImpulseClass('')).toBeUndefined();
    });
    it("C", function() {
      expect(metadata.toImpulseClass('C')).toBe('C');
    });
    it("1/2A", function() {
      expect(metadata.toImpulseClass('1/2A')).toBe('A');
    });
    it("k", function() {
      expect(metadata.toImpulseClass('k')).toBe('K');
    });
    it("Ω", function() {
      expect(metadata.toImpulseClass('Ω')).toBeUndefined();
    });
  });
  describe("isImpulseClass", function() {
    it("missing", function() {
      expect(metadata.isImpulseClass()).toBe(false);
    });
    it("empty", function() {
      expect(metadata.isImpulseClass('')).toBe(false);
    });
    it("C", function() {
      expect(metadata.isImpulseClass('C')).toBe(true);
    });
    it("1/2A", function() {
      expect(metadata.isImpulseClass('1/2A')).toBe(false);
    });
    it("k", function() {
      expect(metadata.isImpulseClass('k')).toBe(false);
    });
    it("Ω", function() {
      expect(metadata.isImpulseClass('Ω')).toBe(false);
    });
  });

  describe("Categories", function() {
    const c = metadata.Categories;
    it ("is array", function() {
      expect(c).toBeDefined();
      expect(Array.isArray(c)).toBe(true);
      expect(c.length).toBeGreaterThan(3);
    });
    it ("has labels", function() {
      for (let i = 0; i < c.length; i++)
	expect(typeof c[i].label).toBe('string');
    });
    it ("has values", function() {
      for (let i = 0; i < c.length; i++)
	expect(typeof c[i].value).toBe('string');
    });
    it ("has regex", function() {
      for (let i = 0; i < c.length; i++) {
	expect(typeof c[i].regex).toBe('object');
	expect(c[i].regex instanceof RegExp).toBe(true);
      }
    });
  });
  describe("toCategory", function() {
    it("missing", function() {
      expect(metadata.toCategory()).toBeUndefined();
    });
    it("empty", function() {
      expect(metadata.toCategory('')).toBeUndefined();
    });
    it("A", function() {
      const c = metadata.toCategory('A');
      expect(c).toBeDefined();
      expect(c.value).toBe('lpr');
    });
    it("M", function() {
      const c = metadata.toCategory('M');
      expect(c).toBeDefined();
      expect(c.value).toBe('hpr');
    });
    it("M, specific", function() {
      const c = metadata.toCategory('M', true);
      expect(c).toBeDefined();
      expect(c.value).toBe('l3');
    });
    it("Z", function() {
      expect(metadata.toCategory('Z')).toBeUndefined();
    });
  });

  describe("sample", function() {
    let cache;
    it("get", function() {
      cache = metadata.sample();
      expect(cache).toBeDefined();
    });
    it("manufacturers", function() {
      expect(cache.manufacturers.length).toBe(3);
      const e = cache.manufacturers.byName('Estes');
      expect(e).toBeDefined();
      expect(e._id).toBe('mfr000000000000000000002');
      expect(e.name).toBe('Estes Industries');
      expect(e.abbrev).toBe('Estes');
    });
    it("certOrgs", function() {
      expect(cache.certOrgs.length).toBe(2);
      const e = cache.certOrgs.byName('NAR');
      expect(e._id).toBe('org000000000000000000001');
      expect(e).toBeDefined();
      expect(e.name).toBe('National Association of Rocketry');
      expect(e.abbrev).toBe('NAR');
    });
    it("allMotors", function() {
      const all = cache.allMotors;
      expect(all).toBeDefined();
      expect(all.manufacturers.length).toBe(3);
      expect(all.certOrgs.length).toBe(2);
      expect(all.types).toEqual(["SU", "reload"]);
      expect(all.diameters.length).toBe(9);
      expect(all.impulseClasses.length).toBe(14);
    });
    it("availableMotors", function() {
      const avail = cache.availableMotors;
      expect(avail).toBeDefined();
      expect(avail.manufacturers.length).toBe(2);
      expect(avail.certOrgs.length).toBe(2);
      expect(avail.types).toEqual(["SU", "reload"]);
      expect(avail.diameters.length).toBe(9);
      expect(avail.impulseClasses.length).toBe(14);
    });
    it("missing name", function() {
      expect(cache.manufacturers.byName(null)).toBeUndefined();
      expect(cache.manufacturers.byName("No Such Co")).toBeUndefined();
      expect(cache.manufacturers.byName("No Such Co", true).name).toBe("Unknown");
      expect(cache.certOrgs.byName(null)).toBeUndefined();
      expect(cache.certOrgs.byName("No Such Org")).toBeUndefined();
      expect(cache.certOrgs.byName("No Such Org", true).name).toBe("Unknown");
    });
    it("names ignore case", function() {
      expect(cache.manufacturers.byName('estes').abbrev).toBe('Estes');
      expect(cache.manufacturers.byName('ESTES INDUSTRIES').abbrev).toBe('Estes');
      expect(cache.certOrgs.byName('nar').abbrev).toBe('NAR');
    });
    it("names prefer an exact match", function() {
      const { byName } = cache.manufacturers;
      const list = [{ name: 'First', abbrev: 'ab' }, { name: 'Second', abbrev: 'x', aliases: ['AB'] }];
      expect(byName.call(list, 'ab').name).toBe('First');
      expect(byName.call(list, 'AB').name).toBe('Second');
      expect(byName.call(list, 'Ab').name).toBe('First');
    });
    it("diametersMM", function() {
      const all = cache.allMotors;
      expect(all.diametersMM().length).toBe(9);
      expect(all.diametersMM()[0]).toBe('13');
    });
  });

  describe("parseSearchRange", function() {
    const parse = (given, options) => metadata.parseSearchRange(given, options);

    it("is undefined when nothing was given", function() {
      expect(parse(undefined)).toBeUndefined();
      expect(parse(' ')).toBeUndefined();
      expect(parse(['', ''])).toBeUndefined();
    });
    it("is null for a value that is not a positive number", function() {
      expect(parse('fast')).toBeNull();
      expect(parse('0')).toBeNull();
      expect(parse(['-1', ''])).toBeNull();
      expect(parse(['2', 'x'])).toBeNull();
    });
    it("reads a filled-in from field alone as a minimum", function() {
      expect(parse(['4', ''])).toEqual({ condition: { $gt: 3.96 }, shown: ['4', ''] });
    });
    it("reads a filled-in to field alone as a maximum", function() {
      expect(parse(['', '8'])).toEqual({ condition: { $lt: 8.08 }, shown: ['', '8'] });
    });
    it("reads both fields as a range, in either order", function() {
      const range = { condition: { $gt: 3.96, $lt: 8.08 }, shown: ['4', '8'] };
      expect(parse(['4', '8'])).toEqual(range);
      expect(parse(['8', '4'])).toEqual(range);
    });
    it("reads a lone value with > or < as a minimum or maximum", function() {
      expect(parse('>4')).toEqual({ condition: { $gt: 3.96 }, shown: ['4', ''] });
      expect(parse('< 8')).toEqual({ condition: { $lt: 8.08 }, shown: ['', '8'] });
    });
    it("reads a lone value as about it", function() {
      const range = parse('100');
      expect(range.shown).toEqual(['95', '105']);
      expect(range.condition.$gt).toBeCloseTo(94.05, 6);
      expect(range.condition.$lt).toBeCloseTo(106.05, 6);
    });
    it("reads a lone value as a maximum when asked", function() {
      expect(parse('45', { single: 'max' })).toEqual({ condition: { $lt: 45.45 }, shown: ['', '45'] });
    });
    it("converts to stored units and widens by the tolerance given", function() {
      const options = { toStored: n => n / 1000, tolerance: () => 0.0015 };
      const range = parse(['70', '95'], options);
      expect(range.shown).toEqual(['70', '95']);
      expect(range.condition.$gt).toBeCloseTo(0.0685, 6);
      expect(range.condition.$lt).toBeCloseTo(0.0965, 6);
    });
  });

  describe("parseSearchText", function() {
    const all = metadata.sample().allMotors;
    const parse = text => metadata.parseSearchText(text, all);

    it("finds nothing in empty text", function() {
      expect(parse(undefined)).toEqual({ criteria: {}, text: '' });
      expect(parse('  ')).toEqual({ criteria: {}, text: '' });
    });
    it("takes a manufacturer by name or abbreviation, in any case", function() {
      expect(parse('estes')).toEqual({ criteria: { manufacturer: 'Estes' }, text: '' });
      expect(parse('AEROTECH')).toEqual({ criteria: { manufacturer: 'AeroTech' }, text: '' });
      expect(parse('estes industries')).toEqual({ criteria: { manufacturer: 'Estes' }, text: '' });
      expect(parse('Kosdon TRM')).toEqual({ criteria: { manufacturer: 'Kosdon' }, text: '' });
    });
    it("takes a single letter as an impulse class", function() {
      expect(parse('c')).toEqual({ criteria: { impulseClass: 'C' }, text: '' });
      expect(parse('1/2A')).toEqual({ criteria: { impulseClass: 'A' }, text: '' });
    });
    it("takes a common name, dropping any delay", function() {
      expect(parse('d12')).toEqual({ criteria: { commonName: 'D12' }, text: '' });
      expect(parse('C6-5')).toEqual({ criteria: { commonName: 'C6' }, text: '' });
      expect(parse('A0.5')).toEqual({ criteria: { commonName: 'A0.5' }, text: '' });
      expect(parse('estes 1/2a6-2')).toEqual({ criteria: { manufacturer: 'Estes', commonName: '1/2A6' }, text: '' });
    });
    it("leaves a designation with a propellant letter to the text search", function() {
      expect(parse('G75J')).toEqual({ criteria: {}, text: 'G75J' });
    });
    it("takes a motor type", function() {
      expect(parse('reloads')).toEqual({ criteria: { type: 'reload' }, text: '' });
      expect(parse('SU')).toEqual({ criteria: { type: 'SU' }, text: '' });
    });
    it("takes a known diameter in millimeters", function() {
      expect(parse('29mm')).toEqual({ criteria: { diameter: '0.029' }, text: '' });
      expect(parse('38 mm')).toEqual({ criteria: { diameter: '0.038' }, text: '' });
      expect(parse('29')).toEqual({ criteria: {}, text: '29' });
      expect(parse('35mm')).toEqual({ criteria: {}, text: '35mm' });
    });
    it("combines several criteria", function() {
      expect(parse('aerotech c reloads')).toEqual({
        criteria: { manufacturer: 'AeroTech', impulseClass: 'C', type: 'reload' },
        text: '',
      });
      expect(parse('Estes C6-5')).toEqual({ criteria: { manufacturer: 'Estes', commonName: 'C6' }, text: '' });
    });
    it("leaves over the words it does not know and a second of a kind", function() {
      expect(parse('blue thunder 29mm')).toEqual({ criteria: { diameter: '0.029' }, text: 'blue thunder' });
      expect(parse('estes aerotech')).toEqual({ criteria: { manufacturer: 'Estes' }, text: 'aerotech' });
    });
  });

  describe("countClasses", function() {
    it("counts in order, without missing classes", function() {
      const motors = ['G', 'C', 'G', undefined].map(impulseClass => ({ impulseClass }));
      expect(metadata.countClasses(motors)).toEqual([{ letter: 'C', count: 1 }, { letter: 'G', count: 2 }]);
    });
    it("empty", function() {
      expect(metadata.countClasses([])).toEqual([]);
    });
  });

  describe("loading motors", function() {
    const motor = { _manufacturer: 'mfr1', _certOrg: 'org1', type: 'SU', diameter: 0.018, isAvailable: true };
    let manufacturer, certOrg, flushes, finds;

    function edit() {
      manufacturer = { _id: 'mfr1', name: 'New Name', abbrev: 'New', aliases: [] };
      certOrg = { _id: 'org1', name: 'New Org', abbrev: 'New' };
      metadata.flush();
    }

    // a request whose motor queries are overtaken by edits to the manufacturer and cert org
    function request() {
      const findMotors = cb => {
        finds++;
        if (flushes > 0) {
          flushes--;
          edit();
        }
        cb(null, [motor]);
      };
      const query = { sort: () => query, exec: findMotors };
      return {
        success: cb => (err, result) => cb(result),
        db: {
          Manufacturer: { find: (q, fields, options, cb) => cb(null, [manufacturer]) },
          CertOrg: { find: (q, fields, options, cb) => cb(null, [certOrg]) },
          Motor: { find: (q, fields, cb) => cb == null ? query : findMotors(cb) },
        },
      };
    }

    beforeEach(function() {
      metadata.flush();
      manufacturer = { _id: 'mfr1', name: 'Old Name', abbrev: 'Old', aliases: [] };
      certOrg = { _id: 'org1', name: 'Old Org', abbrev: 'Old' };
      flushes = 0;
      finds = 0;
    });
    afterEach(() => metadata.flush());

    it("flushed while loading all motors", function(done) {
      flushes = 1;
      metadata.get(request(), function(caches) {
        expect(caches.manufacturers.byId('mfr1').name).toBe('New Name');
        expect(caches.allMotors.manufacturers.map(m => m.name)).toEqual(['New Name']);
        expect(caches.certOrgs.byId('org1').name).toBe('New Org');
        expect(caches.allMotors.certOrgs.map(o => o.name)).toEqual(['New Org']);
        expect(caches.availableMotors.count).toBe(1);
        done();
      });
    });

    ['Manufacturer', 'CertOrg'].forEach(name => {
      it("flushed while loading " + name, function(done) {
        const req = request();
        const { find } = req.db[name];
        let finish;
        req.db[name].find = (q, fields, options, cb) => find(q, fields, options, (err, results) => {
          finish = () => cb(err, results);
        });
        metadata.get(req, function(caches) {
          expect(caches.manufacturers.byId('mfr1').name).toBe('New Name');
          expect(caches.certOrgs.byId('org1').name).toBe('New Org');
          expect(caches.allMotors.manufacturers.map(m => m.name)).toEqual(['New Name']);
          expect(finds).toBe(1);
          done();
        });

        // the old values have been read, but not yet returned
        req.db[name].find = find;
        edit();
        finish();
      });
    });

    it("flushed while loading matching motors", function(done) {
      const req = request();
      metadata.get(req, function() {
        flushes = 1;
        metadata.getMatchingMotors(req, { type: 'SU' }, function(match) {
          expect(match.count).toBe(1);
          expect(match.manufacturers.byName('Old').name).toBe('Old Name');
          done();
        });
      });
    });

    describe("for simultaneous requests", function() {
      let finish;

      // a request whose motor query waits for finish
      function slowRequest(success) {
        const req = request();
        const { find } = req.db.Motor;
        req.db.Motor.find = (q, fields, cb) => find(q, fields, (err, motors) => {
          finish = err => cb(err, motors);
        });
        if (success != null)
          req.success = success;
        return req;
      }

      it("shares one load", function() {
        const counts = [];
        for (let i = 0; i < 3; i++)
          metadata.getAllMotors(slowRequest(), all => counts.push(all.count));
        expect(counts).toEqual([]);
        finish();
        expect(counts).toEqual([1, 1, 1]);
        expect(finds).toBe(1);
      });

      it("continues each one through its own success function", function() {
        const order = [];
        ['first', 'second'].forEach(name => {
          const success = cb => (err, result) => {
            order.push(name);
            cb(result);
          };
          metadata.getAllMotors(slowRequest(success), () => order.push(name + ' loaded'));
        });
        finish();
        expect(order).toEqual(['first', 'first loaded', 'second', 'second loaded']);
      });

      it("reports a failure to all of them, and loads again next time", function() {
        const errors = [];
        const success = cb => (err, result) => err ? errors.push(err.message) : cb(result);
        for (let i = 0; i < 2; i++)
          metadata.getAllMotors(slowRequest(success), () => fail('loaded'));
        finish(new Error('no database'));
        expect(errors).toEqual(['no database', 'no database']);

        let count;
        metadata.getAllMotors(request(), all => { count = all.count; });
        expect(count).toBe(1);
      });
    });
  });
});
