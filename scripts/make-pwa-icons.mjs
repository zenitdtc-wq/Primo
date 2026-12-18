// One-off generator for the PWA icons in public/icons (P10 Part A).
// Source of the design: the "primo." header wordmark (src/components/PrimoHeader.tsx + .primo-brand-btn in
// src/styles/surfaces.css) on the Mango header yellow of the site/demo (#FFB627). No new mark, no third-party assets:
// Space Grotesk 700 comes from @fontsource/space-grotesk (SIL OFL 1.1, already bundled with the app).
// Maskable icons keep the wordmark inside the 80% safe-zone circle (W3C "maskable" spec).
// Run: node scripts/make-pwa-icons.mjs   (uses Playwright Chromium from e2e/node_modules)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFromE2e = createRequire(path.join(root, 'e2e', 'package.json'));
const { chromium } = requireFromE2e('@playwright/test');

const YELLOW = '#FFB627';
const INK = '#10142a';
const DOT = '#ff6b35';
const WHITE = '#ffffff';
const fontUrl = `data:font/woff2;base64,${fs
  .readFileSync(path.join(root, 'node_modules', '@fontsource', 'space-grotesk', 'files', 'space-grotesk-latin-700-normal.woff2'))
  .toString('base64')}`;

// widthShare = width of the wordmark pill as a share of the icon (maskable: corners stay inside r = 0.4).
const ICONS = [
  { file: 'icon-192.png', size: 192, widthShare: 0.74 },
  { file: 'icon-512.png', size: 512, widthShare: 0.74 },
  { file: 'icon-maskable-512.png', size: 512, widthShare: 0.6 },
  { file: 'apple-touch-icon.png', size: 180, widthShare: 0.72 },
  { file: 'favicon-32.png', size: 32, widthShare: 0.94 },
];

function html(size, widthShare) {
  return `<!doctype html><html><head><style>
@font-face { font-family: 'PrimoIcon'; font-weight: 700; src: url('${fontUrl}') format('woff2'); }
html, body { margin: 0; width: ${size}px; height: ${size}px; overflow: hidden; background: ${YELLOW}; }
.stage { width: ${size}px; height: ${size}px; display: flex; align-items: center; justify-content: center; }
.pill { display: inline-flex; align-items: baseline; gap: 1px; background: ${INK}; color: ${WHITE};
  font-family: 'PrimoIcon', sans-serif; font-weight: 700; font-size: 22px; letter-spacing: -0.02em;
  padding: 8px 15px; border-radius: 14px; border: 3px solid ${INK}; box-shadow: 3px 3px 0 rgba(16, 20, 42, 0.35);
  transform-origin: center center; white-space: nowrap; }
.dot { color: ${DOT}; font-size: 26px; line-height: 0.7; }
</style></head><body><div class="stage"><span class="pill" id="pill">primo<span class="dot">.</span></span></div>
<script>
  document.fonts.load("700 22px PrimoIcon").then((faces) => {
    if (!faces.length) throw new Error('font not loaded');
    const pill = document.getElementById('pill');
    const w = pill.getBoundingClientRect().width;
    pill.style.transform = 'scale(' + ((${size} * ${widthShare}) / w) + ')';
    document.body.dataset.ready = '1';
  });
</script></body></html>`;
}

const outDir = path.join(root, 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const icon of ICONS) {
    await page.setViewportSize({ width: icon.size, height: icon.size });
    await page.setContent(html(icon.size, icon.widthShare));
    await page.waitForSelector('body[data-ready="1"]');
    await page.screenshot({ path: path.join(outDir, icon.file), clip: { x: 0, y: 0, width: icon.size, height: icon.size } });
    console.log(`wrote public/icons/${icon.file} (${icon.size}x${icon.size})`);
  }
  // Android notification badge (P10 Deel B): only the alpha channel is used, so a white wordmark pill with the
  // letters knocked out on a transparent background.
  const BADGE = 96;
  await page.setViewportSize({ width: BADGE, height: BADGE });
  await page.setContent(`<!doctype html><html><head><style>
@font-face { font-family: 'PrimoIcon'; font-weight: 700; src: url('${fontUrl}') format('woff2'); }
html, body { margin: 0; background: transparent; }</style></head><body>
<canvas id="c" width="${BADGE}" height="${BADGE}"></canvas><script>
document.fonts.load("700 40px PrimoIcon").then((faces) => {
  if (!faces.length) throw new Error('font not loaded');
  const c = document.getElementById('c'); const g = c.getContext('2d');
  const w = ${BADGE} * 0.94, h = ${BADGE} * 0.42, x = (${BADGE} - w) / 2, y = (${BADGE} - h) / 2, r = h * 0.32;
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.font = '700 ' + Math.round(h * 0.62) + 'px PrimoIcon'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('primo.', ${BADGE} / 2, ${BADGE} / 2 + h * 0.02);
  document.body.dataset.ready = '1';
});
</script></body></html>`);
  await page.waitForSelector('body[data-ready="1"]');
  await page.locator('#c').screenshot({ path: path.join(outDir, 'badge-96.png'), omitBackground: true });
  console.log(`wrote public/icons/badge-96.png (${BADGE}x${BADGE}, alpha only)`);
} finally {
  await browser.close();
}
