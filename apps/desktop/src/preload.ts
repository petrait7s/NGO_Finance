/** Minimal typed bridge (contextIsolation + sandbox). Only these functions are exposed to the renderer. */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

const listeners = new Map<string, Set<(p: unknown) => void>>();
ipcRenderer.on('svc-event', (_e: IpcRendererEvent, m: { event: string; payload: unknown }) => listeners.get(m.event)?.forEach((cb) => cb(m.payload)));

contextBridge.exposeInMainWorld('microflow', {
  platform: 'desktop',
  version: process.env.npm_package_version ?? '1.0.0',
  invoke: (module: string, method: string, arg?: unknown) => ipcRenderer.invoke('svc', { module, method, arg }),
  on: (event: string, cb: (p: unknown) => void) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(cb);
    return () => listeners.get(event)!.delete(cb);
  },
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    maximize: () => ipcRenderer.send('win:maximize'),
    close: () => ipcRenderer.send('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:isMaximized'),
    onMaximize: (cb: (m: boolean) => void) => {
      const h = (_e: IpcRendererEvent, m: boolean) => cb(m);
      ipcRenderer.on('win:maximized', h);
      return () => ipcRenderer.removeListener('win:maximized', h);
    },
  },
  print: (html: string, opts: { pdf?: boolean; fileName?: string; landscape?: boolean } = {}) => ipcRenderer.invoke('print', { html, ...opts }),
  saveFile: (fileName: string, bytes: Uint8Array) => ipcRenderer.invoke('saveFile', { fileName, bytes }),
  openFile: (filters?: { name: string; extensions: string[] }[]) => ipcRenderer.invoke('openFile', filters),
  diagnostics: () => ipcRenderer.invoke('diagnostics'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  relaunch: () => ipcRenderer.send('app:relaunch'),
});
