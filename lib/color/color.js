/*
 * Copyright 2020 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

function rgb2hsl(...args) {
  let r, g, b;
  if (args.length == 1) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/.exec(args[0]);
    if (m == null)
      return;
    r = parseInt(m[1], 16);
    g = parseInt(m[2], 16);
    b = parseInt(m[3], 16);
  } else if (args.length == 3) {
    r = clamp(args[0], 0, 255);
    g = clamp(args[1], 0, 255);
    b = clamp(args[2], 0, 255);
  } else
    return;

  r /= 255;
  g /= 255;
  b /= 255;
  const cmin = Math.min(r,g,b);
  const cmax = Math.max(r,g,b);
  const delta = cmax - cmin;
  let h;
  if (delta === 0) {
    // gray
    h = 0;
  } else if (cmax == r) {
    // red is max
    h = ((g - b) / delta) % 6;
  } else if (cmax == g) {
    // green is max
    h = (b - r) / delta + 2;
  } else {
    // blue is max
    h = (r - g) / delta + 4;
  }

  h = Math.round(h * 60);
  if (h < 0)
    h += 360;

  const l = (cmax + cmin) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return [round(h, 1), round(s, 2), round(l, 2)];
}

function rgb2css(r, g, b) {
  if (arguments.length != 3)
    return;
  r = clamp(r, 0, 255);
  g = clamp(g, 0, 255);
  b = clamp(b, 0, 255);
  if (r < 1/128 && g < 1/128 && b < 1/128)
    return 'black';
  if (r > 255-1/128 && g > 255-1/128 && b > 255-1/128)
    return 'white';
  return '#' + hex2(r) + hex2(g) + hex2(b);
}

function hsl2rgb(h, s, l) {
  if (arguments.length != 3)
    return;
  while (h >= 360)
    h -= 360;
  h = clamp(h, 0, 360);
  s = clamp(s, 0, 1);
  l = clamp(l, 0, 1);

  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = l - c / 2;
  let r, g, b;
  if (0 <= h && h < 60) {
    r = c;
    g = x;
    b = 0;
  } else if (60 <= h && h < 120) {
    r = x;
    g = c;
    b = 0;
  } else if (120 <= h && h < 180) {
    r = 0;
    g = c;
    b = x;
  } else if (180 <= h && h < 240) {
    r = 0;
    g = x;
    b = c;
  } else if (240 <= h && h < 300) {
    r = x;
    g = 0;
    b = c;
  } else if (300 <= h && h < 360) {
    r = c;
    g = 0;
    b = x;
  }
  r = Math.round((r + m) * 255);
  g = Math.round((g + m) * 255);
  b = Math.round((b + m) * 255);
  return [r, g, b];
}

function hsl2css(h, s, l) {
  if (arguments.length != 3)
    return;
  while (h >= 360)
    h -= 360;
  h = clamp(h, 0, 360);
  s = clamp(s, 0, 1);
  l = clamp(l, 0, 1);

  if (l >= 1)
    return 'white';
  if (l <= 0)
    return 'black';
  return 'hsl(' + h.toFixed() + ', ' + (s * 100).toFixed() + '%, ' + (l * 100).toFixed() + '%)';
}

function clamp(v, min, max) {
  if (typeof v === 'string')
    v = parseFloat(v);
  if (typeof v !== 'number' || !isFinite(v) || v < min)
    return min;
  if (v > max)
    return max;
  return v;
}

function round(v, digits)
{
  const scale = digits > 0 ? Math.pow(10, digits) : 1;
  return Math.round(v * scale) / scale;
}

function hex2(n) {
  let s = n.toString(16);
  if (s.length < 2)
    s = '0' + s;
  return s;
}

/*
 * Distinct colors for an open-ended number of series (lines in a chart).
 *
 * The first colors start from Paul Tol's "muted" qualitative palette, which is designed
 * to stay distinct with color blindness (https://personal.sron.nl/~pault/#sec:qualitative).
 * Its lightest colors (sand #DDCC77 and cyan #88CCEE) are darkened in OKLCH, keeping hue
 * and chroma, to 3:1 contrast against white: the WCAG minimum for graphics such as lines.
 * Tol's indigo and wine are replaced, because they are close to the site's navy (#2e448c)
 * and red (#9e1a20); the blue and brown that replace them were searched for in OKLCH to be
 * as distinct from the rest as possible while staying well away from those. Tol's teal and
 * olive are left out: they are too close to cyan and sand.
 *
 * Distinctness is judged by OKLab distance with normal vision and simulated protan,
 * deutan and tritan vision. The order makes each prefix as distinct as it can be, with
 * the two reddish colors (purple and rose) kept apart.
 *
 * Past the palette, colors are generated in OKLCH, where equal lightness looks equally
 * bright. Hues step by the golden angle, so each new color lands in the largest gap left,
 * and lightness alternates between two levels to add contrast between neighbors. The
 * starting hue and levels were searched to keep the closest pair (with color blindness)
 * as far apart as possible for 8 to 12 colors. These are less distinct than the palette,
 * but no set of more than about eight colors is.
 *
 * A series always gets the same color for the same index, whatever the total.
 */
