import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import * as React from 'react';
import { api } from '../platform/client';
import { notify } from '../components/feedback';
import type { Services } from '@microflow/core';

export { api };
export type Api = Services;

export function useQ<T>(key: QueryKey, fn: (a: Services) => Promise<T>, opts: { enabled?: boolean; refetchInterval?: number } = {}) {
  return useQuery({ queryKey: key, queryFn: () => fn(api()), enabled: opts.enabled, refetchInterval: opts.refetchInterval, staleTime: 15_000 });
}

/** Mutation with toast feedback and broad cache invalidation (local DB → refetch is cheap). */
export function useM<A, R>(fn: (a: Services, arg: A) => Promise<R>, opts: { success?: string | ((r: R) => string); onSuccess?: (r: R, a: A) => void; silent?: boolean } = {}) {
  const qc = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: (arg: A) => fn(api(), arg),
    onSuccess: (r, a) => {
      void qc.invalidateQueries();
      if (opts.success) notify(typeof opts.success === 'function' ? opts.success(r) : t(opts.success), 'success');
      opts.onSuccess?.(r, a);
    },
    onError: (e: Error) => {
      if (!opts.silent) notify(e.message, 'error');
    },
  });
}

export function useIsMobile() {
  const [m, setM] = React.useState(() => window.innerWidth < 720);
  React.useEffect(() => {
    const on = () => setM(window.innerWidth < 720);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return m;
}

export function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = React.useState(v);
  React.useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

/** Autosave a form draft to localStorage and restore it. */
export function useDraft<T extends object>(key: string, values: T, reset: (v: T) => void, enabled = true) {
  const k = `mf.draft.${key}`;
  const restored = React.useRef(false);
  React.useEffect(() => {
    if (!enabled || restored.current) return;
    restored.current = true;
    try {
      const s = localStorage.getItem(k);
      if (s) reset({ ...values, ...JSON.parse(s) });
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
  React.useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(k, JSON.stringify(values));
      } catch {
        /* ignore */
      }
    }, 500);
    return () => clearTimeout(t);
  }, [k, values, enabled]);
  return () => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  };
}
