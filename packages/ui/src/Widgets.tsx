import * as React from 'react';
import { Badge, Body1, Caption1, Subtitle2, Title3, makeStyles, mergeClasses, tokens, Button } from '@fluentui/react-components';
import { ArrowTrendingLines20Regular } from '@fluentui/react-icons';

const useStyles = makeStyles({
  card: { background: tokens.colorNeutralBackground1, border: `1px solid ${tokens.colorNeutralStroke2}`, borderRadius: tokens.borderRadiusXLarge, boxShadow: tokens.shadow2, padding: '16px', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0, transitionProperty: 'box-shadow, transform', transitionDuration: '150ms' },
  clickable: { cursor: 'pointer', ':hover': { boxShadow: tokens.shadow8, transform: 'translateY(-1px)' } },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' },
  kpi: { fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.02em' },
  icon: { width: '36px', height: '36px', borderRadius: tokens.borderRadiusLarge, display: 'grid', placeItems: 'center', background: tokens.colorBrandBackground2, color: tokens.colorBrandForeground1, flexShrink: 0 },
  empty: { display: 'grid', placeItems: 'center', gap: '8px', padding: '48px 16px', textAlign: 'center', color: tokens.colorNeutralForeground3 },
  emptyIcon: { width: '64px', height: '64px', borderRadius: '50%', display: 'grid', placeItems: 'center', background: tokens.colorNeutralBackground3, color: tokens.colorBrandForeground1, fontSize: '28px' },
  skel: { borderRadius: tokens.borderRadiusMedium, background: `linear-gradient(90deg, ${tokens.colorNeutralBackground3}, ${tokens.colorNeutralBackground5}, ${tokens.colorNeutralBackground3})`, backgroundSize: '200% 100%', animationName: { from: { backgroundPosition: '200% 0' }, to: { backgroundPosition: '-200% 0' } }, animationDuration: '1.4s', animationIterationCount: 'infinite' },
});

export function Card({ title, actions, children, onClick, className, style, padding }: { title?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; onClick?: () => void; className?: string; style?: React.CSSProperties; padding?: number }) {
  const s = useStyles();
  return (
    <section className={mergeClasses(s.card, onClick && s.clickable, className)} style={{ ...style, ...(padding !== undefined ? { padding } : {}) }} onClick={onClick}>
      {(title || actions) && (
        <div className={s.head}>
          {typeof title === 'string' ? <Subtitle2>{title}</Subtitle2> : title}
          <div style={{ display: 'flex', gap: 4 }}>{actions}</div>
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, sub, icon, tone, onClick, loading }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: React.ReactNode; tone?: 'good' | 'bad' | 'warn'; onClick?: () => void; loading?: boolean }) {
  const s = useStyles();
  const color = tone === 'good' ? tokens.colorPaletteGreenForeground1 : tone === 'bad' ? tokens.colorPaletteRedForeground1 : tone === 'warn' ? tokens.colorPaletteDarkOrangeForeground1 : undefined;
  return (
    <Card onClick={onClick}>
      <div className={s.head}>
        <Caption1 style={{ color: tokens.colorNeutralForeground3, fontWeight: 600 }}>{label}</Caption1>
        <div className={s.icon}>{icon ?? <ArrowTrendingLines20Regular />}</div>
      </div>
      {loading ? <Skeleton h={28} w="60%" /> : <Title3 className={s.kpi} style={{ color }}>{value}</Title3>}
      {sub && <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{sub}</Caption1>}
    </Card>
  );
}

export function Skeleton({ h = 14, w = '100%', r }: { h?: number; w?: number | string; r?: number }) {
  const s = useStyles();
  return <div className={s.skel} style={{ height: h, width: w, borderRadius: r }} aria-hidden />;
}

export function EmptyState({ icon, title, body, action, onAction }: { icon?: React.ReactNode; title: string; body?: string; action?: string; onAction?: () => void }) {
  const s = useStyles();
  return (
    <div className={s.empty}>
      <div className={s.emptyIcon}>{icon ?? '∅'}</div>
      <Subtitle2>{title}</Subtitle2>
      {body && <Body1>{body}</Body1>}
      {action && <Button appearance="primary" onClick={onAction}>{action}</Button>}
    </div>
  );
}

const STATUS: Record<string, ['brand' | 'success' | 'warning' | 'danger' | 'informative' | 'subtle' | 'important', string]> = {
  active: ['success', 'Active'], disbursed: ['success', 'Disbursed'], posted: ['success', 'Posted'], verified: ['success', 'Verified'], approved: ['brand', 'Approved'], paid: ['success', 'Paid'],
  applied: ['informative', 'Applied'], pending_approval: ['warning', 'Pending approval'], pending: ['warning', 'Pending'], partial: ['warning', 'Partial'], due: ['subtle', 'Due'], open: ['informative', 'Open'],
  closed: ['subtle', 'Closed'], rejected: ['danger', 'Rejected'], written_off: ['danger', 'Written off'], dropout: ['danger', 'Dropout'], reversed: ['danger', 'Reversed'], draft: ['informative', 'Draft'],
  inactive: ['subtle', 'Inactive'], synced: ['success', 'Synced'], suspended: ['danger', 'Suspended'], superseded: ['subtle', 'Superseded'], present: ['success', 'Present'], absent: ['danger', 'Absent'],
  late: ['warning', 'Late'], leave: ['informative', 'Leave'], field: ['brand', 'Field'], overdue: ['danger', 'Overdue'],
};
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const [color, text] = STATUS[status] ?? ['subtle', status];
  return <Badge appearance="tint" color={color} shape="rounded">{label ?? text}</Badge>;
}

export function Grid({ min = 220, gap = 12, children }: { min?: number; gap?: number; children: React.ReactNode }) {
  return <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}px, 100%), 1fr))`, gap }}>{children}</div>;
}

export function Progress({ value, tone }: { value: number; tone?: 'good' | 'bad' | 'warn' }) {
  const c = tone === 'bad' ? tokens.colorPaletteRedBackground3 : tone === 'warn' ? tokens.colorPaletteDarkOrangeBackground3 : tone === 'good' ? tokens.colorPaletteGreenBackground3 : tokens.colorBrandBackground;
  return (
    <div style={{ height: 6, borderRadius: 3, background: tokens.colorNeutralBackground4, overflow: 'hidden' }} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${Math.max(0, Math.min(100, value * 100))}%`, height: '100%', background: c, transition: 'width 300ms' }} />
    </div>
  );
}
