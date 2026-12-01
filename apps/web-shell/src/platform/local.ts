/** In-process service host for Android (Capacitor SQLite) and the browser preview (sql.js + IndexedDB). */
import { createDb, migrate, SqlJsAdapter, type DatabaseAdapter } from '@microflow/data';
import { createServices, hashPassword, verifyPassword } from '@microflow/core';
import { emitLocal } from './client';
import { APP_VERSION } from '../version';

function deviceId(): string {
  try {
    let id = localStorage.getItem('mf.device');
    if (!id) {
      id = 'dev-' + crypto.randomUUID().slice(0, 13);
      localStorage.setItem('mf.device', id);
    }
    return id;
  } catch {
    return 'dev-ephemeral';
  }
}

// ---------- IndexedDB persistence for sql.js ----------
const IDB = 'microflow';
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(IDB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('files');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(key: string): Promise<Uint8Array | undefined> {
  const d = await idb();
  return new Promise((res) => {
    const q = d.transaction('files').objectStore('files').get(key);
    q.onsuccess = () => res(q.result as Uint8Array | undefined);
    q.onerror = () => res(undefined);
  });
}
async function idbPut(key: string, v: Uint8Array) {
  const d = await idb();
  await new Promise<void>((res) => {
    const t = d.transaction('files', 'readwrite');
    t.objectStore('files').put(v, key);
    t.oncomplete = () => res();
    t.onerror = () => res();
  });
}
async function idbKeys(): Promise<string[]> {
  const d = await idb();
  return new Promise((res) => {
    const q = d.transaction('files').objectStore('files').getAllKeys();
    q.onsuccess = () => res(q.result as string[]);
    q.onerror = () => res([]);
  });
}

async function webAdapter(): Promise<DatabaseAdapter> {
  const initSqlJs = (await import('sql.js')).default;
  const wasmUrl = (await import('sql.js/dist/sql-wasm.wasm?url')).default;
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  let saved: Uint8Array | undefined;
  try {
    saved = await idbGet('main.db');
  } catch {
    saved = undefined;
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  // eslint-disable-next-line prefer-const
  let adapter: SqlJsAdapter;
  const persist = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => idbPut('main.db', await adapter.exportBytes()), 800);
  };
  adapter = new SqlJsAdapter(SQL, saved, 'IndexedDB: microflow/main.db', persist);
  window.addEventListener('beforeunload', () => {
    void adapter.exportBytes().then((b) => idbPut('main.db', b));
  });
  return adapter;
}

export async function createLocalServices(kind: 'mobile' | 'web', onProgress?: (m: string) => void) {
  onProgress?.('Opening database');
  const adapter = kind === 'mobile' ? await (await import('./capacitor-adapter')).openCapacitorAdapter() : await webAdapter();
  const res = await migrate(adapter, {
    beforeMigrate: async (snap, from) => {
      if (kind === 'web') await idbPut(`backup/pre-migration-v${from}-${Date.now()}.mfdb`, snap);
      else await (await import('./native')).saveBackupFile(snap, `pre-migration-v${from}-${Date.now()}.mfdb`);
    },
  });
  if (res.from !== res.to) onProgress?.(`Database upgraded to v${res.to}`);
  const db = createDb(adapter);
  const native = kind === 'mobile' ? await import('./native') : null;
  const { api } = createServices({
    adapter, db, deviceId: deviceId(), platform: kind, appVersion: APP_VERSION, emit: emitLocal, hashPassword, verifyPassword,
    saveBackup: async (bytes, name) => (native ? native.saveBackupFile(bytes, name) : (await idbPut(`backup/${name}`, bytes), `Browser storage: ${name}`)),
    listBackups: async () => (native ? native.listBackupFiles() : (await idbKeys()).filter((k) => k.startsWith('backup/')).map((k) => ({ name: k.slice(7), location: k, size: 0, at: '' }))),
    readBackup: async (loc) => (native ? native.readBackupFile(loc) : ((await idbGet(loc)) ?? new Uint8Array())),
  });
  return api;
}
