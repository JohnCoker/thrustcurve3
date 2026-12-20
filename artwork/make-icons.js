/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

/*
 * Makes the favicon and the icons for home screens in public/ from the icon-*.svg files here, which differ in detail
 * to suit their sizes. Run it with "node artwork/make-icons.js" after changing them. It draws with Playwright's Chromium.
 */

const fs = require('fs'),
      path = require('path'),
      { chromium } = require('@playwright/test');

const site = path.join(__dirname, '..', 'public');

/** An .ico file with PNG images, each as { size, png } in 32-bit color, up to 256 pixels (which ICO writes as 0). */
function icoFile(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  images.reduce((offset, { size, png }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    return offset + png.length;
  }, header.length);
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const draw = async (name, size) => {
      const svg = fs.readFileSync(path.join(__dirname, `${name}.svg`), 'utf8');
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<style>body { margin: 0 } svg { display: block }</style>${svg}`);
      return { size, png: await page.screenshot() };
    };
    const save = (file, content) => fs.writeFileSync(path.join(site, file), content);

    save('favicon.ico', icoFile([await draw('icon-16', 16), await draw('icon-32', 32), await draw('icon-large', 48)]));
    save('apple-touch-icon.png', (await draw('icon-large', 180)).png);
    save('images/icon-192.png', (await draw('icon-large', 192)).png);
    save('images/icon-512.png', (await draw('icon-large', 512)).png);
    save('images/icon-maskable-512.png', (await draw('icon-maskable', 512)).png);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
