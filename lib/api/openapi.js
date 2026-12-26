/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const path = require('path'),
      yamljs = require('yamljs');

const SpecFile = path.resolve(__dirname, '../../config/api_v1.yml');
const JSONType = 'application/json';

let loaded;

/*
 * Read once, so a change to the file needs a server restart.
 */
function spec() {
  loaded ??= yamljs.load(SpecFile);
  return loaded;
}

function mapValues(obj, fn) {
  return Object.fromEntries(Object.entries(obj ?? {}).map(([k, v]) => [k, fn(v)]));
}

/*
 * Copy part of the spec as Swagger 2.0, with its references changed to where that keeps what they name.
 */
function toSwaggerValue(value) {
  if (Array.isArray(value))
    return value.map(toSwaggerValue);
  if (value == null || typeof value !== 'object')
    return value;
  if (typeof value.$ref === 'string') {
    return {
      $ref: value.$ref.replace('#/components/schemas/', '#/definitions/')
                      .replace('#/components/responses/', '#/responses/'),
    };
  }
  const copy = mapValues(value, toSwaggerValue);
  // 2.0 has no lists of types, but without a type any value is allowed
  if (Array.isArray(copy.type))
    delete copy.type;
  // 2.0 has only a single example
  if (Array.isArray(copy.examples)) {
    copy.example = copy.examples[0];
    delete copy.examples;
  }
  // 2.0 has only format: byte for Base64
  delete copy.contentEncoding;
  return copy;
}

function swaggerParameter({ schema, style, explode, ...param }) {
  return {
    ...param,
    ...schema,
    ...(schema.type === 'array' ? { collectionFormat: 'multi' } : {}),
  };
}

function swaggerResponse({ content, ...response }) {
  return content == null ? response : { ...response, schema: content[JSONType].schema };
}

function swaggerOperation({ requestBody, parameters = [], responses, ...operation }) {
  const body = requestBody == null ? [] : [{
    in: 'body',
    name: 'body',
    description: requestBody.description,
    required: requestBody.required,
    schema: requestBody.content[JSONType].schema,
  }];
  return {
    ...operation,
    ...(requestBody == null ? {} : { consumes: [JSONType] }),
    produces: [JSONType],
    parameters: [...parameters.map(swaggerParameter), ...body],
    responses: mapValues(responses, swaggerResponse),
  };
}

function swaggerSecurity({ type, scheme, description }) {
  if (type !== 'http' || scheme !== 'basic')
    throw new Error(`no conversion of ${type} ${scheme} security to Swagger 2.0`);
  return { type: 'basic', description };
}

function toSwagger({ info, servers, security, tags, paths, components }) {
  const server = new URL(servers[0].url);
  return toSwaggerValue({
    swagger: '2.0',
    info,
    host: server.host,
    basePath: server.pathname,
    schemes: [server.protocol.replace(':', '')],
    security,
    tags,
    paths: mapValues(paths, methods => mapValues(methods, swaggerOperation)),
    securityDefinitions: mapValues(components.securitySchemes, swaggerSecurity),
    responses: mapValues(components.responses, swaggerResponse),
    definitions: components.schemas,
  });
}

/**
 * <p>The openapi module provides the specification of the JSON API, which is written as OpenAPI 3.1 in
 * <code>config/api_v1.yml</code>.</p>
 *
 * @module openapi
 */
module.exports = {
  /**
   * The absolute path of the specification.
   */
  SpecFile,

  /**
   * The specification, as OpenAPI 3.1. It is shared, so must not be modified.
   * @function
   * @return {object} OpenAPI document
   */
  spec,

  /**
   * The specification as Swagger 2.0, for tools that don't read OpenAPI 3. This handles only what the specification
   * uses: JSON bodies, query parameters with simple schemas, HTTP Basic login and references to schemas and responses.
   * Schemas are otherwise passed through, so must avoid keywords added since 2.0 (such as oneOf, anyOf and const).
   * @function
   * @return {object} Swagger document
   */
  swagger() {
    return toSwagger(spec());
  },
};
