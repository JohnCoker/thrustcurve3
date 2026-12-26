"use strict";

const express = require('express'),
      metadata = require('../../metadata'),
      router = require('../../../routes/api_v1');

describe("API v1 routes", function() {
  describe("a handler that throws", function() {
    let server;

    beforeAll(function(done) {
      server = express().use(router).listen(0, '127.0.0.1', done);
    });
    afterAll(function(done) {
      server.close(done);
    });
    beforeEach(function() {
      spyOn(metadata, 'get').and.throwError('internal detail');
      spyOn(console, 'error');
    });

    async function failure(method, path, body) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, body });
      expect(response.status).toBe(500);
      expect(console.error).toHaveBeenCalledTimes(1);
      return { type: response.headers.get('content-type'), text: await response.text() };
    }

    it("JSON", async function() {
      const { type, text } = await failure('GET', '/api/v1/search.json');
      expect(type).toMatch(/^application\/json/);
      expect(JSON.parse(text)).toEqual({ error: 'Internal server error.' });
    });
    [['/api/v1/search.xml', 'search'], ['/servlets/metadata', 'metadata']].forEach(([path, name]) => {
      it("XML " + path, async function() {
        const { type, text } = await failure('POST', path, `<${name}-request><type>SU</type></${name}-request>`);
        expect(type).toMatch(/xml/);
        expect(text).toContain(`<${name}-response`);
        expect(text).toContain('<error>Internal server error.</error>');
      });
    });
  });
});
