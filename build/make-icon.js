'use strict';
// Erzeugt build/icon.ico und build/icon.png aus build/icon.svg.
// Aufruf: electron build/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const SIZES = [256, 128, 64, 48, 32, 24, 16];

async function render(svg, size) {
  const win = new BrowserWindow({
    width: size, height: size, show: false, frame: false, transparent: true, useContentSize: true,
    webPreferences: { offscreen: true },
  });
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${svg.replace('width="256" height="256"', `width="${size}" height="${size}"`)}</body></html>`;
  let last = null;
  win.webContents.on('paint', (_e, _d, image) => { last = image; });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 500));
  if (!last) throw new Error('keine Ausgabe für' + size);
  const img = last;
  win.destroy();
  return img.resize({ width: size, height: size, quality: 'best' }).toPNG();
}

function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, o);
    head.writeUInt8(size >= 256 ? 0 : size, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(png.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.png)]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'icon.svg'), 'utf8');
  const pngs = [];
  const big = await render(svg, 256);
  const { nativeImage } = require('electron');
  const base = nativeImage.createFromBuffer(big);
  for (const size of SIZES) pngs.push({ size, png: size === 256 ? big : base.resize({ width: size, height: size, quality: 'best' }).toPNG() });
  fs.writeFileSync(path.join(__dirname, 'icon.png'), pngs[0].png);
  fs.writeFileSync(path.join(__dirname, 'icon.ico'), ico(pngs));
  console.log('icon.ico mit', SIZES.join(', '));
  app.exit(0);
});
