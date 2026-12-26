"use strict";

const mongoose = require('mongoose'),
      metadata = require('../../metadata'),
      errors = require('../../errors'),
      schema = require('../../../database/schema'),
      api1 = require('..');

describe('api1', function() {
  describe("hasOwn", function() {
    it("exists", function() {
      expect(typeof api1.hasOwnProperty).toBe('function');
    });
    it("simple", function() {
      const example = {
        foo: 17,
        bar: 'some stuff',
        bazArray: [1, 3, 5],
        'bum-object': { a: 12, b: 13 },
      };
      expect(api1.hasOwn(example, 'foo')).toBe(true);
      expect(api1.hasOwn(example, 'bar')).toBe(true);
      expect(api1.hasOwn(example, 'bazArray')).toBe(true);
      expect(api1.hasOwn(example, 'bum-object')).toBe(true);
      expect(api1.hasOwn(example, 'boo')).toBe(false);
      expect(api1.hasOwn(example, 'baz-array')).toBe(false);
      expect(api1.hasOwn(example, 'bumObject')).toBe(false);
    });
    it("prototype", function() {
      expect(api1.hasOwn({}, 'toString')).toBe(false);
    });
    it("invalid property", function() {
      expect(api1.hasOwn({}, '')).toBe(false);
      expect(api1.hasOwn({}, undefined)).toBe(false);
      expect(api1.hasOwn({}, null)).toBe(false);
      expect(api1.hasOwn({}, 7)).toBe(false);
    });
    it("non object", function() {
      expect(api1.hasOwn(undefined, 'foo')).toBe(false);
      expect(api1.hasOwn(null, 'foo')).toBe(false);
      expect(api1.hasOwn('x', 'foo')).toBe(false);
      expect(api1.hasOwn(7, 'foo')).toBe(false);
    });
  });

  describe("getElement", function() {
    it("exists", function() {
      expect(typeof api1.getElement).toBe('function');
    });
    it("simple", function() {
      expect(api1.getElement({}, 'foo')).toBeUndefined();
      expect(api1.getElement({ foo: "x" }, 'foo')).toBe('x');
      expect(api1.getElement({ foo: [11, 12] }, 'foo')).toEqual([11, 12]);
    });
    it("trimmed", function() {
      expect(api1.getElement({ foo: null }, 'foo')).toBeUndefined();
      expect(api1.getElement({ foo: '' }, 'foo')).toBe('');
      expect(api1.getElement({ foo: ' ' }, 'foo')).toBe('');
      expect(api1.getElement({ foo: ' 14 ' }, 'foo')).toBe('14');
      expect(api1.getElement({ foo: '*' }, 'foo')).toBeUndefined();
      expect(api1.getElement({ foo: 'all' }, 'foo')).toBeUndefined();
      expect(api1.getElement({ foo: ['x'] }, 'foo')).toBe('x');
    });
    it("XML", function() {
      expect(api1.getElement({}, 'foo-bar')).toBeUndefined();
      expect(api1.getElement({ "foo-bar": "x" }, 'foo-bar')).toBe('x');
    });
    it("JSON", function() {
      expect(api1.getElement({}, 'fooBar')).toBeUndefined();
      expect(api1.getElement({ "fooBar": "x" }, 'fooBar')).toBe('x');
    });
    it("XML parsing", function() {
      expect(api1.getElement({}, 'foo-bar', api1.intValue, errors.throw)).toBeUndefined();
      expect(api1.getElement({ "foo-bar": "21" }, 'foo-bar', api1.intValue, errors.throw)).toBe(21);
      const errs = new errors.Collector();
      expect(api1.getElement({ "foo-bar": "2ish" }, 'foo-bar', api1.intValue, errs)).toBeUndefined();
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid foo-bar value "2ish".');
    });
    it("JSON parsing", function() {
      expect(api1.getElement({}, 'foo-bar', api1.intValue, errors.throw)).toBeUndefined();
      expect(api1.getElement({ "foo-bar": 21 }, 'foo-bar', api1.intValue, errors.throw)).toBe(21);
      const errs = new errors.Collector();
      expect(api1.getElement({ "fooBar": "2ish" }, 'foo-bar', api1.intValue, errs)).toBeUndefined();
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid fooBar value "2ish".');
    });
  });

  describe("getLogin", function() {
    const login = (request, authorization) => {
      const { username, password, malformed } = api1.getLogin(request, authorization);
      return [username, password, malformed];
    };
    const basic = s => 'Basic ' + Buffer.from(s).toString('base64');

    it("request", function() {
      expect(login({})).toEqual([undefined, undefined, false]);
      expect(login({ username: 'a@b.c' })).toEqual(['a@b.c', undefined, false]);
      expect(login({ username: ' a@b.c ', password: 'pw' })).toEqual(['a@b.c', 'pw', false]);
      expect(login({ username: ['a@b.c'], password: [1234] })).toEqual(['a@b.c', '1234', false]);
    });
    it("wildcards are ordinary values", function() {
      expect(login({ username: 'a@b.c', password: 'all' })).toEqual(['a@b.c', 'all', false]);
      expect(login({ username: 'a@b.c', password: ['*'] })).toEqual(['a@b.c', '*', false]);
    });
    it("not plain text", function() {
      expect(login({ username: { $regex: '^a' } })).toEqual([undefined, undefined, true]);
      expect(login({ username: 'a@b.c', password: { $gt: '' } })).toEqual(['a@b.c', undefined, true]);
      expect(login({ username: ['a', 'b'] })).toEqual([undefined, undefined, true]);
      expect(login({ username: { $gt: '' } }, basic('a@b.c:pw'))).toEqual([undefined, undefined, true]);
    });
    it("header", function() {
      expect(login({}, basic('a@b.c:pw'))).toEqual(['a@b.c', 'pw', false]);
      expect(login({}, basic('a@b.c:p:w\u00e9 '))).toEqual(['a@b.c', 'p:w\u00e9 ', false]);
    });
    it("request before header", function() {
      expect(login({ username: 'a@b.c', password: 'pw' }, basic('x@y.z:no'))).toEqual(['a@b.c', 'pw', false]);
      expect(login({ username: 'a@b.c' }, basic('a@b.c:pw'))).toEqual(['a@b.c', undefined, false]);
      expect(login({ password: 'pw' }, basic('a@b.c:pw'))).toEqual([undefined, 'pw', false]);
    });
    it("other headers", function() {
      ['', 'Bearer abc', 'Basic', 'Basic !!!', basic('nocolon'), basic(':pw')].forEach(header => {
        expect(login({}, header)).toEqual([undefined, undefined, false]);
      });
    });
  });

  describe("getElement of an XML element with attributes", function() {
    it("text", function() {
      expect(api1.getElement({ type: [{ _: ' SU ', $: { x: '1' } }] }, 'type')).toBe('SU');
      expect(api1.getElement({ type: { _: 'all', $: { x: '1' } } }, 'type')).toBeUndefined();
    });
    it("children", function() {
      const rocket = { _: 'text', $: { x: '1' }, name: ['Alpha'] };
      expect(api1.getElement({ rocket: [rocket] }, 'rocket')).toBe(rocket);
    });
  });

  describe("getElementName", function() {
    it("exists", function() {
      expect(typeof api1.getElementName).toBe('function');
    });
    it("simple", function() {
      expect(api1.getElementName({}, 'foo')).toBe('foo');
      expect(api1.getElementName({}, 'foo', { isXML: true })).toBe('foo');
      expect(api1.getElementName({}, 'foo', { isJSON: true })).toBe('foo');
      expect(api1.getElementName({ foo: "x" }, 'foo')).toBe('foo');
      expect(api1.getElementName({ foo: "x" }, 'foo', { isXML: true })).toBe('foo');
      expect(api1.getElementName({ foo: "x" }, 'foo', { isJSON: true })).toBe('foo');
      expect(api1.getElementName({ foo: [11, 12] }, 'foo')).toBe('foo');
    });
    it("XML", function() {
      expect(api1.getElementName({}, 'foo-bar')).toBe('foo-bar');
      expect(api1.getElementName({}, 'foo-bar', { isXML: true })).toBe('foo-bar');
      expect(api1.getElementName({ "foo-bar": "x" }, 'foo-bar')).toBe('foo-bar');
    });
    it("JSON", function() {
      expect(api1.getElementName({}, 'foo-bar')).toBe('foo-bar');
      expect(api1.getElementName({}, 'foo-bar', { isJSON: true })).toBe('fooBar');
      expect(api1.getElementName({ "fooBar": "x" }, 'foo-bar')).toBe('fooBar');
    });
  });

  describe("trimValue", function() {
    it("missing", function() {
      expect(api1.trimValue(undefined)).toBeUndefined();
      expect(api1.trimValue(null)).toBeUndefined();
    });
    it("wildcards", function() {
      expect(api1.trimValue('*')).toBeUndefined();
      expect(api1.trimValue('all')).toBeUndefined();
    });
    it("arrays", function() {
      expect(api1.trimValue([])).toBeUndefined();
      expect(api1.trimValue(['x'])).toBe('x');
      expect(api1.trimValue([11, 12])).toEqual([11, 12]);
    });
  });

  describe("intValue", function() {
    it("natural", function() {
      expect(api1.intValue(0)).toBe(0);
      expect(api1.intValue('0')).toBe(0);
      expect(api1.intValue(102)).toBe(102);
      expect(api1.intValue('102')).toBe(102);
      expect(api1.intValue(-1)).toBe(-1);
      expect(api1.intValue('-1')).toBe(-1);
    });
    it("round", function() {
      expect(api1.intValue(1e-9)).toBe(0);
      expect(api1.intValue(101.99999999)).toBe(102);
    });
    it("invalid", function() {
      expect(api1.intValue(false)).toBeUndefined();
      expect(api1.intValue('boo')).toBeUndefined();
      expect(api1.intValue('11ish')).toBeUndefined();
      expect(api1.intValue(NaN)).toBeUndefined();
      expect(api1.intValue(Infinity)).toBeUndefined();
    });
  });

  describe("numberValue", function() {
    it("valid", function() {
      expect(api1.numberValue(0)).toBe(0);
      expect(api1.numberValue('0')).toBe(0);
      expect(api1.numberValue(102.345)).toBe(102.345);
      expect(api1.numberValue('102.345')).toBe(102.345);
      expect(api1.numberValue(-22.33)).toBe(-22.33);
      expect(api1.numberValue('-22.33')).toBe(-22.33);
      expect(api1.numberValue(0.01)).toBe(0.01);
      expect(api1.numberValue('.01')).toBe(0.01);
      expect(api1.numberValue(101.9)).toBe(101.9);
    });
    it("invalid", function() {
      expect(api1.numberValue(false)).toBeUndefined();
      expect(api1.numberValue('boo')).toBeUndefined();
      expect(api1.numberValue('11,22')).toBeUndefined();
      expect(api1.numberValue(NaN)).toBeUndefined();
      expect(api1.numberValue(Infinity)).toBeUndefined();
    });
  });

  describe("booleanValue", function() {
    it("true", function() {
      expect(api1.booleanValue('true')).toBe(true);
      expect(api1.booleanValue('True')).toBe(true);
      expect(api1.booleanValue('1')).toBe(true);
      expect(api1.booleanValue('on')).toBe(true);
      expect(api1.booleanValue('yes')).toBe(true);
      expect(api1.booleanValue(1)).toBe(true);
    });
    it("false", function() {
      expect(api1.booleanValue('false')).toBe(false);
      expect(api1.booleanValue('False')).toBe(false);
      expect(api1.booleanValue('0')).toBe(false);
      expect(api1.booleanValue('off')).toBe(false);
      expect(api1.booleanValue('no')).toBe(false);
      expect(api1.booleanValue(0)).toBe(false);
    });
    it("invalid", function() {
      expect(api1.booleanValue(undefined)).toBeUndefined();
      expect(api1.booleanValue(null)).toBeUndefined();
      expect(api1.booleanValue('')).toBeUndefined();
      expect(api1.booleanValue('probably')).toBeUndefined();
      expect(api1.booleanValue(12.5)).toBeUndefined();
    });
  });

  describe("dateValue", function() {
    it("date", function() {
      expect(api1.dateValue('2020-09-13')).toEqual(new Date(2020, 8, 13));
      expect(api1.dateValue('2020-9-13')).toEqual(new Date(2020, 8, 13));
    });
    it("datetime", function() {
      expect(api1.dateValue('2020-09-13T12:13:14.000Z')).toEqual(new Date(2020, 8, 13));
      expect(api1.dateValue('2020-9-13T12:00:00-07:00')).toEqual(new Date(2020, 8, 13));
    });
    it("invalid", function() {
      expect(api1.dateValue('20-09-13')).toBeUndefined();
      expect(api1.dateValue('2020-0-13')).toBeUndefined();
      expect(api1.dateValue('2020-13-09')).toBeUndefined();
      expect(api1.dateValue('2020-09-00')).toBeUndefined();
      expect(api1.dateValue('2020-09-32')).toBeUndefined();
    });
  });

  describe("closeTo", function() {
    it("ints", function() {
      expect(api1.closeTo(0, 0)).toBe(true);
      expect(api1.closeTo(2, 2)).toBe(true);
      expect(api1.closeTo(-2, -2)).toBe(true);
      expect(api1.closeTo(-2, 2)).toBe(false);
      expect(api1.closeTo(2, -2)).toBe(false);
      expect(api1.closeTo(1, 0)).toBe(false);
      expect(api1.closeTo(-1, 0)).toBe(false);
      expect(api1.closeTo(-2, -1)).toBe(false);
    });
    it("floats", function() {
      expect(api1.closeTo(0.51627384, 0.51627384)).toBe(true);
      expect(api1.closeTo(5162.7384, 0.51627384)).toBe(false);
      expect(api1.closeTo(5162.7384, 5162.74)).toBe(false);
      expect(api1.closeTo(Math.sqrt(2) * Math.sqrt(2), 2)).toBe(true);
    });
  });

  describe("getMaxResults", function() {
    it("unspecified", function() {
      expect(api1.getMaxResults({}, errors.throw)).toBe(20);
      expect(api1.getMaxResults({}, errors.throw, 9)).toBe(9);
      expect(api1.getMaxResults({}, errors.throw, -1)).toBe(-1);
    });
    it("specified JSON", function() {
      expect(api1.getMaxResults({ maxResults: 14 }, errors.throw)).toBe(14);
      expect(api1.getMaxResults({ maxResults: 14 }, errors.throw, 9)).toBe(14);
      expect(api1.getMaxResults({ maxResults: 14 }, errors.throw, -1)).toBe(14);
    });
    it("specified XML", function() {
      expect(api1.getMaxResults({ 'max-results': 14 }, errors.throw)).toBe(14);
      expect(api1.getMaxResults({ 'max-results': 14 }, errors.throw, 9)).toBe(14);
      expect(api1.getMaxResults({ 'max-results': 14 }, errors.throw, -1)).toBe(14);
    });
    it("invalid JSON", function() {
      const errs = new errors.Collector();
      expect(api1.getMaxResults({ 'maxResults': 'many' }, errs)).toBe(20);
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid maxResults value "many".');
    });
    it("invalid XML", function() {
      const errs = new errors.Collector();
      expect(api1.getMaxResults({ 'max-results': 'many' }, errs)).toBe(20);
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid max-results value "many".');
    });
  });

  describe("searchQuery", function() {
    const cache = metadata.sample();
    it("empty", function() {
      expect(api1.searchQuery(undefined, cache, errors.throw)).toEqual({});
      expect(api1.searchQuery(null, cache, errors.throw)).toEqual({});
      expect(api1.searchQuery({}, cache, errors.throw)).toEqual({});
    });
    it("id", function() {
      expect(api1.searchQuery({ id: "abcdef000000abcdef123456" }, cache, errors.throw, true)).toEqual({
        _id: "abcdef000000abcdef123456",
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ id: "12" }, cache, errs)).toEqual({
        _id: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid id value "12".');
    });
    it("manufacturer", function() {
      expect(api1.searchQuery({ manufacturer: "Estes" }, cache, errors.throw, true)).toEqual({
        _manufacturer: "mfr000000000000000000002",
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ manufacturer: "Thiokol" }, cache, errs)).toEqual({
        _manufacturer: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid manufacturer value "Thiokol".');
    });
    it("designation", function() {
      expect(api1.searchQuery({ designation: "D12" }, cache, errors.throw, true)).toEqual({
        $or: [ { designation: "D12" }, { altDesignation: "D12" } ]
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ designation: "" }, cache, errs)).toEqual({
        designation: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid designation value "".');
    });
    it("commonName", function() {
      expect(api1.searchQuery({ "common-name": "D12" }, cache, errors.throw, true)).toEqual({
        $or: [ { commonName: "D12" }, { altName: "D12" } ]
      });
      expect(api1.searchQuery({ commonName: "D12" }, cache, errors.throw, true)).toEqual({
        $or: [ { commonName: "D12" }, { altName: "D12" } ]
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ commonName: "3X" }, cache, errs)).toEqual({
        commonName: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid commonName value "3X".');
    });
    it("designation", function() {
      expect(api1.searchQuery({ designation: "D12" }, cache, errors.throw, true)).toEqual({
        $or: [ { designation: "D12" }, { altDesignation: "D12" } ]
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ designation: "" }, cache, errs)).toEqual({
        designation: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid designation value "".');
    });
    it("commonName and designation", function() {
      expect(api1.searchQuery({ "common-name": "F12", designation: "F12J" }, cache, errors.throw, true)).toEqual({
        $and: [
          { $or: [ { designation: "F12J" }, { altDesignation: "F12J" } ] },
          { $or: [ { commonName: "F12" }, { altName: "F12" } ] },
        ]          
      });
    });
    it("impulseClass", function() {
      expect(api1.searchQuery({ "impulse-class": "D" }, cache, errors.throw, true)).toEqual({
        impulseClass: "D",
      });
      expect(api1.searchQuery({ impulseClass: "D" }, cache, errors.throw, true)).toEqual({
        impulseClass: "D",
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ impulseClass: "d" }, cache, errors.throw, true)).toEqual({
        impulseClass: "D",
      });
      expect(api1.searchQuery({ impulseClass: "1/2A" }, cache, errors.throw, true)).toEqual({
        impulseClass: "A",
      });
      expect(api1.searchQuery({ impulseClass: "Ω" }, cache, errs)).toEqual({
        impulseClass: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid impulseClass value "Ω".');
    });
    it("diameter", function() {
      expect(api1.searchQuery({ diameter: "54" }, cache, errors.throw, true)).toEqual({
        diameter: { $gt: 0.0525, $lt: 0.0555 },
      });
      expect(api1.searchQuery({ diameter: 54 }, cache, errors.throw, true)).toEqual({
        diameter: { $gt: 0.0525, $lt: 0.0555 },
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ diameter: "1in" }, cache, errs)).toEqual({
        diameter: 0,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid diameter value "1in"; expected millimeters.');
    });
    it("type", function() {
      expect(api1.searchQuery({ type: "SU" }, cache, errors.throw, true)).toEqual({
        type: 'SU',
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ type: "hypergol" }, cache, errs)).toEqual({
        type: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid type value "hypergol".');
    });
    it("certOrg", function() {
      expect(api1.searchQuery({ "cert-org": "NAR" }, cache, errors.throw, true)).toEqual({
        _certOrg: "org000000000000000000001",
      });
      expect(api1.searchQuery({ certOrg: "NAR" }, cache, errors.throw, true)).toEqual({
        _certOrg: "org000000000000000000001",
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ certOrg: "XRA" }, cache, errs)).toEqual({
        _certOrg: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid certOrg value "XRA".');
    });
    it("sparky", function() {
      expect(api1.searchQuery({ sparky: "true" }, cache, errors.throw, true)).toEqual({
        sparky: true,
      });
      expect(api1.searchQuery({ sparky: false }, cache, errors.throw, true)).toEqual({
        sparky: false,
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ sparky: "sometimes" }, cache, errs)).toEqual({
        sparky: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid sparky value "sometimes"; expected true/false.');
    });
    it("info-updated-since", function() {
      expect(api1.searchQuery({ "info-updated-since": "2020-01-01" }, cache, errors.throw, true)).toEqual({
        updatedAt: { $gte: new Date(2020, 0, 1) },
      });
      expect(api1.searchQuery({ infoUpdatedSince: "2010-12-1" }, cache, errors.throw, true)).toEqual({
        updatedAt: { $gte: new Date(2010, 11, 1) },
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ infoUpdatedSince: "yesterday" }, cache, errs)).toEqual({
        updatedAt: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid infoUpdatedSince value "yesterday"; expected ISO date.');
    });
    it("data-updated-since", function() {
      expect(api1.searchQuery({ "data-updated-since": "2020-01-01" }, cache, errors.throw, true)).toEqual({
        simfiles: { updatedAt: { $gte: new Date(2020, 0, 1) } },
      });
      expect(api1.searchQuery({ dataUpdatedSince: "2010-12-1" }, cache, errors.throw, true)).toEqual({
        simfiles: { updatedAt: { $gte: new Date(2010, 11, 1) } },
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ dataUpdatedSince: "last week" }, cache, errs)).toEqual({
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid dataUpdatedSince value "last week"; expected ISO date.');
    });
    it("has-data-files", function() {
      expect(api1.searchQuery({ "has-data-files": "true" }, cache, errors.throw, true)).toEqual({
        simfiles: { $exists: true },
      });
      expect(api1.searchQuery({ hasDataFiles: "false" }, cache, errors.throw, true)).toEqual({
        simfiles: { $exists: false },
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ hasDataFiles: "some" }, cache, errs)).toEqual({
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid hasDataFiles value "some"; expected true/false.');
    });
    it("type and availability ignore case", function() {
      const query = request => api1.searchQuery(request, cache, errors.throw, true);
      expect(query({ type: "su" })).toEqual({ type: 'SU' });
      expect(query({ type: "Reload" })).toEqual({ type: 'reload' });
      expect(query({ availability: "ALL" })).toEqual({});
      expect(query({ availability: "oop" })).toEqual({ availability: 'OOP' });
      expect(query({ availability: "Available" })).toEqual({ availability: { $in: [ 'regular', 'occasional' ] } });
    });
    it("availability", function() {
      expect(api1.searchQuery({ availability: "available" }, cache, errors.throw, true)).toEqual({
        availability: { $in: [ 'regular', 'occasional' ] },
      });
      expect(api1.searchQuery({ availability: "regular" }, cache, errors.throw, true)).toEqual({
        availability: 'regular',
      });
      const errs = new errors.Collector();
      expect(api1.searchQuery({ availability: "occasional" }, cache, errors.throw, true)).toEqual({
        availability: 'occasional',
      });
      expect(api1.searchQuery({ availability: "OOP" }, cache, errors.throw, true)).toEqual({
        availability: 'OOP',
      });
      expect(api1.searchQuery({ availability: "yesteryear" }, cache, errs)).toEqual({
        availability: null,
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid availability value "yesteryear".');
    });
    it("max-results", function() {
      expect(api1.searchQuery({ type: "SU", impulseClass: "A", maxResults: 1 }, cache, errors.throw, true)).toEqual({
        type: "SU", impulseClass: "A",
      });
    });
    it("unknown", function() {
      expect(api1.searchQuery({ type: "SU", serialNumber: "34567" }, cache, errors.throw, false)).toEqual({
        type: "SU",
      });

      let errs = new errors.Collector();
      expect(api1.searchQuery({ type: "SU", serialNumber: "34567" }, cache, errs, true)).toEqual({
        type: "SU",
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid search criterion "serialNumber".');

      errs = new errors.Collector();
      expect(api1.searchQuery({ type: "SU", "serial-number": "34567" }, cache, errs, true)).toEqual({
        type: "SU",
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid search criterion "serial-number".');
    });
  });

  describe("downloadQuery", function() {
    const cache = metadata.sample();
    it("empty", function() {
      const errs = new errors.Collector();
      expect(api1.downloadQuery({}, cache, errs)).toEqual({ _motor: "0" });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('No motor IDs specified to download files for.');
    });
    it("motorId", function() {
      expect(api1.downloadQuery({ "motor-id": "123" }, cache, errors.throw)).toEqual({ _motor: { $in: ['123'] } });
      expect(api1.downloadQuery({ motorId: "abcdef000000abcdef123456" }, cache, errors.throw)).toEqual({
        _motor: { $in: ["abcdef000000abcdef123456"] } });
    });
    it("IDs separated by commas", function() {
      const query = motorIds => api1.downloadQuery({ motorIds }, cache, errors.throw);
      const both = { _motor: { $in: ["123", "456"] } };
      expect(api1.downloadQuery({ motorId: "123, 456" }, cache, errors.throw)).toEqual(both);
      expect(query("123,456")).toEqual(both);
      expect(query(" 123, 456,,123 ")).toEqual(both);
      expect(query(["123,456", "123"])).toEqual(both);
      const errs = new errors.Collector();
      api1.downloadQuery({ motorIds: "," }, cache, errs);
      expect(errs.lastError().message).toBe('No motor IDs specified to download files for.');
    });
    it("motorIds", function() {
      expect(api1.downloadQuery({ "motor-ids": ["123", "456"] }, cache, errors.throw)).toEqual({
        _motor: { $in: ["123", "456"] }
      });
      expect(api1.downloadQuery({
        motorIds: ["abcdef000000abcdef123456", "fedcba000000fedcba654321"]
      }, cache, errors.throw)).toEqual({
        _motor: { $in: ["abcdef000000abcdef123456", "fedcba000000fedcba654321"] }
      });
    });
    it("both IDs", function() {
      const errs = new errors.Collector();
      expect(api1.downloadQuery({
        motorId: "123",
        motorIds: ['abcdef000000abcdef123456', 'fedcba000000fedcba654321']
      }, cache, errs)).toEqual({ _motor: "0" });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Both motorId and motorIds specified.');
    });
    it("format", function() {
      expect(api1.downloadQuery({ motorId: "123", format: "RASP" }, cache, errors.throw)).toEqual({
        _motor: { $in: ["123"] },
        format: "RASP"
      });
      const errs = new errors.Collector();
      expect(api1.downloadQuery({ motorId: "123", format: "another" }, cache, errs)).toEqual({
        _motor: { $in: ["123"] },
        format: "another"
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid format value "another".');
    });
    it("license", function() {
      expect(api1.downloadQuery({ motorId: "123", license: "free" }, cache, errors.throw)).toEqual({
        _motor: { $in: ["123"] },
        license: "free"
      });
      const errs = new errors.Collector();
      expect(api1.downloadQuery({ motorId: "123", license: "expensive" }, cache, errs)).toEqual({
        _motor: { $in: ["123"] },
        license: "expensive"
      });
      expect(errs.errorCount()).toBe(1);
      expect(errs.lastError().message).toBe('Invalid license value "expensive".');
    });
  });

  describe("rocketModels", function() {
    // the real model, without a connection, so mounts and adapters behave as when saving
    const Rocket = schema.RocketModel(new mongoose.Mongoose());

    function request(rockets, prefs) {
      return {
        req: {
          user: { _id: new mongoose.Types.ObjectId(), preferences: prefs },
          db: { Rocket },
        },
        errs: errors.Collector(),
        results: [],
        rockets,
      };
    }

    function run(r, existing) {
      return api1.rocketModels(r.req, { rockets: r.rockets }, r.errs, existing, r.results);
    }

    const complete = {
      'client-id': 'c1',
      name: 'Alpha',
      'body-diameter-m': 0.025,
      'mmt-diameter-mm': 18,
      'mmt-length-mm': 70,
      'weight-kg': 0.1,
      cd: 0.6,
      'guide-length-m': 1,
    };

    function existingRocket() {
      const rocket = new Rocket({
        name: 'Alpha',
        public: true,
        bodyDiameter: 25, bodyDiameterUnit: 'mm',
        weight: 100, weightUnit: 'g',
        cd: 0.6,
        guideLength: 1000, guideLengthUnit: 'mm',
        website: 'https://example.com',
        stages: [{ mmts: [{
          mmtDiameter: 18, mmtDiameterUnit: 'mm',
          mmtLength: 70, mmtLengthUnit: 'mm',
          mmtCount: 1,
          adapters: [{
            mmtDiameter: 13, mmtDiameterUnit: 'mm',
            mmtLength: 50, mmtLengthUnit: 'mm',
            weight: 5, weightUnit: 'g',
          }],
        }] }],
      });
      rocket.isNew = false;
      return rocket;
    }

    it("requires an array", function() {
      const r = request({ name: 'x' });
      expect(run(r)).toBeUndefined();
      expect(r.errs.lastError()).toEqual({
        code: errors.INVALID_ROCKET,
        message: 'Invalid rockets value; expecting array.',
      });
    });

    it("creates a new rocket in the user's units", function() {
      const r = request([complete], { lengthUnit: 'in', massUnit: 'oz' });
      const models = run(r);
      expect(r.errs.errors).toEqual([]);
      expect(r.results).toEqual([]);
      expect(models.length).toBe(1);
      const m = models[0];
      expect(m.isNew).toBe(true);
      expect(String(m._contributor)).toBe(String(r.req.user._id));
      expect(m.clientId).toBe('c1');
      expect(m.name).toBe('Alpha');
      expect(m.public).toBe(true);
      expect(m.bodyDiameterUnit).toBe('in');
      expect(m.bodyDiameter).toBeCloseTo(0.984, 3);
      expect(m.weightUnit).toBe('oz');
      expect(m.weight).toBeCloseTo(3.527, 3);
      expect(m.guideLengthUnit).toBe('in');
      expect(m.cd).toBe(0.6);
      const mount = m.stages[0].mmts[0];
      // a mount diameter is always in mm
      expect(mount.mmtDiameterUnit).toBe('mm');
      expect(mount.mmtDiameter).toBeCloseTo(18, 6);
      expect(mount.mmtLengthUnit).toBe('in');
      expect(mount.mmtLength).toBeCloseTo(2.756, 3);
      expect(mount.mmtCount).toBe(1);
      expect(mount.adapters.length).toBe(0);
    });

    it("defaults to mm and g, and reads camelCase names", function() {
      const r = request([{
        clientId: 'c2', name: 'Beta', public: 'no',
        bodyDiameterM: 0.041, mmtDiameterMm: 24, mmtLengthMm: 95, mmtCount: 3,
        weightKg: 0.25, cd: 0.5, guideLengthM: 1.5,
      }]);
      const m = run(r)[0];
      expect(r.errs.errors).toEqual([]);
      expect(m.clientId).toBe('c2');
      expect(m.public).toBe(false);
      expect(m.bodyDiameterUnit).toBe('mm');
      expect(m.bodyDiameter).toBeCloseTo(41, 6);
      expect(m.weightUnit).toBe('g');
      expect(m.weight).toBeCloseTo(250, 6);
      expect(m.stages[0].mmts[0].mmtCount).toBe(3);
    });

    it("reads the XML nesting", function() {
      // as the XML body parser produces it: every element is an array of strings
      const xml = {};
      Object.keys(complete).forEach(k => {
        xml[k] = [String(complete[k])];
      });
      xml.adapters = [{ adapter: [{ 'mmt-diameter-mm': ['13'], 'mmt-length-mm': ['50'], 'weight-kg': ['0.005'] }] }];
      const r = request([{ rocket: [xml, Object.assign({}, xml, { 'client-id': ['c2'] })] }]);
      const models = run(r);
      expect(r.errs.errors).toEqual([]);
      expect(models.map(m => m.clientId)).toEqual(['c1', 'c2']);
      expect(models[0].cd).toBe(0.6);
      expect(models[0].stages[0].mmts[0].adapters.length).toBe(1);
      expect(models[0].stages[0].mmts[0].adapters[0].mmtDiameter).toBeCloseTo(13, 6);
    });

    it("rejects a new rocket missing required values", function() {
      const r = request([{ 'client-id': 'c3' }]);
      expect(run(r)).toEqual([]);
      expect(r.results).toEqual([{ 'client-id': 'c3', id: undefined, name: undefined, status: 'invalid' }]);
      expect(r.errs.errors.map(e => e.message)).toEqual([
        'Missing rocket name value.',
        'Invalid rocket body-diameter-m value; expected length.',
        'Invalid rocket mmt-diameter-mm value; expected length.',
        'Invalid rocket mmt-length-mm value; expected length.',
        'Invalid rocket guide-length-m value; expected length.',
        'Invalid rocket weight-kg value; expected mass.',
        'Invalid rocket cd value.',
      ]);
      r.errs.errors.forEach(e => expect(e.code).toBe(errors.INVALID_ROCKET));
    });

    it("rejects bad values", function() {
      [
        [{ public: 'maybe' }, 'Invalid rocket public value.'],
        [{ 'mmt-count': 0 }, 'Invalid rocket mmt-count value.'],
        [{ cd: 0.05 }, 'Invalid rocket cd value.'],
        [{ 'body-diameter-m': -1 }, 'Invalid rocket body-diameter-m value; expected length.'],
        [{ 'weight-kg': 0 }, 'Invalid rocket weight-kg value; expected mass.'],
      ].forEach(([change, message]) => {
        const r = request([Object.assign({}, complete, change)]);
        expect(run(r)).toEqual([]);
        expect(r.results.map(x => x.status)).toEqual(['invalid']);
        expect(r.errs.errors.map(e => e.message)).toEqual([message]);
      });
    });

    it("rejects an ID that is not one of the existing rockets", function() {
      const r = request([{ 'client-id': 'c4', id: 'nope', name: 'Gamma' }]);
      expect(run(r, [existingRocket()])).toEqual([]);
      expect(r.results).toEqual([{ 'client-id': 'c4', id: 'nope', name: 'Gamma', status: 'invalid' }]);
      expect(r.errs.lastError().message).toBe('Invalid rocket id value; expected existing ID.');
    });

    it("reports an existing rocket with the same values as unchanged", function() {
      const e = existingRocket();
      const id = e._id.toString();
      const r = request([Object.assign({}, complete, { id })]);
      expect(run(r, [e])).toEqual([]);
      expect(r.errs.errors).toEqual([]);
      expect(r.results).toEqual([{ 'client-id': 'c1', id, name: 'Alpha', status: 'unchanged' }]);
    });

    it("updates only the values sent for an existing rocket", function() {
      const e = existingRocket();
      const id = e._id.toString();
      const r = request([{ id, cd: 0.75, 'weight-kg': 0.12 }]);
      const models = run(r, [e]);
      expect(r.errs.errors).toEqual([]);
      expect(models.length).toBe(1);
      expect(models[0]).toBe(e);
      expect(e.id).toBe(id);
      expect(e.cd).toBe(0.75);
      expect(e.weightUnit).toBe('g');
      expect(e.weight).toBeCloseTo(120, 6);
      expect(e.name).toBe('Alpha');
      expect(e.bodyDiameter).toBe(25);
      expect(e.stages[0].mmts[0].adapters.length).toBe(1);
    });

    it("sets and clears website and comments", function() {
      const e = existingRocket();
      const r = request([{ id: e._id.toString(), website: null, comments: 'flies well' }]);
      expect(run(r, [e]).length).toBe(1);
      expect(r.errs.errors).toEqual([]);
      expect(e.website).toBeNull();
      expect(e.comments).toBe('flies well');
    });

    it("adds adapters to a new rocket", function() {
      const r = request([Object.assign({}, complete, {
        adapters: [{ 'mmt-diameter-mm': 13, 'mmt-length-mm': 50, 'weight-kg': 0.005 }],
      })]);
      const m = run(r)[0];
      expect(r.errs.errors).toEqual([]);
      const adapters = m.stages[0].mmts[0].adapters;
      expect(adapters.length).toBe(1);
      expect(adapters[0].mmtDiameter).toBeCloseTo(13, 6);
      expect(adapters[0].mmtLength).toBeCloseTo(50, 6);
      expect(adapters[0].weight).toBeCloseTo(5, 6);
    });

    it("accepts a single adapter that is not in a list", function() {
      const r = request([Object.assign({}, complete, {
        adapters: { 'mmt-diameter-mm': 13, 'mmt-length-mm': 50, 'weight-kg': 0.005 },
      })]);
      const m = run(r)[0];
      expect(r.errs.errors).toEqual([]);
      expect(m.stages[0].mmts[0].adapters.length).toBe(1);
    });

    it("rejects adapters that are not a list", function() {
      const r = request([Object.assign({}, complete, { adapters: 'none' })]);
      expect(run(r)).toEqual([]);
      expect(r.errs.errors.map(e => e.message)).toEqual(['Invalid adapters value; expecting array.']);
    });

    it("requires each adapter's diameter, length, and weight", function() {
      // as config/api_v1.yml and the saverockets XSD describe them
      const r = request([Object.assign({}, complete, { adapters: [{}] })]);
      expect(run(r)).toEqual([]);
      expect(r.errs.errors.map(e => e.message)).toEqual([
        'Invalid adapter mmt-diameter-mm value; expected length.',
        'Invalid adapter mmt-length-mm value; expected length.',
        'Invalid adapter weight-kg value; expected mass.',
      ]);
    });

    it("trims and replaces existing adapters", function() {
      const e = existingRocket();
      e.stages[0].mmts[0].adapters.push({ mmtDiameter: 10, mmtDiameterUnit: 'mm', mmtLength: 30, mmtLengthUnit: 'mm' });
      const r = request([{
        id: e._id.toString(),
        adapters: [{ 'mmt-diameter-mm': 13, 'mmt-length-mm': 60, 'weight-kg': 0.005 }],
      }]);
      expect(run(r, [e]).length).toBe(1);
      expect(r.errs.errors).toEqual([]);
      const adapters = e.stages[0].mmts[0].adapters;
      expect(adapters.length).toBe(1);
      expect(adapters[0].mmtLength).toBeCloseTo(60, 6);
    });

    it("removes all adapters when sent an empty list", function() {
      const e = existingRocket();
      const r = request([{ id: e._id.toString(), adapters: [] }]);
      expect(run(r, [e]).length).toBe(1);
      expect(e.stages[0].mmts[0].adapters.length).toBe(0);
    });
  });

  describe("guideRocket", function() {
    const rocket = {
      name: 'Alpha',
      'body-diameter-m': 0.025,
      'mmt-diameter-mm': 18,
      'mmt-length-mm': 70,
      'weight-kg': 0.1,
      cd: 0.6,
      'guide-length-m': 1,
    };

    it("requires a rocket", function() {
      const errs = errors.Collector();
      expect(api1.guideRocket({}, {}, errs)).toBeUndefined();
      expect(errs.errors).toEqual([{ code: errors.INVALID_ROCKET, message: 'Missing rocket object.' }]);
    });

    it("converts to MKS", function() {
      const errs = errors.Collector();
      expect(api1.guideRocket({}, { rocket }, errs)).toEqual({
        name: 'Alpha',
        bodyDiameter: 0.025,
        mmtDiameter: 0.018,
        mmtLength: 0.07,
        rocketMass: 0.1,
        cd: 0.6,
        guideLength: 1,
      });
      expect(errs.errors).toEqual([]);
    });

    it("reports each missing or bad value with the request's naming", function() {
      const errs = errors.Collector();
      const result = api1.guideRocket({}, { isJSON: true, rocket: { bodyDiameterM: 0, cd: 'x' } }, errs);
      expect(result.name).toBeUndefined();
      expect(result.bodyDiameter).toBe(0);
      expect(result.cd).toBe(0);
      expect(errs.errors.map(e => e.message)).toEqual([
        'Invalid rocket bodyDiameterM value.',
        'Invalid rocket mmtDiameterMm value.',
        'Invalid rocket mmtLengthMm value.',
        'Invalid rocket weightKg value.',
        'Invalid rocket cd value.',
        'Invalid rocket guideLengthM value.',
      ]);
    });
  });
});
