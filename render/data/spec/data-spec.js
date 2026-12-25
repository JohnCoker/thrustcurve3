"use strict";

const errors = require('../../../lib/errors'),
      data = require('..'),
      XMLFormat = data.XMLFormat,
      JSONFormat = data.JSONFormat;

describe("data", function() {
  describe("XMLFormat", function() {
    describe("singular", function() {
      it("things", function() {
	expect(XMLFormat.singular('things')).toBe('thing');
      });
      it("thingies", function() {
	expect(XMLFormat.singular('thingies')).toBe('thingy');
      });
      it("thingses", function() {
	expect(XMLFormat.singular('thingses')).toBe('things');
      });
    });

    describe("empty", function() {
      let fmt;
      it("construct", function() {
	fmt = new XMLFormat({ root: "empty" });
      });
      it("close", function() {
	fmt.close();
      });
      it("type", function() {
	expect(fmt.type()).toBe('text/xml');
      });
      it("toString", function() {
	const s = fmt.toString().replace(/\n\s*/g, '');
	expect(s).toBe('<?xml version="1.0" encoding="UTF-8"?><empty></empty>');
      });
    });
    describe("element", function() {
      let fmt;
      it("construct", function() {
	fmt = new XMLFormat({ root: "element" });
      });
      it("element", function() {
	expect(fmt.element('place', { name: 'Somewhere', abbrev: 'Where' })).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/^<\?[^>]+>/, '').replace(/\n\s*/g, '');
	expect(s).toBe('<element><place abbrev="Where">Somewhere</place></element>');
      });
    });
    describe("elementFull", function() {
      let fmt;
      it("construct", function() {
	fmt = new XMLFormat({ root: "element" });
      });
      it("elementFull", function() {
	expect(fmt.elementFull('place', { name: 'Somewhere', abbrev: 'Where' })).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/^<\?[^>]+>/, '').replace(/\n\s*/g, '');
	expect(s).toBe('<element><place><name>Somewhere</name><abbrev>Where</abbrev></place></element>');
      });
    });
    describe("elementList", function() {
      let fmt;
      it("construct", function() {
	fmt = new XMLFormat({ root: "element-list" });
      });
      it("elementList", function() {
	expect(fmt.elementList('the-things', [ 'one', 'two', 'three' ])).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/^<\?[^>]+>/, '').replace(/\n\s*/g, '');
	expect(s).toBe('<element-list>' +
                        '<the-things>' +
                         '<the-thing>one</the-thing>' +
                         '<the-thing>two</the-thing>' +
                         '<the-thing>three</the-thing>' +
                        '</the-things>' +
                       '</element-list>');
      });
    });
    describe("elementListFull", function() {
      let fmt;
      it("construct", function() {
	fmt = new XMLFormat({ root: "element-list" });
      });
      it("elementListFull", function() {
	expect(fmt.elementListFull('the-things', [
          { 'the-name': 'one', x: 1 }, { 'the-name': 'two', x: 2 }, { 'the-name': 'three', x: 3 }
        ])).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/^<\?[^>]+>/, '').replace(/\n\s*/g, '');
	expect(s).toBe('<element-list>' +
                        '<the-things>' +
                         '<the-thing><the-name>one</the-name><x>1</x></the-thing>' +
                         '<the-thing><the-name>two</the-name><x>2</x></the-thing>' +
                         '<the-thing><the-name>three</the-name><x>3</x></the-thing>' +
                        '</the-things>' +
                       '</element-list>');
      });
    });
    describe("elementListFull extra", function() {
      let fmt;
      it("construct", function() {
	fmt = new XMLFormat({ root: "element-list" });
      });
      it("elementListFull", function() {
	expect(fmt.elementListFull('the-things', [
          { 'the-name': 'one', x: 1 }, { 'the-name': 'two', x: 2 }, { 'the-name': 'three', x: 3 }
        ], { 'thing-count': 3 })).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/^<\?[^>]+>/, '').replace(/\n\s*/g, '');
	expect(s).toBe('<element-list>' +
                        '<the-things>' +
                         '<the-thing><the-name>one</the-name><x>1</x></the-thing>' +
                         '<the-thing><the-name>two</the-name><x>2</x></the-thing>' +
                         '<the-thing><the-name>three</the-name><x>3</x></the-thing>' +
                         '<thing-count>3</thing-count>' +
                        '</the-things>' +
                       '</element-list>');
      });
    });
    describe("elementListFull child name", function() {
      let fmt;
      it("construct", function() {
	fmt = new XMLFormat({ root: "element-list" });
      });
      it("elementListFull", function() {
	expect(fmt.elementListFull('the-things', 'thang', [
          { 'the-name': 'one', x: 1 }, { 'the-name': 'two', x: 2 }, { 'the-name': 'three', x: 3 }
        ], { 'thing-count': 3 })).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/^<\?[^>]+>/, '').replace(/\n\s*/g, '');
	expect(s).toBe('<element-list>' +
                        '<the-things>' +
                         '<thang><the-name>one</the-name><x>1</x></thang>' +
                         '<thang><the-name>two</the-name><x>2</x></thang>' +
                         '<thang><the-name>three</the-name><x>3</x></thang>' +
                         '<thing-count>3</thing-count>' +
                        '</the-things>' +
                       '</element-list>');
      });
    });
    describe("lengthList", function() {
      let fmt;
      it("construct", function() {
	fmt = new XMLFormat({ root: "length-list" });
      });
      it("lengthList", function() {
	expect(fmt.lengthList('lengths', [ 0.006, 0.0105, 0.018001, 0.02399999 ])).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/^<\?[^>]+>/, '').replace(/\n\s*/g, '');
	expect(s).toBe('<length-list><lengths><length>6</length><length>10.5</length><length>18</length><length>24</length></lengths></length-list>');
      });
    });
  });

  describe("JSONFormat", function() {
    describe("camelCase", function() {
      it("thing", function() {
	expect(JSONFormat.camelCase('thing')).toBe('thing');
      });
      it("the-thing", function() {
	expect(JSONFormat.camelCase('the-thing')).toBe('theThing');
      });
      it("one-more-thing", function() {
	expect(JSONFormat.camelCase('one-more-thing')).toBe('oneMoreThing');
      });
    });

    describe("kebabCase", function() {
      it("thing", function() {
	expect(JSONFormat.kebabCase('thing')).toBe('thing');
      });
      it("theThing", function() {
	expect(JSONFormat.kebabCase('theThing')).toBe('the-thing');
      });
      it("oneMoreThing", function() {
	expect(JSONFormat.kebabCase('oneMoreThing')).toBe('one-more-thing');
      });
      it("getThingUUID", function() {
        expect(JSONFormat.kebabCase('getThingUUID')).toBe('get-thing-uuid');
      });
    });

    describe("value", function() {
      it("undefined", function() {
	expect(JSONFormat.value()).toBe(null);
      });
      it("null", function() {
	expect(JSONFormat.value(null)).toBe(null);
      });
      it("'foo'", function() {
	expect(JSONFormat.value('foo')).toBe('foo');
      });
      it("real", function() {
	expect(JSONFormat.value(11.1)).toBe(11.1);
      });
      it("fraction", function() {
	expect(JSONFormat.value(0.11)).toBe(0.11);
      });
      it("int", function() {
	expect(JSONFormat.value(11)).toBe(11);
      });
      it("NaN", function() {
	expect(JSONFormat.value(0/0)).toBe(null);
      });
      it("date", function() {
	expect(JSONFormat.value(new Date('2016-03-26T18:51:30Z'))).toBe('2016-03-26');
      });
    });

    describe("empty", function() {
      let fmt;
      it("construct", function() {
	fmt = new JSONFormat();
      });
      it("close", function() {
	fmt.close();
      });
      it("type", function() {
	expect(fmt.type()).toBe('application/json');
      });
      it("toString", function() {
	const s = fmt.toString().replace(/\n\s*/g, '');
	expect(s).toBe('{}');
      });
    });
    describe("element", function() {
      let fmt;
      it("construct", function() {
	fmt = new JSONFormat();
      });
      it("element", function() {
	expect(fmt.element('place', { name: 'Somewhere', abbrev: 'Where' })).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/\n\s*/g, '').replace(/ *: +/g, ':');
	expect(s).toBe('{"place":{"name":"Somewhere","abbrev":"Where"}}');
      });
    });
    describe("elementFull", function() {
      let fmt;
      it("construct", function() {
	fmt = new JSONFormat();
      });
      it("elementFull", function() {
	expect(fmt.elementFull('place', { name: 'Somewhere', abbrev: 'Where' })).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/\n\s*/g, '').replace(/ *: +/g, ':');
	expect(s).toBe('{"place":{"name":"Somewhere","abbrev":"Where"}}');
      });
    });
    describe("elementList", function() {
      let fmt;
      it("construct", function() {
	fmt = new JSONFormat();
      });
      it("elementList", function() {
	expect(fmt.elementList('the-things', [ 'one', 'two', 'three' ])).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/\n\s*/g, '').replace(/ *: +/g, ':');
	expect(s).toBe('{"theThings":["one","two","three"]}');
      });
    });
    describe("elementListFull", function() {
      let fmt;
      it("construct", function() {
	fmt = new JSONFormat({ root: "element-list" });
      });
      it("elementListFull", function() {
	expect(fmt.elementListFull('the-things', [
          { 'the-name': 'one', x: 1 }, { 'the-name': 'two', x: 2 }, { 'the-name': 'three', x: 3 }
        ])).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/\n\s*/g, '');
	expect(s).toBe('{"theThings": [' +
                       '{"theName": "one","x": 1},' +
                       '{"theName": "two","x": 2},' +
                       '{"theName": "three","x": 3}' +
                      ']}');
      });
    });
    describe("elementListFull extra", function() {
      let fmt;
      it("construct", function() {
	fmt = new JSONFormat({ root: "element-list" });
      });
      it("elementListFull", function() {
	expect(fmt.elementListFull('the-things', [
          { 'the-name': 'one', x: 1 }, { 'the-name': 'two', x: 2 }, { 'the-name': 'three', x: 3 }
        ], { 'thing-count': 3 })).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/\n\s*/g, '');
	expect(s).toBe('{' +
                       '"theThings": [' +
                       '{"theName": "one","x": 1},' +
                       '{"theName": "two","x": 2},' +
                       '{"theName": "three","x": 3}' +
                       '],' +
                       '"thingCount": 3' +
                       '}');
      });
    });
    describe("lengthList", function() {
      let fmt;
      it("construct", function() {
	fmt = new JSONFormat();
      });
      it("lengthList", function() {
	expect(fmt.lengthList('lengths', [ 0.006, 0.0105, 0.018001, 0.02399999 ])).toBe(true);
      });
      it("close", function() {
	fmt.close();
      });
      it("toString", function() {
	const s = fmt.toString().replace(/\n\s*/g, '').replace(/ *: +/g, ':');
	expect(s).toBe('{"lengths":[6,10.5,18,24]}');
      });
    });
  });

  describe("shared", function() {
    function twoErrors() {
      const errs = errors.Collector();
      errs(errors.INVALID_QUERY, 'one');
      errs(errors.INVALID_QUERY, 'two');
      return errs;
    }

    function fakeResponse() {
      const calls = [];
      return {
        calls,
        status(c) { calls.push(['status', c]); return this; },
        type(t) { calls.push(['type', t]); return this; },
        set(k, v) { calls.push(['set', k, v]); return this; },
        send(b) { calls.push(['send', b]); return this; },
      };
    }

    it("error with nothing to report", function() {
      [new XMLFormat({ root: 'r' }), new JSONFormat()].forEach(fmt => {
        expect(fmt.error(null)).toBe(false);
        expect(fmt.error(errors.Collector())).toBe(false);
      });
    });

    it("error joins messages in XML", function() {
      const fmt = new XMLFormat({ root: 'r' });
      expect(fmt.error(twoErrors())).toBe(true);
      expect(fmt.toString()).toContain('<error>one\ntwo</error>');
    });

    it("error joins messages in JSON", function() {
      const fmt = new JSONFormat();
      expect(fmt.error(twoErrors())).toBe(true);
      expect(JSON.parse(fmt.toString())).toEqual({ error: 'one\ntwo' });
    });

    it("error reports warnings, alone or with errors", function() {
      const warned = errors.Collector();
      errors.warn(warned, 1, 'careful');
      const fmt = new JSONFormat();
      expect(fmt.error(warned)).toBe(true);
      expect(JSON.parse(fmt.toString())).toEqual({ error: 'careful' });

      const both = errors.Collector();
      both(1, 'one');
      errors.warn(both, 1, 'careful');
      const xml = new XMLFormat({ root: 'r' });
      expect(xml.error(both)).toBe(true);
      expect(xml.toString()).toContain('<error>one\ncareful</error>');
    });

    it("isJSON and isXML", function() {
      const xml = new XMLFormat(), json = new JSONFormat();
      expect([xml.isXML(), xml.isJSON()]).toEqual([true, false]);
      expect([json.isXML(), json.isJSON()]).toEqual([false, true]);
    });

    it("send", function() {
      const json = new JSONFormat();
      json.element('a', 1);
      const res = fakeResponse();
      json.send(res);
      expect(res.calls).toEqual([
        ['type', 'application/json'],
        ['set', 'X-Robots-Tag', 'noindex'],
        ['send', json.toString()],
      ]);
    });

    it("send failed", function() {
      const xml = new XMLFormat({ root: 'r' });
      const res = fakeResponse();
      xml.send(res, true);
      expect(res.calls[0]).toEqual(['status', 400]);
      expect(res.calls[1]).toEqual(['type', 'text/xml']);
      expect(res.calls[3][1]).toContain('<r');
    });

    it("singular of criteria", function() {
      expect(XMLFormat.singular('criteria')).toBe('criterion');
    });
  });

  describe("XMLFormat more", function() {
    it("root with schema", function() {
      const fmt = new XMLFormat();
      fmt.root('search-response', '2015/searchResponse');
      const s = fmt.toString();
      expect(s).toContain('xmlns="http://www.thrustcurve.org/2015/searchResponse"');
      expect(s).toContain('xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"');
      expect(s).toContain('xsi:schemaLocation="http://www.thrustcurve.org/2015/searchResponse ' +
                          'http://www.thrustcurve.org/2015/search-response.xsd"');
    });

    it("root with a schema not named like a response", function() {
      const s = new XMLFormat();
      s.root('r', 'other');
      expect(s.toString()).not.toContain('schemaLocation');
    });

    it("only one root", function() {
      const fmt = new XMLFormat({ root: 'r' });
      expect(() => fmt.root('again')).toThrowError('XML document already has a root (r).');
    });

    it("element with attributes, skipping blanks", function() {
      const fmt = new XMLFormat({ root: 'r' });
      expect(fmt.element('w', { value: 5, unit: 'g', skip: null, empty: '' })).toBe(true);
      expect(fmt.element('none', null)).toBe(false);
      fmt.element('inf', Infinity);
      const s = fmt.toString();
      expect(s).toContain('<w unit="g">5</w>');
      expect(s).toContain('<inf/>');
      expect(s).not.toContain('<none');
    });

    it("element with a date", function() {
      const fmt = new XMLFormat({ root: 'r' });
      expect(fmt.element('updated-on', new Date('2026-01-02T05:00:00Z'))).toBe(true);
      expect(fmt.toString()).toContain('<updated-on>2026-01-02</updated-on>');
      const json = new JSONFormat();
      json.element('updated-on', new Date('2026-01-02T05:00:00Z'));
      expect(JSON.parse(json.toString())).toEqual({ updatedOn: '2026-01-02' });
    });

    it("elementList empty unless forced", function() {
      const fmt = new XMLFormat({ root: 'r' });
      expect(fmt.elementList('things', [])).toBe(false);
      expect(fmt.elementList('things', null)).toBe(false);
      expect(fmt.elementList('forced', null, true)).toBe(true);
      expect(fmt.lengthList('lengths', [])).toBe(false);
      expect(fmt.lengthList('forced-lengths', null, true)).toBe(true);
      expect(fmt.toString()).toContain('<forced/>');
      expect(fmt.toString()).toContain('<forced-lengths/>');
    });

    it("elementListFull nests arrays and formats dates", function() {
      const fmt = new XMLFormat({ root: 'r' });
      fmt.elementListFull('criteria', [{
        a: 1, rows: [{ c: 2 }], empty: [], on: new Date('2026-01-02T05:00:00Z'),
      }], { total: 3, skip: null }, true);
      fmt.elementListFull('things', null, { total: 0 });
      const s = fmt.toString().replace(/\n\s*/g, '');
      expect(s).toContain('<criteria total="3"><criterion><a>1</a><rows><row><c>2</c></row></rows>' +
                          '<empty/><on>2026-01-02</on></criterion></criteria>');
      expect(s).toContain('<things><total>0</total></things>');
    });

    it("value", function() {
      expect(XMLFormat.value(null)).toBeNull();
      expect(XMLFormat.value(NaN)).toBeNull();
      expect(XMLFormat.value(new Date('2026-01-02T23:00:00Z'))).toBe('2026-01-02');
      expect(XMLFormat.value([1, NaN, { a: Infinity, b: 's' }])).toEqual(['1', null, { a: null, b: 's' }]);
      expect(XMLFormat.value(true)).toBe('true');
    });
  });

  describe("JSONFormat more", function() {
    it("source URL", function() {
      const fmt = new JSONFormat();
      fmt.element('a', 1);
      fmt.sourceURL('https://www.thrustcurve.org/api/v1/search.json');
      expect(JSON.parse(fmt.toString())).toEqual({
        a: 1,
        source_url: 'https://www.thrustcurve.org/api/v1/search.json',
      });
    });

    it("nested values are camelCased and blanks dropped", function() {
      const fmt = new JSONFormat();
      fmt.element('w', {
        value: 5, 'the-unit': 'g', skip: null, empty: '',
        nested: { 'a-b': [1, NaN, new Date('2026-01-02T00:00:00Z')] },
      });
      expect(JSON.parse(fmt.toString())).toEqual({
        w: { value: 5, theUnit: 'g', nested: { aB: [1, null, '2026-01-02'] } },
      });
    });

    it("elementList empty unless forced", function() {
      const fmt = new JSONFormat();
      expect(fmt.elementList('things', [])).toBe(false);
      expect(fmt.elementList('forced-list', null, true)).toBe(true);
      expect(fmt.lengthList('lengths', [])).toBe(false);
      expect(fmt.lengthList('forced-lengths', null, true)).toBe(true);
      expect(JSON.parse(fmt.toString())).toEqual({ forcedList: [], forcedLengths: [] });
    });

    it("elementListFull with a child name and extra values", function() {
      const fmt = new JSONFormat();
      expect(fmt.elementListFull('rows', 'row', null, { total: 0, 'more-x': 1, none: null })).toBe(true);
      expect(JSON.parse(fmt.toString())).toEqual({ rows: [], total: 0, moreX: 1 });
    });
  });
});
