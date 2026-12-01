/** Typed contract of the Electron preload bridge (window.microflow). */
export interface DesktopBridge {
  platform: 'desktop';
  version: string;
  invoke(module: string, method: string, arg?: unknown): Promise<{ ok: true; data: unknown } | { ok: false; error: { name: string; message: string; code?: string } }>;
  on(event: string, cb: (payload: unknown) => void): () => void;
  win: { minimize(): void; maximize(): void; close(): void; isMaximized(): Promise<boolean>; onMaximize(cb: (m: boolean) => void): () => void };
  print(html: string, opts?: { pdf?: boolean; fileName?: string; landscape?: boolean }): Promise<{ ok: boolean; path?: string; error?: string }>;
  saveFile(fileName: string, bytes: Uint8Array): Promise<{ ok: boolean; path?: string }>;
  openFile(filters?: { name: string; extensions: string[] }[]): Promise<{ name: string; bytes: Uint8Array } | null>;
  diagnostics(): Promise<Record<string, unknown>>;
  checkForUpdates(): Promise<{ available: boolean; version?: string; message?: string }>;
  relaunch(): void;
}
declare global {
  interface Window {
    microflow?: DesktopBridge;
  }
}
export const desktop = (): DesktopBridge | undefined => window.microflow;
