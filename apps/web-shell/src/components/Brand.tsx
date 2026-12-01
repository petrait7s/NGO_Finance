import * as React from 'react';
import { Caption1, tokens } from '@fluentui/react-components';
import { Subtract16Regular, Maximize16Regular, SquareMultiple16Regular, Dismiss16Regular } from '@fluentui/react-icons';
import { desktop } from '../platform/bridge';

/** Brand palette (Petra): Deep Teal Green, Champagne Gold, Charcoal Black. */
export const BRAND = { teal: '#075B62', tealDark: '#043E43', gold: '#C6A15B', charcoal: '#252525' } as const;

/** Petra company mark (vector). */
export function PetraLogo({ size = 28, mono }: { size?: number; mono?: string }) {
  const navy = mono ?? '#0D1F36';
  const teal = mono ?? '#038F8F';
  return (
    <svg width={size} height={size} viewBox="300 160 1100 1260" role="img" aria-label="Petra">
      <path fill={navy} d="M405 214H920c70 0 110 26 110 26 70 44 130 93 185 144 75 66 97 128 97 171v340c0 75-32 145-84 155L820 1290c-20 10-55 10-57-3l-3-202c0-35 20-50 40-61l160-91c45-25 78-69 78-118l-3-185c0-80-67-142-140-142l-408-3c-47 0-99-40-109-80-13-65-6-115-6-160 0-13 23-31 33-31Z" />
      <path fill={navy} d="M370 572c0-24 27-40 46-31l224 115-3 554c0 30-17 52-41 64l-155 84c-16 8-71 12-71-20Z" />
      <path fill={teal} d="M640 656l108 50 132 68c15 9 15 52 0 60l-165 94-75 36Z" />
    </svg>
  );
}

/** "Developed by Petra" credit shown at the foot of entry screens and About. */
export function PetraCredit({ dark }: { dark?: boolean }) {
  return (
    <a href="https://petra.example.com" onClick={(e) => e.preventDefault()} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, textDecoration: 'none', color: dark ? 'rgba(255,255,255,.78)' : tokens.colorNeutralForeground3 }}>
      <Caption1 style={{ color: 'inherit' }}>Designed &amp; developed by</Caption1>
      <span style={{ display: 'inline-grid', placeItems: 'center', width: 26, height: 26, borderRadius: 7, background: '#E5E9EF' }}><PetraLogo size={20} /></span>
      <Caption1 style={{ color: 'inherit', fontWeight: 700, letterSpacing: '.04em' }}>PETRA</Caption1>
    </a>
  );
}

/** Frameless-window controls for screens shown before the main shell (splash, sign-in, setup). */
export function WindowStrip({ dark }: { dark?: boolean }) {
  const d = desktop();
  const [max, setMax] = React.useState(false);
  React.useEffect(() => {
    if (!d) return;
    void d.win.isMaximized().then(setMax);
    return d.win.onMaximize(setMax);
  }, [d]);
  if (!d) return null;
  const fg = dark ? '#fff' : tokens.colorNeutralForeground1;
  const btn: React.CSSProperties = { width: 46, height: 36, border: 'none', background: 'transparent', color: fg, display: 'grid', placeItems: 'center', cursor: 'pointer' };
  return (
    <div className="mf-drag" style={{ position: 'fixed', top: 0, left: 0, right: 0, height: 36, zIndex: 3000, display: 'flex', justifyContent: 'flex-end' }}>
      <div className="mf-nodrag" style={{ display: 'flex' }}>
        <button style={btn} className="mf-winbtn" onClick={() => d.win.minimize()} aria-label="Minimise"><Subtract16Regular /></button>
        <button style={btn} className="mf-winbtn" onClick={() => d.win.maximize()} aria-label="Maximise">{max ? <SquareMultiple16Regular /> : <Maximize16Regular />}</button>
        <button style={btn} className="mf-winbtn mf-winclose" onClick={() => d.win.close()} aria-label="Close"><Dismiss16Regular /></button>
      </div>
    </div>
  );
}
