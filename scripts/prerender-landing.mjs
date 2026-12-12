import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';

const rootDir = process.cwd();
const distDir = path.resolve(rootDir, 'dist');
const ssrOutDir = path.resolve(rootDir, 'dist-ssr');
const indexHtmlPath = path.join(distDir, 'index.html');

if (!fs.existsSync(indexHtmlPath)) {
  console.error('dist/index.html not found. Run `vite build` before prerendering.');
  process.exit(1);
}

// 1. Build SSR bundle for src/entry-prerender.tsx
await build({
  configFile: path.resolve(rootDir, 'vite.config.ts'),
  logLevel: 'silent',
  build: {
    ssr: path.resolve(rootDir, 'src/entry-prerender.tsx'),
    outDir: ssrOutDir,
    emptyOutDir: true,
    rollupOptions: {
      output: {
        format: 'es',
        entryFileNames: 'entry-prerender.mjs',
      },
    },
  },
});

// 2. Render `/` HTML and inject into dist/index.html
const entryPath = path.join(ssrOutDir, 'entry-prerender.mjs');
const mod = await import(pathToFileURL(entryPath).href);
const landingHtml = mod.renderLandingHtml();

let html = fs.readFileSync(indexHtmlPath, 'utf8');
const mountRe = /<div id="root"><\/div>/;
if (!mountRe.test(html)) {
  console.error('Could not locate <div id="root"></div> mount point in dist/index.html');
  process.exit(1);
}

html = html
  .replace(
    /<title>.*?<\/title>/,
    '<title>Primo — Jouw zaak, jouw eigen app.</title>',
  )
  .replace(
    '</head>',
    '    <meta name="description" content="Primo, een stap dichterbij. Je vaste klanten scannen één QR-code en worden stamgast. Voor lokale zaken en dromers." />\n  </head>',
  )
  .replace(mountRe, `<div id="root">${landingHtml}</div>`);

fs.writeFileSync(indexHtmlPath, html, 'utf8');

// 3. Clean up temporary SSR output
fs.rmSync(ssrOutDir, { recursive: true, force: true });

// 4. §11.2.1 rendered-page placeholder gate: fail build on [PLACEHOLDER] or unreplaced {token}
const visibleText = landingHtml
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ');

const upperBracketHits = visibleText.match(/\[[A-Z_]{2,}\]/g) ?? [];
const bracePlaceholderHits = visibleText.match(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g) ?? [];

if (upperBracketHits.length > 0 || bracePlaceholderHits.length > 0) {
  console.error(
    'PRIMO §11.2.1 BUILD CHECK FAILED — unreplaced placeholders found in prerendered /:',
    [...upperBracketHits, ...bracePlaceholderHits].join(', '),
  );
  process.exit(1);
}

// Sanity check: key front-page copy and both sides of Ontdek deck must be present in prerendered HTML
for (const needle of [
  'Jouw zaak, jouw eigen app.',
  'Negen vragen, negen kaarten.',
  'Jouw bakkerij',
  'BE 1038.239.894',
  'Harmoniestraat 42, 2300 Turnhout',
]) {
  if (!visibleText.includes(needle)) {
    console.error(`Prerender verification failed: missing expected content "${needle}"`);
    process.exit(1);
  }
}

console.log(
  `Prerender OK: dist/index.html populated (${landingHtml.length} chars), 0 placeholders found (§11.2.1).`,
);
