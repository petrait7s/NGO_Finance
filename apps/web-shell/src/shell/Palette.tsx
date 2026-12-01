import * as React from 'react';
import { Dialog, DialogSurface, DialogBody, DialogTitle, DialogContent, Input, Caption1, Text, tokens, Spinner } from '@fluentui/react-components';
import { Search20Regular, Person20Regular, Money20Regular, ReceiptMoney20Regular, PeopleCommunity20Regular, PersonBoard20Regular, Flash20Regular, History20Regular } from '@fluentui/react-icons';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../platform/client';
import { useDebounced } from '../state/hooks';
import { useApp } from '../state/store';
import { useNavItems, recentItems } from './Shell';

const KIND_ICON: Record<string, React.ReactElement> = { recent: <History20Regular />, member: <Person20Regular />, loan: <Money20Regular />, voucher: <ReceiptMoney20Regular />, samity: <PeopleCommunity20Regular />, staff: <PersonBoard20Regular />, action: <Flash20Regular /> };

interface Item { kind: string; title: string; subtitle: string; path: string }

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = React.useState('');
  const dq = useDebounced(q, 180);
  const [results, setResults] = React.useState<Item[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [sel, setSel] = React.useState(0);
  const nav = useNavigate();
  const { t } = useTranslation();
  const lang = useApp((s) => s.lang);
  const { items } = useNavItems();
  const can = useApp((s) => s.session);
  const actions: Item[] = React.useMemo(() => {
    const a: Item[] = items.map((n) => ({ kind: 'action', title: `${t('Go to')} ${lang === 'bn' ? n.label_bn : n.label}`, subtitle: n.path, path: n.path }));
    const p = new Set(can?.permissions ?? []);
    const has = (x: string) => can?.isSuperAdmin || p.has(x);
    if (has('members.create')) a.unshift({ kind: 'action', title: t('New member'), subtitle: 'Admit a member', path: '/members/new' });
    if (has('loans.create')) a.unshift({ kind: 'action', title: t('New loan'), subtitle: 'Loan application', path: '/loans/new' });
    if (has('accounts.create')) a.push({ kind: 'action', title: t('Post voucher'), subtitle: 'Receipt / payment / journal', path: '/accounts/vouchers/new' });
    return a;
  }, [items, t, lang, can]);
  React.useEffect(() => {
    if (!open) {
      setQ('');
      setResults([]);
    }
  }, [open]);
  React.useEffect(() => {
    let alive = true;
    if (dq.trim().length < 2) {
      setResults([]);
      return;
    }
    setLoading(true);
    void api().search.global({ q: dq }).then((r) => alive && setResults(r)).catch(() => alive && setResults([])).finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [dq]);
  const filteredActions = actions.filter((a) => !q || a.title.toLowerCase().includes(q.toLowerCase())).slice(0, q ? 6 : 10);
  const recent: Item[] = q ? [] : recentItems().slice(0, 6).map((r) => ({ kind: 'recent', title: r.title, subtitle: r.kind, path: r.path }));
  const all = [...recent, ...results, ...filteredActions];
  React.useEffect(() => setSel(0), [q, results.length]);
  const go = (i: Item) => {
    nav(i.path);
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(_, d) => !d.open && onClose()}>
      <DialogSurface style={{ maxWidth: 640, padding: 0, overflow: 'hidden' }} aria-label="Command palette">
        <DialogBody style={{ gap: 0 }}>
          <DialogTitle style={{ display: 'none' }}>Search</DialogTitle>
          <DialogContent style={{ padding: 0 }}>
            <div style={{ padding: 12, borderBottom: `1px solid ${tokens.colorNeutralStroke2}` }}>
              <Input autoFocus size="large" appearance="underline" style={{ width: '100%' }} contentBefore={<Search20Regular />} contentAfter={loading ? <Spinner size="extra-tiny" /> : undefined} placeholder={t('Search members, loans, vouchers…')} value={q} onChange={(_, d) => setQ(d.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(all.length - 1, s + 1)); }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
                  if (e.key === 'Enter' && all[sel]) go(all[sel]);
                }} />
            </div>
            <div style={{ maxHeight: 420, overflowY: 'auto', padding: 6 }} role="listbox">
              {all.length === 0 && <div style={{ padding: 24, textAlign: 'center', color: tokens.colorNeutralForeground3 }}>{q.length >= 2 && !loading ? 'No matches' : 'Type a name, member no, mobile, NID, loan no or voucher no'}</div>}
              {all.map((r, i) => (
                <div key={r.kind + r.path + i} role="option" aria-selected={i === sel} onMouseEnter={() => setSel(i)} onClick={() => go(r)} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '8px 10px', borderRadius: 6, cursor: 'pointer', background: i === sel ? tokens.colorSubtleBackgroundSelected : undefined }}>
                  <span style={{ color: tokens.colorBrandForeground1 }}>{KIND_ICON[r.kind]}</span>
                  <div style={{ minWidth: 0 }}><Text block truncate wrap={false}>{r.title}</Text><Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{r.kind === 'action' ? r.subtitle : r.kind === 'recent' ? `Recently opened · ${r.subtitle}` : `${r.kind} · ${r.subtitle}`}</Caption1></div>
                </div>
              ))}
            </div>
          </DialogContent>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

const SHORTCUTS: [string, string][] = [['Ctrl + K', 'Global search & command palette'], ['F1', 'This shortcut sheet'], ['F5', 'Refresh data'], ['Ctrl + S', 'Save form'], ['Ctrl + P', 'Print current document'], ['Ctrl + N', 'New record (where available)'], ['Alt + H', 'Go to dashboard'], ['Ctrl + L', 'Lock the session'], ['Enter / Tab', 'Move through form fields; Enter opens a grid row'], ['Shift + click header', 'Multi-column sort in grids'], ['Middle-click tab', 'Close a workspace tab']];
export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(_, d) => !d.open && onClose()}>
      <DialogSurface style={{ maxWidth: 520 }}>
        <DialogBody>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogContent>
            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 16px' }}>
              {SHORTCUTS.map(([k, v]) => (
                <React.Fragment key={k}>
                  <kbd style={{ fontFamily: 'inherit', padding: '2px 8px', borderRadius: 4, border: `1px solid ${tokens.colorNeutralStroke1}`, background: tokens.colorNeutralBackground3, whiteSpace: 'nowrap' }}>{k}</kbd>
                  <span>{v}</span>
                </React.Fragment>
              ))}
            </div>
          </DialogContent>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
