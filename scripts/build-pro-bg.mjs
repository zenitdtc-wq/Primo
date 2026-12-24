/**
 * Generates the pre-blurred static Pro backdrop image (`public/achtergrond/straat-poster-pro.jpg`)
 * from `public/achtergrond/straat-poster.jpg` using Chromium's exact CSS filter pipeline:
 *   blur(20px) saturate(.75) brightness(1.12) hue-rotate(-25deg)
 *
 * Pre-baking avoids live GPU blur(20px) recomposition on every scroll frame on Android.
 * Run with: node scripts/build-pro-bg.mjs
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const srcPath = path.join(rootDir, 'public', 'achtergrond', 'straat-poster.jpg');
const outPath = path.join(rootDir, 'public', 'achtergrond', 'straat-poster-pro.jpg');

if (!fs.existsSync(srcPath)) {
  console.error(`Source poster not found: ${srcPath}`);
  process.exit(1);
}

const require = createRequire(path.join(rootDir, 'e2e', 'package.json'));
const { chromium } = require('@playwright/test');

const posterB64 = fs.readFileSync(srcPath).toString('base64');
const dataUrl = `data:image/jpeg;base64,${posterB64}`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 720, height: 1280 },
    deviceScaleFactor: 1,
  });

  await page.setContent(`
    <!doctype html>
    <html>
      <head>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          html, body { width: 720px; height: 1280px; overflow: hidden; background: #dceeee; }
          .bg {
            position: fixed;
            inset: -40px;
            background: url("${dataUrl}") center / cover no-repeat;
            filter: blur(20px) saturate(0.75) brightness(1.12) hue-rotate(-25deg);
            transform: scale(1.05);
          }
        </style>
      </head>
      <body><div class="bg"></div></body>
    </html>
  `);

  await page.waitForTimeout(150);
  await page.screenshot({
    path: outPath,
    type: 'jpeg',
    quality: 78,
  });

  const srcBytes = fs.statSync(srcPath).size;
  const outBytes = fs.statSync(outPath).size;
  console.log(
    `Generated ${path.relative(rootDir, outPath)}: ${outBytes} bytes (source straat-poster.jpg: ${srcBytes} bytes)`,
  );
} finally {
  await browser.close();
}