const DistinctPalette = [
  '#5a9dbd', // cyan, darkened
  '#593c06', // brown
  '#a6953f', // sand, darkened
  '#117733', // green
  '#aa4499', // purple
  '#5b70d8', // blue
  '#cc6677', // rose
];
const GoldenAngle = 180 * (3 - Math.sqrt(5)),
      GeneratedHue = 300,
      GeneratedLightness = [0.45, 0.60],
      GeneratedChroma = 0.13,
      MinContrast = 3;

function srgbGamma(v) {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

// OKLCH to linear sRGB, by way of OKLab (Björn Ottosson, https://bottosson.github.io/posts/oklab/)
function oklchLinear(l, c, h) {
  const a = c * Math.cos(h * Math.PI / 180),
        b = c * Math.sin(h * Math.PI / 180);
  const lc = Math.pow(l + 0.3963377774 * a + 0.2158037573 * b, 3),
        mc = Math.pow(l - 0.1055613458 * a - 0.0638541728 * b, 3),
        sc = Math.pow(l - 0.0894841775 * a - 1.2914855480 * b, 3);
  return [
     4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc,
    -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc,
    -0.0041960863 * lc - 0.7034186147 * mc + 1.7076147010 * sc,
  ];
}

function inGamut(rgb) {
  return rgb.every(v => v >= -1e-6 && v <= 1 + 1e-6);
}

// WCAG contrast ratio of a linear sRGB color against white
function contrastWhite(rgb) {
  const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return 1.05 / (clamp(y, 0, 1) + 0.05);
}

function linear2css(rgb) {
  return rgb2css.apply(undefined, rgb.map(v => Math.round(srgbGamma(clamp(v, 0, 1)) * 255)));
}

function oklch2css(l, c, h) {
  if (arguments.length != 3)
    return;
  l = clamp(l, 0, 1);
  c = clamp(c, 0, 0.4);
  h = clamp(h, -Infinity, Infinity) % 360;
  if (h < 0)
    h += 360;

  // reduce chroma until the color can be shown
  let rgb = oklchLinear(l, c, h);
  while (!inGamut(rgb) && c > 0) {
    c = Math.max(0, c - 0.005);
    rgb = oklchLinear(l, c, h);
  }
  return linear2css(rgb);
}

function generatedColor(k) {
  const h = (GeneratedHue + k * GoldenAngle) % 360;
  let l = GeneratedLightness[k % GeneratedLightness.length],
      c = GeneratedChroma;
  for (;;) {
    let rgb = oklchLinear(l, c, h);
    while (!inGamut(rgb) && c > 0) {
      c = Math.max(0, c - 0.005);
      rgb = oklchLinear(l, c, h);
    }
    if (contrastWhite(rgb) >= MinContrast)
      return linear2css(rgb);
    l -= 0.01;
  }
}

function distinctColors(n) {
  n = Math.floor(clamp(n, 0, 1000));
  const results = DistinctPalette.slice(0, n);
  for (let k = 0; results.length < n; k++)
    results.push(generatedColor(k));
  return results;
}

/**
 * <p>The color module contains methods for formatting and converting CSS color values.
 *
 * <p>These functions all return undefined if the number of arguments is wrong and convert
 * and clamp argument values to the expected range.
 *
 * @module color
 */
module.exports = {
  /**
   * Convert an RGB color into HSL (hue, saturation, lightness) values.
   * A single argument an RGB color as a 6-digit hex value. The arguments are
   * the individual red, green, blue values in [0..255].
   * @function
   * @return {number[]} hue [0..360), saturation [0..1], lightness [0..1]
   */
  rgb2hsl,

  /**
   * Convert an RGB color triple into a CSS color spec.
   * @function
   * @param {number} red value [0..255]
   * @param {number} green value [0..255]
   * @param {number} blue value [0..255]
   * @return {string} CSS color spec
   */
  rgb2css,

  /**
   * Convert an HSL color triple into RGB (red, green, blue) values.
   * @function
   * @param {number} hue degree value [0..360)
   * @param {number} saturation fraction in [0..1]
   * @param {number} lightness fraction in [0..1]
   * @return {number[]} red, green, blue values in [0..255]
   */
  hsl2rgb,

  /**
   * Convert an HSL color triple into a CSS color spec.
   * @function
   * @param {number} hue degree value [0..360)
   * @param {number} saturation fraction in [0..1]
   * @param {number} lightness fraction in [0..1]
   * @return {string} CSS color spec
   */
  hsl2css,

  /**
   * Convert an OKLCH color into a CSS color spec, reducing chroma if needed to stay
   * within sRGB.
   * @function
   * @param {number} lightness perceptual lightness [0..1]
   * @param {number} chroma colorfulness [0..0.4]
   * @param {number} hue degree value [0..360)
   * @return {string} CSS color spec
   */
  oklch2css,

  /**
   * Produce n visually distinct colors for lines on a white background, each with at
   * least 3:1 contrast. The first seven are a fixed palette chosen for distinctness,
   * including with color blindness; more are generated. The color at each index is the
   * same whatever n is.
   * @function
   * @param {number} n number of results
   * @return {string[]} CSS color specs
   */
  distinctColors,

  /**
   * The fixed palette distinctColors starts with.
   * @member {string[]}
   */
  DistinctPalette,
};
