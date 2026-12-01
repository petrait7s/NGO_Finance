import type { Services } from '@microflow/core';
import { desktop } from './bridge';

type Listener = (payload: unknown) => void;
const listeners = new Map<string, Set<Listener>>();
export function emitLocal(event: string, payload: unknown) {
  listeners.get(event)?.forEach((l) => l(payload));
}
export function onEvent(event: string, cb: Listener): () => void {
  const d = desktop();
  if (d) return d.on(event, cb);
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event)!.add(cb);
  return () => listeners.get(event)!.delete(cb);
}

export class ApiError extends Error {
  constructor(message: string, public readonly code?: string, name = 'ApiError') {
    super(message);
    this.name = name;
  }
}

let services: Services | null = null;
export type PlatformKind = 'desktop' | 'mobile' | 'web';
export let platformKind: PlatformKind = 'web';

/** Build a Services proxy that forwards every call over IPC. */
function ipcServices(): Services {
  const d = desktop()!;
  return new Proxy({} as Services, {
    get: (_t, module: string) =>
      new Proxy({}, {
        get: (_m, method: string) => async (arg?: unknown) => {
          const r = await d.invoke(module, method, arg);
          if (r.ok) return r.data;
          throw new ApiError(r.error.message, r.error.code, r.error.name);
        },
      }),
  });
}

/** Wrap in-process services so errors look the same as over IPC and data is structured-clone safe. */
function wrapLocal(api: Record<string, Record<string, unknown>>): Services {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [m, svc] of Object.entries(api)) {
    out[m] = {};
    for (const [k, fn] of Object.entries(svc)) {
      if (typeof fn !== 'function') continue;
      out[m][k] = async (arg?: unknown) => {
        try {
          return await (fn as (a: unknown) => unknown).call(svc, arg);
        } catch (e) {
          const err = e as { name?: string; message?: string; code?: string; issues?: { message: string; path: (string | number)[] }[] };
          if (err.name === 'ZodError' && err.issues) throw new ApiError(err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '), 'validation');
          throw new ApiError(err.message ?? String(e), err.code, err.name);
        }
      };
    }
  }
  return out as unknown as Services;
}

export async function initServices(onProgress?: (msg: string) => void): Promise<Services> {
  if (services) return services;
  if (desktop()) {
    platformKind = 'desktop';
    services = ipcServices();
    return services;
  }
  const { Capacitor } = await import('@capacitor/core');
  platformKind = Capacitor.isNativePlatform() ? 'mobile' : 'web';
  const { createLocalServices } = await import('./local');
  const api = await createLocalServices(platformKind, onProgress);
  services = wrapLocal(api as unknown as Record<string, Record<string, unknown>>);
  return services;
}

export function api(): Services {
  if (!services) throw new Error('Services not initialised');
  return services;
}
