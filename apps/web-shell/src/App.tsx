import * as React from 'react';
import { FluentProvider, Spinner, Body1, ProgressBar, tokens, Title2, Caption1 } from '@fluentui/react-components';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n from './i18n';
import { buildTheme } from './theme/theme';
import { useApp } from './state/store';
import { initServices, onEvent, api } from './platform/client';
import { ToastHost, ConfirmHost } from './components/feedback';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Shell } from './shell/Shell';
import { LoginPage } from './pages/Login';
import { SetupWizard } from './pages/Setup';
import { ROUTES } from './routes';
import { APP_NAME } from './components/common';
import { BRAND, PetraCredit, WindowStrip } from './components/Brand';

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

export function App() {
  const mode = useApp((s) => s.theme);
  const accentOverride = useApp((s) => s.accentOverride);
  const orgAccent = useApp((s) => s.settings['org.accent']);
  const density = useApp((s) => s.density);
  const lang = useApp((s) => s.lang);
  const theme = React.useMemo(() => buildTheme(mode, accentOverride || orgAccent || '#075B62'), [mode, accentOverride, orgAccent]);
  React.useEffect(() => {
    void i18n.changeLanguage(lang);
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <FluentProvider theme={theme} style={{ height: '100%', background: theme.colorNeutralBackground3, fontSize: density === 'compact' ? 13 : 14 }} data-density={density}>
      <QueryClientProvider client={qc}>
        <HashRouter>
          <ErrorBoundary>
            <Boot />
          </ErrorBoundary>
          <ToastHost />
          <ConfirmHost />
        </HashRouter>
      </QueryClientProvider>
    </FluentProvider>
  );
}

type Phase = 'init' | 'seeding' | 'setup' | 'login' | 'ready' | 'error';

function Boot() {
  const [phase, setPhase] = React.useState<Phase>('init');
  const [msg, setMsg] = React.useState('Starting');
  const [pct, setPct] = React.useState(0);
  const [err, setErr] = React.useState('');
  const session = useApp((s) => s.session);
  const setSession = useApp((s) => s.setSession);
  const setSettings = useApp((s) => s.setSettings);
  const qcl = useQueryClient();
  const { t } = useTranslation();

  const loadSettings = React.useCallback(async () => setSettings(await api().settings.all()), [setSettings]);

  const boot = React.useCallback(async () => {
    try {
      const svc = await initServices(setMsg);
      let st = await svc.system.status();
      if (!st.initialized && !(await svc.settings.all())['app.setup_done']) {
        setPhase('seeding');
        const off = onEvent('seed-progress', (p) => {
          const x = p as { phase: string; pct: number };
          setMsg(x.phase);
          setPct(x.pct);
        });
        await svc.system.resetDemo();
        off();
        st = await svc.system.status();
      }
      await svc.system.startup();
      await loadSettings();
      if (!st.setupDone) return setPhase('setup');
      const s = await svc.auth.session();
      setSession(s);
      setPhase(s ? 'ready' : 'login');
    } catch (e) {
      setErr((e as Error).message);
      setPhase('error');
    }
  }, [loadSettings, setSession]);

  React.useEffect(() => {
    void boot();
  }, [boot]);
  React.useEffect(() => onEvent('settings-changed', () => void loadSettings()), [loadSettings]);
  React.useEffect(() => onEvent('data-changed', (what) => {
    void qcl.invalidateQueries();
    if (what === 'all') {
      setSession(null);
      void boot();
    }
  }), [qcl, boot, setSession]);
  React.useEffect(() => {
    if (phase === 'ready' && !session) setPhase('login');
    if (phase === 'login' && session) setPhase('ready');
  }, [phase, session]);

  if (phase === 'init' || phase === 'seeding') return <Splash msg={t(msg)} pct={phase === 'seeding' ? pct : undefined} />;
  if (phase === 'error') return <Splash msg={err} error onRetry={() => { setPhase('init'); void boot(); }} />;
  if (phase === 'setup') return <SetupWizard onDone={async () => { await loadSettings(); setSession(await api().auth.session()); setPhase('ready'); }} />;
  if (phase === 'login' || !session) return <LoginPage />;
  return (
    <Routes>
      <Route element={<Shell />}>
        {ROUTES.map((r) => <Route key={r.path} path={r.path} element={<React.Suspense fallback={<div style={{ padding: 48, display: 'grid', placeItems: 'center' }}><Spinner /></div>}><ErrorBoundary scope={r.scope}><r.Component /></ErrorBoundary></React.Suspense>} />)}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function Splash({ msg, pct, error, onRetry }: { msg: string; pct?: number; error?: boolean; onRetry?: () => void }) {
  const org = useApp((s) => s.settings['org.name']);
  const logo = useApp((s) => s.settings['org.logo']);
  return (
    <div className="mf-splash">
      <WindowStrip />
      <div className="mf-pop" style={{ display: 'grid', justifyItems: 'center', gap: 16, width: 'min(380px, 86vw)', textAlign: 'center' }}>
        {logo ? <img src={logo} alt="" style={{ width: 72, height: 72, objectFit: 'contain' }} /> : (
          <div style={{ width: 72, height: 72, borderRadius: 20, background: `linear-gradient(135deg, ${BRAND.teal}, ${BRAND.tealDark})`, display: 'grid', placeItems: 'center', color: BRAND.gold, fontSize: 30, fontWeight: 700, boxShadow: '0 12px 32px rgba(7,91,98,.35)' }}>M</div>
        )}
        <Title2 style={{ color: BRAND.charcoal }}>{org || APP_NAME}</Title2>
        <Caption1 style={{ color: '#555', marginTop: -10 }}>NGO & Microfinance Suite</Caption1>
        {error ? (
          <>
            <Body1 style={{ color: tokens.colorPaletteRedForeground1 }}>{msg}</Body1>
            <button onClick={onRetry} style={{ padding: '8px 18px', borderRadius: 6, border: 0, background: BRAND.teal, color: '#fff' }}>Retry</button>
          </>
        ) : (
          <>
            {pct !== undefined ? <ProgressBar value={pct / 100} thickness="large" style={{ width: '100%' }} /> : <Spinner size="small" />}
            <Body1 style={{ color: '#444' }}>{msg}{pct !== undefined ? ` · ${pct}%` : ''}</Body1>
          </>
        )}
        <div style={{ position: 'fixed', bottom: 24 }}><PetraCredit /></div>
      </div>
    </div>
  );
}
