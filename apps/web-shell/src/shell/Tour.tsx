import * as React from 'react';
import { Button, Caption1, Subtitle2, Body1, tokens } from '@fluentui/react-components';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../state/store';

const STEPS: { title: string; body: string; path: string; target?: string }[] = [
  { title: '1 · Role-based workspace', body: 'One login, one app. Menus, screens, buttons and reports are generated from the signed-in user’s roles and scope. Switch role from the profile menu to see it change instantly.', path: '/', target: '[data-tour="nav"]' },
  { title: '2 · Live dashboards', body: 'Portfolio, PAR, collection rate, savings and fund position computed from the ledger in real time. Every widget drills down.', path: '/' },
  { title: '3 · Member & samity management', body: 'KYC with NID/mobile validation, offline district/upazila data, photo capture, duplicate detection and transfer between samities.', path: '/members' },
  { title: '4 · Configurable loan workflow', body: 'Application → verification → approval chain (Branch Manager → Area Manager → Head Office by amount) → disbursement with automatic schedule and ledger posting.', path: '/approvals' },
  { title: '5 · Field collection, offline-first', body: 'Auto-generated daily collection sheets, one-tap collection, instant bilingual receipt, GPS stamp and end-of-day cash closing. Works fully offline.', path: '/collection' },
  { title: '6 · Sync Center', body: 'Every change is queued in an outbox. Toggle Offline, collect, then go Online and press Sync now to watch changes flow to the server.', path: '/admin/sync', target: '[data-tour="status"]' },
  { title: '7 · Double-entry accounts & 70+ reports', body: 'Automatic postings, trial balance, balance sheet, cash book, MRA returns, PAR and donor reports – export to PDF, Excel or CSV.', path: '/reports' },
  { title: '8 · White-label branding', body: 'Settings → Organization: change the NGO name, logo and accent colour. Splash, receipts and reports update immediately.', path: '/settings' },
];

/** Demo Tour overlay highlighting the eight key features in order. */
export function DemoTour() {
  const open = useApp((s) => s.tour);
  const setTour = useApp((s) => s.setTour);
  const [i, setI] = React.useState(0);
  const nav = useNavigate();
  const [rect, setRect] = React.useState<DOMRect | null>(null);
  React.useEffect(() => {
    if (!open) return setI(0);
    nav(STEPS[i].path);
    const t = setTimeout(() => setRect(STEPS[i].target ? document.querySelector(STEPS[i].target!)?.getBoundingClientRect() ?? null : null), 350);
    return () => clearTimeout(t);
  }, [open, i, nav]);
  if (!open) return null;
  const s = STEPS[i];
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1000, pointerEvents: 'none' }}>
      {rect && <div style={{ position: 'fixed', left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8, borderRadius: 10, boxShadow: `0 0 0 9999px rgba(0,0,0,.35), 0 0 0 3px ${tokens.colorBrandBackground}`, transition: 'all 200ms' }} />}
      <div className="mf-pop" style={{ pointerEvents: 'auto', position: 'fixed', right: 24, bottom: 48, width: 'min(380px, calc(100vw - 32px))', background: tokens.colorNeutralBackground1, borderRadius: 12, boxShadow: tokens.shadow64, padding: 20, display: 'grid', gap: 10, border: `1px solid ${tokens.colorNeutralStroke2}` }} role="dialog" aria-label="Demo tour">
        <Caption1 style={{ color: tokens.colorBrandForeground1, fontWeight: 600 }}>DEMO TOUR · {i + 1} / {STEPS.length}</Caption1>
        <Subtitle2>{s.title}</Subtitle2>
        <Body1>{s.body}</Body1>
        <div style={{ display: 'flex', gap: 4 }}>{STEPS.map((_, k) => <div key={k} style={{ height: 4, flex: 1, borderRadius: 2, background: k <= i ? tokens.colorBrandBackground : tokens.colorNeutralBackground4 }} />)}</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
          <Button appearance="subtle" onClick={() => setTour(false)}>End tour</Button>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button disabled={i === 0} onClick={() => setI(i - 1)}>Back</Button>
            <Button appearance="primary" onClick={() => (i === STEPS.length - 1 ? setTour(false) : setI(i + 1))}>{i === STEPS.length - 1 ? 'Finish' : 'Next'}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
