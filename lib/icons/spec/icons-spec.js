"use strict";

const icons = require("..");

describe('icons', function() {
  it("has names", function() {
    expect(icons.names()).toContain('guide');
    expect(icons.names()).toContain('browse');
  });
  it("draws every icon on the same grid in the color of the text", function() {
    // the names of any that are wrong, so that a failure shows which
    const wrong = icons.names().filter(name => {
      const svg = icons.svg(name);
      const colors = [...svg.matchAll(/(?:fill|stroke)="([^"]*)"/g)].map(([, color]) => color);
      return !/^<svg class="icon" aria-hidden="true" [^>]*viewBox="0 0 24 24">[^]*<\/svg>$/.test(svg) ||
        !colors.includes('currentColor') ||
        colors.some(color => !['currentColor', 'none'].includes(color));
    });
    expect(wrong).toEqual([]);
  });
  it("adds classes", function() {
    expect(icons.svg('motor', 'hidden-xs')).toMatch(/^<svg class="icon hidden-xs" /);
  });
  it("unknown name", function() {
    expect(() => icons.svg('missing')).toThrowError(/unknown icon "missing"/);
  });
});
