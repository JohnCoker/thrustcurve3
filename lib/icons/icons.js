/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const fs = require('fs'),
      path = require('path');

const dir = path.join(__dirname, 'svg');

/**
 * The icons drawn for this site, for what Font Awesome does not have, by name. Each is a file in the svg directory,
 * on a 24 by 24 grid, drawn only in "currentColor" so that it takes the color of the text around it.
 * They are loaded once, so changes need a restart.
 */
const icons = new Map(fs.readdirSync(dir)
  .filter(file => file.endsWith('.svg'))
  .map(file => [path.basename(file, '.svg'), fs.readFileSync(path.join(dir, file), 'utf8').trim()]));

module.exports = {
  /**
   * The names of all icons.
   * @return {string[]} names
   */
  names: () => [...icons.keys()],

  /**
   * The markup of an icon to put in a page, the size of the text around it (see "svg.icon" in main.css).
   * It is hidden from screen readers, so a link or button with nothing else in it needs a label.
   * @param {string} name icon name
   * @param {string} [classes] more CSS classes
   * @return {string} SVG element
   * @throws {Error} if there is no such icon
   */
  svg(name, classes) {
    if (!icons.has(name))
      throw new Error(`unknown icon "${name}"`);
    const all = ['icon', classes].filter(Boolean).join(' ');
    return icons.get(name).replace('<svg ', `<svg class="${all}" aria-hidden="true" `);
  },
};
