'use strict';

// Structural checks: parse the SVG and check that what is drawn matches the data,
// through the axis labels and their grid lines, so layout and color changes do not
// break these. graphs-golden-spec.js catches any visible change.

const xmlparser = require('xml-parser'),
      errors = require('../../../lib/errors'),
      units = require('../../../lib/units'),
      context = require('../../../lib/context'),
      parsers = require('../../../simulate/parsers'),
      analyze = require('../../../simulate/analyze'),
      graphs = require('..');

const CurveStroke = '#9e1a20';
const GridStroke = '#aaa';

function parse(image) {
  expect(image).toBeDefined();
  const text = image.render();
  expect(text).not.toMatch(/NaN|undefined|Infinity/);
  const root = xmlparser(text).root;
  expect(root.name).toBe('svg');
  return root;
}

function find(node, name, out) {
  out = out || [];
  if (node.name === name)
    out.push(node);
  (node.children || []).forEach(c => find(c, name, out));
  return out;
}

function texts(root) {
  return find(root, 'text').map(t => t.content);
}

function pointsOf(polyline) {
  return polyline.attributes.points.split(' ').map(p => p.split(',').map(Number));
}

function isNumber(s) {
  return /^-?[0-9]+(\.[0-9]+)?$/.test(s);
}

// Grid lines with their axis labels, in drawing order. A vertical line shares its
// label's x; horizontal lines and labels pair up in order.
function axes(root) {
  const grid = find(root, 'polyline').filter(p => p.attributes.stroke === GridStroke).map(pointsOf);
  const vertical = grid.filter(p => p.length === 2 && p[0][0] === p[1][0]);
  const horizontal = grid.filter(p => p.length === 2 && p[0][1] === p[1][1]);
  const labels = find(root, 'text').filter(t => isNumber(t.content));
  const xLabels = labels.filter(t => t.attributes['text-anchor'] === 'middle');
  const yLabels = labels.filter(t => t.attributes['text-anchor'] === 'end');
  expect(xLabels.length).toBe(vertical.length);
  expect(yLabels.length).toBe(horizontal.length);
  const x = xLabels.map((t, i) => {
    expect(Number(t.attributes.x)).toBeCloseTo(vertical[i][0][0], 6);
    return { value: Number(t.content), pos: vertical[i][0][0] };
  });
  const y = yLabels.map((t, i) => ({ value: Number(t.content), pos: horizontal[i][0][1] }));
  return { x: linear(x), y: linear(y), xLabels: x, yLabels: y };
}

// the map from value to position the labels describe; every label must be on it
function linear(ticks) {
  expect(ticks.length).toBeGreaterThan(1);
  const a = ticks[0], b = ticks[ticks.length - 1];
  const scale = (b.pos - a.pos) / (b.value - a.value);
  const f = v => a.pos + (v - a.value) * scale;
  ticks.forEach(t => expect(t.pos).toBeCloseTo(f(t.value), 6));
  // evenly spaced and increasing values
  for (let i = 1; i < ticks.length; i++)
    expect(ticks[i].value - ticks[i - 1].value).toBeCloseTo(ticks[1].value - ticks[0].value, 6);
  f.min = a.value;
  f.max = b.value;
  return f;
}

function withinCanvas(root) {
  const w = Number(root.attributes.width), h = Number(root.attributes.height);
  find(root, 'polyline').forEach(p => pointsOf(p).forEach(([x, y]) => {
    expect(x).not.toBeLessThan(-0.001);
    expect(x).not.toBeGreaterThan(w + 0.001);
    expect(y).not.toBeLessThan(-0.001);
    expect(y).not.toBeGreaterThan(h + 0.001);
  }));
  find(root, 'circle').forEach(c => {
    expect(Number(c.attributes.cx)).not.toBeLessThan(0);
    expect(Number(c.attributes.cx)).not.toBeGreaterThan(w);
    expect(Number(c.attributes.cy)).not.toBeLessThan(0);
    expect(Number(c.attributes.cy)).not.toBeGreaterThan(h);
  });
}

function fakeResponse() {
  const r = { calls: [] };
  r.status = function(v) { r.calls.push(['status', v]); return r; };
  r.type = function(v) { r.calls.push(['type', v]); return r; };
  r.send = function(v) { r.calls.push(['send', v]); return r; };
  return r;
}

