#!/usr/bin/env node
// Every raster icon of the app, drawn from the vector logo in resources/brand/.
//
// Run:  node scripts/regen-icons.mjs
//
// Replaces regen-icons.py (StudyDesk#431), which cut the icon out of a blurry
// 512 px PNG. Its background removal missed the real background colour, so the
// adaptive foreground shipped opaque and launchers could not separate the book
// from the paper behind it.
//
// Adaptive icons are a 108dp canvas of which a launcher shows the middle 72dp;
// the foreground SVG already places the book inside the safe zone.
// The two launcher drawings (adaptive-foreground, launcher-square) have flat pages:
// dark icon packs raise the contrast, which turned the soft fold shade of the
// logo into a dark line down the middle of the book.
// The monochrome layer (Android 13 themed icons) uses the favicon drawing, which has
// fewer, heavier lines and stays readable at launcher size.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'android/app/src/main/res');
const svg = (name) => readFileSync(join(ROOT, 'resources/brand', `StudyDesk-${name}.svg`));
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const SPLASH_BG = '#F5F2ED'; // --bg of the default theme

async function draw(name, size) {
  const src = svg(name);
  const { width } = await sharp(src).metadata();
  return sharp(src, { density: Math.min(2400, Math.max(72, (72 * size) / width)) }).resize(size, size).png().toBuffer();
}
const onCanvas = (w, h, bg, image) =>
  sharp({ create: { width: w, height: h, channels: 4, background: bg } }).composite([{ input: image, gravity: 'centre' }]);
const png = (image, { palette = false } = {}) => sharp(image).png({ compressionLevel: 9, palette }).toBuffer();
const written = [];
function save(rel, buffer) {
  const path = join(ROOT, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buffer);
  written.push(`${rel} ${(buffer.length / 1024).toFixed(1)} KB`);
}

/** A Windows .ico holding PNG entries. */
function ico(entries) {
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size % 256, at);
    head.writeUInt8(size % 256, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...entries.map((e) => e.data)]);
}

const mipmap = (dpi, name) => `android/app/src/main/res/mipmap-${dpi}/${name}.png`;
for (const [dpi, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const legacy = 48 * k;
  const adaptive = 108 * k;
  const square = await draw('launcher-square', legacy);
  save(mipmap(dpi, 'ic_launcher'), await png(square));
  const circle = Buffer.from(`<svg width="${legacy}" height="${legacy}"><circle cx="${legacy / 2}" cy="${legacy / 2}" r="${legacy / 2}"/></svg>`);
  save(mipmap(dpi, 'ic_launcher_round'), await sharp(square).composite([{ input: circle, blend: 'dest-in' }]).png({ compressionLevel: 9 }).toBuffer());
  save(mipmap(dpi, 'ic_launcher_foreground'), await png(await draw('adaptive-foreground', adaptive)));
  const mono = await draw('favicon-mono-white', Math.round(adaptive * 0.56));
  save(mipmap(dpi, 'ic_launcher_monochrome'), await onCanvas(adaptive, adaptive, CLEAR, mono).png({ compressionLevel: 9 }).toBuffer());
}

// Splash images keep the sizes Capacitor made them in.
for (const dir of readdirSync(RES)) {
  const file = join(RES, dir, 'splash.png');
  if (!existsSync(file)) continue;
  const { width, height } = await sharp(file).metadata();
  const mark = await draw('mark-color', Math.round(Math.min(width, height) * 0.42));
  save(`android/app/src/main/res/${dir}/splash.png`, await png(await onCanvas(width, height, SPLASH_BG, mark).png().toBuffer(), { palette: true }));
}

save('public/logo.png', await png(await draw('app-icon-light-square', 180)));
// The web app manifest's icons (StudyDesk#592).
for (const size of [192, 512]) save(`public/icon-${size}.png`, await png(await draw('app-icon-light-square', size), { palette: true }));
save('resources/icon.png', await png(await onCanvas(256, 256, CLEAR, await draw('app-icon-light', 208)).png().toBuffer()));
save('resources/icon.ico', ico(await Promise.all([16, 24, 32, 48, 64, 128, 256].map(async (size) => ({
  // Below 48 px the three thin text lines blur; the favicon drawing has two heavier ones.
  size, data: await png(await draw(size < 48 ? 'favicon-color' : 'app-icon-light', size)),
})))));

console.log(`Wrote ${written.length} files:\n  ${written.join('\n  ')}`);
