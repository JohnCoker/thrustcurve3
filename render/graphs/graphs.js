/*
 * Copyright 2016-2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const units = require('../../lib/units'),
      analyze = require('../../simulate/analyze'),
      svg = require('../svg'),
      { distinctColors } = require('../../lib/color');

const SVG = svg.contentType,
      AllFormats = [SVG],
      DefaultWidth = 300,
      DefaultHeight = 200,
      AImpulseN = 1.25,
      ChartFill = 'white',
      TitleFill = 'black',
      LabelFill = 'black',
      AxisFill = '#666',
      GridStroke = '#aaa',
      CurveStroke = '#9e1a20',
      CurveFill = '#e7e7e7',
      CurveWidth = 3,
      ShadowStroke = 'rgba(255, 255, 255, 0.8)',
      ShadowWidth = CurveWidth + 2,
      PointFill = 'white',
      PointWidth = 2,
      PointRadius = 4,
      PointPad = PointRadius * 1.5,
      AnnotationStroke = '#2e448c',
      AnnotationWidth = 0.5;

// Give each motor its own color, set as its "color". The order is by name and then ID, not by how a chart
// sorts its motors, so a motor has the same color in every chart on a page and does not
// depend on the order the database returned them in.
function assignColors(motors) {
  const ordered = motors.slice().sort(function(a, b) {
    const an = a.commonName || '', bn = b.commonName || '';
    if (an !== bn)
      return an < bn ? -1 : 1;
    const ai = String(a._id), bi = String(b._id);
    return ai < bi ? -1 : ai > bi ? 1 : 0;
  });
  const colors = distinctColors(ordered.length);
  ordered.forEach((motor, i) => motor.color = colors[i]);
}

function copyright() {
  return '© ThrustCurve.org ' + new Date().getFullYear();
}

function fractionDigits(maxValue) {
  if (typeof maxValue != 'number' || isNaN(maxValue))
    return 0;

  maxValue = Math.abs(maxValue);
  if (maxValue < 0.00005)
    return 4;

  let digits = 0;
  maxValue *= 10;
  while (maxValue < 10 && digits < 4) {
    digits++;
    maxValue *= 10;
  }

  return digits;
}

function layoutAxis(minValue, maxValue, max) {
  // make sure we have a value range
  if (typeof minValue != 'number' || isNaN(minValue))
    return [{ label: '—', value: 0 }, { label: '—', value: 1 }];
  if (maxValue <= minValue) {
    return [
      { label: minValue.toFixed(), value: minValue },
      { label: '—', value: minValue + 1 }
    ];
  }

  // get the number of fractional digits to start with
  let digits = fractionDigits(maxValue);

  // make sure we have a usable maximum number of division
  if (typeof max != 'number' || isNaN(max) || max < 3) {
    return [
      { label: minValue.toFixed(digits), value: minValue },
      { label: maxValue.toFixed(digits), value: maxValue }
    ];
  }

  // find an increment that produces a reasonable number of divisions
  digits++;
  const shift = Math.pow(10, digits);
  let incr10 = 1 / shift;
  let v0, v1, incr;
  for (;;) {
    // try tenths
    incr = incr10;
    v0 = Math.floor(minValue / incr) * incr;
    v1 = Math.ceil(maxValue / incr) * incr;
    if ((v1 - v0) / incr <= max)
      break;

    // try fifths
    incr = incr10 * 2;
    v0 = Math.floor(minValue / incr) * incr;
    v1 = Math.ceil(maxValue / incr) * incr;
    if ((v1 - v0) / incr <= max)
      break;

    // try quarters
    incr = incr10 * 2.5;
    v0 = Math.floor(minValue / incr) * incr;
    v1 = Math.ceil(maxValue / incr) * incr;
    if ((v1 - v0) / incr <= max) {
      // 0.25 and 2.5 have one more digit than tenths do, but 25 is still whole
      if (incr < 10)
        digits++;
      break;
    }

    // try halves
    incr = incr10 * 5;
    v0 = Math.floor(minValue / incr) * incr;
    v1 = Math.ceil(maxValue / incr) * incr;
    if ((v1 - v0) / incr <= max)
      break;

    // on to next tenth
    incr10 *= 10;
    if (digits > 0)
      digits--;
  }

  // lay out labels based on range and increment
  const axis = [];
  v1 += incr / 10;
  for (let v = v0; v < v1; v += incr)
    axis.push({ label: v.toFixed(digits), value: v });

  return axis;
}

/** Lay out an axis that ends exactly at these values, with only the labels that are between them. */
function layoutExactAxis(minValue, maxValue, max) {
  return layoutAxis(minValue, maxValue, max).filter(({ value }) => value >= minValue && value <= maxValue);
}

const LEGEND_PAD_X = 1.7;
const LEGEND_PAD_Y = 1.3;

