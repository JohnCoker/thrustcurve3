"use strict";

const fs = require('fs'),
      path = require('path'),
      http = require('http'),
      childProcess = require('child_process'),
      { specProblems } = require('./conformance');

/*
 * Set to true to update response expectations.
 * This must be false for normal testing.
 */
const updateExpected = false;

/*
 * Send a request and return the response body. Every JSON response must also be as the OpenAPI spec says.
 */
function send(method, path, content, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: 'localhost',
      port: process.env.PORT || 3000,
      method,
      path,
      headers,
    }, rsp => {
      let body = '';
      rsp.on('data', chunk => body += chunk);
      rsp.on('end', () => {
        expect(specProblems(method, path, rsp.statusCode, body)).toEqual([]);
        resolve(body);
      });
      rsp.on('error', e => reject(e));
    });
    req.on('error', reject);
    if (content != null)
      req.write(content);
    req.end();
  });
}

function get(path, headers) {
  return send('GET', path, undefined, headers);
}

function post(path, content, headers) {
  return send('POST', path, content, headers);
}

describe("API v1", function() {
  // expected responses are comitted for comparison
  const specPath = __dirname.endsWith("/spec/api") ? __dirname : __dirname + '/spec/api';
  const expectedDir = path.resolve(specPath + "/expected");

  beforeAll(function() {
    fs.accessSync(expectedDir);

    let currentSpec;
    jasmine.getEnv().addReporter({
      specStarted: function(spec) {
        currentSpec = spec;
      },
      specDone: function(spec) {
        currentSpec = null;
      },
    });

    jasmine.addMatchers({
      toBeExpected: function(util, customEqualityTesters) {
        return {
          compare: function(actual, regex, replace) {
            const expectFile = currentSpec.fullName.replace(/^API v1 */i, '')
                                        .replace(/ +JSON$/i, '.json')
                                        .replace(/ +XML$/i, '.xml')
                                        .replace(/ +legacy$/i, '-legacy.xml')
                                        .replace(/ +/g, '-');
            if (actual == null || actual.trim() === '') {
              return {
                pass: false,
                message: 'Expected ' + actual + ' to have content',
              };
            }
            if (regex != null) {
              if (replace == null)
                replace = '';
              actual = actual.replace(regex, replace);
            }
            if (updateExpected) {
              fs.writeFileSync(expectedDir + "/" + expectFile, actual);
            } else {
              let expected;
              try {
                expected = fs.readFileSync(expectedDir + "/" + expectFile, { encoding: 'utf8' });
              } catch (e) {
                expected = null;
              }
              if (expected == null || expected === '') {
                return {
                  pass: false,
                  message: 'Missing expected file ' + expectFile,
                };
              }
              if (actual !== expected) {
                const actualLines = actual.split(/\r?\n/);
                const expectedLines = expected.split(/\r?\n/);
                const max = Math.max(actualLines.length, expectedLines.length);
                let diff = [ actual, expected ];
                for (let i = 0; i < max; i++) {
                  const actualLine = actualLines.length > i ? actualLines[i] : '';
                  const expectedLine = expectedLines.length > i ? expectedLines[i] : '';
                  if (actualLine != expectedLine) {
                    diff = [ '', '' ];
                    if (i > 0) {
                      if (actualLines.length > i)
                        diff[0] += '... ';
                      if (expectedLines.length > i)
                        diff[1] += '... ';
                    }
                    diff[0] += actualLine;
                    diff[1] += expectedLine;
                    diff[0] += i + 1 < actualLines.length ? ' ...' : ' EOF';
                    diff[1] += i + 1 < expectedLines.length ? ' ...' : ' EOF';
                    break;
                  }
                }
                return {
                  pass: false,
                  message: 'Expected ' + diff[0] + ' to be ' + diff[1],
                };
              }
            }
            return {
              pass: true,
            };
          }
        };
        
      },

      toBeValidJSON: function(util, customEqualityTesters) {
        return {
          compare: function(actual) {
            if (actual == null || actual.trim() === '') {
              return {
                pass: false,
                message: 'Expected ' + actual + ' to be valid JSON',
              };
            }
            let parsed;
            try {
              parsed = JSON.parse(actual);
            } catch (e) {
              return {
                pass: false,
                message: 'Expected ' + actual + ' to be valid JSON',
              };
            }
            if (parsed == null || typeof parsed !== 'object') {
              return {
                pass: false,
                message: 'Expected ' + actual + ' to parse to an object',
              };
            }
            return {
              pass: true,
            };
          }
        };
      },

      toBeValidXML: function(util, customEqualityTesters) {
        return {
          compare: function(actual, schema) {
            if (actual == null || actual === '') {
              return {
                pass: false,
                message: 'Expected ' + actual + ' to be valid XML.',
              };
            }
            const file = "/tmp/api-response-" + (Math.random() * 1000000).toFixed() + ".xml";
            fs.writeFileSync(file, actual);
            const xsd = path.resolve(specPath + "/../../public/" + schema);
            const cmd = `xmllint --noout --quiet --schema '${xsd}' '${file}'`;
            try {
              childProcess.execSync(cmd, { encoding: 'utf8', maxBuffer: 1024 * 1024 });
              fs.unlinkSync(file);
            } catch (e) {
              const xmllintOutput = (e.stderr || e.stdout || e.message || '').trim();
              try { fs.unlinkSync(file); } catch (unlinkErr) { /* ignore */ }
              return {
                pass: false,
                message: 'Expected ' + schema + ' to validate. ' +
                  (xmllintOutput ? 'xmllint: ' + xmllintOutput : ''),
              };
            }
            return {
              pass: true,
            };
          }
        };
      },

      toMatchN: function(util, customEqualityTesters) {
        return {
          compare: function(actual, match, n) {
            if (typeof n !== 'number' || !isFinite(n) || n < 0) {
              return {
                pass: false,
                message: 'Expected a count of matches',
              };
            }
            let count;
            if (actual == null) {
              count = 0;
            } else {
              const global = match.global ? match : new RegExp(match, match.flags + 'g');
              const a = actual.match(global);
              count = a == null ? 0 : a.length;
            }
            if (count !== n) {
              return {
                pass: false,
                message: 'Expected ' + match + ' to match ' + n + ' times, but it matched ' + count + '.',
              };
            }
            return {
              pass: true,
            };
          }
        };
      },

      toMatchAtLeastN: function(util, customEqualityTesters) {
        return {
          compare: function(actual, match, n) {
            if (typeof n !== 'number' || !isFinite(n) || n < 0) {
              return {
                pass: false,
                message: 'Expected a minimum count of matches',
              };
            }
            let count;
            if (actual == null) {
              count = 0;
            } else {
              const global = match.global ? match : new RegExp(match, match.flags + 'g');
              const a = actual.match(global);
              count = a == null ? 0 : a.length;
            }
            if (count < n) {
              return {
                pass: false,
                message: 'Expected ' + match + ' to match at least ' + n + ' times, but it matched ' + count + '.',
              };
            }
            return {
              pass: true,
            };
          }
        };
      },
    });
  });

  describe("metadata", function() {
    const API_SCHEMA = "2026/metadata-response.xsd";
    const LEGACY_SCHEMA = "2008/metadata-response.xsd";
    describe("GET", function() {
      it("all JSON", function(done) {
        get('/api/v1/metadata.json').then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("all XML", function(done) {
        get('/api/v1/metadata.xml').then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("avail JSON", function(done) {
        get('/api/v1/metadata.json?availability=available').then(response => {
          expect(response).toBeValidJSON();
          expect(response).not.toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("avail XML", function(done) {
        get('/api/v1/metadata.xml?availability=available').then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).not.toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("POST", function() {
      it("all legacy", function(done) {
        post('/servlets/metadata').then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("all JSON", function(done) {
        post('/api/v1/metadata.json').then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("all XML", function(done) {
        post('/api/v1/metadata.xml').then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("avail legacy", function(done) {
        const body = `<metadata-request>
                     <availability>available</availability>
                    </metadata-request>`;
        post('/servlets/metadata', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).not.toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("avail JSON", function(done) {
        const body = '{ "availability": "available" }';
        post('/api/v1/metadata.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).not.toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("avail XML", function(done) {
        const body = `<metadata-request>
                     <availability>available</availability>
                    </metadata-request>`;
        post('/api/v1/metadata.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).not.toMatch(/Kosdon/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("no matches", function() {
      const query = 'manufacturer=Estes&impulseClass=O';
      it("JSON", async function() {
        expect(JSON.parse(await get('/api/v1/metadata.json?' + query)))
          .toEqual(jasmine.objectContaining({ manufacturers: [], certOrgs: [], types: [], diameters: [], impulseClasses: [] }));
      });
      it("XML", async function() {
        expect(await get('/api/v1/metadata.xml?' + query)).toBeValidXML(API_SCHEMA);
      });
      it("legacy", async function() {
        const body = '<metadata-request><manufacturer>Estes</manufacturer><impulse-class>O</impulse-class></metadata-request>';
        expect(await post('/servlets/metadata', body)).toBeValidXML(LEGACY_SCHEMA);
      });
    });
    describe("aliases", function() {
      it("JSON", async function() {
        const { manufacturers, certOrgs } = JSON.parse(await get('/api/v1/metadata.json'));
        expect(manufacturers.find(m => m.abbrev === 'Estes').aliases).toEqual(['ES', 'E']);
        expect(certOrgs.filter(o => 'aliases' in o)).toEqual([]);
      });
      it("XML", async function() {
        expect(await get('/api/v1/metadata.xml')).toMatchN(/<manufacturer abbrev="Estes" aliases="ES,E">/, 1);
      });
      it("not in legacy", async function() {
        expect(await post('/servlets/metadata')).not.toMatch(/aliases/);
      });
    });
  });

  describe("search", function() {
    const API_SCHEMA = "2026/search-response.xsd";
    const LEGACY_SCHEMA = "2016/search-response.xsd";
    describe("GET", function() {
      it("manufacturer JSON", function(done) {
        get('/api/v1/search.json?manufacturer=Estes').then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/Estes/);
          expect(response).not.toMatch(/AeroTech/);
          expect(response).toMatchN(/"motorId":/, 20);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("manufacturer XML", function(done) {
        get('/api/v1/search.xml?manufacturer=Estes').then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatch(/Estes/);
          expect(response).not.toMatch(/AeroTech/);
          expect(response).toMatchN(/<result>/, 20);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("invalid JSON", function(done) {
        get('/api/v1/search.json?imaginary=4').then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/"error": *"Invalid search criterion \\"imaginary\\"./);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("invalid XML", function(done) {
        get('/api/v1/search.xml?imaginary=4').then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatch(/<error>Invalid search criterion "imaginary".<\/error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("values that aren't text", function() {
      const rocket = { bodyDiameterM: 0.025, mmtDiameterMm: 18, mmtLengthMm: 70, weightKg: 0.035, cd: 0.4, guideLengthM: 1 };

      ['designation', 'commonName', 'impulseClass'].forEach(name => {
        ['search', 'metadata', 'motorguide'].forEach(api => {
          it(api + ' ' + name, async function() {
            const body = await post('/api/v1/' + api + '.json', JSON.stringify({ rocket, [name]: { $gt: '' } }));
            expect(JSON.parse(body).error).toContain(`Invalid ${name} value`);
          });
        });
        it("repeated " + name, async function() {
          const body = await get(`/api/v1/search.json?${name}=C6&${name}=D12`);
          expect(JSON.parse(body).error).toContain(`Invalid ${name} value`);
        });
      });
      describe("that can't be converted to a string", function() {
        const bad = { toString: 1 },
              criteria = ['id', 'manufacturer', 'designation', 'commonName', 'impulseClass', 'diameter', 'type', 'certOrg',
                          'sparky', 'infoUpdatedSince', 'hasDataFiles', 'dataUpdatedSince', 'availability'];
        const errorOf = async (api, request) => JSON.parse(await post(`/api/v1/${api}.json`, JSON.stringify(request))).error;

        [...criteria, 'maxResults'].forEach(name => {
          it("search " + name, async function() {
            expect(await errorOf('search', { [name]: bad })).toMatch(/^Invalid .* value "\{"toString":1\}"/);
          });
        });
        ['format', 'license', 'data'].forEach(name => {
          it("download " + name, async function() {
            expect(await errorOf('download', { motorId: '1', [name]: bad })).toBe(`Invalid ${name} value "{"toString":1}".`);
          });
        });
        Object.keys(rocket).forEach(name => {
          it("motorguide rocket " + name, async function() {
            expect(await errorOf('motorguide', { rocket: { ...rocket, [name]: bad } })).toBe(`Invalid rocket ${name} value.`);
          });
        });
        ['/servlets/search', '/api/v1/search.xml'].forEach(path => {
          it("nested XML " + path, async function() {
            const body = await post(path, '<search-request><manufacturer><a>1</a></manufacturer></search-request>');
            expect(body).toMatch(/<error>Invalid manufacturer value/);
          });
        });
        it("request that is only text", async function() {
          expect(await errorOf('search', { 'search-request': 'C6' })).toBe('Invalid search criterion "search-request".');
        });
      });
      it("number", async function() {
        const { error, matches } = JSON.parse(await post('/api/v1/search.json', '{"designation":123}'));
        expect(error).toBeUndefined();
        expect(matches).toBe(0);
      });
      ['<designation x="1">C6</designation>', '<manufacturer x="1">Estes</manufacturer>'].forEach(criterion => {
        it("legacy XML with an attribute " + criterion, async function() {
          const request = xml => `<search-request>${xml}</search-request>`;
          const body = await post('/servlets/search', request(criterion));
          expect(body).toMatch(/<result>/);
          expect(body).toBe(await post('/servlets/search', request(criterion.replace(' x="1"', ''))));
        });
      });
      it("is reported as JSON", async function() {
        const { criteria } = JSON.parse(await post('/api/v1/search.json', '{"designation":["C6","D12"]}'));
        expect(criteria.map(c => c.value)).toEqual(['["C6","D12"]']);
      });
    });
    describe("fractional common name", function() {
      const designations = body => JSON.parse(body).results.map(r => r.designation);
      it("GET", async function() {
        expect(designations(await get('/api/v1/search.json?commonName=1%2F2A6-2'))).toEqual(['1/2A6']);
      });
      it("POST", async function() {
        expect(designations(await post('/api/v1/search.json', '{"commonName":"1/2A6"}'))).toEqual(['1/2A6']);
      });
      it("legacy", async function() {
        const body = await post('/servlets/search', '<search-request><common-name>1/2A6</common-name></search-request>');
        expect(body).toMatch(/<designation>1\/2A6<\/designation>/);
      });
    });
    describe("ignoring case", function() {
      const matches = async query => JSON.parse(await get('/api/v1/search.json?' + query)).matches;
      it("manufacturer", async function() {
        const expected = await matches('manufacturer=Estes');
        expect(expected).toBeGreaterThan(0);
        expect(await matches('manufacturer=estes')).toBe(expected);
        expect(await matches('manufacturer=ESTES%20industries')).toBe(expected);
        expect(await matches('manufacturer=es')).toBe(expected);
      });
      it("cert. org.", async function() {
        const expected = await matches('certOrg=NAR');
        expect(expected).toBeGreaterThan(0);
        expect(await matches('certOrg=nar')).toBe(expected);
      });
      it("type and availability", async function() {
        const expected = await matches('type=reload&availability=OOP');
        expect(expected).toBeGreaterThan(0);
        expect(await matches('type=RELOAD&availability=oop')).toBe(expected);
      });
      it("all availabilities", async function() {
        const expected = await matches('type=reload');
        expect(expected).toBeGreaterThan(await matches('type=reload&availability=available'));
        expect(await matches('type=reload&availability=all')).toBe(expected);
      });
      it("unknown is still an error", async function() {
        const { error } = JSON.parse(await get('/api/v1/search.json?manufacturer=estus'));
        expect(error).toBe('Invalid manufacturer value "estus".');
      });
    });
    describe("alternate name and cert. date", function() {
      it("JSON", async function() {
        const { results } = JSON.parse(await get('/api/v1/search.json?commonName=J1999'));
        expect(results.map(r => [r.designation, r.altName, r.certDate])).toContain(['J1799N', 'J1999', '2006-05-20']);
      });
      it("XML", async function() {
        const response = await get('/api/v1/search.xml?designation=G80T');
        expect(response).toBeValidXML(API_SCHEMA);
        expect(response).toMatch(/<alt-designation>G80T<\/alt-designation>/);
        expect(response).toMatch(/<cert-date>2013-05-25<\/cert-date>/);
      });
      it("not in legacy", async function() {
        const response = await post('/servlets/search', '<search-request><designation>G80T</designation></search-request>');
        expect(response).toBeValidXML(LEGACY_SCHEMA);
        expect(response).toMatch(/<designation>G80T<\/designation>/);
        expect(response).not.toMatch(/<(alt-|cert-date)/);
      });
    });
    describe("nozzle", function() {
      const query = 'manufacturer=AeroTech&designation=K780R';
      it("JSON", async function() {
        const { results } = JSON.parse(await get('/api/v1/search.json?' + query));
        expect(results.map(r => [r.designation, r.nozzleInfo, r.nozzleExitDiameter]))
          .toEqual([['K780R', 'Medusa: center + 2 outer open', 19.05]]);
      });
      it("XML", async function() {
        const response = await get('/api/v1/search.xml?' + query);
        expect(response).toBeValidXML(API_SCHEMA);
        expect(response).toMatchN(/<nozzle-info>Medusa: center \+ 2 outer open<\/nozzle-info>/, 1);
        expect(response).toMatchN(/<nozzle-exit-diameter>19\.05<\/nozzle-exit-diameter>/, 1);
      });
      it("not in legacy", async function() {
        const response = await post('/servlets/search', '<search-request><manufacturer>AeroTech</manufacturer><designation>K780R</designation></search-request>');
        expect(response).toBeValidXML(LEGACY_SCHEMA);
        expect(response).toMatchN(/<designation>K780R<\/designation>/, 1);
        expect(response).not.toMatch(/nozzle/i);
      });
      it("rounds the diameter", async function() {
        // stored in meters, and 0.01113 * 1000 is 11.129999999999999
        const { results } = JSON.parse(await get('/api/v1/search.json?manufacturer=AeroTech&designation=H123W'));
        expect(results.map(r => [r.nozzleInfo, r.nozzleExitDiameter])).toEqual([[undefined, 11.13]]);
      });
      it("omitted when unknown", async function() {
        const { results } = JSON.parse(await get('/api/v1/search.json?manufacturer=Estes&designation=C6'));
        expect(results.length).toBe(1);
        expect(Object.keys(results[0]).filter(k => /nozzle/i.test(k))).toEqual([]);
      });
    });
    describe("by each criterion", function() {
      // narrowed by another criterion, so the results are few
      [
        { name: "commonName", query: 'manufacturer=AeroTech&commonName=G75', designations: ['HP-G75M', 'G75J'] },
        { name: "type", query: 'manufacturer=AeroTech&impulseClass=D&type=SU', designations: ['D10W', 'D21T'] },
        { name: "certOrg", query: 'designation=C6&certOrg=NAR', designations: ['C6'] },
        { name: "certOrg miss", query: 'designation=C6&certOrg=TRA', designations: [] },
        { name: "infoUpdatedSince", query: 'designation=L1090W&infoUpdatedSince=2015-11-14', designations: ['L1090W'] },
        { name: "infoUpdatedSince miss", query: 'designation=C6&infoUpdatedSince=2015-11-14', designations: [] },
      ].forEach(({ name, query, designations }) => {
        it(name + " JSON", async function() {
          const { results, criteria, error } = JSON.parse(await get('/api/v1/search.json?' + query));
          expect(error).toBeUndefined();
          expect(results.map(r => r.designation)).toEqual(designations);
          // each criterion matches something by itself
          expect(criteria.map(c => c.matches > 0)).toEqual(query.split('&').map(() => true));
        });
        it(name + " XML", async function() {
          const response = await get('/api/v1/search.xml?' + query);
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).not.toMatch(/<error>/);
          expect((response.match(/<designation>[^<]*/g) || []).map(e => e.replace('<designation>', ''))).toEqual(designations);
        });
      });
    });
    describe("POST", function() {
      it("manufacturer legacy", function(done) {
        const body = `<search-request>
                     <manufacturer>Estes</manufacturer>
                    </search-request>`;
        post('/servlets/search', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatch(/Estes/);
          expect(response).not.toMatch(/AeroTech/);
          expect(response).toMatch(/<matches>22<\/matches>/);
          expect(response).toMatchN(/<result>/, 20);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("manufacturer JSON", function(done) {
        const body = '{ "manufacturer": "Estes" }';
        post('/api/v1/search.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/Estes/);
          expect(response).not.toMatch(/AeroTech/);
          expect(response).toMatch(/"matches": *22/);
          expect(response).toMatchN(/"motorId":/, 20);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("manufacturer XML", function(done) {
        const body = `<search-request>
                     <manufacturer>Estes</manufacturer>
                    </search-request>`;
        post('/api/v1/search.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatch(/Estes/);
          expect(response).not.toMatch(/AeroTech/);
          expect(response).toMatch(/<matches>22<\/matches>/);
          expect(response).toMatchN(/<result>/, 20);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("hasDataFiles JSON", function(done) {
        const body = '{ "manufacturer": "Estes", "designation": "F50", "hasDataFiles": true }';
        post('/api/v1/search.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/"designation": *"F50"/);
          expect(response).toMatch(/"dataFiles": *1/);
          expect(response).toMatch(/"matches": *1/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("noDataFiles JSON", function(done) {
        const body = '{ "manufacturer": "Estes", "designation": "F26", "hasDataFiles": false }';
        post('/api/v1/search.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/"designation": *"F26"/);
          expect(response).toMatch(/"dataFiles": *0/);
          expect(response).toMatch(/"matches": *1/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("hasDataFiles miss JSON", function(done) {
        const body = '{ "manufacturer": "Estes", "designation": "F26", "hasDataFiles": true }';
        post('/api/v1/search.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/"matches": *0/);
          expect(response).not.toMatch(/"motorId":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("noDataFiles miss JSON", function(done) {
        const body = '{ "manufacturer": "Estes", "designation": "F50", "hasDataFiles": false }';
        post('/api/v1/search.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/"matches": *0/);
          expect(response).not.toMatch(/"motorId":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
  });

  describe("download", function() {
    describe("several motorIds", function() {
      const ids = ['56a409280002310000000146', '56a40928000231000000012d'];
      let expected;
      beforeAll(async function() {
        expected = JSON.parse(await post('/api/v1/download.json', JSON.stringify({ motorIds: ids }))).results;
        expect(new Set(expected.map(r => r.motorId)).size).toBe(2);
      });
      it("GET repeated", async function() {
        const response = await get('/api/v1/download.json?' + ids.map(id => 'motorIds=' + id).join('&'));
        expect(JSON.parse(response).results).toEqual(expected);
      });
      it("GET separated by commas", async function() {
        const response = await get('/api/v1/download.json?motorIds=' + ids.join(','));
        expect(JSON.parse(response).results).toEqual(expected);
      });
      it("GET motorId separated by commas", async function() {
        const response = await get('/api/v1/download.json?motorId=' + ids.join(','));
        expect(JSON.parse(response).results).toEqual(expected);
      });
      it("POST separated by commas", async function() {
        const response = await post('/api/v1/download.json', JSON.stringify({ motorIds: ids.join(', ') }));
        expect(JSON.parse(response).results).toEqual(expected);
      });
      it("XML separated by commas", async function() {
        const response = await post('/api/v1/download.xml', `<download-request><motor-ids>${ids.join(',')}</motor-ids></download-request>`);
        expect(response).toMatchN(/<simfile-id>/g, expected.length);
      });
    });
    const API_SCHEMA = "2026/download-response.xsd";
    const LEGACY_SCHEMA = "2014/download-response.xsd";
    describe("GET", function() {
      it("motorId JSON", function(done) {
        get('/api/v1/download.json?motorId=56a409280002310000000146').then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/"motorId": *"56a409280002310000000146"/);
          expect(response).toMatch(/"simfileId": *"56a409280002e900000003c5"/);
          expect(response).toMatch(/"data": *"PGVuZ2luZS1kYXRhYmF/);
          expect(response).not.toMatch(/"samples":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("motor-id XML", function(done) {
        get('/api/v1/download.xml?motor-id=56a409280002310000000146').then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatch(/<motor-id>56a409280002310000000146<\/motor-id>/);
          expect(response).toMatch(/<simfile-id>56a409280002e900000003c5<\/simfile-id>/);
          expect(response).toMatch(/<data>PGVuZ2luZS1kYXRhYmF/);
          expect(response).not.toMatch(/<samples>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("dates", function() {
      const C6 = '56a409280002310000000015';
      it("JSON", async function() {
        const { results } = JSON.parse(await get('/api/v1/download.json?motorId=' + C6));
        expect(results.map(r => [r.simfileId, r.uploadDate, r.measuredDate])).toEqual([
          ['56a409280002e90000000833', '2016-01-24', '2014-11-15'],
          ['56a409280002e9000000036d', '2008-06-26', undefined],
          ['56a409280002e900000004e7', '2007-01-09', undefined],
        ]);
      });
      it("XML", async function() {
        const response = await get('/api/v1/download.xml?motor-id=' + C6);
        expect(response).toBeValidXML(API_SCHEMA);
        expect(response).toMatchN(/<upload-date>/, 3);
        expect(response).toMatchN(/<measured-date>2014-11-15<\/measured-date>/, 1);
      });
      it("not in legacy", async function() {
        const search = await post('/servlets/search', '<search-request><manufacturer>Estes</manufacturer><designation>C6</designation></search-request>');
        const id = /<motor-id>(\d+)<\/motor-id>/.exec(search)[1];
        const response = await post('/servlets/download', `<download-request><motor-id>${id}</motor-id></download-request>`);
        expect(response).toBeValidXML(LEGACY_SCHEMA);
        expect(response).toMatchN(/<simfile-id>/, 3);
        expect(response).not.toMatch(/-date>/);
      });
    });
    describe("POST", function() {
      beforeAll(function(done) {
        // make sure ID is mapped for legacy API
        const body = `<search-request>
                     <manufacturer>AeroTech</manufacturer>
                     <impulseClass>K</impulseClass>
                     <diameter>54</diameter>
                    </search-request>`;
        post('/servlets/search', body).then(response => {
          const matches = response.match(/<motor-id>\d+<\/motor-id>/g);
          if (matches == null)
            return done(new Error('Legacy search returned no motor-id elements; ensure test database is loaded with testdb.sh'));
          const legacyIds = matches.map(e => e.replace(/<motor-id>(\d+)<\/motor-id>/, "$1"));
          legacyIds.sort((a, b) => parseInt(a) - parseInt(b));
          expect(legacyIds).toEqual(['301','306','326','344','346','358','359','486','494',
                                     '495','529','590','898','899','905','967','969','1034']);
          done();
        });
      });
      it("motorId JSON", function(done) {
        const body = '{ "motorId": "56a409280002310000000146" }';
        post('/api/v1/download.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"motorId": *"56a409280002310000000146"/, 2);
          expect(response).toMatch(/"simfileId": *"56a409280002e900000003c5"/);
          expect(response).toMatch(/"data": *"PGVuZ2luZS1kYXRhYmF/);
          expect(response).not.toMatch(/"samples":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("motor-id XML", function(done) {
        const body = `<download-request>
                     <motor-id>56a409280002310000000146</motor-id>
                    </download-request>`;
        post('/api/v1/download.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<motor-id>56a409280002310000000146<\/motor-id>/, 2);
          expect(response).toMatch(/<simfile-id>56a409280002e900000003c5<\/simfile-id>/);
          expect(response).toMatch(/<data>PGVuZ2luZS1kYXRhYmF/);
          expect(response).not.toMatch(/<samples>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("motor-id legacy", function(done) {
        const body = `<download-request>
                     <motor-id>326</motor-id>
                    </download-request>`;
        post('/servlets/download', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatchN(/<motor-id>326<\/motor-id>/, 2);
          expect(response).toMatch(/<simfile-id>113<\/simfile-id>/);
          expect(response).toMatch(/<data>PGVuZ2luZS1kYXRhYmF/);
          expect(response).not.toMatch(/<samples>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });

      it("motorIds JSON", function(done) {
        const body = '{ "motorIds": [ "56a409280002310000000146", "56a40928000231000000012d" ] }';
        post('/api/v1/download.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"motorId": *"56a40928000231000000012d"/, 2);
          expect(response).toMatchN(/"motorId": *"56a409280002310000000146"/, 2);
          expect(response).toMatchN(/"simfileId":/, 4);
          expect(response).toMatchN(/"data":/, 4);
          expect(response).not.toMatch(/"samples":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("motor-ids XML", function(done) {
        const body = `<download-request>
                     <motor-ids>
                      <id>56a40928000231000000012d</id>
                      <id>56a409280002310000000146</id>
                     </motor-ids>
                    </download-request>`;
        post('/api/v1/download.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<motor-id>56a40928000231000000012d<\/motor-id>/, 2);
          expect(response).toMatchN(/<motor-id>56a409280002310000000146<\/motor-id>/, 2);
          expect(response).toMatchN(/<simfile-id>/, 4);
          expect(response).toMatchN(/<data>/, 4);
          expect(response).not.toMatch(/<samples>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("motor-ids legacy", function(done) {
        const body = `<download-request>
                     <motor-ids>
                      <id>301</id>
                      <id>326</id>
                     </motor-ids>
                    </download-request>`;
        post('/servlets/download', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatchN(/<motor-id>301<\/motor-id>/, 2);
          expect(response).toMatchN(/<motor-id>326<\/motor-id>/, 2);
          expect(response).toMatchN(/<simfile-id>/, 4);
          expect(response).toMatchN(/<data>/, 4);
          expect(response).not.toMatch(/<samples>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
  });

  describe("getrockets", function() {
    const API_SCHEMA = "2020/getrockets-response.xsd";
    const LEGACY_SCHEMA = "2015/getrockets-response.xsd";
    describe("GET", function() {
      it("others JSON", function(done) {
        get('/api/v1/getrockets.json?username=flier.fred@gmail.com').then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"id":/, 4);
          expect(response).toMatch(/"name": *"Alpha III"/);
          expect(response).toMatch(/"name": *"Versatile"/);
          expect(response).toMatch(/"name": *"Commanche 3"/);
          expect(response).toMatch(/"name": *"Estes Cobra"/);
          expect(response).not.toMatch(/Secret Project/);
          expect(response).toMatchN(/"adapters": *\[/, 1);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("others XML", function(done) {
        get('/api/v1/getrockets.xml?username=flier.fred@gmail.com').then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<rocket>/, 4);
          expect(response).toMatch(/<name>Alpha III<\/name>/);
          expect(response).toMatch(/<name>Versatile<\/name>/);
          expect(response).toMatch(/<name>Commanche 3<\/name>/);
          expect(response).toMatch(/<name>Estes Cobra<\/name>/);
          expect(response).toMatchN(/<adapter>/, 1);
          expect(response).not.toMatch(/Secret Project/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("POST", function() {
      it("mine JSON", function(done) {
        const body = `{
                      "username": "flier.fred@gmail.com",
                      "password": "secret"
                    }`;
        post('/api/v1/getrockets.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"id":/, 5);
          expect(response).toMatch(/"name": *"Alpha III"/);
          expect(response).toMatch(/"name": *"Secret Project"/);
          expect(response).toMatch(/"name": *"Versatile"/);
          expect(response).toMatch(/"name": *"Commanche 3"/);
          expect(response).toMatch(/"name": *"Estes Cobra"/);
          expect(response).toMatchN(/"adapters": *\[/, 1);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("mine XML", function(done) {
        const body = `<getrockets-request>
                     <username>flier.fred@gmail.com</username>
                     <password>secret</password>
                    </getrockets-request>`;
        post('/api/v1/getrockets.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<rocket>/, 5);
          expect(response).toMatch(/<name>Alpha III<\/name>/);
          expect(response).toMatch(/<name>Secret Project<\/name>/);
          expect(response).toMatch(/<name>Versatile<\/name>/);
          expect(response).toMatch(/<name>Commanche 3<\/name>/);
          expect(response).toMatch(/<name>Estes Cobra<\/name>/);
          expect(response).toMatchN(/<adapter>/, 1);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("mine legacy", function(done) {
        const body = `<getrockets-request>
                     <username>flier.fred@gmail.com</username>
                     <password>secret</password>
                    </getrockets-request>`;
        post('/servlets/getrockets', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatchN(/<rocket>/, 5);
          expect(response).toMatch(/<name>Alpha III<\/name>/);
          expect(response).toMatch(/<name>Secret Project<\/name>/);
          expect(response).toMatch(/<name>Versatile<\/name>/);
          expect(response).toMatch(/<name>Commanche 3<\/name>/);
          expect(response).toMatch(/<name>Estes Cobra<\/name>/);
          expect(response).not.toMatch(/<adapter>/);
          expect(response).toBeExpected(/<id>100000\d<\/id>/g, '<id>100000x</id>');
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("others JSON", function(done) {
        const body = `{
                      "username": "flier.fred@gmail.com"
                    }`;
        post('/api/v1/getrockets.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"id":/, 4);
          expect(response).toMatch(/"name": *"Alpha III"/);
          expect(response).toMatch(/"name": *"Versatile"/);
          expect(response).toMatch(/"name": *"Commanche 3"/);
          expect(response).toMatch(/"name": *"Estes Cobra"/);
          expect(response).not.toMatch(/"name": *"Secret Project"/);
          expect(response).toMatchN(/"adapters": *\[/, 1);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("others XML", function(done) {
        const body = `<getrockets-request>
                     <username>flier.fred@gmail.com</username>
                    </getrockets-request>`;
        post('/api/v1/getrockets.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<rocket>/, 4);
          expect(response).toMatch(/<name>Alpha III<\/name>/);
          expect(response).toMatch(/<name>Versatile<\/name>/);
          expect(response).toMatch(/<name>Commanche 3<\/name>/);
          expect(response).toMatch(/<name>Estes Cobra<\/name>/);
          expect(response).not.toMatch(/<name>Secret Project<\/name>/);
          expect(response).toMatchN(/<adapter>/, 1);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("others legacy", function(done) {
        const body = `<getrockets-request>
                     <username>flier.fred@gmail.com</username>
                    </getrockets-request>`;
        post('/servlets/getrockets', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatchN(/<rocket>/, 4);
          expect(response).toMatch(/<name>Alpha III<\/name>/);
          expect(response).toMatch(/<name>Versatile<\/name>/);
          expect(response).toMatch(/<name>Commanche 3<\/name>/);
          expect(response).toMatch(/<name>Estes Cobra<\/name>/);
          expect(response).not.toMatch(/<name>Secret Project<\/name>/);
          expect(response).not.toMatch(/<adapter>/);
          expect(response).toBeExpected(/<id>100000\d<\/id>/g, '<id>100000x</id>');
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
  });

  describe("login", function() {
    const username = 'flier.fred@gmail.com';
    const basic = (user, password) => ({ Authorization: 'Basic ' + Buffer.from(user + ':' + password).toString('base64') });
    const refused = { error: 'Invalid username/password specified.' };
    const names = body => (JSON.parse(body).results || []).map(r => r.name);

    // verify the response body, then finish the spec
    function check(done, response, verify) {
      response.then(verify).catch(fail).then(done);
    }

    it("header gets private rockets", function(done) {
      check(done, get('/api/v1/getrockets.json', basic(username, 'secret')), body => {
        expect(names(body).length).toBe(5);
        expect(names(body)).toContain('Secret Project');
      });
    });
    it("header with POST", function(done) {
      check(done, post('/api/v1/getrockets.json', '{}', basic(username, 'secret')), body => {
        expect(names(body)).toContain('Secret Project');
      });
    });
    it("header with XML", function(done) {
      check(done, get('/api/v1/getrockets.xml', basic(username, 'secret')), body => {
        expect(body).toMatch(/<name>Secret Project<\/name>/);
      });
    });
    it("header with wrong password", function(done) {
      check(done, get('/api/v1/getrockets.json', basic(username, 'wrong')), body => {
        expect(JSON.parse(body)).toEqual(refused);
      });
    });
    it("header saves", function(done) {
      check(done, post('/api/v1/saverockets.json', '{"rockets":[]}', basic(username, 'secret')), body => {
        expect(JSON.parse(body)).toEqual({ results: [] });
      });
    });
    describe("password not sent safely", function() {
      const http = { 'X-Forwarded-Proto': 'http' },
            credentials = JSON.stringify({ username, password: 'secret', rockets: [] }),
            xml = `<getrockets-request><username>${username}</username><password>secret</password></getrockets-request>`;

      it("getrockets over HTTP", function(done) {
        check(done, post('/api/v1/getrockets.json', credentials, http), body => {
          expect(names(body)).toContain('Secret Project');
        });
      });
      it("saverockets over HTTP", function(done) {
        check(done, post('/api/v1/saverockets.json', credentials, http), body => {
          expect(JSON.parse(body)).toEqual({ results: [] });
        });
      });
      ['/api/v1/getrockets.xml', '/servlets/getrockets'].forEach(path => {
        it(path + " over HTTP", function(done) {
          check(done, post(path, xml, http), body => {
            expect(body).toMatch(/<name>Secret Project<\/name>/);
          });
        });
        it(path + " ignores a header sent with a username", function(done) {
          const publicOnly = xml.replace(/<password>.*<\/password>/, '');
          check(done, post(path, publicOnly, { ...http, ...basic(username, 'wrong') }), body => {
            expect(body).toMatch(/<name>Alpha III<\/name>/);
            expect(body).not.toMatch(/<name>Secret Project<\/name>/);
          });
        });
      });
      it("in the URL", function(done) {
        check(done, get(`/api/v1/getrockets.json?username=${username}&password=secret`, http), body => {
          expect(names(body)).toContain('Secret Project');
        });
      });
      it("wrong in the URL", function(done) {
        check(done, get(`/api/v1/getrockets.json?username=${username}&password=wrong`), body => {
          expect(JSON.parse(body)).toEqual(refused);
        });
      });
      it("header over HTTP is ignored", function(done) {
        check(done, get('/api/v1/getrockets.json', { ...http, ...basic(username, 'secret') }), body => {
          expect(JSON.parse(body)).toEqual(refused);
        });
      });
      it("header over HTTPS through several proxies", function(done) {
        check(done, get('/api/v1/getrockets.json', { 'X-Forwarded-Proto': 'https,http', ...basic(username, 'secret') }), body => {
          expect(names(body)).toContain('Secret Project');
        });
      });
    });
    it("no login", function(done) {
      check(done, get('/api/v1/getrockets.json'), body => {
        expect(JSON.parse(body)).toEqual(refused);
      });
    });
    it("username alone can't save", function(done) {
      check(done, post('/api/v1/saverockets.json', JSON.stringify({ username, rockets: [] })), body => {
        expect(JSON.parse(body)).toEqual(refused);
      });
    });
    [
      { username: { $regex: '^flier' } },
      { username: { $regex: '^flier' }, password: 'secret' },
      { username, password: { $gt: '' } },
    ].forEach(credentials => {
      ['getrockets', 'saverockets'].forEach(api => {
        it("query operator " + api + ' ' + JSON.stringify(credentials), function(done) {
          check(done, post('/api/v1/' + api + '.json', JSON.stringify({ ...credentials, rockets: [] })), body => {
            expect(JSON.parse(body)).toEqual(refused);
          });
        });
      });
    });
  });

  describe("saverockets", function() {
    function cleanup(done) {
      const shell = childProcess.spawn('mongosh', ['127.0.0.1'], { stdio: ['pipe', 'pipe', 'pipe'] });
      shell.stdin.write('use test\ndb.rockets.deleteMany({ name: { $regex: "^mobile", $options: "i" } })\n');
      shell.stdin.end();
      shell.on('close', (code) => {
        if (code !== 0)
          done(new Error('MongoDB cleanup failed. Ensure mongosh is installed and the test database is accessible at 127.0.0.1.'));
        else
          done();
      });
    }
    beforeEach(cleanup);
    afterAll(cleanup);

    const API_SCHEMA = "2020/saverockets-response.xsd";
    describe("missing values", function() {
      it("JSON", function(done) {
        const body = `{
                        "username": "flier.fred@gmail.com",
                        "password": "secret",
                        "rockets": [{
                          "clientId": "29384756-abcdef"
                         }]
                      }`;
        post('/api/v1/saverockets.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"clientId": *"29384756-abcdef"/, 1);
          expect(response).toMatchN(/"status": "invalid"/, 1);
          expect(response).toMatch(/"error": *"Missing rocket name value./);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const body = `<saverockets-request>
                        <username>flier.fred@gmail.com</username>
                        <password>secret</password>
                        <rockets>
                          <rocket>
                            <client-id>29384756-abcdef</client-id>
                          </rocket>
                        </rockets>
                      </saverockets-request>`;
        post('/api/v1/saverockets.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<client-id>29384756-abcdef<\/client-id>/, 1);
          expect(response).toMatchN(/<status>invalid<\/status>/, 1);
          expect(response).toMatch(/<error>Missing rocket name value./);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("unchanged-complete", function() {
      it("JSON", function(done) {
        const body = `{
                        "username": "flier.fred@gmail.com",
                        "password": "secret",
                        "rockets": [{
                          "clientId": "abcde-12345",
                          "id": "5f70ff46e645437e11edd06b",
                          "name": "Alpha III",
                          "public": true,
                          "bodyDiameterM": 0.024892,
                          "mmtDiameterMm": 18,
                          "mmtLengthMm": 76.2,
                          "mmtCount": 1,
                          "weightKg": 0.0340194,
                          "cd": 0.4,
                          "guideLengthM": 0.9144,
                          "website": "https://estesrockets.com/product/001256-alpha-iii/",
                          "comments": "This is my first rocket; I'm very proud!"
                        }]
                      }`;
        post('/api/v1/saverockets.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"clientId": *"abcde-12345"/, 1);
          expect(response).toMatchN(/"status": *"unchanged"/, 1);
          expect(response).not.toMatch(/"error":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const body = `<saverockets-request>
                        <username>flier.fred@gmail.com</username>
                        <password>secret</password>
                        <rockets>
                          <rocket>
                            <client-id>abcde-12345</client-id>
                            <id>5f70ff46e645437e11edd06b</id>
                            <name>Alpha III</name>
                            <public>true</public>
                            <body-diameter-m>0.024892</body-diameter-m>
                            <mmt-diameter-mm>18</mmt-diameter-mm>
                            <mmt-length-mm>76.2</mmt-length-mm>
                            <mmt-count>1</mmt-count>
                            <weight-kg>0.0340194</weight-kg>
                            <cd>0.4</cd>
                            <guide-length-m>0.9144</guide-length-m>
                            <website>https://estesrockets.com/product/001256-alpha-iii/</website>
                            <comments>This is my first rocket; I'm very proud!</comments>
                          </rocket>
                        </rockets>
                      </saverockets-request>`;
        post('/api/v1/saverockets.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<client-id>abcde-12345<\/client-id>/, 1);
          expect(response).toMatchN(/<status>unchanged<\/status>/, 1);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("unchanged-empty", function() {
      it("JSON", function(done) {
        const body = `{
                        "username": "flier.fred@gmail.com",
                        "password": "secret",
                        "rockets": [{
                          "clientId": "abcde-12345",
                          "id": "5f70ff46e645437e11edd06b"
                        }]
                      }`;
        post('/api/v1/saverockets.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"clientId": *"abcde-12345"/, 1);
          expect(response).toMatchN(/"status": *"unchanged"/, 1);
          expect(response).not.toMatch(/"error":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const body = `<saverockets-request>
                        <username>flier.fred@gmail.com</username>
                        <password>secret</password>
                        <rockets>
                          <client-id>abcde-12345</client-id>
                          <id>5f70ff46e645437e11edd06b</id>
                        </rockets>
                      </saverockets-request>`;
        post('/api/v1/saverockets.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<client-id>abcde-12345<\/client-id>/, 1);
          expect(response).toMatchN(/<status>unchanged<\/status>/, 1);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("create-two", function() {
      it("JSON", function(done) {
        const body = `{
                        "username": "flier.fred@gmail.com",
                        "password": "secret",
                        "rockets": [{
                          "clientId": "1",
                          "name": "Mobile One",
                          "public": true,
                          "bodyDiameterM": 0.024892,
                          "mmtDiameterMm": 18,
                          "mmtLengthMm": 76.2,
                          "mmtCount": 1,
                          "weightKg": 0.0340194,
                          "cd": 0.4,
                          "guideLengthM": 0.9144,
                          "website": "https://flierfred.com/",
                          "comments": "built at the launch!"
                        }, {
                          "clientId": "2",
                          "name": "Mobile Two",
                          "bodyDiameterM": 0.033782,
                          "mmtDiameterMm": 24,
                          "mmtLengthMm": 152.4,
                          "weightKg": 0.0850485,
                          "adapters": [{
                            "mmtDiameterMm": 18,
                            "mmtLengthMm": 76.2,
                            "weightKg": 0.01417475
                          }],
                          "cd": 0.45,
                          "guideLengthM": 0.9144
                        }]
                      }`;
        post('/api/v1/saverockets.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"clientId":/, 2);
          expect(response).toMatchN(/"clientId": *"1"/, 1);
          expect(response).toMatchN(/"clientId": *"2"/, 1);
          expect(response).toMatchN(/"id":/, 2);
          expect(response).toMatchN(/"name":/, 2);
          expect(response).toMatchN(/"status": *"created"/, 2);
          expect(response).not.toMatch(/"error":/);
          expect(response).toBeExpected(/"id": *"[^"]*"/g, '"id": "..."');
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const body = `<saverockets-request>
                        <username>flier.fred@gmail.com</username>
                        <password>secret</password>
                        <rockets>
                          <rocket>
                            <client-id>1</client-id>
                            <name>Mobile One</name>
                            <public>true</public>
                            <body-diameter-m>0.024892</body-diameter-m>
                            <mmt-diameter-mm>18</mmt-diameter-mm>
                            <mmt-length-mm>76.2</mmt-length-mm>
                            <mmt-count>1</mmt-count>
                            <weight-kg>0.0340194</weight-kg>
                            <cd>0.4</cd>
                            <guide-length-m>0.9144</guide-length-m>
                            <website>https://flierfred.com/</website>
                            <comments>built at the launch!</comments>
                          </rocket>
                          <rocket>
                            <client-id>2</client-id>
                            <name>Mobile Two</name>
                            <body-diameter-m>0.033782</body-diameter-m>
                            <mmt-diameter-mm>24</mmt-diameter-mm>
                            <mmt-length-mm>152.4</mmt-length-mm>
                            <weight-kg>0.0850485</weight-kg>
                            <adapters>
                              <adapter>
                                <mmt-diameter-mm>18</mmt-diameter-mm>
                                <mmt-length-mm>76.2</mmt-length-mm>
                                <weight-kg>0.01417475</weight-kg>
                              </adapter>
                            </adapters>
                            <cd>0.45</cd>
                            <guide-length-m>0.9144</guide-length-m>
                          </rocket>
                        </rockets>
                      </saverockets-request>`;
        post('/api/v1/saverockets.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<client-id>/, 2);
          expect(response).toMatchN(/<client-id>1<\/client-id>/, 1);
          expect(response).toMatchN(/<client-id>2<\/client-id>/, 1);
          expect(response).toMatchN(/<id>/, 2);
          expect(response).toMatchN(/<name>/, 2);
          expect(response).toMatchN(/<status>created<\/status>/, 2);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected(/<id>[^<]*/g, '<id>...');
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("update-one", function() {
      it("JSON", function(done) {
        const create = `{
                          "username": "flier.fred@gmail.com",
                          "password": "secret",
                          "rockets": [{
                            "clientId": "3",
                            "name": "Mobile Three",
                            "bodyDiameterM": 0.024892,
                            "mmtDiameterMm": 18,
                            "mmtLengthMm": 76.2,
                            "mmtCount": 1,
                            "weightKg": 0.0340194,
                            "cd": 0.4,
                            "guideLengthM": 0.9144
                          }]
                        }`;
        post('/api/v1/saverockets.json', create).then(created => {
          expect(created).toBeValidJSON();
          expect(created).toMatchN(/"clientId":/, 1);
          expect(created).toMatchN(/"id":/, 1);
          expect(created).toMatch(/"name": *"Mobile Three"/);
          expect(created).toMatchN(/"status": *"created"/, 1);
          expect(created).not.toMatch(/"error":/);
          const id = JSON.parse(created).results[0].id;
          expect(id).toMatch(/^[0-9a-f]{24}$/i);

          const update = `{
                            "username": "flier.fred@gmail.com",
                            "password": "secret",
                            "rockets": [{
                              "clientId": "3",
                              "id": "${id}",
                              "name": "Mobile Three (2)",
                              "bodyDiameterM": 0.075,
                              "mmtDiameterMm": 29,
                              "mmtLengthMm": 208,
                              "mmtCount": 3,
                              "weightKg": 0.065,
                              "cd": 0.5,
                              "guideLengthM": 2
                            }]
                          }`;
          post('/api/v1/saverockets.json', update).then(updated => {
            expect(updated).toBeValidJSON();
            expect(updated).toMatchN(/"clientId":/, 1);
            expect(updated).toMatch(/"clientId": *"3"/);
            expect(updated).toMatchN(/"id":/, 1);
            expect(updated).toMatch(/"name": *"Mobile Three \(2\)"/);
            expect(updated).toMatchN(/"status": *"updated"/, 1);
            expect(updated).not.toMatch(/"error":/);

            const list = `{
                          "username": "flier.fred@gmail.com",
                          "password": "secret"
                        }`;
            post('/api/v1/getrockets.json', list).then(listed => {
              expect(listed).toBeValidJSON();
              expect(listed).toMatchN(/"id":/, 6);
              expect(listed).toMatch(/"name": *"Mobile Three \(2\)"/);
              expect(listed).toMatch(/"bodyDiameterM": *0.075/);
              expect(listed).toMatch(/"mmtDiameterMm": *29/);
              expect(listed).toMatch(/"mmtLengthMm": *208/);
              expect(listed).toMatch(/"mmtCount": *3/);
              expect(listed).toMatch(/"weightKg": *0.065/);
              expect(listed).toMatch(/"cd": *0.5/);
              expect(listed).toMatch(/"guideLengthM": *2/);
              expect(listed).toBeExpected(/"(id|createdOn|updatedOn)": *"[^"]*"/g, '"$1": "..."');
              done();
            }).catch(e => {
              fail(e);
              done();
            });
          }).catch(e => {
            fail(e);
            done();
          });
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const create = `<saverockets-request>
                          <username>flier.fred@gmail.com</username>
                          <password>secret</password>
                          <rockets>
                            <rocket>
                              <client-id>3</client-id>
                              <name>Mobile Three</name>
                              <body-diameter-m>0.024892</body-diameter-m>
                              <mmt-diameter-mm>18</mmt-diameter-mm>
                              <mmt-length-mm>76.2</mmt-length-mm>
                              <mmt-count>1</mmt-count>
                              <weight-kg>0.0340194</weight-kg>
                              <cd>0.4</cd>
                              <guide-length-m>0.914</guide-length-m>
                            </rocket>
                          </rockets>
                        </saverockets-request>`;
        post('/api/v1/saverockets.xml', create).then(created => {
          expect(created).toBeValidXML(API_SCHEMA);
          expect(created).toMatchN(/<client-id>/, 1);
          expect(created).toMatchN(/<id>/, 1);
          expect(created).toMatch(/<name>Mobile Three<\/name>/);
          expect(created).toMatchN(/<status>created<\/status>/, 1);
          expect(created).not.toMatch(/<error>/);
          const id = created.replace(/\s+/g, ' ').replace(/^.*<id>([^<]+)<\/id>.*$/, '$1');
          expect(id).toMatch(/^[0-9a-f]{24}$/i);

          const update = `<saverockets-request>
                            <username>flier.fred@gmail.com</username>
                            <password>secret</password>
                            <rockets>
                              <rocket>
                                <client-id>3</client-id>
                                <id>${id}</id>
                                <name>Mobile Three (2)</name>
                                <body-diameter-m>0.075</body-diameter-m>
                                <mmt-diameter-mm>29</mmt-diameter-mm>
                                <mmt-length-mm>208</mmt-length-mm>
                                <mmt-count>3</mmt-count>
                                <weight-kg>0.065</weight-kg>
                                <cd>0.5</cd>
                                <guide-length-m>2</guide-length-m>
                              </rocket>
                            </rockets>
                          </saverockets-request>`;
          post('/api/v1/saverockets.xml', update).then(updated => {
            expect(created).toBeValidXML(API_SCHEMA);
            expect(updated).toMatchN(/<client-id>/, 1);
            expect(updated).toMatch(/<client-id>3<\/client-id>/);
            expect(updated).toMatchN(/<id>/, 1);
            expect(updated).toMatch(/<name>Mobile Three \(2\)<\/name>/);
            expect(updated).toMatchN(/<status>updated<\/status>/, 1);
            expect(updated).not.toMatch(/<error>/);

            const list = `<getrockets-request>
                          <username>flier.fred@gmail.com</username>
                          <password>secret</password>
                        </getrockets-request>`;
            post('/api/v1/getrockets.xml', list).then(listed => {
              expect(listed).toMatchN(/<rocket>/, 6);
              expect(listed).toMatch(/<name>Mobile Three \(2\)<\/name>/);
              expect(listed).toMatch(/<body-diameter-m>0.075<\/body-diameter-m>/);
              expect(listed).toMatch(/<mmt-diameter-mm>29<\/mmt-diameter-mm>/);
              expect(listed).toMatch(/<mmt-length-mm>208<\/mmt-length-mm>/);
              expect(listed).toMatch(/<mmt-count>3<\/mmt-count>/);
              expect(listed).toMatch(/<weight-kg>0.065<\/weight-kg>/);
              expect(listed).toMatch(/<cd>0.5<\/cd>/);
              expect(listed).toMatch(/<guide-length-m>2<\/guide-length-m>/);
              expect(listed).toBeExpected(/<(id|created-on|updated-on)>[^<]*/g, '<$1>...');
              done();
            }).catch(e => {
              fail(e);
              done();
            });
          }).catch(e => {
            fail(e);
            done();
          });
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
  });
  describe("motorguide", function() {
    const API_SCHEMA = "2020/motorguide-response.xsd";
    const LEGACY_SCHEMA = "2014/motorguide-response.xsd";
    describe("missing values", function() {
      it("JSON", function(done) {
        const body = `{
                        "rocket": {
                          "name": "Empty"
                        }
                      }`;
        post('/api/v1/motorguide.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/"error": *"Invalid rocket bodyDiameterM value./);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Empty</name>
                        </rocket>
                      </motorguide-request>`;
        post('/api/v1/motorguide.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatch(/<error>Invalid rocket body-diameter-m value./);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("legacy", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Empty</name>
                        </rocket>
                      </motorguide-request>`;
        post('/servlets/motorguide', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatch(/<error>Invalid rocket body-diameter-m value./);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("unmatched-criteria", function() {
      it("JSON", function(done) {
        const body = `{
                        "rocket": {
                          "name": "Sample",
                          "bodyDiameterM": 0.024892,
                          "mmtDiameterMm": 18,
                          "mmtLengthMm": 76.2,
                          "weightKg": 0.0340194,
                          "cd": 0.4,
                          "guideLengthM": 0.9144
                        },
                        "manufacturer": "Kosdon",
                        "impulseClass": "A"
                      }`;
        post('/api/v1/motorguide.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"matches": *[1-9][0-9]*/, 2);
          expect(response).toMatch(/"matches": *0,/);
          expect(response).toMatch(/"okCount": *0,/);
          expect(response).toMatch(/"failedCount": *0/);
          expect(response).not.toMatch(/"error":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Sample</name>
                          <body-diameter-m>0.024892</body-diameter-m>
                          <mmt-diameter-mm>18</mmt-diameter-mm>
                          <mmt-length-mm>76.2</mmt-length-mm>
                          <weight-kg>0.0340194</weight-kg>
                          <cd>0.4</cd>
                          <guide-length-m>0.914</guide-length-m>
                        </rocket>
                        <manufacturer>Kosdon</manufacturer>
                        <impulseClass>A</impulseClass>
                      </motorguide-request>`;
        post('/api/v1/motorguide.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<criterion>/, 2);
          expect(response).toMatch(/<matches>42<\/matches>/);
          expect(response).toMatch(/<matches>6<\/matches>/);
          expect(response).toMatch(/<matches>0<\/matches>/);
          expect(response).toMatch(/<results ok-count="0" failed-count="0"\/>/);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("legacy", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Sample</name>
                          <body-diameter-m>0.024892</body-diameter-m>
                          <mmt-diameter-mm>18</mmt-diameter-mm>
                          <mmt-length-mm>76.2</mmt-length-mm>
                          <weight-kg>0.0340194</weight-kg>
                          <cd>0.4</cd>
                          <guide-length-m>0.914</guide-length-m>
                        </rocket>
                        <manufacturer>Kosdon</manufacturer>
                        <impulseClass>A</impulseClass>
                      </motorguide-request>`;
        post('/servlets/motorguide', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatchN(/<criterion>/, 2);
          expect(response).toMatch(/<matches>42<\/matches>/);
          expect(response).toMatch(/<matches>6<\/matches>/);
          expect(response).toMatch(/<matches>0<\/matches>/);
          expect(response).toMatch(/<results ok-count="0" failed-count="0"\/>/);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("unmatched-mmt", function() {
      it("JSON", function(done) {
        const body = `{
                        "rocket": {
                          "name": "Sample",
                          "bodyDiameterM": 0.024892,
                          "mmtDiameterMm": 29,
                          "mmtLengthMm": 76.2,
                          "weightKg": 0.0340194,
                          "cd": 0.4,
                          "guideLengthM": 0.9144
                        },
                        "impulseClass": "D"
                      }`;
        post('/api/v1/motorguide.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatch(/"matches": *10,/);
          expect(response).toMatchN(/"motorId"/, 0);
          expect(response).toMatch(/"okCount": *0,/);
          expect(response).toMatch(/"failedCount": *0/);
          expect(response).not.toMatch(/"error":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Sample</name>
                          <body-diameter-m>0.024892</body-diameter-m>
                          <mmt-diameter-mm>29</mmt-diameter-mm>
                          <mmt-length-mm>76.2</mmt-length-mm>
                          <weight-kg>0.0340194</weight-kg>
                          <cd>0.4</cd>
                          <guide-length-m>0.914</guide-length-m>
                        </rocket>
                        <impulseClass>D</impulseClass>
                      </motorguide-request>`;
        post('/api/v1/motorguide.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<criterion>/, 1);
          expect(response).toMatchN(/<result>/, 0);
          expect(response).toMatch(/<matches>10<\/matches>/);
          expect(response).toMatch(/<results ok-count="0" failed-count="0"\/>/);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("legacy", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Sample</name>
                          <body-diameter-m>0.024892</body-diameter-m>
                          <mmt-diameter-mm>29</mmt-diameter-mm>
                          <mmt-length-mm>76.2</mmt-length-mm>
                          <weight-kg>0.0340194</weight-kg>
                          <cd>0.4</cd>
                          <guide-length-m>0.914</guide-length-m>
                        </rocket>
                        <impulseClass>D</impulseClass>
                      </motorguide-request>`;
        post('/servlets/motorguide', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatchN(/<criterion>/, 1);
          expect(response).toMatchN(/<result>/, 0);
          expect(response).toMatch(/<matches>10<\/matches>/);
          expect(response).toMatch(/<results ok-count="0" failed-count="0"\/>/);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("no-criteria", function() {
      it("JSON", function(done) {
        const body = `{
                        "rocket": {
                          "name": "Sample",
                          "bodyDiameterM": 0.024892,
                          "mmtDiameterMm": 18,
                          "mmtLengthMm": 76.2,
                          "weightKg": 0.085,
                          "cd": 0.4,
                          "guideLengthM": 0.9144
                        }
                      }`;
        post('/api/v1/motorguide.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"matches":/, 1);
          expect(response).toMatch(/"matches": *280,/);
          expect(response).toMatchN(/"motorId"/, 5);
          expect(response).toMatch(/"okCount": 5,/);
          expect(response).toMatch(/"failedCount": 7/);
          expect(response).toMatchN(/"status": *"ok"/, 5);
          expect(response).not.toMatch(/"error":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Sample</name>
                          <body-diameter-m>0.024892</body-diameter-m>
                          <mmt-diameter-mm>18</mmt-diameter-mm>
                          <mmt-length-mm>76.2</mmt-length-mm>
                          <weight-kg>0.085</weight-kg>
                          <cd>0.4</cd>
                          <guide-length-m>0.914</guide-length-m>
                        </rocket>
                      </motorguide-request>`;
        post('/api/v1/motorguide.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<criterion>/, 0);
          expect(response).toMatch(/<matches>280<\/matches>/);
          expect(response).toMatchN(/<result>/, 5);
          expect(response).toMatchN(/<status>ok<\/status>/, 5);
          expect(response).toMatch(/<results ok-count="5" failed-count="7">/);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("legacy", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Sample</name>
                          <body-diameter-m>0.024892</body-diameter-m>
                          <mmt-diameter-mm>18</mmt-diameter-mm>
                          <mmt-length-mm>76.2</mmt-length-mm>
                          <weight-kg>0.085</weight-kg>
                          <cd>0.4</cd>
                          <guide-length-m>0.914</guide-length-m>
                        </rocket>
                      </motorguide-request>`;
        post('/servlets/motorguide', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatchN(/<criterion>/, 0);
          expect(response).toMatch(/<matches>280<\/matches>/);
          expect(response).toMatchN(/<result>/, 5);
          expect(response).toMatchN(/<status>ok<\/status>/, 5);
          expect(response).toMatch(/<results ok-count="5" failed-count="7">/);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
    describe("all-failed", function() {
      it("JSON", function(done) {
        const body = `{
                        "rocket": {
                          "name": "Sample",
                          "bodyDiameterM": 0.024892,
                          "mmtDiameterMm": 18,
                          "mmtLengthMm": 76.2,
                          "weightKg": 0.283,
                          "cd": 0.4,
                          "guideLengthM": 0.9144
                        }
                      }`;
        post('/api/v1/motorguide.json', body).then(response => {
          expect(response).toBeValidJSON();
          expect(response).toMatchN(/"matches":/, 1);
          expect(response).toMatch(/"matches": *280,/);
          expect(response).toMatchN(/"motorId"/, 12);
          expect(response).toMatch(/"okCount": 0,/);
          expect(response).toMatch(/"failedCount": 12/);
          expect(response).toMatchN(/"status": *"guide-vel"/, 12);
          expect(response).not.toMatch(/"error":/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("XML", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Sample</name>
                          <body-diameter-m>0.024892</body-diameter-m>
                          <mmt-diameter-mm>18</mmt-diameter-mm>
                          <mmt-length-mm>76.2</mmt-length-mm>
                          <weight-kg>0.283</weight-kg>
                          <cd>0.4</cd>
                          <guide-length-m>0.914</guide-length-m>
                        </rocket>
                      </motorguide-request>`;
        post('/api/v1/motorguide.xml', body).then(response => {
          expect(response).toBeValidXML(API_SCHEMA);
          expect(response).toMatchN(/<criterion>/, 0);
          expect(response).toMatchN(/<result>/, 12);
          expect(response).toMatch(/<matches>280<\/matches>/);
          expect(response).toMatch(/<results ok-count="0" failed-count="12">/);
          expect(response).toMatchN(/<status>guide-vel<\/status>/, 12);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
      it("legacy", function(done) {
        const body = `<motorguide-request>
                        <rocket>
                          <name>Sample</name>
                          <body-diameter-m>0.024892</body-diameter-m>
                          <mmt-diameter-mm>18</mmt-diameter-mm>
                          <mmt-length-mm>76.2</mmt-length-mm>
                          <weight-kg>0.283</weight-kg>
                          <cd>0.4</cd>
                          <guide-length-m>0.914</guide-length-m>
                        </rocket>
                      </motorguide-request>`;
        post('/servlets/motorguide', body).then(response => {
          expect(response).toBeValidXML(LEGACY_SCHEMA);
          expect(response).toMatchN(/<criterion>/, 0);
          expect(response).toMatchN(/<result>/, 12);
          expect(response).toMatch(/<matches>280<\/matches>/);
          expect(response).toMatch(/<results ok-count="0" failed-count="12">/);
          expect(response).toMatchN(/<status>guide-vel<\/status>/, 12);
          expect(response).not.toMatch(/<error>/);
          expect(response).toBeExpected();
          done();
        }).catch(e => {
          fail(e);
          done();
        });
      });
    });
  });

  afterAll(function() {
    if (updateExpected)
      throw new Error("expectations updated; reset updateExpected to false");
  });
});
