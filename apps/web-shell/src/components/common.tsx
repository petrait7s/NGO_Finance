import * as React from 'react';
import { Avatar as FAvatar, Button, Caption1, Title2, tokens, makeStyles, Menu, MenuTrigger, MenuPopover, MenuList, MenuItem, Tooltip, Text } from '@fluentui/react-components';
import { MoreHorizontal24Regular, ChevronLeft24Regular } from '@fluentui/react-icons';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useIsMobile } from '../state/hooks';
import { useFmt } from '../state/format';
import { useApp } from '../state/store';

export interface Action { key: string; label: string; icon?: React.ReactElement; onClick: () => void; primary?: boolean; disabled?: boolean; danger?: boolean; hotkey?: string }

const useStyles = makeStyles({
  page: { display: 'flex', flexDirection: 'column', gap: '16px', padding: '20px 24px 32px', minHeight: '100%', minWidth: 0, maxWidth: '100%', boxSizing: 'border-box', animationName: { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } }, animationDuration: '180ms' },
  mpage: { padding: '12px 12px 96px', gap: '12px' },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' },
  bar: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' },
  fab: { position: 'fixed', right: '16px', bottom: 'calc(76px + env(safe-area-inset-bottom))', zIndex: 20, borderRadius: '16px', minWidth: '56px', height: '56px', boxShadow: tokens.shadow16 },
});

/** Page frame with title + command bar. Actions become a FAB + overflow menu on phones. */
export function Page({ title, subtitle, actions = [], children, back, fill }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: Action[]; children: React.ReactNode; back?: boolean; fill?: boolean }) {
  const s = useStyles();
  const mobile = useIsMobile();
  const nav = useNavigate();
  const { t } = useTranslation();
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => {
      for (const a of actions) if (a.hotkey && !a.disabled && matchHotkey(e, a.hotkey)) {
        e.preventDefault();
        a.onClick();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [actions]);
  const primary = actions.find((a) => a.primary);
  return (
    <div className={`${s.page} ${mobile ? s.mpage : ''}`} style={fill ? { height: '100%' } : undefined}>
      <div className={s.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {back && <Button appearance="subtle" icon={<ChevronLeft24Regular />} onClick={() => nav(-1)} aria-label="Back" />}
          <div style={{ minWidth: 0 }}>
            {typeof title === 'string' ? <Title2 as="h1" style={{ fontSize: mobile ? 22 : 26, lineHeight: 1.2 }}>{t(title)}</Title2> : title}
            {subtitle && <div><Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{subtitle}</Caption1></div>}
          </div>
        </div>
        {actions.length > 0 && !mobile && (
          <div className={s.bar} role="toolbar">
            {actions.map((a) => (
              <Tooltip key={a.key} content={a.hotkey ? `${t(a.label)} (${a.hotkey})` : t(a.label)} relationship="description">
                <Button appearance={a.primary ? 'primary' : 'secondary'} icon={a.icon} disabled={a.disabled} onClick={a.onClick} style={a.danger ? { color: tokens.colorPaletteRedForeground1 } : undefined}>{t(a.label)}</Button>
              </Tooltip>
            ))}
          </div>
        )}
        {actions.filter((a) => !a.primary).length > 0 && mobile && (
          <Menu>
            <MenuTrigger disableButtonEnhancement><Button appearance="subtle" icon={<MoreHorizontal24Regular />} aria-label="More actions" /></MenuTrigger>
            <MenuPopover><MenuList>{actions.filter((a) => !a.primary).map((a) => <MenuItem key={a.key} icon={a.icon} disabled={a.disabled} onClick={a.onClick}>{t(a.label)}</MenuItem>)}</MenuList></MenuPopover>
          </Menu>
        )}
      </div>
      {children}
      {mobile && primary && <Button className={s.fab} appearance="primary" size="large" icon={primary.icon} disabled={primary.disabled} onClick={primary.onClick} aria-label={t(primary.label)} />}
    </div>
  );
}

function matchHotkey(e: KeyboardEvent, hk: string) {
  const parts = hk.toLowerCase().split('+');
  const key = parts.pop()!;
  return (parts.includes('ctrl') === (e.ctrlKey || e.metaKey)) && (parts.includes('shift') === e.shiftKey) && e.key.toLowerCase() === key;
}

export function Avatar({ name, photo, size = 32 }: { name: string; photo?: string | null; size?: 16 | 20 | 24 | 28 | 32 | 36 | 40 | 48 | 56 | 64 | 72 | 96 | 120 }) {
  return <FAvatar name={name} image={photo ? { src: photo } : undefined} size={size} color="colorful" idForColor={name} />;
}

export function Money({ v, strong, tone }: { v: number | null | undefined; strong?: boolean; tone?: 'auto' | 'bad' }) {
  const f = useFmt();
  const color = tone === 'bad' && (v ?? 0) > 0 ? tokens.colorPaletteRedForeground1 : tone === 'auto' && (v ?? 0) < 0 ? tokens.colorPaletteRedForeground1 : undefined;
  return <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: strong ? 600 : undefined, color }}>{f.money(v ?? 0)}</span>;
}

