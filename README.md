# MicroFlow – NGO & Microfinance Suite (Demo)

MicroFlow is an offline-first NGO and microfinance management system for Bangladesh. One codebase builds three apps:

* **Windows** – NSIS installer `.exe` and portable `.exe`
* **Linux** – `.AppImage`
* **Android** – installable `.apk` for field officers and managers

It covers members and samity, loans (flat and declining balance), savings, field collection, double-entry accounts, grants and donor projects, HR and payroll, 70+ reports (including MRA-style returns), a configurable role and permission engine, audit trail, backup and sync. Everything works with realistic demo data from the first launch.

> **Demo password for every demo account: `Demo@1234`**

---

## 1. Demo accounts

| Tile on login screen | Username | Scope |
|---|---|---|
| Super Admin (Executive Director) | `superadmin` | Everything, all branches |
| Head Office Admin | `hoadmin` | All branches |
| Area Manager (Tangail Area) | `area.tangail` | Tangail, Mirzapur and Kaliakair branches |
| Branch Manager (Mirzapur) | `bm.mirzapur` | Mirzapur branch, approves loans up to ৳50,000 |
| Accountant (Mirzapur) | `accountant` | Mirzapur branch books |
| Field Officer (Mirzapur) | `fo.mirzapur` | Own six samities (one meets every day, Saturday–Thursday) |
| Auditor / Donor Viewer | `auditor` | Read-only, sensitive fields hidden |

Other staff accounts follow the same pattern (`bm.bogura`, `fo.trishal2`, `area.rangpur`, …). All use `Demo@1234`.

To switch role without restarting, open the **profile menu → Switch role**.

---

## 2. Build the apps with GitHub Actions (no local setup needed)

### 2.1 Create the GitHub repository
1. Sign in to <https://github.com> and click **New repository**.
2. Name it, for example `microflow`. Choose **Private** or **Public**.
3. Do not add a README, `.gitignore` or licence (the zip already has them).
4. Click **Create repository**.

### 2.2 Upload the files
**Option A – website (easiest):**
1. Unzip `microflow-demo-source.zip` on your computer.
2. On the empty repository page, click **uploading an existing file**.
3. Open the unzipped `microflow` folder, select **all files and folders inside it**, including the hidden `.github` folder, and drag them into the browser.
   *Windows Explorer: turn on View → Show → Hidden items. macOS Finder: press Cmd + Shift + .*
4. Click **Commit changes**.

> GitHub's web uploader accepts at most 100 files per drag. If it refuses, upload folder by folder, or use option B.

**Option B – Git command line:**
```bash
cd microflow
```
```bash
git init && git add . && git commit -m "MicroFlow demo"
```
```bash
git branch -M main
```
```bash
git remote add origin https://github.com/<your-user>/microflow.git
```
```bash
git push -u origin main
```

### 2.3 Run the workflow
1. Open the repository and click the **Actions** tab. If asked, click **I understand my workflows, go ahead and enable them**.
2. Select **Build MicroFlow (Windows · Linux · Android)** on the left.
3. Click **Run workflow → Run workflow**.
4. Wait about 15–25 minutes. The jobs are: Verify → Windows, Linux and Android in parallel.

### 2.4 Download the apps
Open the finished run. Scroll to **Artifacts** at the bottom:

| Artifact | Contains |
|---|---|
| `MicroFlow-windows` | `MicroFlow-Setup-1.0.0-x64.exe` (installer), `MicroFlow-1.0.0-portable.exe` |
| `MicroFlow-linux` | `MicroFlow-1.0.0-x86_64.AppImage` |
| `MicroFlow-android` | `MicroFlow-1.0.0.apk` |

Each artifact downloads as a `.zip`. Unzip it to get the file.

**Automatic release:** push a tag such as `v1.0.0` and the workflow also attaches all files to a GitHub Release:
```bash
git tag v1.0.0 && git push origin v1.0.0
```

### 2.5 Install
* **Windows:** run the installer. Windows SmartScreen may warn because the demo is not code-signed: click **More info → Run anyway**. The portable `.exe` runs without installing.
* **Linux:** `chmod +x MicroFlow-*.AppImage` and run it.
* **Android:**
  1. Copy the `.apk` to the phone (USB, Google Drive, WhatsApp or email).
  2. Tap the file. If Android asks, allow **Install unknown apps** for the app you opened it from (Files, Chrome or Drive).
  3. Tap **Install**, then **Open**.
  4. If Play Protect warns about an unknown developer, tap **More details → Install anyway** (the demo APK is signed with a debug key).

The first launch builds the demo database (a few seconds on a laptop, longer on a phone) and shows the role tiles.

---