function numberWidth(s, em) {
  return s.length * em * 0.65;
}

/**
 * Work out the sizes and positions of the parts of a graph.
 * @param {object} info size of the graph and range of the data, all finite numbers
 * @param {number} info.width image width
 * @param {number} info.height image height
 * @param {number} info.xMin lowest X value
 * @param {number} info.xMax highest X value
 * @param {number} info.yMin lowest Y value
 * @param {number} info.yMax highest Y value
 * @param {number} [info.em] font size; the default is 12 and either is smaller on a short graph
 * @param {number} [info.divisions] most spaces between values on each axis; the default is as many as fit
 * @param {boolean} [info.exact] end the axes at the range given, not at the next labeled values
 * @return {object} layout, where plotX and plotY give the position of a value
 */
function layoutGraph(info) {
  // determine the desired font size
  let em = info.em || 12;
  if (info.height < 25 * em)
    em = info.height / 25;

  const chart = {
    top: em * LEGEND_PAD_Y,
    bottom: info.height - em * LEGEND_PAD_Y - em
  };
  chart.height = chart.bottom - chart.top;

  // lay out the Y axis
  const layoutValues = info.exact ? layoutExactAxis : layoutAxis;
  const yAxis = layoutValues(info.yMin, info.yMax, info.divisions || 10);
  let x = 0;
  for (let i = 0; i < yAxis.length; i++) {
    const w = numberWidth(yAxis[i].label, em);
    if (w > x)
      x = w;
  }
  chart.left = em * LEGEND_PAD_X + x;
  const yStart = info.exact ? info.yMin : yAxis[0].value,
        yEnd = info.exact ? info.yMax : yAxis[yAxis.length - 1].value;
  const yScale = chart.height / (yEnd - yStart);

  // lay out the X axis
  let w = numberWidth(info.xMax.toFixed(fractionDigits(info.xMax)), em);
  const xAxis = layoutValues(info.xMin, info.xMax, info.divisions || info.width / (w * 4));
  const i = xAxis.length - 1;
  w = numberWidth(xAxis[i].label, em);
  chart.right = info.width - w / 2;
  chart.width = chart.right - chart.left;
  const xStart = info.exact ? info.xMin : xAxis[0].value,
        xEnd = info.exact ? info.xMax : xAxis[xAxis.length - 1].value;
  const xScale = chart.width / (xEnd - xStart);

  // title is along the top
  const title = {
    left: chart.left,
    right: chart.right,
    center: (chart.left + chart.right) / 2,
    top: 0,
    bottom: em
  };

  // return layout values to graph
  return {
    em: em,
    ascender: em * 0.8,
    descender: em * 0.2,
    chart: chart,
    title: title,
    xAxis: xAxis,
    yAxis: yAxis,
    xLegend: {
      left: title.left,
      right: title.right,
      center: title.center,
      top: info.height - em,
      bottom: info.height
    },
    yLegend: {
      left: 0,
      right: em,
      top: chart.top,
      bottom: chart.bottom,
      center: (chart.top + chart.bottom) / 2
    },
    xScale: xScale,
    plotX: function(v) {
      return chart.left + (v - xStart) * xScale;
    },
    yScale: yScale,
    plotY: function(v) {
      return chart.bottom - (v - yStart) * yScale;
    },
  };
}

/** Draw the X axis values along the bottom of the chart, each with a grid line in the current line width. */
function drawXAxis(image, layout) {
  image.strokeStyle = GridStroke;
  image.textAlign = 'center';
  const y1 = layout.chart.bottom + layout.em / 3;
  layout.xAxis.forEach(({ value, label }) => {
    const x = layout.plotX(value);
    image.beginPath();
    image.moveTo(x, layout.chart.top);
    image.lineTo(x, y1);
    image.stroke();

    image.fillText(label, x, y1 + layout.ascender);
  });
}

/** Draw the Y axis values to the left of the chart, each with a grid line in the current line width. */
function drawYAxis(image, layout) {
  image.strokeStyle = GridStroke;
  image.textAlign = 'right';
  const x0 = layout.chart.left - layout.em / 3;
  layout.yAxis.forEach(({ value, label }) => {
    const y = layout.plotY(value);

    image.beginPath();
    image.moveTo(x0, y);
    image.lineTo(layout.chart.right, y);
    image.stroke();

    image.fillText(label, x0 - layout.em / 10, y + layout.em / 3);
  });
}

function motorLabel(motor) {
  let label = motor.commonName;
  if (/^1\//.test(label)) {
    label = label.replace(/^1\/2/, '½')
                 .replace(/^1\/4/, '¼')
                 .replace(/^1\/8/, '⅛');
  }
  return label;
}

