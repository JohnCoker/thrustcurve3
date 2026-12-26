"use strict";

const openapi = require('../openapi');

function operations({ paths }) {
  return Object.values(paths).flatMap(methods => Object.values(methods));
}

/*
 * Every reference anywhere in a document.
 */
function refs(value) {
  if (value == null || typeof value !== 'object')
    return [];
  return typeof value.$ref === 'string' ? [value.$ref] : Object.values(value).flatMap(refs);
}

function resolve(doc, ref) {
  return ref.slice(2).split('/').reduce((at, key) => at?.[key], doc);
}

describe('openapi', function() {
  describe("spec", function() {
    const spec = openapi.spec();
    it("version", function() {
      expect(spec.openapi).toBe('3.1.0');
    });
    it("operations have unique IDs", function() {
      const ids = operations(spec).map(op => op.operationId);
      expect(ids).not.toContain(undefined);
      expect(new Set(ids).size).toBe(ids.length);
    });
    it("operations describe errors", function() {
      operations(spec).forEach(op => {
        expect(Object.keys(op.responses)).toEqual(jasmine.arrayContaining(['200', '400', '429', '500']));
      });
    });
    it("no deprecated keywords", function() {
      expect(JSON.stringify(spec)).not.toMatch(/"example":/);
    });
    it("references exist", function() {
      expect(refs(spec).filter(ref => resolve(spec, ref) == null)).toEqual([]);
    });
  });

  describe("swagger", function() {
    const swagger = openapi.swagger();
    it("server", function() {
      expect(swagger.swagger).toBe('2.0');
      expect(swagger.host).toBe('www.thrustcurve.org');
      expect(swagger.basePath).toBe('/api/v1');
      expect(swagger.schemes).toEqual(['https']);
    });
    it("references exist", function() {
      expect(refs(swagger).length).toBeGreaterThan(0);
      expect(refs(swagger).filter(ref => resolve(swagger, ref) == null)).toEqual([]);
    });
    it("same operations", function() {
      expect(operations(swagger).map(op => op.operationId)).toEqual(operations(openapi.spec()).map(op => op.operationId));
    });
    it("query parameters", function() {
      const { parameters } = swagger.paths['/download.json'].get;
      expect(parameters.find(p => p.name === 'motorIds')).toEqual(jasmine.objectContaining({
        in: 'query', type: 'array', items: { type: 'string' }, collectionFormat: 'multi',
      }));
      expect(parameters.filter(p => 'schema' in p)).toEqual([]);
    });
    it("body and responses", function() {
      const { consumes, produces, parameters, responses } = swagger.paths['/search.json'].post;
      expect(consumes).toEqual(['application/json']);
      expect(produces).toEqual(['application/json']);
      expect(parameters).toEqual([jasmine.objectContaining({
        in: 'body', required: true, schema: { $ref: '#/definitions/SearchRequest' },
      })]);
      expect(responses['200'].schema).toEqual({ $ref: '#/definitions/SearchResponse' });
      expect(swagger.responses.BadRequest.schema).toEqual({ $ref: '#/definitions/ErrorResponse' });
    });
    it("login", function() {
      expect(swagger.securityDefinitions.basicLogin.type).toBe('basic');
      expect(swagger.paths['/getrockets.json'].get.security).toEqual([{}, { basicLogin: [] }]);
    });
    it("list of types becomes any type", function() {
      expect(openapi.spec().components.schemas.Criterion.properties.value.type).toEqual(['string', 'number', 'boolean']);
      expect('type' in swagger.definitions.Criterion.properties.value).toBe(false);
      expect(swagger.definitions.Criterion.properties.name.type).toBe('string');
    });
    it("Base64 has only the older format", function() {
      const dataOf = schemas => schemas.DownloadResult.properties.data;
      expect(dataOf(openapi.spec().components.schemas)).toEqual(jasmine.objectContaining({ format: 'byte', contentEncoding: 'base64' }));
      expect(dataOf(swagger.definitions).format).toBe('byte');
    });
    it("examples become one example", function() {
      const commonNameOf = schemas => schemas.SearchRequest.properties.commonName;
      expect(commonNameOf(openapi.spec().components.schemas).examples).toEqual(['C6']);
      expect(commonNameOf(swagger.definitions).example).toBe('C6');
      expect(swagger.definitions.MetadataResponse.properties.diameters.example).toEqual([13, 18]);
    });
    it("no newer keywords", function() {
      expect(JSON.stringify(swagger)).not.toMatch(/"(oneOf|anyOf|const|examples|contentEncoding|requestBody|content|components)":/);
    });
  });
});
