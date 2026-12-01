/**
 * Electron main process. Owns the SQLite database (better-sqlite3) and runs every business service.
 * The renderer only gets a typed, Zod-validated IPC bridge – no SQL or Node APIs leave this process.
 */
import { app, BrowserWindow, dialog, ipcMain, session, shell, Menu, type BrowserWindowConstructorOptions } from 'electron';
import { join } from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import Database from 'better-sqlite3';
import { BetterSqliteAdapter, createDb, migrate, type BetterSqliteDb } from '@microflow/data';
import { createServices, hashPassword, verifyPassword, SERVICE_MODULES } from '@microflow/core';

const isDev = process.argv.includes('--dev');
const APP_VERSION = app.getVersion();
let win: BrowserWindow | null = null;

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

// ---------- paths ----------
const userData = app.getPath('userData');
const dbPath = join(userData, 'microflow.db');
const backupDir = join(userData, 'backups');
const logPath = join(userData, 'microflow.log');
fs.mkdirSync(backupDir, { recursive: true });

function log(level: 'info' | 'warn' | 'error', msg: string) {
  const line = `${new Date().toISOString()} [${level}] ${msg.replace(/password[^,}]*/gi, 'password:***')}\n`;
  try {
    fs.appendFileSync(logPath, line);
  } catch {
    /* ignore */
  }
  if (isDev) console.log(line.trim());
}

// ---------- database ----------
function openDb(): BetterSqliteDb {
  const db = new Database(dbPath) as unknown as BetterSqliteDb;
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = OFF');
  db.pragma('busy_timeout = 5000');
  return db;
}
function openWithRecovery(): BetterSqliteDb {
  try {
    const db = openDb();
    const r = db.pragma('integrity_check', { simple: true });
    if (r !== 'ok') throw new Error(`integrity_check: ${String(r)}`);
    return db;
  } catch (e) {
    log('error', `Database could not be opened (${(e as Error).message}). Moving it aside and starting fresh.`);
    const aside = join(backupDir, `corrupt-${Date.now()}.db`);
    for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(dbPath + ext)) fs.renameSync(dbPath + ext, aside + ext);
    dialog.showErrorBox('MicroFlow – database recovered', `The database was damaged or locked and has been moved to:\n${aside}\n\nRestore your latest backup from Settings → Backup & Restore.`);
    return openDb();
  }
}

let raw = openWithRecovery();
const adapter = new BetterSqliteAdapter(
  raw,
  (bytes) => {
    raw.close();
    for (const ext of ['-wal', '-shm']) if (fs.existsSync(dbPath + ext)) fs.rmSync(dbPath + ext);
    if (bytes) fs.writeFileSync(dbPath, bytes);
    raw = openDb();
    return raw;
  },
  () => (fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0),
);
const db = createDb(adapter);

function deviceId() {
  const f = join(userData, 'device-id');
  if (!fs.existsSync(f)) fs.writeFileSync(f, 'desk-' + crypto.randomUUID().slice(0, 13));
  return fs.readFileSync(f, 'utf8').trim();
}

const { api } = createServices({
  adapter, db, deviceId: deviceId(), platform: 'desktop', appVersion: APP_VERSION, hashPassword, verifyPassword,
  emit: (event, payload) => win?.webContents.send('svc-event', { event, payload }),
  saveBackup: async (bytes, name) => {
    const p = join(backupDir, name);
    fs.writeFileSync(p, bytes);
    return p;
  },
  listBackups: async () => fs.readdirSync(backupDir).filter((f) => /\.(mfdb|mfenc)$/.test(f)).map((f) => {
    const st = fs.statSync(join(backupDir, f));
    return { name: f, location: join(backupDir, f), size: st.size, at: st.mtime.toISOString() };
  }).sort((a, b) => (a.at < b.at ? 1 : -1)),
  readBackup: async (loc) => {
    if (!loc.startsWith(backupDir)) throw new Error('Backup must be inside the backups folder');
    return new Uint8Array(fs.readFileSync(loc));
  },
});