function thrustCurve(spec) {
  if (spec == null || spec.data == null)
    return;
  const stats = analyze.stats(spec.data);
  if (stats == null)
    return;
  let width, height;
  if (spec.width >= 1 && spec.height >= 1) {
    width = spec.width;
    height = spec.height;
  } else {
    width = DefaultWidth;
    height = DefaultHeight;
  }
  let unit;
  if (spec.unit)
    unit = units.force.get(spec.unit);
  if (unit == null)
    unit = units.getUnitPref('force');
  const yConvert = unit.fromMKS(1);

  const layout = layoutGraph({
    width: width,
    height: height,
    xMin: 0,
    xMax: stats.maxTime,
    yMin: 0,
    yMax: stats.maxThrust * yConvert
  });

  const image = new svg.Image(width, height);
  image.font = layout.em + 'px Helvetica';

  // fill the chart area
  image.fillStyle = ChartFill;
  image.fillRect(layout.chart.left, layout.chart.top, layout.chart.width, height);

  // fill under the thrust curve
  image.fillStyle = CurveFill;
  image.beginPath();
  image.moveTo(layout.plotX(0), layout.plotY(0));
  for (let i = 0; i < spec.data.points.length; i++) {
    if (spec.data.points[i].time > 0)
        image.lineTo(layout.plotX(spec.data.points[i].time), layout.plotY(spec.data.points[i].thrust * yConvert));
  }
  const last = spec.data.points[spec.data.points.length - 1];
  if (last.thrust > 0)
    image.lineTo(layout.plotX(last.time), layout.plotY(0));
  image.fill();

  // draw the title and copyright
  image.fillStyle = TitleFill;
  if (spec.title) {
    image.textAlign = 'left';
    image.fillText(spec.title, layout.chart.left, layout.ascender);
  }
  image.textAlign = 'right';
  image.fillText(copyright(), layout.chart.right, layout.ascender);

  // draw the X axis legend
  image.textAlign = 'center';
  image.fillText('Time (seconds)', (layout.chart.left + layout.chart.right) / 2, height - layout.descender);

  // draw the Y axis legend
  image.textAlign = 'center';
  image.fillTextVert('Thrust (' + unit.description + ')', layout.ascender, (layout.chart.top + layout.chart.bottom) / 2);

  drawXAxis(image, layout);
  drawYAxis(image, layout);

  // draw the annotations
  image.strokeStyle = image.fillStyle = AnnotationStroke;
  image.lineWidth = AnnotationWidth;
  if (stats.avgThrust > 0) {
    const y = layout.plotY(stats.avgThrust * yConvert);

    image.beginPath();
    image.moveTo(layout.chart.left, y);
    image.lineTo(layout.chart.right, y);
    image.stroke();

    image.textAlign = 'right';
    const label = 'avg. ' + (stats.avgThrust * yConvert).toFixed(unit.digits) + units.SEP + unit.label;
    image.fillText(label, layout.chart.right - layout.em / 4, y - layout.descender);
  }
  if (stats.burnStart > 0.005) {
    // only show if label would be on graph
    const x = layout.plotX(stats.burnStart);
    if (x >= layout.chart.left + layout.ascender) {
      image.beginPath();
      image.moveTo(x, layout.chart.top);
      image.lineTo(x, layout.chart.bottom);
      image.stroke();

      image.textAlign = 'right';
      const label = 'start ' + stats.burnStart.toFixed(2) + units.SEP + 's';
      image.fillTextVert(label, x - layout.descender, layout.chart.top + layout.em / 4);
    }
  }
  if (stats.burnEnd > 0) {
    const x = layout.plotX(stats.burnEnd);
   image.beginPath();
   image.moveTo(x, layout.chart.top);
   image.lineTo(x, layout.chart.bottom);
   image.stroke();

   image.textAlign = 'right';
   const label = 'end ' + stats.burnEnd.toFixed(2) + units.SEP + 's';
   image.fillTextVert(label, x - layout.descender, layout.chart.top + layout.em / 4);
  }

  // draw the thrust curve line
  image.strokeStyle = CurveStroke;
  image.lineWidth = CurveWidth;
  image.beginPath();
  image.moveTo(layout.plotX(0), layout.plotY(0));
  for (let i = 0; i < spec.data.points.length; i++) {
    if (spec.data.points[i].time > 0)
      image.lineTo(layout.plotX(spec.data.points[i].time), layout.plotY(spec.data.points[i].thrust * yConvert));
  }
  image.stroke();

  // draw the thrust curve points
  image.fillStyle = PointFill;
  image.strokeStyle = CurveStroke;
  image.lineWidth = PointWidth;
  for (let i = 0; i < spec.data.points.length; i++) {
    const x = layout.plotX(spec.data.points[i].time);
    const y = layout.plotY(spec.data.points[i].thrust * yConvert);
    const label = spec.data.points[i].time.toFixed(3) + units.SEP + 's' + ' ' +
            (spec.data.points[i].thrust * yConvert).toFixed(3) + units.SEP + unit.label;
    image.fillCircle(x, y, PointRadius, label);
    image.strokeCircle(x, y, PointRadius, label);
  }

  return image;
}