export function KV({ items, cols = 2 }: { items: [string, React.ReactNode][]; cols?: number }) {
  const { t } = useTranslation();
  return (
    <dl style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(min(${cols > 2 ? 160 : 220}px, 100%), 1fr))`, gap: '10px 16px', margin: 0 }}>
      {items.map(([k, v]) => (
        <div key={k} style={{ minWidth: 0 }}>
          <dt><Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{t(k)}</Caption1></dt>
          <dd style={{ margin: 0, overflowWrap: 'anywhere' }}><Text>{v ?? '—'}</Text></dd>
        </div>
      ))}
    </dl>
  );
}

export function useGridFmt() {
  const f = useFmt();
  return React.useMemo(() => ({ money: (v: number) => f.money(v), number: (v: number) => f.num(v), date: (v: string) => f.date(v), percent: (v: number) => f.pct(v) }), [f.lang, f.money]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useOrg() {
  const s = useApp((x) => x.settings);
  const lang = useApp((x) => x.lang);
  return { name: (lang === 'bn' ? s['org.name_bn'] : s['org.name']) || s['org.name'] || 'MicroFlow', nameEn: s['org.name'] || 'MicroFlow', nameBn: s['org.name_bn'] || '', logo: s['org.logo'] || '', short: s['org.short'] || 'MF', address: s['org.address'] || '', phone: s['org.phone'] || '', header: s['receipt.header'] || '', footer: s['receipt.footer'] || '', accent: s['org.accent'] || '#075B62', reg: s['org.reg_no'] || '', mra: s['org.mra_license'] || '' };
}

export const APP_NAME = 'MicroFlow';

import type { Letterhead } from '../print/print';
import { exportTable, type ExportCol } from '../print/export';
export function useLetterhead(): Letterhead {
  const o = useOrg();
  return { name: o.nameEn, nameBn: o.nameBn, logo: o.logo, address: o.address, phone: o.phone, reg: o.reg, header: o.header, accent: o.accent };
}
/** Hook returning a DataGrid onExport handler bound to the letterhead and formatters. */
export function useExporter(title: string, subtitle?: string) {
  const lh = useLetterhead();
  const f = useFmt();
  return React.useCallback((kind: 'xlsx' | 'pdf' | 'csv', rows: object[], cols: ExportCol[]) =>
    exportTable(kind, title, rows as Record<string, unknown>[], cols.map((c) => ({ key: c.key, label: c.label, type: c.type, total: c.total })), (c, v) => (c.type === 'money' ? f.money2(Number(v)) : c.type === 'date' ? f.date(String(v)) : c.type === 'percent' ? f.pct(Number(v)) : c.type === 'number' ? f.num(Number(v)) : String(v)), lh, subtitle), [lh, f, title, subtitle]);
}
