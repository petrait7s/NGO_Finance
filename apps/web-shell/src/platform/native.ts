/** Native capabilities with graceful web fallbacks. */
import { Capacitor } from '@capacitor/core';
import { desktop } from './bridge';

const isNative = () => Capacitor.isNativePlatform();

export async function takePhoto(): Promise<string | null> {
  if (isNative()) {
    const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
    const p = await Camera.getPhoto({ quality: 60, width: 480, resultType: CameraResultType.DataUrl, source: CameraSource.Prompt, correctOrientation: true });
    return p.dataUrl ?? null;
  }
  return pickImageFile();
}
export function pickImageFile(accept = 'image/*'): Promise<string | null> {
  return new Promise((res) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.onchange = () => {
      const f = i.files?.[0];
      if (!f) return res(null);
      const r = new FileReader();
      r.onload = () => res(r.result as string);
      r.readAsDataURL(f);
    };
    i.click();
  });
}
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((res) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.onchange = () => res(i.files?.[0] ?? null);
    i.click();
  });
}
export async function getLocation(): Promise<{ lat: number; lng: number } | null> {
  try {
    if (isNative()) {
      const { Geolocation } = await import('@capacitor/geolocation');
      const p = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 6000 });
      return { lat: p.coords.latitude, lng: p.coords.longitude };
    }
    if (!navigator.geolocation) return null;
    return await new Promise((res) => navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }), () => res(null), { timeout: 4000 }));
  } catch {
    return null;
  }
}
export async function hapticSuccess() {
  if (!isNative()) return;
  const { Haptics, NotificationType } = await import('@capacitor/haptics');
  await Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
}
function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** Save or share a generated file on every platform. */
export async function deliverFile(fileName: string, bytes: Uint8Array, mime: string): Promise<string> {
  const d = desktop();
  if (d) {
    const r = await d.saveFile(fileName, bytes);
    return r.path ?? '';
  }
  if (isNative()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const w = await Filesystem.writeFile({ path: `exports/${fileName}`, data: toBase64(bytes), directory: Directory.Cache, recursive: true });
    await Share.share({ title: fileName, url: w.uri, dialogTitle: 'Share' }).catch(() => undefined);
    return w.uri;
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return fileName;
}
export async function saveBackupFile(bytes: Uint8Array, name: string): Promise<string> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const w = await Filesystem.writeFile({ path: `backups/${name}`, data: toBase64(bytes), directory: Directory.Documents, recursive: true });
  return w.uri;
}
export async function listBackupFiles() {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  try {
    const r = await Filesystem.readdir({ path: 'backups', directory: Directory.Documents });
    return r.files.map((f) => ({ name: f.name, location: `backups/${f.name}`, size: f.size, at: new Date(f.mtime).toISOString() }));
  } catch {
    return [];
  }
}
export async function readBackupFile(loc: string): Promise<Uint8Array> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const r = await Filesystem.readFile({ path: loc, directory: Directory.Documents });
  const bin = atob(r.data as string);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
export async function shareBackup(loc: string) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  const u = await Filesystem.getUri({ path: loc, directory: Directory.Documents });
  await Share.share({ title: 'MicroFlow backup', url: u.uri });
}
export function bytesToBase64(b: Uint8Array) {
  return toBase64(b);
}