function impulseComparison(spec) {
  if (spec == null || spec.motors == null || spec.motors.length < 1)
    return;
  const stats = {};
  for (let i = 0; i < spec.motors.length; i++) {
    const motor = spec.motors[i];
    if (motor.totalImpulse > 0) {
      if (stats.minImpulse > 0) {
        stats.minImpulse = Math.min(stats.minImpulse, motor.totalImpulse);
        stats.maxImpulse = Math.max(stats.maxImpulse, motor.totalImpulse);
      } else {
        stats.minImpulse = motor.totalImpulse;
        stats.maxImpulse = motor.totalImpulse;
      }
    }
    const yv = motor[spec.stat];
    if (yv > 0) {
      if (stats.minYStat > 0) {
        stats.minYStat = Math.min(stats.minYStat, yv);
        stats.maxYStat = Math.max(stats.maxYStat, yv);
      } else {
        stats.minYStat = yv;
        stats.maxYStat = yv;
      }
    }
  }
  /* jshint -W018 */
  if (!(stats.minImpulse > 0) || !(stats.minYStat > 0)) {
    // not enough info
    return;
  }
  assignColors(spec.motors);

  // sort motors by ascending total impulse, name
  spec.motors.sort(function(a, b) {
    if (a.totalImpulse > 0 && b.totalImpulse > 0) {
      if (a.totalImpulse < b.totalImpulse)
	return -1;
      if (a.totalImpulse > b.totalImpulse)
	return 1;
    }
    if (a.commonName < b.commonName)
      return -1;
    if (a.commonName > b.commonName)
      return 1;
    return 0;
  });

  let width, height;
  if (spec.width >= 1 && spec.height >= 1) {
    width = spec.width;
    height = spec.height;
  } else {
    width = DefaultWidth;
    height = DefaultHeight;
  }
  let unit, yConvert;
  if (spec.stat == 'burnTime')
    yConvert = 1;
  else {
    unit = units.getUnitPref('force');
    yConvert = unit.fromMKS(1);
  }

  let xMin;
  if (stats.minImpulse < AImpulseN)
    xMin = 0;
  else {
    xMin = AImpulseN;
    while (xMin * 2 <= stats.minImpulse)
      xMin *= 2;
  }

  let xMax = AImpulseN * 2;
  while (stats.maxImpulse > xMax)
    xMax *= 2;

  const layout = layoutGraph({
    width: width,
    height: height,
    xMin: xMin,
    xMax: xMax,
    yMin: stats.minYStat * yConvert,
    yMax: stats.maxYStat * yConvert,
  });
  layout.plotX = function(v) {
    // use entire chart for impulse classes (ignore ticks)
    return layout.chart.left + layout.chart.width * ((v - xMin) / (xMax - xMin));
  };

  const image = new svg.Image(width, height);
  image.font = layout.em + 'px Helvetica';

  // fill the chart area
  image.fillStyle = ChartFill;
  image.fillRect(layout.chart.left, layout.chart.top, layout.chart.width, height);

  // draw the title and copyright
  image.fillStyle = TitleFill;
  if (spec.title) {
    image.textAlign = 'left';
    image.fillText(spec.title, layout.chart.left, layout.ascender);
  }
  image.textAlign = 'right';
  image.fillText(copyright(), layout.chart.right, layout.ascender);

  // draw the X axis legend
  image.textAlign = 'center';
  image.fillText('Total Impulse (letter)', (layout.chart.left + layout.chart.right) / 2, height - layout.descender);

  // draw the Y axis legend
  image.textAlign = 'center';
  let label;
  if (spec.stat == 'burnTime')
    label = 'Burn Time (seconds)';
  else {
    label = spec.stat.substring(0, 1).toUpperCase() +
            spec.stat.substring(1).replace(/([A-Z])/g, ' $1') +
            ' (' + unit.description + ')';
  }
  image.fillTextVert(label, layout.ascender, (layout.chart.top + layout.chart.bottom) / 2);

  // draw the X axis labels
  image.strokeStyle = AnnotationStroke;
  image.lineWidth = AnnotationWidth;
  image.textAlign = 'center';
  const y1 = layout.chart.bottom + layout.em / 3;
  let xv = AImpulseN;
  for (let i = 0; ; i++) {
    if (xv >= xMin) {
      label = String.fromCharCode(65 + i);
      let x = layout.plotX(xv);
      if (x > layout.chart.right)
        break;

      if (i === 0) {
        image.beginPath();
        image.moveTo(layout.chart.left, layout.chart.top);
        image.lineTo(layout.chart.left, y1);
        image.stroke();
      } else if (x >= layout.chart.left) {
        image.beginPath();
        image.moveTo(x, layout.chart.top);
        image.lineTo(x, y1);
        image.stroke();
      }

      if (i === 0) {
        image.fillText(label, x, y1 + layout.ascender);
      } else {
        x = layout.plotX(xv + xv / 2);
        if (x < layout.chart.right)
          image.fillText(label, x, y1 + layout.ascender);
      }
    }

    xv *= 2;
  }

  image.lineWidth = 1;
  drawYAxis(image, layout);

  // draw each motor's dot
  image.fillStyle = PointFill;
  image.lineWidth = PointWidth;
  for (let i = 0; i < spec.motors.length; i++) {
    const motor = spec.motors[i];
    image.strokeStyle = motor.color;
    const yv = motor[spec.stat];
    if (motor.totalImpulse > 0 && yv > 0) {
      label = motorLabel(motor);
      image.beginG('impulse-' + spec.stat + '-' + motor._id, label, 'motor-point motor-point-' + motor._id);

      const x = layout.plotX(motor.totalImpulse);
      const y = layout.plotY(yv * yConvert);
      image.fillStyle = PointFill;
      image.fillCircle(x, y, PointRadius);
      image.strokeCircle(x, y, PointRadius);

      if (label) {
        image.fillStyle = LabelFill;
        if (x > layout.chart.right - layout.chart.width / 10) {
          image.textAlign = 'right';
          image.fillText(label, x - 6, y + layout.em / 3);
        } else {
          image.textAlign = 'left';
          image.fillText(label, x + 6, y + layout.em / 3);
        }
      }
      image.endG();
    }
  }

  return image;
}

