// One-off generator for the PWA icons in public/icons (P10 Part A).
// Source of the design: the "primo." header wordmark (src/components/PrimoHeader.tsx + .primo-brand-btn in
// src/styles/surfaces.css) on the Mango header yellow of the site/demo (#FFB627). No new mark, no third-party assets:
// Space Grotesk 700 comes from @fontsource/space-grotesk (SIL OFL 1.1, already bundled with the app).
// Maskable icons keep the wordmark inside the 80% safe-zone circle (W3C "maskable" spec).
// Run: node scripts/make-pwa-icons.mjs   (uses Playwright Chromium from e2e/node_modules)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFromE2e = createRequire(path.join(root, 'e2e', 'package.json'));
const { chromium } = requireFromE2e('@playwright/test');

const YELLOW = '#FFB627';
const INK = '#10142a';
const DOT = '#ff6b35';
const WHITE = '#ffffff';
const fontUrl = pathToFileURL(
  path.join(root, 'node_modules', '@fontsource', 'space-grotesk', 'files', 'space-grotesk-latin-700-normal.woff2'),
).href;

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
  document.fonts.ready.then(() => {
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
} finally {
  await browser.close();
}
