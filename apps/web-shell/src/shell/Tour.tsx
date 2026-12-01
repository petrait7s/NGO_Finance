import * as React from 'react';
import { Button, Caption1, Subtitle2, Body1, tokens } from '@fluentui/react-components';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../state/store';

const STEPS: { title: string; body: string; path: string; target?: string }[] = [
  { title: '1 · Role-based workspace', body: 'A single sign-in serves every post. Menus, screens, actions and reports follow the user’s role and area of responsibility. Switch role from the profile menu to see the workspace adapt instantly.', path: '/', target: '[data-tour="nav"]' },
  { title: '2 · Live dashboards', body: 'Portfolio, portfolio at risk, recovery rate, savings and fund position — calculated live from the ledger. Every figure opens the detail behind it.', path: '/' },
  { title: '3 · Member & samity management', body: 'Complete KYC with NID and mobile validation, offline district and upazila lists, photo capture, duplicate detection and transfers between samities.', path: '/members' },
  { title: '4 · Configurable loan workflow', body: 'Application, verification, a tiered approval chain by amount (Branch → Area → Head Office) and disbursement — with the repayment schedule and ledger entries produced automatically.', path: '/approvals' },
  { title: '5 · Field collection, offline-first', body: 'Daily collection sheets prepared automatically, one-tap collection, instant bilingual receipts, location stamping and end-of-day cash reconciliation — fully usable without a connection.', path: '/collection' },
  { title: '6 · Sync Center', body: 'Every change is held safely on the device. Switch to offline, record a collection, then return online and press Sync now to send the queued changes to the server.', path: '/admin/sync', target: '[data-tour="status"]' },
  { title: '7 · Double-entry accounts & 70+ reports', body: 'Automatic postings, trial balance, balance sheet, cash book, MRA returns, PAR and donor reports — each exportable to PDF, Excel or CSV.', path: '/reports' },
  { title: '8 · White-label branding', body: 'Settings → Organization: apply any organisation’s name, logo and colour. The sign-in screen, receipts and reports adopt the new identity immediately.', path: '/settings' },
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