function thrustCurveComparison(spec) {
  if (spec == null || spec.motors == null)
    return;
  let maxThrust = 0;
  let maxTime = 0;
  for (let i = 0; i < spec.motors.length; i++) {
    let stats;
    if (spec.motors[i].data)
      stats = analyze.stats(spec.motors[i].data);
    else
      stats = undefined;
    if (stats != null) {
      if (stats.maxTime > maxTime)
        maxTime = stats.maxTime;
      if (stats.maxThrust > maxThrust)
        maxThrust = stats.maxThrust;
    }
  }
  if (maxThrust <= 0 || maxTime <= 0)
    return;
  assignColors(spec.motors);

  // sort motors by descending burn time, name
  spec.motors.sort(function(a, b) {
    if (a.burnTime > 0 && b.burnTime > 0) {
      if (a.burnTime < b.burnTime)
	return 1;
      if (a.burnTime > b.burnTime)
	return -1;
    }
    if (a.commonName < b.commonName)
      return -1;
    if (a.commonName > b.commonName)
      return 1;
    return 0;
  });

  let width, height;
  if (spec.width >= 1 && spec.height >= 1) {
    width = spec.width;
    height = spec.height;
  } else {
    width = DefaultWidth;
    height = DefaultHeight;
  }

  let unit;
  if (spec.unit)
    unit = units.force.get(spec.unit);
  if (unit == null)
    unit = units.getUnitPref('force');
  const yConvert = unit.fromMKS(1);

  const layout = layoutGraph({
    width: width,
    height: height,
    xMin: 0,
    xMax: maxTime,
    yMin: 0,
    yMax: maxThrust * yConvert
  });

  const image = new svg.Image(width, height);
  image.font = layout.em + 'px Helvetica';

  // fill the chart area
  image.fillStyle = ChartFill;
  image.fillRect(layout.chart.left, layout.chart.top, layout.chart.width, height);

  // draw the title and copyright
  image.fillStyle = TitleFill;
  if (spec.title) {
    image.textAlign = 'left';
    image.fillText(spec.title, layout.chart.left, layout.ascender);
  }
  image.textAlign = 'right';
  image.fillText(copyright(), layout.chart.right, layout.ascender);

  // draw the X axis legend
  image.textAlign = 'center';
  image.fillText('Time (seconds)', (layout.chart.left + layout.chart.right) / 2, height - layout.descender);

  // draw the Y axis legend
  image.textAlign = 'center';
  image.fillTextVert('Thrust (' + unit.description + ')', layout.ascender, (layout.chart.top + layout.chart.bottom) / 2);

  drawXAxis(image, layout);
  drawYAxis(image, layout);

  // draw each thrust curve
  const labels = [];
  for (let j = 0; j < spec.motors.length; j++) {
    const motor = spec.motors[j];
    if (motor.data == null)
      continue;
    let points;
    if (Array.isArray(motor.data))
      points = motor.data;
    else
      points = motor.data.points;
    if (points == null || points.length < 2)
      continue;

    const label = motorLabel(motor);
    image.beginG('thrustcurve-' + '-' + motor._id, label, 'motor-curve motor-curve-' + motor._id);

    // draw a shadow line underneath later paths
    if (j > 0) {
      image.strokeStyle = ShadowStroke;
      image.lineWidth = ShadowWidth;
      image.beginPath();
      image.moveTo(layout.plotX(0), layout.plotY(0));
      for (let i = 0; i < points.length; i++) {
	if (points[i].time > 0)
	  image.lineTo(layout.plotX(points[i].time), layout.plotY(points[i].thrust * yConvert));
      }
      image.stroke();
    }

    // draw the thrust curve line
    image.strokeStyle = motor.color;
    image.lineWidth = CurveWidth;
    image.beginPath();
    image.moveTo(layout.plotX(0), layout.plotY(0));
    for (let i = 0; i < points.length; i++) {
      if (points[i].time > 0)
        image.lineTo(layout.plotX(points[i].time), layout.plotY(points[i].thrust * yConvert));
    }
    image.stroke();

    image.endG();

    // remember where the motor name goes
    if (label)
      labels.push({ motor, label, x: layout.plotX(points[points.length - 1].time) });
  }

  // draw the motor names after all the curves so none is drawn over,
  // with an outline to stand out from the lines
  image.fillStyle = LabelFill;
  image.textOutline = ChartFill;
  for (const { motor, label, x } of labels) {
    image.beginG('thrustlabel-' + '-' + motor._id, label, 'motor-curve motor-curve-' + motor._id);
    // a label that would run off the chart goes before the end of the curve instead
    if (x + CurveWidth + numberWidth(label, layout.em) > width) {
      image.textAlign = 'right';
      image.fillText(label, x - CurveWidth, layout.chart.bottom - layout.em / 3);
    } else {
      image.textAlign = 'left';
      image.fillText(label, x + CurveWidth, layout.chart.bottom - layout.em / 3);
    }
    image.endG();
  }
  image.textOutline = null;

  return image;
}

