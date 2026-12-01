# PROJECT STATE – MicroFlow

_Last updated: 2026-12-01_

## Status: complete demo build

### Done
- **Monorepo** (npm workspaces): `packages/core`, `packages/data`, `packages/ui`, `apps/web-shell`, `apps/mobile`; `apps/desktop` has its own lockfile so the native module is isolated.
- **Data layer**: schema DSL → DDL + Kysely types; append-only migrations with automatic pre-migration backup; `DatabaseAdapter` interface; adapters for better-sqlite3 (Electron main), @capacitor-community/sqlite (Android), sql.js (browser/tests). Sync-ready columns on every table.
- **Core**: integer-paisa money utility, lakh/crore formatting, amount in words (EN/BN), Bangla digits & Bangabda date, NID/mobile validation, loan math (flat & declining, holidays/Friday, allocation, advance, PAR, MRA classification & provision, early settlement), savings interest (ADB), permission engine (modules × actions, scope, limits, field hiding, multi-role, Super Admin lock, templates small/medium/large, configurable approval chain), double-entry posting engine with period lock and reversal, offline geo dataset.
- **Services** (validated with Zod, scope-enforced): auth (Argon2id, lockout, PIN, password change), settings/branding, org structure, roles, users, members (duplicates, transfer, dropout), samity, loan products, loans (apply → verify → chain approval → disburse → repay/settle/reschedule/write-off/reverse), savings (deposit/withdraw with approval, interest posting, closure), collection sheet, receipts, day close + supervisor verification, accounts (COA, vouchers, ledger, cash/bank/wallet/day books, TB, I&E, BS, R&P, fund statement, bank reconciliation, fixed assets & depreciation, periods), grants (donors/funds, projects, budget lines, expenses, grant receipts, beneficiaries, activities, indicators, donor report), HR (staff, postings/transfer, attendance, leave, advances, payroll with collection incentive, PF, TDS, posting), 72 reports, dashboards (owner, field officer, accountant), audit (SHA-256 hash chain + verifier), notifications, documents, global search, Excel/CSV import wizard (members, opening loans, opening balances), sync outbox + simulated server + HTTP transport, backup/restore (AES-GCM optional, verified restore with rollback), setup wizard, demo reset / empty mode.
- **Deterministic seed**: 1 NGO, HO, 2 zones, 4 areas, 12 branches, 61 samities, ~1,519 members, ~1,050 active borrowers (+ historic cycles, 4,000 loan records), realistic PAR spread (~6% PAR30), savings, ~10 months of balanced ledger, 3 donors, 4 projects, 48 staff/users, payroll history, approvals waiting in inboxes. Seeds in ~4 s (desktop/browser).
- **UI** (React 18 + Fluent UI v9): splash, login with demo tiles, setup wizard, frameless Windows-11 style title bar, collapsible grouped nav with badges, restorable tabs, status bar (role, branch, online/offline simulator, pending sync, language, version), Ctrl+K command palette, F1 shortcuts, Demo Tour, idle lock, mobile shell (bottom nav ≤5, More sheet, FAB, safe areas, hardware back), virtualised DataGrid (sort/multi-sort, filter, column hide/resize/pin, grouping, totals, saved views, export xlsx/pdf/csv), themed charts with drill-down, light/dark/high-contrast, 6 accents, density, EN/BN runtime switch, every module page listed in the brief.
- **Print**: bilingual letterhead templates (receipt, voucher, loan statement EN/BN, loan agreement, passbook, payslip, donor report, any report). Desktop: native print / printToPDF; Android/web: html2canvas → jsPDF → share/download (correct Bangla shaping).
- **Desktop**: Electron main with validated IPC, CSP, sandbox, single instance, window-state persistence, Mica on Windows, integrity check + corrupt-DB recovery, scheduled backups, safe shutdown, electron-updater wiring, structured log.
- **Android**: Capacitor 8 project committed (minSdk 24, target/compile 36, AGP 8.13, Gradle 8.14.3), permissions (camera, location, network, vibrate, media), adaptive icons, branded splash, release signing from env with debug-key fallback.
- **CI**: `.github/workflows/build.yml` – verify → windows (NSIS + portable), linux (AppImage), android (APK) → release on `v*` tags.
- **Docs**: README (EN + Bangla quick start), docs/ARCHITECTURE.md, docs/API-CONTRACT.md.

### Verified locally
| Check | Result |
|---|---|
| `npm run typecheck` (TS strict, all packages + apps) | ✅ pass |
| `npm run lint` | ✅ pass |
| `npm test` – 24 unit/integration tests (schedules, allocation, PAR, interest, ledger, words, permissions/scope, approval chain, sync outbox, audit chain, all 72 reports) | ✅ pass |
| `npm run build:web` | ✅ pass |
| Browser smoke (all 35 routes + detail pages, console/page errors) | ✅ no errors |
| Playwright e2e suite (`npm run test:e2e`): login, lockout, member → loan apply → verify → approve → disburse → repay, one-tap collection + receipt, report CSV export, role-based menus, offline collect → sync, phone layout | ✅ 8/8 pass |
| `electron-builder --linux AppImage` (incl. native better-sqlite3 rebuild for Electron 38) | ✅ AppImage produced |
| Packaged desktop app launched headless: seed, login, collection over IPC, receipt | ✅ no errors |
| `npm run seed:demo` | ✅ 140,913 records in 4.4 s |

### Not executed here (environment limits)
- **Windows NSIS/portable packaging** – needs a Windows runner (configured in CI, same config as the verified Linux build).
- **Android Gradle build** – the sandbox network blocks `dl.google.com` (Android SDK / Google Maven), so `./gradlew assembleRelease` could not run locally. The project was generated by Capacitor 8.3.7 CLI; CI installs JDK 21 + Android SDK.
- **Real device tests** for camera, GPS, haptics, share sheet and Capacitor SQLite – code paths have web fallbacks that were exercised.
- Actual GitHub Actions run.

## Decisions
- **Capacitor 8.3.x + JDK 21**: latest @capacitor-community/sqlite (8.x) targets Capacitor 8; AGP 8.13 requires JDK 21, so CI uses JDK 21 instead of the JDK 17 in the brief.
- **Electron 38 / better-sqlite3 12.4**: proven combination (rebuilt successfully here).
- **Services run in the Electron main process**; the renderer only has a Zod-validated IPC envelope (no SQL leaves main). Android and browser run the same services in-process.
- **Desktop renderer = web build** copied into `apps/desktop/renderer`; main/preload bundled with esbuild (equivalent to electron-vite).
- **E2E runs against the web build** of the shared renderer (identical UI bundle); the packaged Electron app was additionally driven with Playwright’s Electron launcher.
- **Demo users share one Argon2 hash of `Demo@1234`** to keep first-launch seeding fast on phones; users created in the app get unique salts.
- Rolling 30-day windows for dashboard “collection rate” and “disbursed” so figures are meaningful on the 1st of a month.
- Ledger history in the seed uses daily per-samity collection vouchers (how MFIs post); live collections post one voucher per receipt.
- Union-level geo data is included for selected upazilas; others accept free text. Full BBS data can be merged with `registerGeo()`.

## Known limitations
- Report SQL uses SQLite functions (`julianday`, `substr`); a PostgreSQL adapter would need dialect variants for those queries.
- Simulated sync pushes only (pull returns no remote changes) until a real server is connected.
- Android backup/restore uses the plugin’s JSON export format (restore Android backups on Android; desktop backups on desktop).
- SMS gateway is not connected (templates only).
