# MicroFlow – Architecture

## 1. Overview
One React + TypeScript codebase, three shells:

| Shell | Runtime | Database | Where services run |
|---|---|---|---|
| Windows `.exe` / Linux `.AppImage` | Electron 38 | SQLite via `better-sqlite3` (native) | **Electron main process** – renderer calls them over a validated IPC bridge |
| Android `.apk` | Capacitor 8 WebView | SQLite via `@capacitor-community/sqlite` | In the WebView (same code) |
| Browser preview (dev/e2e) | Vite | SQLite via `sql.js` (WASM) + IndexedDB | In the page |

All business rules live in `packages/core`. The UI never contains business logic; it calls the `Services` interface (`api().loans.approve(...)`), which is either an IPC proxy (desktop) or the in-process registry (Android/web).

```
apps/web-shell (React UI) ──► Services interface ──► desktop: preload bridge ─IPC─► main: createServices(env)
                                                 └─► android/web: createServices(env) in-process
createServices(env) ─► packages/core services ─► Kysely ─► DatabaseAdapter ─► SQLite engine
```

## 2. Monorepo
```
packages/core   domain services, money/date utils, loan math, permission engine, seed, sync client
packages/data   schema DSL, migrations, DatabaseAdapter interface, Kysely dialect, sql.js & better-sqlite3 adapters
packages/ui     design system: DataGrid (virtualised), Chart (ECharts themed from Fluent tokens), KPI/Card/Badge widgets
apps/web-shell  the shared React app (routes, pages, shells, i18n, print/export, platform adapters)
apps/desktop    Electron main + preload, electron-builder config (own package-lock for native module isolation)
apps/mobile     Capacitor config + generated Android project
e2e             Playwright smoke tests
```

## 3. Data layer
* **Schema DSL** (`packages/data/src/schema.ts`): one declaration produces both DDL and Kysely types.
* Every table has `id` (UUID v7 text), `created_at`, `updated_at`, `created_by`, `updated_by`, `deleted_at` (soft delete), `version`, `device_id` – ready for a central PostgreSQL server and multi-device sync without schema changes.
* **Money** is always integer paisa (`int`). The only conversion from user input is `fromTaka()`; arithmetic uses `roundDiv` (half-up) and `splitEven` (exact splits).
* **Migrations** are append-only (`migrations.ts`), applied in one transaction each, with an automatic snapshot backup before upgrading an existing database.
* **Engines:** `DatabaseAdapter` (query, batch, info, integrityCheck, export/import) + a Kysely dialect. A PostgreSQL / MySQL / SQL Server adapter only needs to implement the interface and supply its Kysely dialect. (Some reporting SQL uses SQLite functions such as `julianday`; those are isolated in `loans.ts`/`dashboard.ts`/`reports.ts` and would be dialect-switched.)

### Main tables
`org_levels, org_units` (configurable hierarchy) · `samities, members, member_status_history, member_transfers, documents` · `roles, users, user_roles, approval_rules` · `loan_products, loans, loan_schedule, loan_payments, workflow_events` · `savings_products, savings_accounts, savings_txns` · `collection_sessions` (day close) · `accounts, funds, vouchers, voucher_lines, periods, fixed_assets` · `donors, projects, budget_lines, project_expenses, beneficiaries, project_activities, indicators` · `staff, staff_postings, attendance, leave_requests, staff_advances, payroll_runs, payslips` · `audit_log, notifications, outbox, settings, number_series, holidays, saved_views, report_presets`.

## 4. Accounting
* Double entry; all postings go through `ledger.post()` which validates balance, integer paisa and **open period**.
* Automatic postings: disbursement (Dr Loans, Cr Cash/Bank, Cr Fee income, Cr Insurance fund), collection (Dr Cash/Wallet, Cr Loans, Cr Service-charge income, Cr Savings), savings, interest, write-off, depreciation, payroll, grants, project expenses.
* Corrections only by **reversing vouchers** (`ledger.reverse()`); posted entries are never edited.
* Fund-wise accounting: each donor gets a fund; voucher lines carry `fund_id` and `branch_id`.

## 5. Permission model
* **Permission** = `module.action` (`view, create, edit, delete, approve, print, export`) + field-level hiding (`member.nid`, `member.mobile`, `member.income`, `staff.salary`, `staff.nid`).
* **Role** = permissions + **scope** (`samity | branch | area | zone | all`) + loan **approval limit** + hidden fields. Users may hold several roles (union of permissions, widest scope, highest limit; a field is hidden only if all roles hide it).
* **Scope** resolves at sign-in to concrete `branchIds` / `samityIds` and is enforced **server-side in every service query** (`scoped()` helper and `ctx.assertBranch/assertSamity`).
* **Approval chain** (`approval_rules`): ordered steps `role → max amount`. The first step whose limit covers the amount gives final approval; earlier steps “recommend”. Configurable in Role Builder.
* **Super Admin** always resolves to every permission and cannot be restricted or deleted.
* Menus, routes, buttons, reports and the phone bottom bar are all derived at runtime (`navFor`, `mobileNavFor`, `useCan`).

## 6. Security
* Electron: `contextIsolation`, `sandbox`, no `nodeIntegration`, strict CSP, navigation & window-open blocked, minimal preload; every IPC envelope validated with Zod and method allow-listed; every service validates its arguments with Zod.
* Argon2id password hashing (hash-wasm), lockout after 5 failures, idle lock (15 min) with PIN/password unlock.
* Tamper-evident audit log (SHA-256 hash chain, verifiable from the UI).
* Optional AES-256-GCM encrypted backups (PBKDF2-SHA256, 150k iterations). Secrets/passwords redacted from audit and logs.

## 7. Sync
Every write appends to `outbox` (entity, id, op, payload). `syncService` pushes batches through a `SyncTransport`: the built-in `SimulatedSyncServer` (demo) or `HttpSyncTransport` (real server, see `API-CONTRACT.md`). The UI shows pending count, an online/offline simulator and a Sync Center.

## 8. Performance
* Bulk multi-row inserts for seeding (~4 s for 140k records on desktop/browser).
* Denormalised loan balances (`outstanding_*`, `overdue_*`, `days_overdue`) refreshed transactionally on every payment and in bulk at start-up so dashboards query a single table.
* Virtualised grids (TanStack Virtual), route-level code splitting, chunked vendor bundles.
