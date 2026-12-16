# Third-Party Open-Source Licences (Primo)

Per `docs/OPEN_CHECKS.md` (#13, #21, #31) and `docs/DEPLOY.md` §9, Primo bundles its QR, scanner, and typography assets locally (never loaded from third-party CDNs in production).

| Package / Asset | Licence | Purpose |
|---|---|---|
| `qrcode-generator` | MIT | Bundled QR code generator (black-on-white with 4-module quiet zone) |
| `jsqr` | Apache-2.0 | Bundled QR scanner decoder (offline-safe, zero CDN dependency) |
| `@fontsource/luckiest-guy` (Luckiest Guy) | Apache-2.0 | Default Toon display font (`docs/DESIGN_STANDARD.md` §2) |
| `@fontsource/lilita-one` (Lilita One) | SIL OFL-1.1 | Default Toon label/button font (`docs/DESIGN_STANDARD.md` §2) |
| `@fontsource/space-grotesk` (Space Grotesk) | SIL OFL-1.1 | Wordmark & login heading font (`design/landing/login.html`) |
| `@fontsource/inter` (Inter) | SIL OFL-1.1 | Readable body font |
| `@supabase/supabase-js` | MIT | Supabase Postgres, Auth & Edge Function client |
| `react-intl` (FormatJS) | BSD-3-Clause | ICU MessageFormat i18n (`nl-BE` / `en`) |
| `@tanstack/react-query` | MIT | Query caching & invalidation |
| `@mediapipe/tasks-vision` | Apache-2.0 | Bundled client-side MediaPipe Vision WASM runtime for Selfie Segmenter (local in `public/models/wasm/`, zero CDN requests) |
| MediaPipe `selfie_segmenter.tflite` (float16) | Apache-2.0 | Bundled Google AI Edge / MediaPipe Selfie Segmentation model (~250 KB, local in `public/models/`, commercial use permitted under Apache-2.0) |
| `react`, `react-dom`, `react-router-dom` | MIT | Frontend framework & routing |

Full licence texts are bundled inside `node_modules/<package>/LICENSE*`.
