// Builds the brand mark and app icons from assets/logo/kookaburra.jpeg (coral->orange bird on white).
// Run: node scripts/make-brand.cjs   (uses sharp, already installed with Next)
const sharp = require('sharp');
const fs = require('node:fs');

const INK = { r: 11, g: 11, b: 10, alpha: 1 }; // #0B0B0A, the app's surface

(async () => {
  const { data, info } = await sharp('assets/logo/kookaburra.jpeg').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const px = (i) => [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
  // Per row: the pure gradient colour = median of clearly-inside pixels (min channel well below white).
  const rowColor = new Array(H).fill(null);
  for (let y = 0; y < H; y++) {
    const inside = [];
    for (let x = 0; x < W; x++) { const c = px(y * W + x); if (Math.min(...c) < 150) inside.push(c); }
    if (inside.length > 40) {
      const med = (k) => inside.map((c) => c[k]).sort((a, b) => a - b)[inside.length >> 1];
      rowColor[y] = [med(0), med(1), med(2)];
    }
  }
  let last = null; for (let y = 0; y < H; y++) { if (rowColor[y]) last = rowColor[y]; else if (last) rowColor[y] = last; }
  last = null; for (let y = H - 1; y >= 0; y--) { if (rowColor[y]) last = rowColor[y]; else if (last) rowColor[y] = last; }

  // Alpha = how far the pixel is from white, relative to the pure colour on that row (min channel).
  const rgba = Buffer.alloc(W * H * 4);
  let minX = W, minY = H, maxX = 0, maxY = 0;
  for (let y = 0; y < H; y++) {
    const pure = rowColor[y]; const pm = 255 - Math.min(...pure);
    for (let x = 0; x < W; x++) {
      const c = px(y * W + x);
      let a = (255 - Math.min(...c)) / pm;
      a = a < 0.04 ? 0 : a > 0.96 ? 1 : a;
      const o = (y * W + x) * 4;
      rgba[o] = pure[0]; rgba[o + 1] = pure[1]; rgba[o + 2] = pure[2]; rgba[o + 3] = Math.round(a * 255);
      if (a > 0.5) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
  }
  const crop = { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  const mark = sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).extract(crop);
  const markPng = await mark.png().toBuffer();
  fs.mkdirSync('public/brand', { recursive: true }); fs.mkdirSync('public/icons', { recursive: true });
  await sharp(markPng).resize({ height: 256 }).png({ compressionLevel: 9 }).toFile('public/brand/kookaburra-mark.png');

  // Icon tiles: bird centred on the ink surface. `fill` = share of the tile the bird's longer side takes.
  const tile = async (size, fill, file) => {
    const target = Math.round(size * fill);
    const bird = await sharp(markPng).resize({ width: target, height: target, fit: 'inside' }).png().toBuffer();
    await sharp({ create: { width: size, height: size, channels: 4, background: INK } })
      .composite([{ input: bird, gravity: 'centre' }]).png({ compressionLevel: 9 }).toFile(file);
  };
  await tile(192, 0.62, 'public/icons/icon-192.png');
  await tile(512, 0.62, 'public/icons/icon-512.png');
  await tile(512, 0.50, 'public/icons/icon-maskable-512.png'); // inside the 80% safe zone
  await tile(180, 0.62, 'public/icons/apple-touch-icon.png');
  await tile(32, 0.80, 'public/icons/favicon-32.png');
  const top = rowColor[minY + 5], bottom = rowColor[maxY - 5], mid = rowColor[(minY + maxY) >> 1];
  const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  console.log('crop', crop, 'top', hex(top), 'mid', hex(mid), 'bottom', hex(bottom));
})();