// Counts values into n equal buckets from the smallest to the largest, for histogram().
// Only positive numbers are counted; with none, there is nothing to draw and the result
// is undefined. When every value is the same, they all go in the first bucket.
function histogramOf(values, n) {
  const counted = (values || []).filter(v => typeof v == 'number' && Number.isFinite(v) && v > 0);
  if (counted.length < 1 || !(n >= 1))
    return;

  let minX = counted[0], maxX = counted[0];
  counted.forEach(v => {
    if (v < minX)
      minX = v;
    if (v > maxX)
      maxX = v;
  });
  // a little wider, so the largest value falls in the last bucket
  let rangeX = maxX - minX;
  rangeX += rangeX / 1000;
  if (!(rangeX > 0))
    rangeX = 1;

  const buckets = [];
  for (let i = 0; i < n; i++)
    buckets.push(0);
  let maxY = 0;
  counted.forEach(v => {
    const j = Math.floor(((v - minX) / rangeX) * n);
    buckets[j]++;
    if (buckets[j] > maxY)
      maxY = buckets[j];
  });

  return { n, buckets, minX, maxX, rangeX, count: counted.length, maxY };
}

function histogram(spec) {
  if (spec == null || spec.histogram == null)
    return;

  let width, height;
  if (spec.width >= 1 && spec.height >= 1) {
    width = spec.width;
    height = spec.height;
  } else {
    width = 200;
    height = 100;
  }

  function format(v) {
    if (spec.format)
      return spec.format(v);
    if (spec.units)
      return units.formatPrefFromMKS(v, spec.units, false);
    else
      return v.toFixed(1);
  }

  const image = new svg.Image(width, height);

  const em = 10;
  const descender = 1;
  image.font = em + 'px Helvetica';

  // draw baseline
  image.strokeStyle = '#ccc';
  image.moveTo(0, height - 0.5 - em);
  image.lineTo(width, height - 0.5 - em);
  image.stroke();

  // minimum value on left
  image.fillStyle = 'black';
  image.textAlign = 'left';
  image.fillText(format(spec.histogram.minX), 0, height - descender);

  // maximum value on right
  image.textAlign = 'right';
  image.fillText(format(spec.histogram.maxX), width, height - descender);

  // graph histogram
  image.fillStyle = '#ccc';
  let x = 0;
  const w = (width - (spec.histogram.n - 1)) / spec.histogram.n;
  for (let i = 0; i < spec.histogram.n; i++) {
    const x1 = x + w;
    if (spec.histogram.buckets[i] > 0) {
      const y = 2 + (height - 2 - em) * (spec.histogram.buckets[i] / spec.histogram.maxY);
      image.fillRect(x, (height - em - y), w, y);
    }
    x = x1 + 1;
  }

  // graph primary motor's value
  if (spec.primary > 0) {
    image.strokeStyle = '#9e1a20';
    image.beginPath();
    // histogramOf() never gives a zero range; were one given, the line goes in the middle
    const where = spec.histogram.rangeX > 0 ? (spec.primary - spec.histogram.minX) / spec.histogram.rangeX : 0.5;
    x = 0.5 + ((width - 1) * where);
    image.moveTo(x, 1);
    image.lineTo(x, height - 1 - em);
    image.stroke();
  }

  return image;
}