// ---------- IPC: validated service bridge ----------
const Envelope = z.object({ module: z.enum(SERVICE_MODULES), method: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{1,60}$/), arg: z.unknown().optional() });
ipcMain.handle('svc', async (e, payload: unknown) => {
  if (!win || e.sender.id !== win.webContents.id) return { ok: false, error: { name: 'Forbidden', message: 'Unknown sender' } };
  const parsed = Envelope.safeParse(payload);
  if (!parsed.success) return { ok: false, error: { name: 'ValidationError', message: 'Malformed request' } };
  const { module, method, arg } = parsed.data;
  const svc = (api as unknown as Record<string, Record<string, unknown>>)[module];
  const fn = svc?.[method];
  if (typeof fn !== 'function') return { ok: false, error: { name: 'NotFound', message: `Unknown operation ${module}.${method}` } };
  try {
    const data = await (fn as (a: unknown) => Promise<unknown>).call(svc, arg);
    return { ok: true, data };
  } catch (err) {
    const x = err as { name?: string; message?: string; code?: string; issues?: { message: string; path: (string | number)[] }[] };
    if (x.name === 'ZodError' && x.issues) return { ok: false, error: { name: 'ValidationError', code: 'validation', message: x.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') } };
    if (x.name !== 'ServiceError' && x.name !== 'PermissionError') log('error', `${module}.${method}: ${x.message}`);
    return { ok: false, error: { name: x.name ?? 'Error', message: x.message ?? 'Unexpected error', code: x.code } };
  }
});

ipcMain.on('win:minimize', () => win?.minimize());
ipcMain.on('win:maximize', () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()));
ipcMain.on('win:close', () => win?.close());
ipcMain.handle('win:isMaximized', () => !!win?.isMaximized());
ipcMain.on('app:relaunch', () => {
  app.relaunch();
  app.exit(0);
});

const PrintOpts = z.object({ html: z.string().max(40_000_000), pdf: z.boolean().optional(), fileName: z.string().max(200).optional(), landscape: z.boolean().optional() });
ipcMain.handle('print', async (_e, payload: unknown) => {
  const o = PrintOpts.parse(payload);
  const tmp = join(app.getPath('temp'), `microflow-print-${Date.now()}.html`);
  fs.writeFileSync(tmp, o.html);
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
  try {
    await pw.loadFile(tmp);
    if (o.pdf) {
      const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('documents'), `${(o.fileName ?? 'document').replace(/[^\w.-]+/g, '_')}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (r.canceled || !r.filePath) return { ok: false };
      const pdf = await pw.webContents.printToPDF({ printBackground: true, landscape: !!o.landscape, pageSize: 'A4', margins: { marginType: 'default' } });
      fs.writeFileSync(r.filePath, pdf);
      void shell.openPath(r.filePath);
      return { ok: true, path: r.filePath };
    }
    return await new Promise((resolve) => pw.webContents.print({ printBackground: true, landscape: !!o.landscape }, (success, reason) => resolve({ ok: success, error: success || reason === 'cancelled' ? undefined : reason })));
  } finally {
    setTimeout(() => {
      pw.destroy();
      fs.rmSync(tmp, { force: true });
    }, 1000);
  }
});

ipcMain.handle('saveFile', async (_e, payload: unknown) => {
  const o = z.object({ fileName: z.string().max(200), bytes: z.instanceof(Uint8Array) }).parse(payload);
  const ext = o.fileName.split('.').pop() ?? '';
  const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('documents'), o.fileName), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, o.bytes);
  shell.showItemInFolder(r.filePath);
  return { ok: true, path: r.filePath };
});
ipcMain.handle('openFile', async (_e, filters: unknown) => {
  const f = z.array(z.object({ name: z.string(), extensions: z.array(z.string()) })).optional().parse(filters);
  const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: f });
  if (r.canceled || !r.filePaths[0]) return null;
  return { name: r.filePaths[0].split(/[\\/]/).pop(), bytes: new Uint8Array(fs.readFileSync(r.filePaths[0])) };
});
ipcMain.handle('diagnostics', async () => ({ electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, os: `${process.platform} ${process.arch}`, userData, dbPath, logPath, memoryMB: Math.round(process.memoryUsage().rss / 1048576) }));

// ---------- auto-update ----------
ipcMain.handle('update:check', async () => {
  if (isDev || !app.isPackaged) return { available: false, message: 'Updates are disabled in development builds' };
  try {
    const { autoUpdater } = await import('electron-updater');
    const settings = await api.settings.all();
    if (settings['update.url']) autoUpdater.setFeedURL({ provider: 'generic', url: settings['update.url'], channel: settings['update.channel'] === 'beta' ? 'beta' : 'latest' });
    autoUpdater.autoDownload = true;
    autoUpdater.on('update-downloaded', async (info) => {
      const r = await dialog.showMessageBox(win!, { type: 'info', buttons: ['Restart now', 'Later'], title: 'Update ready', message: `MicroFlow ${info.version} has been downloaded. Restart to install?` });
      if (r.response === 0) autoUpdater.quitAndInstall();
    });
    const r = await autoUpdater.checkForUpdates();
    const v = r?.updateInfo.version;
    return { available: !!v && v !== APP_VERSION, version: v };
  } catch (e) {
    return { available: false, message: `Update server not reachable: ${(e as Error).message}` };
  }
});

// ---------- window ----------
interface WinState { width: number; height: number; x?: number; y?: number; maximized?: boolean }
const statePath = join(userData, 'window-state.json');
function loadState(): WinState {
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf8')) as WinState;
  } catch {
    return { width: 1440, height: 900 };
  }
}
function saveState() {
  if (!win) return;
  const b = win.getNormalBounds();
  fs.writeFileSync(statePath, JSON.stringify({ ...b, maximized: win.isMaximized() }));
}

async function createWindow() {
  const st = loadState();
  const opts: BrowserWindowConstructorOptions = {
    width: st.width, height: st.height, x: st.x, y: st.y, minWidth: 1024, minHeight: 640, show: false, frame: false, titleBarStyle: 'hidden',
    backgroundColor: '#f8f7f3', title: 'MicroFlow', icon: join(__dirname, '../build/icon.png'),
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, webSecurity: true },
  };
  if (process.platform === 'win32') Object.assign(opts, { backgroundMaterial: 'mica' });
  win = new BrowserWindow(opts);
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win?.show());
  win.on('maximize', () => win?.webContents.send('win:maximized', true));
  win.on('unmaximize', () => win?.webContents.send('win:maximized', false));
  win.on('close', saveState);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(isDev ? 'http://localhost:5173' : 'file://')) e.preventDefault();
  });
  if (isDev) await win.loadURL('http://localhost:5173');
  else await win.loadFile(join(__dirname, '../renderer/index.html'));
}

function scheduledBackup() {
  void (async () => {
    try {
      const s = await api.settings.all();
      if ((s['backup.schedule'] ?? 'daily') === 'off') return;
      const files = fs.readdirSync(backupDir).filter((f) => f.startsWith('auto-')).map((f) => ({ f, t: fs.statSync(join(backupDir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
      const maxAge = s['backup.schedule'] === 'weekly' ? 7 * 864e5 : 864e5;
      if (files[0] && Date.now() - files[0].t < maxAge) return;
      fs.writeFileSync(join(backupDir, `auto-${new Date().toISOString().slice(0, 10)}.mfdb`), await adapter.exportBytes());
      for (const old of files.slice(13)) fs.rmSync(join(backupDir, old.f), { force: true });
      log('info', 'Scheduled backup written');
    } catch (e) {
      log('warn', `Scheduled backup failed: ${(e as Error).message}`);
    }
  })();
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': ["default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https: ws://localhost:5173 http://localhost:5173; frame-src 'self' blob:"] } }));
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
  const m = await migrate(adapter, { beforeMigrate: async (snap, from) => fs.writeFileSync(join(backupDir, `pre-migration-v${from}-${Date.now()}.mfdb`), snap) });
  log('info', `MicroFlow ${APP_VERSION} started · schema v${m.to} · ${dbPath}`);
  await createWindow();
  scheduledBackup();
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  try {
    raw.pragma('wal_checkpoint(TRUNCATE)');
    raw.close();
  } catch {
    /* already closed */
  }
});
process.on('uncaughtException', (e) => log('error', `uncaught: ${e.stack ?? e.message}`));
process.on('unhandledRejection', (e) => log('error', `unhandled: ${String(e)}`));
