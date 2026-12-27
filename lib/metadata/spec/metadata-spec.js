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
    const all = { ...metadata.sample().allMotors, names: new Set(['Estes D12', 'AeroTech G75']) };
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
    it("takes a two-letter alias in any case", function() {
      expect(parse('at k550')).toEqual({ criteria: { manufacturer: 'AeroTech', commonName: 'K550' }, text: '' });
      expect(parse('AT')).toEqual({ criteria: { manufacturer: 'AeroTech' }, text: '' });
    });
    it("takes a single letter as an impulse class, unless it is the alias of the maker of a motor named", function() {
      expect(parse('c')).toEqual({ criteria: { impulseClass: 'C' }, text: '' });
      expect(parse('A')).toEqual({ criteria: { impulseClass: 'A' }, text: '' });
      expect(parse('estes e')).toEqual({ criteria: { manufacturer: 'Estes', impulseClass: 'E' }, text: '' });
      expect(parse('e D12')).toEqual({ criteria: { manufacturer: 'Estes', commonName: 'D12' }, text: '' });
      expect(parse('d12-5 e')).toEqual({ criteria: { manufacturer: 'Estes', commonName: 'D12' }, text: '' });
      expect(parse('e E12')).toEqual({ criteria: { impulseClass: 'E', commonName: 'E12' }, text: '' });
      const withE12 = { ...all, names: new Set(['Estes E12']) };
      expect(metadata.parseSearchText('e E12', withE12)).toEqual({
        criteria: { manufacturer: 'Estes', commonName: 'E12' },
        text: '',
      });
      expect(parse('a d12')).toEqual({ criteria: { impulseClass: 'A', commonName: 'D12' }, text: '' });
      expect(parse('a g75j')).toEqual({ criteria: { manufacturer: 'AeroTech' }, text: 'g75j' });
      expect(parse('e pro38')).toEqual({ criteria: { impulseClass: 'E' }, text: 'pro38' });
      expect(parse('1/2A')).toEqual({ criteria: { impulseClass: 'A' }, text: '' });
    });
    it("takes a common name, dropping any delay", function() {
      expect(parse('d12')).toEqual({ criteria: { commonName: 'D12' }, text: '' });
      expect(parse('C6-5')).toEqual({ criteria: { commonName: 'C6' }, text: '' });
      expect(parse('A0.5')).toEqual({ criteria: { commonName: 'A0.5' }, text: '' });
      expect(parse('estes 1/2a6-2')).toEqual({ criteria: { manufacturer: 'Estes', commonName: '1/2A6' }, text: '' });
    });
    it("gives the whole word too if it has more than a delay", function() {
      expect(parse('h160-lb')).toEqual({ criteria: { commonName: 'H160' }, text: '', designation: 'H160-LB' });
      expect(parse('I195-16A')).toEqual({ criteria: { commonName: 'I195' }, text: '' });
      expect(parse('N1100-P')).toEqual({ criteria: { commonName: 'N1100' }, text: '' });
    });
    it("takes a letter after a common name as its propellant, unless it is an alias or the class", function() {
      expect(parse('g75 j')).toEqual({ criteria: { commonName: 'G75' }, text: '', designation: 'G75J' });
      expect(parse('G75 a')).toEqual({ criteria: { commonName: 'G75', manufacturer: 'AeroTech' }, text: '' });
      expect(parse('G75 g')).toEqual({ criteria: { commonName: 'G75', impulseClass: 'G' }, text: '' });
      expect(parse('G75-4 j')).toEqual({ criteria: { commonName: 'G75', impulseClass: 'J' }, text: '' });
    });
    it("takes a class and thrust apart as one name", function() {
      const commonName = text => parse(text).criteria.commonName;
      expect(commonName('f-15')).toBe('F15');
      expect(commonName('f  50')).toBe('F50');
      expect(commonName('C 6-5')).toBe('C6');
      expect(commonName('1/2a 6')).toBe('1/2A6');
      expect(parse('estes f-15')).toEqual({ criteria: { manufacturer: 'Estes', commonName: 'F15' }, text: '' });
      expect(parse('e d 12')).toEqual({ criteria: { manufacturer: 'Estes', commonName: 'D12' }, text: '' });
      expect(parse('g 80t-7')).toEqual({ criteria: {}, text: 'g80t-7' });
    });
    it("gives the class and size too if a class and thrust apart may be one", function() {
      const size = { impulseClass: 'K', diameter: 0.054 };
      expect(parse('k 54')).toEqual({ criteria: { commonName: 'K54' }, text: '', size });
      ['k54', 'k-54', 'k 54-14', 'k 55', 'a 10'].forEach(text => expect(parse(text).size).toBeUndefined());
    });
    it("does not join a class and something other than a thrust", function() {
      const classD38 = { criteria: { impulseClass: 'D', diameter: '0.038' }, text: '' };
      expect(parse('d 38mm')).toEqual(classD38);
      expect(parse('d 38 mm')).toEqual(classD38);
      expect(parse('k 76-6000')).toEqual({ criteria: { impulseClass: 'K' }, text: '76-6000' });
      expect(parse('J-326-LR')).toEqual({ criteria: {}, text: 'J-326-LR' });
    });
    it("does not join a class and the size of a case", function() {
      const parseWithCases = text => metadata.parseSearchText(text, { ...all, cases: [{ name: 'RMS-24/40' }] });
      expect(parseWithCases('e 24-40')).toEqual({ criteria: { impulseClass: 'E' }, text: '24-40' });
      expect(parseWithCases('e 24 40')).toEqual({ criteria: { impulseClass: 'E' }, text: '24 40' });
      expect(parseWithCases('e 24-4')).toEqual({ criteria: { commonName: 'E24' }, text: '' });
      expect(parseWithCases('e 24').criteria).toEqual({ commonName: 'E24' });
    });
    it("takes a P after a motor as plugged, not a manufacturer", function() {
      const aliased = [{ name: 'Apogee Components', abbrev: 'Apogee', aliases: ['P'] }];
      aliased.byName = all.manufacturers.byName;
      const parseWithAlias = text =>
        metadata.parseSearchText(text, { ...all, manufacturers: aliased, names: new Set(['Apogee C6']) });
      expect(parseWithAlias('M1939W P')).toEqual({ criteria: {}, text: 'M1939W-P' });
      expect(parseWithAlias('c 6 p')).toEqual({ criteria: { commonName: 'C6' }, text: '' });
      expect(parseWithAlias('p c6')).toEqual({ criteria: { manufacturer: 'Apogee', commonName: 'C6' }, text: '' });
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
    it("takes a name one edit from a manufacturer's as that, and says so", function() {
      const expectAeroTech = (text, typed) => expect(parse(text)).toEqual({
        criteria: { manufacturer: 'AeroTech', commonName: 'F26' },
        text: '',
        correction: { typed, name: 'AeroTech' },
      });
      expectAeroTech('AreoTech F26', 'AreoTech');
      expectAeroTech('f26 aerotec', 'aerotec');
      expectAeroTech('aerotechh f26', 'aerotechh');
      expectAeroTech('aeratech f26', 'aeratech');
      expectAeroTech('aero tech f26', 'aero tech');
      expect(parse('blue estse')).toEqual({
        criteria: { manufacturer: 'Estes' },
        text: 'blue',
        correction: { typed: 'estse', name: 'Estes' },
      });
    });
    it("does not guess at a manufacturer when unsure", function() {
      const expectLeft = (text, cache = all) =>
        expect(metadata.parseSearchText(text, cache)).toEqual({ criteria: {}, text });
      // two edits, an alias that is too short, and a digit
      expectLeft('aroteck');
      expectLeft('ess');
      expectLeft('estes1');
      // a word that motors have
      expectLeft('Estex', { ...all, words: new Set(['estex']) });
      // when one is named already
      expect(parse('estes areotech')).toEqual({ criteria: { manufacturer: 'Estes' }, text: 'areotech' });
    });
    it("takes a type with a dash typed as two words", function() {
      expect(parse('Single Use c6')).toEqual({ criteria: { type: 'SU', commonName: 'C6' }, text: '' });
      expect(parse('estes single')).toEqual({ criteria: { manufacturer: 'Estes' }, text: 'single' });
    });
    it("leaves over the words it does not know and a second of a kind", function() {
      expect(parse('blue thunder 29mm')).toEqual({ criteria: { diameter: '0.029' }, text: 'blue thunder' });
      expect(parse('reload hybrid')).toEqual({ criteria: { type: 'reload' }, text: 'hybrid' });
    });
    it("takes every manufacturer named", function() {
      const both = { criteria: { manufacturer: ['Estes', 'AeroTech'] }, text: '' };
      ['estes aerotech', 'Estes by AeroTech', 'estes AT estes'].forEach(text => expect(parse(text)).toEqual(both));
      expect(parse('estes estes')).toEqual({ criteria: { manufacturer: 'Estes' }, text: '' });
      const related = { ...all, relatedMfrs: new Set(['Estes by AeroTech']) };
      expect(metadata.parseSearchText('estes by AT', related))
        .toEqual({ criteria: { manufacturer: 'Estes', relatedMfr: 'AeroTech' }, text: '' });
      expect(metadata.parseSearchText('estes AT', related)).toEqual(both);
      expect(parse('estes by')).toEqual({ criteria: { manufacturer: 'Estes' }, text: 'by' });
    });
  });

  describe("ignoreUnknownWords", function() {
    const cache = {
      words: metadata.motorWords([{ designation: 'H550-ST', caseInfo: 'RMS-38/360', propellantInfo: 'Blue Thunder' }]),
    };
    const ignore = (text, criteria = {}) =>
      metadata.ignoreUnknownWords({ criteria, text }, cache, [{ name: 'Redline', flameColor: 'red' }, { name: 'C' }]);

    it("leaves out words that no motor has", function() {
      const criteria = { commonName: 'H550' };
      expect(ignore('motor', criteria)).toEqual({ criteria, text: '', ignored: 'motor' });
      expect(ignore('good BLUE motor')).toEqual({ criteria: {}, text: 'BLUE', ignored: 'good motor' });
    });
    it("keeps words of any field, colors and words with digits", function() {
      ['thunder', 'rms', 'st', 'red', 'F62XX', '76-6000', '???'].forEach(text =>
        expect(ignore(text, { impulseClass: 'H' })).toEqual({ criteria: { impulseClass: 'H' }, text }));
    });
    it("keeps them all if there would be nothing else to search for", function() {
      expect(ignore('good motor')).toEqual({ criteria: {}, text: 'good motor' });
      expect(ignore('')).toEqual({ criteria: {}, text: '' });
    });
  });

  describe("textCondition", function() {
    // whether a motor with this case and propellant matches the text, going by the condition
    const matches = (text, caseInfo, propellantInfo) => metadata.textCondition(text).$and.every(({ $or }) =>
      $or.some(f => f.caseInfo?.test(caseInfo) || f.propellantInfo?.test(propellantInfo)));

    it("requires every word, in any field and case", function() {
      expect(matches('blue thunder', '', 'Blue Thunder')).toBe(true);
      expect(matches('rms-38/120 blue', 'RMS-38/120', 'Blue Thunder')).toBe(true);
      expect(matches('blue lightning', '', 'Blue Thunder')).toBe(false);
    });
    it("takes any punctuation as the same", function() {
      expect(matches('76-6000', '76/6000', '')).toBe(true);
      expect(matches('75-6000', 'AMW 75-6000', '')).toBe(true);
      expect(matches('propellant+x', '', 'Propellant X')).toBe(true);
    });
    it("matches only whole words", function() {
      expect(matches('propellant x', 'SU 29x112', 'Rapid propellant')).toBe(false);
      expect(matches('76-600', '76/6000', '')).toBe(false);
    });
    it("takes a color as that of the flame too, unless it is in a propellant's name", function() {
      const propInfo = [
        { name: 'Blue Thunder', flameColor: 'blue' },
        { name: 'Super Thunder', flameColor: 'blue' },
        { name: 'Ice Blue', flameColor: 'blue-white' },
        { name: 'Redline', flameColor: 'red' },
        { name: 'Skidmark', smokeColor: 'black' },
      ];
      // the propellants with that color of flame for each word
      const flames = text => metadata.textCondition(text, propInfo).$and
        .map(({ $or }) => $or.flatMap(({ propellantInfo }) => propellantInfo?.$in || []));

      expect(flames('Blue')).toEqual([['Blue Thunder', 'Super Thunder', 'Ice Blue']]);
      expect(flames('rms red')).toEqual([[], ['Redline']]);
      expect(flames('blue thunder')).toEqual([[], []]);
      expect(flames('ice blue')).toEqual([[], []]);
      expect(flames('black')).toEqual([[]]);
      expect(flames('thunder')).toEqual([[]]);
    });
    it("is undefined without letters or digits", function() {
      expect(metadata.textCondition(undefined)).toBeUndefined();
      expect(metadata.textCondition('" - \\')).toBeUndefined();
    });
    it("is limited for a long text", function() {
      expect(metadata.textCondition('blue '.repeat(1000)).$and.length).toBe(20);
    });
  });

  describe("motorsByDesignation", function() {
    const motors = [
      { designation: 'H165R' },
      { designation: 'HP-J270W' },
      { designation: 'F42T/L' },
      { designation: '93G80-14A' },
      { designation: '7649M1290-P', altDesignation: '6349M1290-P' },
      { designation: 'K1103X' },
      { designation: 'K1103X-PS' },
      { designation: 'A0.6' },
    ];
    const find = text => metadata.motorsByDesignation({ text }, motors).map(m => m.designation);

    it("finds a whole designation, in any case", function() {
      expect(find('h165r')).toEqual(['H165R']);
      expect(find('93g80-14a')).toEqual(['93G80-14A']);
      expect(find('6349M1290-P')).toEqual(['7649M1290-P']);
    });
    it("ignores a delay or other part we don't have", function() {
      expect(find('H165R-14A')).toEqual(['H165R']);
      expect(find('F42T-4,8')).toEqual(['F42T/L']);
      expect(find('7649M1290-P-CL')).toEqual(['7649M1290-P']);
      expect(find('3G-7649M1290-P')).toEqual(['7649M1290-P']);
    });
    it("finds a designation with a prefix that was not typed", function() {
      expect(find('J270W-14A')).toEqual(['HP-J270W']);
    });
    it("prefers the most complete match", function() {
      expect(find('K1103X-PS')).toEqual(['K1103X-PS']);
      expect(find('K1103X-P')).toEqual(['K1103X', 'K1103X-PS']);
    });
    it("ignores words that name none, and finds one for each that does", function() {
      expect(find('DMS H165R-14A')).toEqual(['H165R']);
      expect(find('H165R J270W')).toEqual(['H165R', 'HP-J270W']);
    });
    it("takes a designation of the search only whole", function() {
      const findWhole = designation => metadata.motorsByDesignation({ designation }, motors).map(m => m.designation);
      expect(findWhole('H165R')).toEqual(['H165R']);
      expect(findWhole('H165R-14A')).toEqual([]);
    });
    it("does not match part of a name, or a delay alone", function() {
      expect(find('H165')).toEqual([]);
      expect(find('F70WT-14A')).toEqual([]);
      expect(find('A0x6')).toEqual([]);
      expect(find('blue thunder')).toEqual([]);
    });
  });

  describe("preferDesignation", function() {
    const motors = [{ _id: 1, designation: 'H165R', propellantInfo: 'Redline' }];
    const propInfo = [{ name: 'Redline', flameColor: 'red' }, { name: 'Classic', flameColor: 'yellow' }];
    // the query and contradicted words for a search of H motors
    const prefer = (text, found = motors) => {
      const query = { impulseClass: 'H', ...metadata.textCondition(text, propInfo) };
      let result;
      metadata.preferDesignation(query, { text }, propInfo, (_condition, _fields, cb) => cb(found),
        (preferred, contradicted) => { result = { isGiven: preferred === query, preferred, contradicted }; });
      return result;
    };

    it("is for the motors named, with the words they contradict", function() {
      const preferred = { impulseClass: 'H', _id: { $in: [1] } };
      expect(prefer('H165R-14A red')).toEqual({ isGiven: false, preferred, contradicted: [] });
      expect(prefer('H165R yellow')).toEqual({ isGiven: false, preferred, contradicted: ['yellow'] });
      expect(prefer('DMS H165R')).toEqual({ isGiven: false, preferred, contradicted: [] });
    });
    it("is the query as given if no motor is named", function() {
      expect(prefer('red')).toEqual(jasmine.objectContaining({ isGiven: true, contradicted: [] }));
      expect(prefer('H165R yellow', [])).toEqual(jasmine.objectContaining({ isGiven: true, contradicted: [] }));
    });
  });

  describe("designationCondition", function() {
    it("is only for text that may have a designation", function() {
      expect(metadata.designationCondition({})).toBeUndefined();
      expect(metadata.designationCondition({ text: 'blue thunder' })).toBeUndefined();
      expect(metadata.designationCondition({ text: '76-6000' })).toBeUndefined();
      expect(metadata.designationCondition({ text: 'H165R-14A' }).$or.length).toBe(2);
    });
    it("is limited for a long text", function() {
      const { $or } = metadata.designationCondition({ text: 'H165R '.repeat(1000) });
      expect($or[0].designation.$in.length).toBe(20);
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
