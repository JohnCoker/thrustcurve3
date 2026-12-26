"use strict";

const Ajv = require('ajv/dist/2020'),
      addFormats = require('ajv-formats'),
      openapi = require('../../lib/api/openapi');

const SpecId = 'api_v1';
const Prefix = '/api/v1';

/*
 * Copy a schema so that properties it doesn't list are errors.
 */
function closed(value) {
  if (Array.isArray(value))
    return value.map(closed);
  if (value == null || typeof value !== 'object')
    return value;
  const copy = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, closed(v)]));
  return copy.type === 'object' && copy.properties != null ? { ...copy, additionalProperties: false } : copy;
}

/*
 * Validators are compiled per schema, on first use.
 */
function makeAjv(spec) {
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  ajv.addSchema(spec, SpecId);
  return ajv;
}

/*
 * Successes may only have documented properties, but errors are documented as possibly having others.
 */
const lenient = makeAjv(openapi.spec());
const strict = makeAjv(closed(openapi.spec()));

/**
 * Check a response against the OpenAPI spec.
 * @param {string} method HTTP method of the request
 * @param {string} url request path, with any query
 * @param {number} status HTTP status of the response
 * @param {string} body response body
 * @return {string[]} what is wrong, empty if nothing is or the spec doesn't cover this method and path (such as XML)
 */
function specProblems(method, url, status, body) {
  const { pathname } = new URL(url, 'http://localhost');
  const spec = openapi.spec();
  const operation = pathname.startsWith(Prefix) && spec.paths[pathname.slice(Prefix.length)]?.[method.toLowerCase()];
  if (!operation)
    return [];

  let response = operation.responses[status];
  if (response == null)
    return [`${method} ${pathname}: status ${status} is not in the spec`];
  if (response.$ref != null)
    response = spec.components.responses[response.$ref.split('/').pop()];

  // a response without content in the spec may have any body
  const content = response.content?.['application/json'];
  if (content == null)
    return [];

  let value;
  try {
    value = JSON.parse(body);
  } catch (e) {
    return [`${method} ${pathname}: status ${status} is not JSON: ${e.message}`];
  }

  const ajv = status < 300 ? strict : lenient;
  const validate = ajv.getSchema(SpecId + content.schema.$ref);
  if (validate(value))
    return [];
  return validate.errors.map(e => `${method} ${pathname}: ${e.instancePath || '/'} ${e.message} ${JSON.stringify(e.params)}`);
}

module.exports = { specProblems };
