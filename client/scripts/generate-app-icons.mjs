// Draws the installed-app icons in public/icons from public/logo.svg.
// Run from the client folder:  node scripts/generate-app-icons.mjs
// Needs Playwright with Chromium (not a project dependency; Claude's cloud sessions have it).
//
// Each system shows the installed app's icon differently, so there are two sets:
//
// 1. app-icon-v3-<size>.png: Windows, Linux and the install dialogs. Windows puts the icon in the
//    taskbar and Start menu exactly as drawn, so the orange square fills the whole image (rounded
//    corners only), the same size as WhatsApp or Claude next to it.
//
// 2. mac-app-icon-v3-<size>.png: Macs only (manifest-mac.webmanifest, chosen in index.html).
//    Chrome on a Mac copies the icon into the Dock without reshaping it, and macOS 26+ shrinks any
//    icon that is not drawn on Apple's icon grid onto a grey tile. So these follow Apple's template
//    exactly: rounded square inset on the canvas with Apple's soft shadow underneath. The numbers
//    per size are the ones Chrome itself uses to draw Apple-shaped icons
//    (chrome/browser/web_applications/os_integration/mac/icon_utils.mm).
//
// The logo is 86% of the orange square's width in both sets, the same share as on Android
// (maskable-*.png) and iPhone (apple-touch-icon-v2.png). Those two are kept as they are.
//
// When the design changes, bump "v3" in the file names here, in vite.config.js and in
// PwaInstallPrompt.tsx: browsers and operating systems keep old icons cached by file name.

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, "../public");
const outDir = path.join(publicDir, "icons");

const PLATE = "#EF7F22"; // same orange as maskable-*.png
const LOGO_SHARE = 0.86; // logo width / orange square width
const LOGO_ASPECT = 350.7 / 698.55; // logo.svg viewBox height / width
const CORNER_SHARE = 184 / 824; // Apple's corner radius / square width, also used for the full-bleed set

// Windows / Linux / default set: full-bleed rounded square.
const DEFAULT_SIZES = [16, 24, 32, 48, 64, 128, 192, 256, 512, 1024];

// Apple's icon grid per size: inset, corner radius, shadow drop and shadow blur (sigma), in px.
const MAC_GRID = {
  16: [1, 2.785, 0.5, 0.5],
  32: [2, 5.75, 1, 1],
  64: [6, 11.5, 2, 2],
  128: [12, 23, 1.25, 1.25],
  256: [25, 46, 2.5, 2.5],
  512: [50, 92, 5, 5],
  1024: [100, 184, 10, 10],
};
const SHADOW_ALPHA = 77 / 255;

const logoData = "data:image/svg+xml;base64," + readFileSync(path.join(publicDir, "logo.svg")).toString("base64");

function iconHtml(size, { inset, radius, shadowY, shadowBlur }) {
  const plate = size - 2 * inset;
  const logoW = plate * LOGO_SHARE;
  const logoH = logoW * LOGO_ASPECT;
  const shadow =
    shadowY === undefined
      ? ""
      : `<div style="position:absolute;left:${inset}px;top:${inset + shadowY}px;width:${plate}px;height:${plate}px;
           border-radius:${radius}px;background:rgba(0,0,0,${SHADOW_ALPHA});filter:blur(${shadowBlur}px)"></div>`;
  return `<!doctype html><html><head><style>html,body{margin:0;background:transparent}</style></head><body>
    <div style="position:relative;width:${size}px;height:${size}px;overflow:hidden">
      ${shadow}
      <div style="position:absolute;left:${inset}px;top:${inset}px;width:${plate}px;height:${plate}px;
           border-radius:${radius}px;background:${PLATE};overflow:hidden">
        <img src="${logoData}" style="position:absolute;width:${logoW}px;height:${logoH}px;
             left:${(plate - logoW) / 2}px;top:${(plate - logoH) / 2}px">
      </div>
    </div></body></html>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1, viewport: { width: 1100, height: 1100 } });

async function render(size, grid, file) {
  await page.setContent(iconHtml(size, grid));
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
  await page.screenshot({ path: path.join(outDir, file), clip: { x: 0, y: 0, width: size, height: size }, omitBackground: true });
  console.log("wrote icons/" + file);
}

for (const size of DEFAULT_SIZES) {
  await render(size, { inset: 0, radius: size * CORNER_SHARE }, `app-icon-v3-${size}.png`);
}
for (const [size, [inset, radius, shadowY, shadowBlur]] of Object.entries(MAC_GRID)) {
  await render(Number(size), { inset, radius, shadowY, shadowBlur }, `mac-app-icon-v3-${size}.png`);
}

await browser.close();
