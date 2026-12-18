// Renders public/icons/*.png from inline SVG using the preinstalled Playwright Chromium.
const { chromium } = require('playwright');
const { mkdir } = require('node:fs/promises');

const svg = (size, pad) => `<html><body style="margin:0;background:#0B0B0A"><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#0B0B0A"/>
<g transform="translate(256 256) scale(${1 - pad}) translate(-256 -256)">
<text x="236" y="352" text-anchor="middle" font-family="Georgia,'Times New Roman',serif" font-style="italic" font-weight="700" font-size="340" fill="#F2EDE3">K</text>
<circle cx="372" cy="334" r="26" fill="#FF4A1C"/></g></svg></body></html>`;

(async () => {
await mkdir('public/icons', { recursive: true });
const browser = await chromium.launch();
for (const [name, size, pad] of [['icon-192', 192, 0], ['icon-512', 512, 0], ['icon-maskable-512', 512, 0.22]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(svg(size, pad));
  await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: false });
  await page.close();
}
await browser.close();
})();
