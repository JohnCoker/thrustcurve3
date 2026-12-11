'use strict';

// Golden files: each graph type drawn from fixed inputs and compared with the SVG
// in expected/, so any visible change shows up. These cannot tell a right change from
// a wrong one; graphs-structure-spec.js checks that what is drawn matches the data.
//
// To re-bless after an intended change, set updateExpected to true, run test:lib once,
// set it back, and review the diff (open the .svg files in a browser to see them).
const updateExpected = false;

const fs = require('fs'),
      path = require('path'),
      errors = require('../../../lib/errors'),
      parsers = require('../../../simulate/parsers'),
      graphs = require('..');

const dir = path.join(__dirname, 'expected');

// Numbers in attributes (coordinates and sizes) are rounded to 0.01 so floating-point
// noise is not a change. Text, such as labels and tooltips, is compared exactly.
function normalize(svg) {
  return svg.replace(/="[^"]*"/g, attr =>
    attr.replace(/-?[0-9]+\.[0-9]+/g, n => String(Math.round(Number(n) * 100) / 100)));
}

function check(name, image) {
  expect(image).toBeDefined();
  const actual = normalize(image.render()) + '\n';
  const file = path.join(dir, name + '.svg');
  if (updateExpected) {
    fs.writeFileSync(file, actual);
    return;
  }
  if (!fs.existsSync(file)) {
    fail('missing ' + path.relative(process.cwd(), file) + '; set updateExpected to create it');
    return;
  }
  const expected = fs.readFileSync(file, 'utf8');
  if (actual !== expected) {
    // point at the first differing line rather than dumping both files
    const a = actual.split('\n'), e = expected.split('\n');
    let i = 0;
    while (i < a.length && a[i] === e[i])
      i++;
    fail(name + '.svg differs at line ' + (i + 1) + ':\n  expected: ' + e[i] + '\n  actual:   ' + a[i]);
  }
}

const curve = parsers.parseData('RASP',
  'K550W 54 410 0 0.919744 1.48736 AT\n' +
  '0.065 604.264\n0.5 700\n1.0 650\n2.0 550\n3.0 300\n3.356 0\n', errors.print);

describe("graphs golden", function() {
  beforeEach(function() {
    // the copyright shows the current year
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 5, 1));
  });
  afterEach(function() {
    jasmine.clock().uninstall();
  });

  it("thrustCurve", function() {
    check('thrustcurve', graphs.thrustCurve({
      data: curve, width: 500, height: 300, title: 'AeroTech K550W', unit: 'lbf',
    }));
  });

  it("impulseComparison", function() {
    check('impulsecomparison', graphs.impulseComparison({
      stat: 'avgThrust', width: 600, height: 400, title: 'Average Thrust',
      motors: [
        { _id: 'q', totalImpulse: 0.59, avgThrust: 2.36, commonName: '1/4A3' },
        { _id: 'a8', totalImpulse: 2.32, avgThrust: 3.18, commonName: 'A8' },
        { _id: 'b6', totalImpulse: 4.33, avgThrust: 5.03, commonName: 'B6' },
        { _id: 'c6', totalImpulse: 8.82, avgThrust: 4.74, commonName: 'C6' },
        { _id: 'd12', totalImpulse: 16.84, avgThrust: 10.21, commonName: 'D12' },
      ],
    }));
  });

  it("thrustCurveComparison", function() {
    check('thrustcurvecomparison', graphs.thrustCurveComparison({
      width: 800, height: 500, unit: 'N',
      motors: [
        { _id: 'long', commonName: 'K550', burnTime: 3.3, data: curve },
        { _id: 'short', commonName: 'J900', burnTime: 1.1,
          data: { points: [{ time: 0.1, thrust: 900 }, { time: 0.6, thrust: 850 }, { time: 1.2, thrust: 0 }] } },
      ],
    }));
  });

  it("histogram", function() {
    check('histogram', graphs.histogram({
      histogram: { n: 5, buckets: [1, 0, 4, 2, 1], minX: 10, maxX: 60, rangeX: 50, maxY: 4 },
      primary: 35, width: 200, height: 100,
    }));
  });

  it("scatter", function() {
    check('scatter', graphs.scatter({
      width: 400, height: 300, title: 'Results', xLegend: 'Altitude', yLegend: 'Velocity',
      points: [
        { x: 1, y: 10, label: 'A', link: '/motors/a/' },
        { x: 2, y: 40, label: 'B' },
        { x: 3, y: 30, label: 'C' },
      ],
    }));
  });

  it("is not left updating", function() {
    expect(updateExpected).toBe(false);
  });
});
