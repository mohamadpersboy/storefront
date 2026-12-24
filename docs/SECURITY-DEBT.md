# Open dev-tool advisories (ACCEPTED RISK)

Generated 2026-11-29 from `npm audit --json`. Production audit (`npm audit --omit=dev`): **0 vulnerabilities**. Flagged versions found in the runtime bundle: **0**.

| Package | Flagged version | Severity | Advisory | Lockfile path | In runtime image bundle (version-checked) |
|---|---|---|---|---|---|
| `brace-expansion` | 5.0.9 | high | GHSA-q2hr-2g5m-vwhr: brace-expansion: Quadratic-time expansion of the `{a},b}` rewrite causes CPU denial of service (affected >=4.0.0 <5.0.12)<br>GHSA-qhr7-859c-m2p7: brace-expansion: DoS via uncontrolled recursion on nested brace groups causing stack exhaustion (affected >=4.0.0 <5.0.11)<br>GHSA-6j4f-fj2g-mc7p: brace-expansion: DoS via uncontrolled recursion in parseCommaParts causing stack exhaustion (affected >=4.0.0 <5.0.10) | `node_modules/@typescript-eslint/typescript-estree/node_modules/brace-expansion` | no (runtime bundle has only 1.1.22, not the flagged version) |
| `js-yaml` | 4.3.1 | high | GHSA-2883-xcg3-v3hh: js-yaml: maxTotalMergeKeys does not limit CPU use for empty merge sources (affected >=4.0.0 <4.3.2) | `node_modules/js-yaml` | no (absent) |
| `vite` | 8.2.2 | high | GHSA-698v-4r3x-3vcv: launch-editor: escapeCmdArgs() omits % escaping on Windows (affected >=8.2.0 <=8.2.3)<br>GHSA-r825-w8mm-5pxw: launch-editor: Editor CLI flag misinterpretation causing arbitrary command execution for some editors (affected >=8.2.0 <=8.2.3)<br>GHSA-587h-7wmj-h5pm: launch-editor: `fs.existsSync()` existence check can be bypassed on Windows (affected >=8.2.0 <=8.2.3)<br>GHSA-9jrq-w75r-8gcw: Vite: Cross origin script execution through Vite custom middleware (affected >=8.2.0 <=8.2.3)<br>GHSA-rq7h-c2jc-7f22: Vite: Files outside `server.fs.allow` could be served when project paths match system paths on non-Windows machine (affected >=8.2.0 <=8.2.3)<br>GHSA-vfpm-58rq-9qcg: Vite: First 4 bytes of files outside of `server.fs` setting is exposed by `?vite-wasm-instance` (affected >=8.2.0 <=8.2.3) | `node_modules/vite` | no (absent) |
| `@typescript-eslint/eslint-plugin` | 8.67.0 | moderate | via @typescript-eslint/type-utils<br>via @typescript-eslint/utils | `node_modules/@typescript-eslint/eslint-plugin` | no (absent) |
| `@typescript-eslint/parser` | 8.67.0 | moderate | via @typescript-eslint/typescript-estree | `node_modules/@typescript-eslint/parser` | no (absent) |
| `@typescript-eslint/type-utils` | 8.67.0 | moderate | via @typescript-eslint/typescript-estree<br>via @typescript-eslint/utils | `node_modules/@typescript-eslint/type-utils` | no (absent) |
| `@typescript-eslint/typescript-estree` | 8.67.0 | moderate | via minimatch | `node_modules/@typescript-eslint/typescript-estree` | no (absent) |
| `@typescript-eslint/utils` | 8.67.0 | moderate | via @typescript-eslint/typescript-estree | `node_modules/@typescript-eslint/utils` | no (absent) |
| `@vitest/mocker` | 4.1.11 | moderate | GHSA-qxg6-89mg-rqv8: Vitest: Code injection via unauthenticated manual mock registration (affected >=2.1.0-beta.7 <4.1.12)<br>GHSA-xp26-3454-mjgp: Vitest: Windows backslash traversal bypasses the @vitest/mocker redirect allowlist fix (affected >=4.1.11 <4.1.12) | `node_modules/@vitest/mocker` | no (absent) |
| `minimatch` | 10.2.6 | moderate | GHSA-g3hv-75wg-m249: minimatch has potential denial of service via globparts amplification (affected >=7.0.0 <11.0.1) | `node_modules/@typescript-eslint/typescript-estree/node_modules/minimatch` | no (runtime bundle has only 3.1.5, not the flagged version) |
| `typescript-eslint` | 8.67.0 | moderate | via @typescript-eslint/eslint-plugin<br>via @typescript-eslint/parser<br>via @typescript-eslint/typescript-estree<br>via @typescript-eslint/utils | `node_modules/typescript-eslint` | no (absent) |
| `vitest` | 4.1.11 | moderate | via @vitest/mocker | `node_modules/vitest` | no (absent) |

