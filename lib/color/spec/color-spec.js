"use strict";

const color = require('..');

describe('color', function() {
  describe('rgb2hsl', function() {
    it('string', function() {
      expect(color.rgb2hsl('#000000')).toEqual([0, 0, 0]);
      expect(color.rgb2hsl('ffffff')).toEqual([0, 0, 1]);
      expect(color.rgb2hsl('00ff00')).toEqual([120, 1, 0.5]);
      expect(color.rgb2hsl('#00007faa')).toEqual([240, 1, 0.25]);
      expect(color.rgb2hsl('#9e1a20')).toEqual([357, 0.72, 0.36]);
    });
    it('components', function() {
      expect(color.rgb2hsl(0, 0, 0)).toEqual([0, 0, 0]);
      expect(color.rgb2hsl(255, 255, 255)).toEqual([0, 0, 1]);
      expect(color.rgb2hsl(0, 255, 0)).toEqual([120, 1, 0.5]);
      expect(color.rgb2hsl(0, 0, 127)).toEqual([240, 1, 0.25]);
      expect(color.rgb2hsl(158, 26, 32)).toEqual([357, 0.72, 0.36]);
    });
    it('invalid', function() {
      expect(color.rgb2hsl()).toBeUndefined();
      expect(color.rgb2hsl('xyz')).toBeUndefined();
      expect(color.rgb2hsl(128, 5)).toBeUndefined();
      expect(color.rgb2hsl(128, 255, 192, 15)).toBeUndefined();
    });
  });
  describe('rgb2css', function() {
    it('components', function() {
      expect(color.rgb2css(0, 0, 0)).toBe('black');
      expect(color.rgb2css(255, 255, 255)).toBe('white');
      expect(color.rgb2css(0, 255, 0)).toBe('#00ff00');
      expect(color.rgb2css(0, 0, 127)).toBe('#00007f');
      expect(color.rgb2css(158, 26, 32)).toBe('#9e1a20');
    });
    it('invalid', function() {
      expect(color.rgb2css()).toBeUndefined();
      expect(color.rgb2css(1, 2)).toBeUndefined();
      expect(color.rgb2css(0, 'foo', undefined)).toBe('black');
    });
  });
  describe('hsl2rgb', function() {
    it('components', function() {
      expect(color.hsl2rgb(357, 0.72, 0.36)).toEqual([158, 26, 32]);
      expect(color.hsl2rgb(0, 0, 0)).toEqual([0, 0, 0]);
      expect(color.hsl2rgb(180, 0, 0)).toEqual([0, 0, 0]);
      expect(color.hsl2rgb(90, 1, 1)).toEqual([255, 255, 255]);
    });
    it('invalid', function() {
      expect(color.hsl2rgb()).toBeUndefined();
      expect(color.hsl2rgb(1, 2)).toBeUndefined();
      expect(color.hsl2rgb(0, 'foo', undefined)).toEqual([0, 0, 0]);
    });
  });
  describe('hsl2css', function() {
    it('components', function() {
      expect(color.hsl2css(357, 0.72, 0.36)).toBe('hsl(357, 72%, 36%)');
      expect(color.hsl2css(0, 0, 0)).toEqual('black');
      expect(color.hsl2css(180, 0.5, 0.5)).toEqual('hsl(180, 50%, 50%)');
      expect(color.hsl2css(90, 1, 1)).toEqual('white');
    });
    it('invalid', function() {
      expect(color.hsl2css()).toBeUndefined();
      expect(color.hsl2css(1, 2)).toBeUndefined();
      expect(color.hsl2css(1, 2, 3)).toBe('white');
    });
  });
  describe('oklch2css', function() {
    it('known colors', function() {
      expect(color.oklch2css(0, 0, 0)).toBe('black');
      expect(color.oklch2css(1, 0, 0)).toBe('white');
      expect(color.oklch2css(0.453, 0.166, 25.231)).toBe('#9e1a20');
    });
    it('reduces chroma to stay in gamut', function() {
      // as colorful as OKLCH allows, which sRGB cannot show
      expect(color.oklch2css(0.6, 0.4, 150)).toMatch(/^#[0-9a-f]{6}$/);
    });
    it('wraps hue', function() {
      expect(color.oklch2css(0.5, 0.1, 400)).toBe(color.oklch2css(0.5, 0.1, 40));
      expect(color.oklch2css(0.5, 0.1, -20)).toBe(color.oklch2css(0.5, 0.1, 340));
    });
    it('invalid', function() {
      expect(color.oklch2css()).toBeUndefined();
      expect(color.oklch2css(0.5, 0.1)).toBeUndefined();
    });
  });
  describe('distinctColors', function() {
    // WCAG contrast against white
    function contrast(css) {
      const lin = [1, 3, 5].map(i => parseInt(css.substr(i, 2), 16) / 255)
                           .map(v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
      return 1.05 / (0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2] + 0.05);
    }
    it('starts with the palette', function() {
      expect(color.distinctColors(0)).toEqual([]);
      expect(color.distinctColors(1)).toEqual(['#5a9dbd']);
      expect(color.distinctColors(7)).toEqual(color.DistinctPalette);
    });
    it('generates past the palette', function() {
      expect(color.distinctColors(12).slice(7)).toEqual(['#614092', '#a97501', '#0f5f6f', '#ba5c88', '#3e6102']);
    });
    it('same color at each index whatever the count', function() {
      const many = color.distinctColors(30);
      for (let n = 1; n <= 30; n++)
        expect(color.distinctColors(n)).toEqual(many.slice(0, n));
    });
    it('all unique hex colors with 3:1 contrast', function() {
      const many = color.distinctColors(30);
      expect(new Set(many).size).toBe(30);
      many.forEach(c => {
        expect(c).toMatch(/^#[0-9a-f]{6}$/);
        expect(contrast(c)).not.toBeLessThan(3);
      });
    });
    it('invalid', function() {
      expect(color.distinctColors()).toEqual([]);
      expect(color.distinctColors(-1)).toEqual([]);
      expect(color.distinctColors('3').length).toBe(3);
    });
  });
});