const curve = parsers.parseData('RASP',
  'K550W 54 410 0 0.919744 1.48736 AT\n' +
  '0.065 604.264\n0.5 700\n1.0 650\n2.0 550\n3.0 300\n3.356 0\n', errors.print);
const stats = analyze.stats(curve);

describe("graphs structure", function() {
  beforeEach(function() {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 5, 1));
  });
  afterEach(function() {
    jasmine.clock().uninstall();
  });

  describe("thrustCurve", function() {
    const lbf = units.force.get('lbf');

    function draw(spec) {
      return graphs.thrustCurve(Object.assign({ data: curve, width: 500, height: 300 }, spec));
    }

    it("needs usable data", function() {
      expect(graphs.thrustCurve()).toBeUndefined();
      expect(graphs.thrustCurve({})).toBeUndefined();
      expect(graphs.thrustCurve({ data: { points: [] } })).toBeUndefined();
    });

    it("size", function() {
      const root = parse(graphs.thrustCurve({ data: curve }));
      expect(root.attributes.width).toBe('300');
      expect(root.attributes.height).toBe('200');
      expect(parse(draw({})).attributes.viewBox).toBe('0 0 500 300');
    });

    it("titles and legends", function() {
      const t = texts(parse(draw({ title: 'AeroTech K550W', unit: 'lbf' })));
      expect(t).toContain('AeroTech K550W');
      expect(t).toContain('© ThrustCurve.org 2026');
      expect(t).toContain('Time (seconds)');
      expect(t).toContain('Thrust (' + lbf.description + ')');
    });

    it("axes cover the data", function() {
      const a = axes(parse(draw({ unit: 'lbf' })));
      expect(a.x.min).toBe(0);
      expect(a.x.max).not.toBeLessThan(stats.maxTime);
      expect(a.y.min).toBe(0);
      expect(a.y.max).not.toBeLessThan(stats.maxThrust * lbf.fromMKS(1));
    });

    ['N', 'lbf'].forEach(unitName => {
      it("curve and points are at the data values in " + unitName, function() {
        const unit = units.force.get(unitName);
        const root = parse(draw({ unit: unitName }));
        const a = axes(root);
        const expected = [[0, 0]].concat(curve.points.map(p => [p.time, p.thrust * unit.fromMKS(1)]));

        const line = find(root, 'polyline').filter(p => p.attributes.stroke === CurveStroke &&
                                                        p.attributes['stroke-width'] === '3');
        expect(line.length).toBe(1);
        const drawn = pointsOf(line[0]);
        expect(drawn.length).toBe(expected.length);
        drawn.forEach(([x, y], i) => {
          expect(x).toBeCloseTo(a.x(expected[i][0]), 6);
          expect(y).toBeCloseTo(a.y(expected[i][1]), 6);
        });

        const dots = find(root, 'circle').filter(c => c.attributes.stroke === CurveStroke);
        expect(dots.length).toBe(curve.points.length);
        dots.forEach((c, i) => {
          const p = curve.points[i];
          expect(Number(c.attributes.cx)).toBeCloseTo(a.x(p.time), 6);
          expect(Number(c.attributes.cy)).toBeCloseTo(a.y(p.thrust * unit.fromMKS(1)), 6);
          // the tooltip is in the same unit as the axis
          expect(find(c, 'title')[0].content).toBe(p.time.toFixed(3) + units.SEP + 's ' +
                                                   (p.thrust * unit.fromMKS(1)).toFixed(3) + units.SEP + unit.label);
        });
        withinCanvas(root);
      });
    });

    it("annotations", function() {
      const unit = units.force.get('N');
      const t = texts(parse(draw({ unit: 'N' })));
      // a non-breaking space between each value and its unit, as elsewhere on the site
      expect(t).toContain('avg. ' + stats.avgThrust.toFixed(unit.digits) + units.SEP + unit.label);
      expect(t).toContain('end ' + stats.burnEnd.toFixed(2) + units.SEP + 's');
      if (stats.burnStart > 0.005)
        expect(t).toContain('start ' + stats.burnStart.toFixed(2) + units.SEP + 's');
    });

    it("fills under a curve that does not end at zero", function() {
      const open = { points: [{ time: 0.1, thrust: 5 }, { time: 1, thrust: 5 }] };
      const root = parse(graphs.thrustCurve({ data: open, width: 400, height: 300, unit: 'N' }));
      const fill = find(root, 'polyline').filter(p => p.attributes.fill === '#e7e7e7');
      expect(fill.length).toBe(1);
      const pts = pointsOf(fill[0]);
      // back down to zero thrust at the last time
      expect(pts[pts.length - 1][1]).toBeCloseTo(pts[0][1], 6);
      expect(pts[pts.length - 1][0]).toBeCloseTo(pts[pts.length - 2][0], 6);
    });

    it("send", function() {
      let res = fakeResponse();
      expect(graphs.sendThrustCurve(res, { data: curve })).toBe(true);
      expect(res.calls[0]).toEqual(['type', 'image/svg+xml']);
      expect(res.calls[1][1]).toMatch(/^<svg /);

      res = fakeResponse();
      expect(graphs.sendThrustCurve(res, {})).toBe(false);
      expect(res.calls).toEqual([['status', 500], ['send', undefined]]);
    });
  });

  describe("impulseComparison", function() {
    function motors() {
      return [
        { _id: 'c6', totalImpulse: 8.82, avgThrust: 4.74, burnTime: 1.86, commonName: 'C6' },
        { _id: 'a8', totalImpulse: 2.32, avgThrust: 3.18, burnTime: 0.73, commonName: 'A8' },
        { _id: 'q', totalImpulse: 0.59, avgThrust: 2.36, burnTime: 0.25, commonName: '1/4A3' },
        { _id: 'd12', totalImpulse: 16.84, avgThrust: 10.21, burnTime: 1.65, commonName: 'D12' },
        { _id: 'none', commonName: 'X' },
      ];
    }

    it("needs motors with values", function() {
      expect(graphs.impulseComparison()).toBeUndefined();
      expect(graphs.impulseComparison({ motors: [], stat: 'avgThrust' })).toBeUndefined();
      expect(graphs.impulseComparison({ motors: [{ commonName: 'X' }], stat: 'avgThrust' })).toBeUndefined();
    });

    it("letters along the impulse axis", function() {
      const t = texts(parse(graphs.impulseComparison({ motors: motors(), stat: 'avgThrust', width: 600, height: 400 })));
      expect(t).toContain('Total Impulse (letter)');
      ['A', 'B', 'C', 'D'].forEach(letter => expect(t).toContain(letter));
      expect(t).not.toContain('F');
    });

    ['avgThrust', 'burnTime'].forEach(stat => {
      it("a dot per motor at its values for " + stat, function() {
        const list = motors();
        const root = parse(graphs.impulseComparison({ motors: list, stat, width: 600, height: 400 }));
        const force = units.getUnitPref('force');
        const convert = stat === 'burnTime' ? 1 : force.fromMKS(1);
        expect(texts(root)).toContain(stat === 'burnTime' ? 'Burn Time (seconds)'
                                                          : 'Avg Thrust (' + force.description + ')');

        // horizontal grid lines and their labels give the Y scale
        const grid = find(root, 'polyline').filter(p => p.attributes.stroke === GridStroke).map(pointsOf);
        const labels = find(root, 'text').filter(t => isNumber(t.content) && t.attributes['text-anchor'] === 'end');
        const y = linear(labels.map((t, i) => ({ value: Number(t.content), pos: grid[i][0][1] })));

        const groups = find(root, 'g');
        expect(groups.map(g => g.attributes.title)).toEqual(['¼A3', 'A8', 'C6', 'D12']);
        const chartLeft = Number(find(root, 'rect')[0].attributes.x);
        const xs = groups.map(g => Number(find(g, 'circle')[0].attributes.cx));
        expect(xs[0]).toBeGreaterThan(chartLeft);
        groups.forEach((g, i) => {
          const m = list[i];
          expect(g.attributes.id).toBe('impulse-' + stat + '-' + m._id);
          expect(g.attributes.class).toBe('motor-point motor-point-' + m._id);
          expect(Number(find(g, 'circle')[0].attributes.cy)).toBeCloseTo(y(m[stat] * convert), 6);
          if (i > 0) {
            // impulse is linear across the chart
            const ratio = (xs[i] - xs[0]) / (m.totalImpulse - list[0].totalImpulse);
            expect(ratio).toBeCloseTo((xs[1] - xs[0]) / (list[1].totalImpulse - list[0].totalImpulse), 6);
          }
        });
        withinCanvas(root);
      });
    });

    it("send", function() {
      let res = fakeResponse();
      expect(graphs.sendImpulseComparison(res, { motors: motors(), stat: 'avgThrust' })).toBe(true);
      expect(res.calls[0]).toEqual(['type', 'image/svg+xml']);
      res = fakeResponse();
      expect(graphs.sendImpulseComparison(res, { motors: [] })).toBe(false);
      expect(res.calls[0]).toEqual(['status', 500]);
    });
  });

  describe("thrustCurveComparison", function() {
    const short = { points: [{ time: 0.1, thrust: 900 }, { time: 1.2, thrust: 0 }] };

    function motors() {
      return [
        { _id: 'short', commonName: 'S100', burnTime: 1.1, data: short },
        { _id: 'long', commonName: 'K550', burnTime: 3.3, data: curve },
        { _id: 'array', commonName: 'B6', burnTime: 0.8, data: [{ time: 0.2, thrust: 400 }, { time: 0.8, thrust: 0 }] },
        { _id: 'nodata', commonName: 'Z', burnTime: 2 },
      ];
    }

    it("needs some data", function() {
      expect(graphs.thrustCurveComparison()).toBeUndefined();
      expect(graphs.thrustCurveComparison({ motors: [{ commonName: 'Z' }] })).toBeUndefined();
    });

    it("a curve per motor with data, longest burn first, at the data values", function() {
      const root = parse(graphs.thrustCurveComparison({ motors: motors(), width: 800, height: 500, unit: 'N' }));
      const a = axes(root);
      expect(a.x.max).not.toBeLessThan(stats.maxTime);
      expect(a.y.max).not.toBeLessThan(900);

      const classes = [
        'motor-curve motor-curve-long', 'motor-curve motor-curve-short', 'motor-curve motor-curve-array',
      ];
      // all the curves, then all the names, so no curve is drawn over a name
      const all = find(root, 'g');
      expect(all.map(g => g.attributes.class)).toEqual(classes.concat(classes));
      const groups = all.slice(0, 3), labels = all.slice(3);
      const colors = groups.map(g => {
        const lines = find(g, 'polyline');
        return lines[lines.length - 1].attributes.stroke;
      });
      expect(new Set(colors).size).toBe(3);

      const data = [curve.points, short.points, motors()[2].data];
      groups.forEach((g, i) => {
        const lines = find(g, 'polyline');
        // the first curve has no shadow; later ones have one under them
        expect(lines.length).toBe(i === 0 ? 1 : 2);
        const drawn = pointsOf(lines[lines.length - 1]);
        const expected = [{ time: 0, thrust: 0 }].concat(data[i]);
        expect(drawn.length).toBe(expected.length);
        drawn.forEach(([x, y], k) => {
          expect(x).toBeCloseTo(a.x(expected[k].time), 6);
          expect(y).toBeCloseTo(a.y(expected[k].thrust), 6);
        });
        expect(texts(g)).toEqual([]);
      });

      // each name is outlined in the chart color
      labels.forEach((g, i) => {
        expect(find(g, 'polyline').length).toBe(0);
        expect(texts(g)).toEqual([groups[i].attributes.title]);
        const t = find(g, 'text')[0];
        expect(t.attributes.fill).toBe('black');
        expect(t.attributes.stroke).toBe('white');
        expect(t.attributes['paint-order']).toBe('stroke');
      });
      // the last curve ends near the right edge, so its name goes before the end
      const longLabel = find(labels[0], 'text')[0];
      expect(longLabel.attributes['text-anchor']).toBe('end');
      expect(Number(longLabel.attributes.x)).toBeLessThan(800);
      expect(find(labels[1], 'text')[0].attributes['text-anchor']).toBe('start');
      withinCanvas(root);
    });

    it("send", function() {
      let res = fakeResponse();
      expect(graphs.sendThrustCurveComparison(res, { motors: motors() })).toBe(true);
      expect(res.calls[0]).toEqual(['type', 'image/svg+xml']);
      res = fakeResponse();
      expect(graphs.sendThrustCurveComparison(res, { motors: [] })).toBe(false);
      expect(res.calls[0]).toEqual(['status', 500]);
    });
  });

  describe("motor colors", function() {
    const short = { points: [{ time: 0.1, thrust: 900 }, { time: 1.2, thrust: 0 }] };

    // motors with the fields every comparison chart needs; two share a name
    function motors() {
      return [
        { _id: 'm3', commonName: 'C6', totalImpulse: 8.8, avgThrust: 4.7, burnTime: 1.9, data: short },
        { _id: 'm1', commonName: 'C6', totalImpulse: 9.1, avgThrust: 3.5, burnTime: 2.5, data: curve },
        { _id: 'm2', commonName: 'B6', totalImpulse: 4.3, avgThrust: 5.4, burnTime: 0.8,
          data: [{ time: 0.2, thrust: 400 }, { time: 0.8, thrust: 0 }] },
      ];
    }
    // motor ID to color, from the group IDs (the ID is after the last '-')
    function colorsOf(svg, element) {
      const map = {};
      find(parse(svg), 'g').forEach(g => {
        const shapes = find(g, element);
        if (shapes.length > 0)
          map[g.attributes.id.replace(/.*-/, '')] = shapes[shapes.length - 1].attributes.stroke;
      });
      return map;
    }

    it("by name then ID, the same in every chart whatever the input order", function() {
      const expected = { m2: '#5a9dbd', m1: '#593c06', m3: '#a6953f' };
      [motors(), motors().reverse()].forEach(list => {
        expect(colorsOf(graphs.thrustCurveComparison({ motors: list, width: 800, height: 500 }), 'polyline')).toEqual(expected);
        ['avgThrust', 'burnTime'].forEach(stat => {
          expect(colorsOf(graphs.impulseComparison({ motors: list, stat, width: 600, height: 400 }), 'circle')).toEqual(expected);
        });
      });
    });
  });

  describe("histogram", function() {
    const histogram = { n: 5, buckets: [1, 0, 4, 2, 1], minX: 10, maxX: 60, rangeX: 50, maxY: 4 };

    it("needs a histogram", function() {
      expect(graphs.histogram()).toBeUndefined();
      expect(graphs.histogram({})).toBeUndefined();
    });

    it("bars in proportion, with the range and primary value", function() {
      const root = parse(graphs.histogram({ histogram, primary: 35, width: 204, height: 100 }));
      expect(root.attributes.width).toBe('204');
      expect(texts(root)).toEqual(['10.0', '60.0']);

      // the empty bucket has no bar; bar heights above 2px are in proportion to the counts
      const bars = find(root, 'rect');
      expect(bars.length).toBe(4);
      const heights = bars.map(b => Number(b.attributes.height) - 2);
      expect(heights[1] / heights[0]).toBeCloseTo(4, 6);
      expect(heights[2] / heights[0]).toBeCloseTo(2, 6);
      // the bars share the width with one-pixel gaps
      const w = (204 - 4) / 5;
      expect(bars.map(b => Number(b.attributes.x))).toEqual([0, 2 * (w + 1), 3 * (w + 1), 4 * (w + 1)]);
      bars.forEach(b => expect(Number(b.attributes.width)).toBeCloseTo(w, 6));

      const marker = find(root, 'polyline').filter(p => p.attributes.stroke === CurveStroke);
      expect(marker.length).toBe(1);
      expect(pointsOf(marker[0])[0][0]).toBeCloseTo(0.5 + 203 * (25 / 50), 6);
    });

    it("defaults and formats", function() {
      let root = parse(graphs.histogram({ histogram }));
      expect([root.attributes.width, root.attributes.height]).toEqual(['200', '100']);
      expect(find(root, 'polyline').filter(p => p.attributes.stroke === CurveStroke).length).toBe(0);

      root = parse(graphs.histogram({ histogram, format: v => v + ' s' }));
      expect(texts(root)).toEqual(['10 s', '60 s']);

      root = parse(graphs.histogram({ histogram: Object.assign({}, histogram, { minX: 1, maxX: 3 }), units: 'length' }));
      expect(texts(root)).toEqual([units.formatPrefFromMKS(1, 'length', false),
                                   units.formatPrefFromMKS(3, 'length', false)]);
    });

    it("all the same value", function() {
      const same = { n: 5, buckets: [3, 0, 0, 0, 0], minX: 7, maxX: 7, rangeX: 0, maxY: 3 };
      const root = parse(graphs.histogram({ histogram: same, primary: 7, width: 101, height: 50 }));
      const marker = find(root, 'polyline').filter(p => p.attributes.stroke === CurveStroke);
      expect(pointsOf(marker[0])[0][0]).toBeCloseTo(50.5, 6);
    });

    describe("histogramOf", function() {
      it("counts values into equal buckets, the largest in the last", function() {
        expect(graphs.histogramOf([1, 2, 2, 3, 5, 9, 10], 3)).toEqual({
          n: 3, buckets: [4, 1, 2], minX: 1, maxX: 10, rangeX: 9.009, count: 7, maxY: 4,
        });
      });

      it("counts only positive numbers", function() {
        const h = graphs.histogramOf([0, -1, NaN, Infinity, undefined, null, '4', 2, 4], 2);
        expect(h.count).toBe(2);
        expect(h.buckets).toEqual([1, 1]);
        expect([h.minX, h.maxX]).toEqual([2, 4]);
      });

      it("puts values that are all the same in the first bucket", function() {
        expect(graphs.histogramOf([7, 7, 7], 5)).toEqual({
          n: 5, buckets: [3, 0, 0, 0, 0], minX: 7, maxX: 7, rangeX: 1, count: 3, maxY: 3,
        });
      });

      it("has nothing to draw without values", function() {
        expect(graphs.histogramOf([], 5)).toBeUndefined();
        expect(graphs.histogramOf([0, undefined], 5)).toBeUndefined();
        expect(graphs.histogramOf(undefined, 5)).toBeUndefined();
        expect(graphs.histogramOf([1, 2], 0)).toBeUndefined();
      });

      it("draws", function() {
        const h = graphs.histogramOf([1, 2, 2, 3, 5, 9, 10], 3);
        const root = parse(graphs.histogram({ histogram: h, primary: 5 }));
        expect(find(root, 'rect').length).toBe(3);
        expect(texts(root)).toEqual(['1.0', '10.0']);
      });
    });

    it("send", function() {
      let res = fakeResponse();
      expect(graphs.sendHistogram(res, { histogram })).toBe(true);
      expect(res.calls[0]).toEqual(['type', 'image/svg+xml']);
      res = fakeResponse();
      expect(graphs.sendHistogram(res, {})).toBe(false);
      expect(res.calls[0]).toEqual(['status', 500]);
    });
  });

  describe("scatter", function() {
    function points() {
      return [
        { x: 3, y: 30, label: 'C', link: '/motors/c/?a=1&b=2' },
        { x: 1, y: 10, label: 'A' },
        { x: 2, y: 40 },
      ];
    }

    it("needs points", function() {
      expect(graphs.scatter()).toBeUndefined();
      expect(graphs.scatter({})).toBeUndefined();
    });

    it("dots in order of x, scaled to the chart", function() {
      const root = parse(graphs.scatter({ points: points(), width: 400, height: 300,
                                          title: 'Results', xLegend: 'Altitude', yLegend: 'Velocity' }));
      const t = texts(root);
      ['Results', 'Altitude', 'Velocity', 'A', 'C', '© ThrustCurve.org 2026'].forEach(s => expect(t).toContain(s));

      const dots = find(root, 'circle').filter(c => c.attributes.fill === 'none');
      expect(dots.length).toBe(3);
      const xs = dots.map(c => Number(c.attributes.cx)), ys = dots.map(c => Number(c.attributes.cy));
      // sorted by x: 1, 2, 3; x and y are each linear
      expect((xs[1] - xs[0]) / (xs[2] - xs[1])).toBeCloseTo(1, 6);
      expect((ys[0] - ys[1]) / 30).toBeCloseTo((ys[0] - ys[2]) / 20, 6);
      // the largest y is highest, the smallest lowest
      expect(ys[1]).toBeLessThan(ys[2]);
      expect(ys[0]).toBeGreaterThan(ys[2]);

      const links = find(root, 'a');
      expect(links.length).toBe(1);
      // escaped, so the SVG stays valid XML (this parser leaves entities as they are)
      expect(links[0].attributes.href).toBe('/motors/c/?a=1&amp;b=2');
      expect(find(links[0], 'circle').length).toBe(2);
      withinCanvas(root);
    });

    function axesFor(xs) {
      return axes(parse(graphs.scatter({ points: xs.map(x => ({ x, y: x })), width: 600, height: 450 })));
    }

    it("points are at their values on the axes", function() {
      const data = [{ x: 312, y: 41.5 }, { x: 655, y: 88 }, { x: 480, y: 60.25 }];
      const root = parse(graphs.scatter({ points: data.slice(), width: 600, height: 450 }));
      const a = axes(root);
      const dots = find(root, 'circle').filter(c => c.attributes.fill === 'none');
      data.sort((p, q) => p.x - q.x).forEach((pt, i) => {
        expect(Number(dots[i].attributes.cx)).toBeCloseTo(a.x(pt.x), 6);
        expect(Number(dots[i].attributes.cy)).toBeCloseTo(a.y(pt.y), 6);
      });
    });

    // the values at the edges of the chart, from the box drawn around it
    function rangeFor(xs) {
      const root = parse(graphs.scatter({ points: xs.map(x => ({ x, y: x })), width: 600, height: 450 }));
      const box = find(root, 'rect').find(r => r.attributes.stroke === GridStroke).attributes;
      const a = axes(root);
      const perPixel = (a.x.max - a.x.min) / (a.x(a.x.max) - a.x(a.x.min));
      const min = a.x.min - (a.x(a.x.min) - Number(box.x)) * perPixel;
      return { min, max: min + Number(box.width) * perPixel };
    }

    it("axes have a few round values", function() {
      [[300, 310], [40, 105], [0.31, 0.42], [900, 14000], [1450, 3520], [390, 1001], [5, 5], [0, 0]].forEach(xs => {
        const a = axesFor(xs);
        [a.xLabels, a.yLabels].forEach(labels => {
          expect(labels.length).toBeGreaterThan(1);
          expect(labels.length).toBeLessThan(9);
        });
      });
      expect(axesFor([1450, 3520]).yLabels.map(l => l.value)).toEqual([1500, 2000, 2500, 3000, 3500]);
    });

    it("axes fit the data with a small margin", function() {
      [[300, 310], [1450, 3520], [390, 1001]].forEach(([min, max]) => {
        const range = rangeFor([min, max]);
        expect((min - range.min) / (max - min)).toBeCloseTo(0.05, 6);
        expect((range.max - max) / (max - min)).toBeCloseTo(0.05, 6);
      });
    });

    it("axes start at zero only if the data comes close", function() {
      expect(rangeFor([20, 100]).min).toBeCloseTo(0, 6);
      expect(rangeFor([60, 100]).min).toBeCloseTo(58, 6);
    });

    it("axis values only have the decimals they need", function() {
      function labels(xs) {
        const root = parse(graphs.scatter({ points: xs.map(x => ({ x, y: x })), width: 600, height: 450 }));
        return texts(root).filter((t, i, all) => isNumber(t) && all.indexOf(t) === i);
      }
      expect(labels([100, 1600])).toEqual(['0', '250', '500', '750', '1000', '1250', '1500']);
      expect(labels([1, 16])).toEqual(['0.0', '2.5', '5.0', '7.5', '10.0', '12.5', '15.0']);
      expect(labels([10, 160])).toEqual(['0', '25', '50', '75', '100', '125', '150']);
    });

    it("leaves out points without a value", function() {
      const root = parse(graphs.scatter({ points: [
        { x: 1, y: 2 }, { x: undefined, y: 2 }, { x: 1, y: null }, { x: NaN, y: 1 }, { x: 3, y: Infinity }, { x: 2, y: 3 },
      ] }));
      expect(find(root, 'circle').length).toBe(4);
      withinCanvas(root);
    });

    it("a single point", function() {
      const root = parse(graphs.scatter({ points: [{ x: 5, y: 5 }] }));
      expect(find(root, 'circle').length).toBe(2);
      withinCanvas(root);
    });

    it("no points", function() {
      const root = parse(graphs.scatter({ points: [] }));
      expect(find(root, 'circle').length).toBe(0);
      expect(texts(root)).toEqual(['© ThrustCurve.org 2026']);
    });

    it("send", function() {
      let res = fakeResponse();
      expect(graphs.sendScatter(res, { points: points() })).toBe(true);
      expect(res.calls[0]).toEqual(['type', 'image/svg+xml']);
      res = fakeResponse();
      expect(graphs.sendScatter(res, {})).toBe(false);
      expect(res.calls[0]).toEqual(['status', 500]);
    });
  });

  // Without a unit in the spec, a graph uses the user's preferences from the request
  // context. Outside a request those are the defaults, all newtons for force, where
  // a missing conversion would not show; so these run as a request with other units.
  describe("preference units", function() {
    const lbf = units.force.get('lbf');

    function asUser(preferences, f) {
      return context.run({ prefs: preferences }, f);
    }

    // the drawn curve is at the data values in the unit
    function curveAt(root, points, unit, group) {
      const a = axes(root);
      const lines = find(group || root, 'polyline').filter(p => p.attributes['stroke-width'] === '3');
      const drawn = pointsOf(lines[lines.length - 1]);
      const expected = [{ time: 0, thrust: 0 }].concat(points);
      expect(drawn.length).toBe(expected.length);
      drawn.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(a.x(expected[i].time), 6);
        expect(y).toBeCloseTo(a.y(expected[i].thrust * unit.fromMKS(1)), 6);
      });
    }

    it("the default force unit is newtons", function() {
      expect(units.getUnitPref('force').label).toBe('N');
      expect(asUser({ forceUnit: 'lbf' }, () => units.getUnitPref('force'))).toBe(lbf);
    });

    it("thrustCurve", function() {
      const root = asUser({ forceUnit: 'lbf' }, () => parse(graphs.thrustCurve({ data: curve, width: 500, height: 300 })));
      expect(texts(root)).toContain('Thrust (' + lbf.description + ')');
      curveAt(root, curve.points, lbf);
      const dot = find(root, 'circle').filter(c => c.attributes.stroke === CurveStroke)[1];
      expect(find(dot, 'title')[0].content).toMatch(/lbf$/);
    });

    it("thrustCurve with a unit ignores the preference", function() {
      const root = asUser({ forceUnit: 'lbf' }, () => parse(graphs.thrustCurve({ data: curve, width: 500, height: 300, unit: 'N' })));
      expect(texts(root)).toContain('Thrust (' + units.force.get('N').description + ')');
      curveAt(root, curve.points, units.force.get('N'));
    });

    it("thrustCurveComparison", function() {
      const short = { points: [{ time: 0.1, thrust: 900 }, { time: 1.2, thrust: 0 }] };
      const root = asUser({ forceUnit: 'lbf' }, () => parse(graphs.thrustCurveComparison({
        width: 800, height: 500,
        motors: [
          { _id: 'long', commonName: 'K550', burnTime: 3.3, data: curve },
          { _id: 'short', commonName: 'S900', burnTime: 1.1, data: short },
        ],
      })));
      expect(texts(root)).toContain('Thrust (' + lbf.description + ')');
      const groups = find(root, 'g');
      curveAt(root, curve.points, lbf, groups[0]);
      curveAt(root, short.points, lbf, groups[1]);
      expect(axes(root).y.max).not.toBeLessThan(900 * lbf.fromMKS(1));
    });

    it("impulseComparison", function() {
      const motors = [
        { _id: 'a8', totalImpulse: 2.32, avgThrust: 3.18, burnTime: 0.73, commonName: 'A8' },
        { _id: 'c6', totalImpulse: 8.82, avgThrust: 4.74, burnTime: 1.86, commonName: 'C6' },
        { _id: 'd12', totalImpulse: 16.84, avgThrust: 10.21, burnTime: 1.65, commonName: 'D12' },
      ];
      const root = asUser({ forceUnit: 'lbf' }, () =>
        parse(graphs.impulseComparison({ motors, stat: 'avgThrust', width: 600, height: 400 })));
      expect(texts(root)).toContain('Avg Thrust (' + lbf.description + ')');

      const grid = find(root, 'polyline').filter(p => p.attributes.stroke === GridStroke).map(pointsOf);
      const labels = find(root, 'text').filter(t => isNumber(t.content) && t.attributes['text-anchor'] === 'end');
      const y = linear(labels.map((t, i) => ({ value: Number(t.content), pos: grid[i][0][1] })));
      find(root, 'g').forEach((g, i) => {
        expect(Number(find(g, 'circle')[0].attributes.cy)).toBeCloseTo(y(motors[i].avgThrust * lbf.fromMKS(1)), 6);
      });

      // burn time has no unit to convert
      const time = asUser({ forceUnit: 'lbf' }, () =>
        texts(parse(graphs.impulseComparison({ motors, stat: 'burnTime', width: 600, height: 400 }))));
      expect(time).toContain('Burn Time (seconds)');
    });

    it("histogram", function() {
      const histogram = { n: 5, buckets: [1, 0, 4, 2, 1], minX: 0.0254, maxX: 0.254, rangeX: 0.2286, maxY: 4 };
      const t = asUser({ defaultUnits: 'in/oz' }, () => texts(parse(graphs.histogram({ histogram, units: 'length' }))));
      const inch = units.length.get('in');
      expect(t).toEqual([units.formatUnit(1, 'length', 'in', false), units.formatUnit(10, 'length', 'in', false)]);
      expect(t[0]).toContain(inch.label);
    });
  });
});