Fix offered by npm for all rows: patch/minor updates inside existing ranges (`npm audit fix`). It could not be applied here (see below).

## Why they are not upgraded yet
- `npm audit fix`, `npm update <pkg>` and any install that touches the dev tree crash in this environment with `Cannot read properties of null (reading 'edgesOut')` (npm bug, cause not isolated). Direct upgrades of runtime packages (next, mongoose, zod, sanitize-html, exceljs) worked.
- Fixed versions exist in-range, so no major upgrade is required to close most rows; the blocker is the tooling bug, not compatibility.

## Why they do not reach the runtime image
- Dockerfile `runner` stage copies only `.next/standalone`, `.next/static` and `public`; dev dependencies are not installed there.
- The last column is computed from `.next/standalone/node_modules` by package name AND version. The runtime bundle has `brace-expansion` 1.1.22 and `minimatch` 3.1.5 (exceljs path, fixed), not the flagged 5.0.9 / 10.2.6 copies.
- CI runs Trivy on the final image before publish (vulnerabilities and secrets) and fails on any HIGH/CRITICAL fixable finding.

## Risk control and review plan
- These tools run only on developer machines and in CI on trusted code from this repository, not on user input.
- Lockfile is pinned (`npm ci`). GitHub Dependabot security updates are enabled; review Dependabot PRs for these packages weekly.
- TODO: retry `npm update` / `npm audit fix` on a normal workstation or newer npm; then plan major upgrades (`vitest`, `eslint`, `typescript-eslint`, `typescript`).
- Re-review: before Phase 12 (final security scan) and at Cutover.

## بازبینی 2026-12-24 (فاز ۱۲)

`npm audit --omit=dev`: ۰ Critical، ۹ High، ۱ Moderate. `es-toolkit` (1.54.0) و `terser` (5.51.4) به‌روز شدند. بقیه نسخه اصلاحی سازگار ندارند:

| بسته | مسیر | چرا فعلاً پذیرفته شده |
|---|---|---|
| `html-webpack-plugin`، `pretty-error`، `renderkid`، `css-select`، `css-what`، `domutils` 2.x، `htmlparser2` 6 | وابستگی اعلام‌شده `@neshan-maps-platform/leaflet` | ابزار Build همان بسته است؛ کد نقشه آن را import نمی‌کند |
| `unzipper` (Zip Slip) | `exceljs` | فقط `stream/xlsx/workbook-reader.js` آن را استفاده می‌کند؛ ما `workbook.xlsx.load` را صدا می‌زنیم و فایل روی دیسک باز نمی‌شود |
| `domutils` 4.0.2 | `sanitize-html` ← `htmlparser2` 12 | `sanitize-html` مستقیم import نمی‌کند؛ ورودی فقط HTML اعلان ادمین است |

ابزارهای توسعه: ۲ Critical (از جمله `cross-spawn`)؛ در Image نیستند. `npm audit fix` هنوز با `edgesOut` شکست می‌خورد. Trivy در CI هر HIGH/CRITICAL دارای اصلاح را در Image نهایی رد می‌کند.