/**
 * The range of values for a scatter plot axis to cover, with a margin so points are not on the edges.
 * It starts at zero if the values come close, since that takes little room, and otherwise
 * just below the lowest, so the points are not crowded together.
 */
function scatterRange(values) {
  const min = Math.min(...values),
        max = Math.max(...values),
        margin = (max - min) * 0.05 || Math.abs(min) / 10 || 1;
  return { min: min >= 0 && min < max / 4 ? 0 : min - margin, max: max + margin };
}

function scatter(spec) {
  if (spec == null || spec.points == null)
    return;

  // a motor without one of the statistics has no place on the plot
  const points = spec.points.filter(pt => Number.isFinite(pt.x) && Number.isFinite(pt.y));

  let width, height;
  if (spec.width >= 1 && spec.height >= 1) {
    width = spec.width;
    height = spec.height;
  } else {
    width = DefaultWidth;
    height = DefaultHeight;
  }
  const none = { min: 0, max: 1 },
        xRange = points.length > 0 ? scatterRange(points.map(pt => pt.x)) : none,
        yRange = points.length > 0 ? scatterRange(points.map(pt => pt.y)) : none;
  const layout = layoutGraph({
    width: width,
    height: height,
    xMin: xRange.min,
    xMax: xRange.max,
    yMin: yRange.min,
    yMax: yRange.max,
    em: 10,
    divisions: 7,
    exact: true,
  });
  const chart = layout.chart;

  const image = new svg.Image(width, height);
  image.font = layout.em + 'px Helvetica';

  // fill the chart area
  image.fillStyle = ChartFill;
  image.fillRect(chart.left, chart.top, chart.width, chart.height);

  // draw the title and copyright
  image.fillStyle = TitleFill;
  if (spec.title) {
    image.textAlign = 'left';
    image.fillText(spec.title, chart.left, layout.ascender);
  }
  image.textAlign = 'right';
  image.fillText(copyright(), width, layout.ascender);

  // draw the axis legends
  image.textAlign = 'center';
  if (spec.xLegend)
    image.fillText(spec.xLegend, (chart.left + chart.right) / 2, height - layout.descender);
  if (spec.yLegend)
    image.fillTextVert(spec.yLegend, layout.ascender, (chart.top + chart.bottom) / 2);

  // draw the axis values, kept faint so the points stand out
  if (points.length > 0) {
    image.fillStyle = AxisFill;
    image.lineWidth = AnnotationWidth;
    drawXAxis(image, layout);
    drawYAxis(image, layout);
    image.strokeRect(chart.left, chart.top, chart.width, chart.height);
  }

  // sort by x value to allow clicking on dot
  points.sort((a, b) => a.x - b.x).forEach(pt => {
    const x = layout.plotX(pt.x),
          y = layout.plotY(pt.y);

    if (pt.link)
      image.beginA(pt.link);

    // draw the dot
    image.fillStyle = PointFill;
    image.lineWidth = PointWidth;
    image.strokeStyle = CurveStroke;
    image.fillCircle(x, y, PointRadius);
    image.strokeCircle(x, y, PointRadius);

    // draw the label, on the left if there might not be room on the right
    if (pt.label) {
      const onLeft = x > chart.right - chart.width / 10;
      image.fillStyle = LabelFill;
      image.textAlign = onLeft ? 'right' : 'left';
      image.fillText(pt.label, onLeft ? x - PointPad : x + PointPad, y + layout.em / 3);
    }

    if (pt.link)
      image.endA();
  });

  return image;
}

/**
 * The <b>graphs</b> module builds chart images for thrust curves and
 * simulation results.
 *
 * @module graphs
 */