## 3. Using the demo – suggested script
1. **Field Officer** → **Collection Sheet** → open today's samity → tap the green button to collect → receipt (Print / PDF / Share).
2. Status bar (desktop) or the header badge (phone): click **Online** to go **Offline**. Collect again. Note the pending sync count. Go back online → **Sync Center → Sync now**.
3. **New member** → **New loan** (live repayment preview).
4. Switch to **Branch Manager** → **Approval Inbox** → Verify / Approve → open the loan → **Disburse**. Amounts above ৳50,000 escalate to the **Area Manager**.
5. **Accounts → Vouchers / Ledger** – the automatic postings appear; **Trial Balance** and **Balance Sheet** stay balanced.
6. **Report Center** → *MRA: Loan Portfolio Statement*, *PAR Report*, *Collection Efficiency* → PDF / Excel / CSV.
7. **Projects & Grants** → a project → **Donor report (PDF)**.
8. **Settings → Organization & branding** → change name, logo and colour for the NGO you are visiting.
9. **Profile menu → Demo Tour** for a guided walkthrough of 8 key features.
10. **Settings → Demo tools**: *Reset demo data* (fresh populated data) or *Load empty mode* (first-run setup wizard).

---

## 4. Add real signing keys later

### Android
1. Create a keystore once (requires a JDK):
   ```bash
   keytool -genkeypair -v -keystore microflow-release.jks -alias microflow -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Convert it to Base64:
   ```bash
   base64 -w0 microflow-release.jks > keystore.b64
   ```
   (macOS: `base64 -i microflow-release.jks -o keystore.b64`)
3. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**. Add:
   * `ANDROID_KEYSTORE_BASE64` – content of `keystore.b64`
   * `ANDROID_KEYSTORE_PASSWORD`
   * `ANDROID_KEY_ALIAS` – for example `microflow`
   * `ANDROID_KEY_PASSWORD`
4. Run the workflow again. The APK is now release-signed. Keep the `.jks` file and passwords safe: you need the same key for every future update.

### Windows code signing
Add `CSC_LINK` (Base64 of your `.pfx`) and `CSC_KEY_PASSWORD` as secrets, remove `CSC_IDENTITY_AUTO_DISCOVERY: 'false'` from the Windows job and add them to the job `env`. electron-builder then signs the installer.

### Auto-update
Desktop builds use `electron-updater` with a generic provider. Upload the release files (including `latest.yml` / `latest-linux.yml`) to a web server and set the URL in `apps/desktop/electron-builder.yml` (`publish.url`) or at runtime in **Settings → Updates**.

---

## 5. Developer guide

Requirements: Node.js 22+, npm 10+. For Android builds: JDK 21 and the Android SDK.

```bash
npm ci
```
| Script | What it does |
|---|---|
| `npm run dev:web` | Runs the app in a browser (sql.js database) at http://localhost:5173 |
| `npm run dev:desktop` | Vite dev server + Electron (run `npm ci` in `apps/desktop` first) |
| `npm run dev:mobile` | Builds and runs on a connected Android device/emulator |
| `npm run build:web` | Production build of the shared renderer |
| `npm run build:win` / `build:linux` | Desktop packages (run `npm ci` in `apps/desktop` first) |
| `npm run build:android` | Release APK via Gradle |
| `npm test` | Unit and integration tests (Vitest) |
| `npm run test:e2e` | Playwright smoke tests against the web build |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript strict |
| `npm run seed:demo` | Writes `out/microflow-demo.mfdb`, restorable from Settings → Backup & Restore |

Structure and design decisions: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Sync server contract: [`docs/API-CONTRACT.md`](docs/API-CONTRACT.md). Build status and limitations: [`PROJECT-STATE.md`](PROJECT-STATE.md).

---

## দ্রুত শুরু (বাংলা)

১. GitHub-এ একটি নতুন রিপোজিটরি খুলুন (README ছাড়া)।
২. `microflow-demo-source.zip` আনজিপ করুন। ভেতরের সব ফাইল ও ফোল্ডার (লুকানো `.github` ফোল্ডারসহ) রিপোজিটরিতে আপলোড করুন।
৩. **Actions** ট্যাবে যান → **Build MicroFlow** → **Run workflow** চাপুন।
৪. ১৫–২৫ মিনিট পর রানের নিচে **Artifacts** থেকে Windows `.exe`, Linux `.AppImage` এবং Android `.apk` ডাউনলোড করুন।
৫. ফোনে APK কপি করে ট্যাপ করুন। প্রয়োজনে "Install unknown apps" অনুমতি দিন, তারপর **Install** চাপুন।
৬. অ্যাপ খুলে যেকোনো ডেমো রোল টাইলে ট্যাপ করুন। সব ডেমো অ্যাকাউন্টের পাসওয়ার্ড: **Demo@1234**।
৭. ভাষা পরিবর্তন: প্রোফাইল মেনু → ভাষা → বাংলা। ব্র্যান্ডিং: সেটিংস → সংগঠন ও ব্র্যান্ডিং।