module.exports = {
  /**
   * The list of supported image formats.
   * @member {string[]}
   */
  AllFormats: AllFormats,

  /**
   * The MIME type for SVG images.
   * @member {string}
   */
  SVG: SVG,

  /**
   * Set the "color" of each motor to what it is in the comparison graphs of the same motors.
   * @function
   * @param {object[]} motors needs the ID and common name
   */
  assignColors,

  /**
   * Build a thrust curve graph as an image object and return it.
   * If an error occurs, null is returned.
   * @function
   * @param {object} spec graph information
   * @param {object} spec.data parsed simulator file data
   * @param {number} spec.width target image width
   * @param {height} spec.height target image width
   * @param {string} [spec.title] graph title
   * @param {string} [spec.unit] force unit to use
   * @return {object} constructed image object
   */
  thrustCurve: thrustCurve,

  /**
   * Build a thrust curve graph and send it to the response.
   * If an error occurs, 500 status is sent.
   * @function
   * @param {object} res Express response object
   * @param {object} spec graph information (see #thrustCurve)
   * @return {boolean} true if image sent
   */
  sendThrustCurve: function(res, spec) {
    const image = thrustCurve(spec);
    if (image == null) {
      res.status(500).send();
      return false;
    } else {
      res.type(image.format).send(image.render());
      return true;
    }
  },

  /**
   * Build a total impulse comparison graph for multiple motors and return it.
   * If an error occurs, null is returned.
   * @function
   * @param {object} spec graph information
   * @param {object} spec.motors motor data
   * @param {string} spec.stat motor statistic for Y axis
   * @param {number} spec.width target image width
   * @param {height} spec.height target image width
   * @param {string} [spec.title] graph title
   * @return {object} constructed image object
   */
  impulseComparison: impulseComparison,

  /**
   * Build a total impulse comparison graph for multiple motors and send it to the response.
   * If an error occurs, 500 status is sent.
   * @function
   * @param {object} res Express response object
   * @param {object} spec graph information (see #impulseComparison)
   * @return {boolean} true if image sent
   */
  sendImpulseComparison: function(res, spec) {
    const image = impulseComparison(spec);
    if (image == null) {
      res.status(500).send();
      return false;
    } else {
      res.type(image.format).send(image.render());
      return true;
    }
  },

  /**
   * Build a thrust curve comparison graph for multiple motors and return it.
   * If an error occurs, null is returned.
   * @function
   * @param {object} spec graph information
   * @param {object[]} spec.motors motor info with data
   * @param {number} spec.width target image width
   * @param {height} spec.height target image width
   * @param {string} [spec.title] graph title
   * @param {string} [spec.unit] force unit to use
   * @return {object} constructed image object
   */
  thrustCurveComparison: thrustCurveComparison,

  /**
   * Build a thrust curve comparison graph for multiple motors and send it to the response.
   * If an error occurs, 500 status is sent.
   * @function
   * @param {object} res Express response object
   * @param {object} spec graph information (see #thrustCurveComparison)
   * @return {boolean} true if image sent
   */
  sendThrustCurveComparison: function(res, spec) {
    const image = thrustCurveComparison(spec);
    if (image == null) {
      res.status(500).send();
      return false;
    } else {
      res.type(image.format).send(image.render());
      return true;
    }
  },

  /**
   * Build a histgram chart for multiple motors and return it.
   * If an error occurs, null is returned.
   * @function
   * @param {object} spec chart information
   * @param {number} spec.width target image width
   * @param {height} spec.height target image width
   * @param {object} spec.histogram histogram of values
   * @param {number} [spec.primary] primary value to highlight
   * @param {function} [spec.format] function to format a value
   * @param {string} [spec.units] category of unit to use
   * @return {object} constructed image object
   */
  histogram,

  /**
   * Count values into a histogram for histogram(): n equal buckets from the smallest
   * value to the largest. Only positive numbers are counted; with none, returns undefined.
   * @function
   * @param {number[]} values the values
   * @param {number} n number of buckets
   * @return {object} { n, buckets, minX, maxX, rangeX, count, maxY }
   */
  histogramOf,

  /**
   * Build a histogram chart for multiple motors and send it to the response.
   * If an error occurs, 500 status is sent.
   * @function
   * @param {object} res Express response object
   * @param {object} spec chart information (see #histogram)
   * @return {boolean} true if image sent
   */
  sendHistogram: function(res, spec) {
    const image = histogram(spec);
    if (image == null) {
      res.status(500).send();
      return false;
    } else {
      res.type(image.format).send(image.render());
      return true;
    }
  },

  /**
   * Build a scatter plot for multiple motors and return it.
   * If an error occurs, null is returned.
   * @function
   * @param {object} spec chart information
   * @param {number} spec.width target image width
   * @param {height} spec.height target image width
   * @param {string} [spec.xLegend] X axis legend, with the unit of the X values
   * @param {string} [spec.yLegend] Y axis legend, with the unit of the Y values
   * @param {object[]} spec.points data points to chart; any without finite values are left out
   * @param {number} spec.points.x X value
   * @param {number} spec.points.y Y value
   * @param {string} spec.points.label point label
   * @param {string} [spec.points.link] details link
   * @return {object} constructed image object
   */
  scatter,

  /**
   * Build a scatter plot for multiple motors and send it to the response.
   * If an error occurs, 500 status is sent.
   * @function
   * @param {object} res Express response object
   * @param {object} spec chart information (see #scatter)
   * @return {boolean} true if image sent
   */
  sendScatter: function(res, spec) {
    const image = scatter(spec);
    if (image == null) {
      res.status(500).send();
      return false;
    } else {
      res.type(image.format).send(image.render());
      return true;
    }
  },
};
