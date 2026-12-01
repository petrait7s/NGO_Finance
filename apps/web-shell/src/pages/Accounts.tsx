import * as React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Caption1, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Dropdown, Field, Input, Option, Text, tokens, TabList, Tab, Badge, Combobox, MessageBar, MessageBarBody } from '@fluentui/react-components';
import { Add20Regular, Print20Regular, ArrowUndo20Regular, Delete20Regular, Save20Regular, Calculator20Regular, LockClosed20Regular, LockOpen20Regular, Checkmark20Regular } from '@fluentui/react-icons';
import { DataGrid, Card, Grid, Kpi, StatusBadge, Skeleton, type GridColumn } from '@microflow/ui';
import { amountInWords } from '@microflow/core';
import { Page, KV, useGridFmt, useExporter, useLetterhead } from '../components/common';
import { MoneyInput, TextF, SelectF, MoneyF, NumberF, FormGrid } from '../components/fields';
import { DocumentsPanel } from '../components/Documents';
import { useQ, useM, api } from '../state/hooks';
import { useApp, useCan } from '../state/store';
import { useFmt } from '../state/format';
import { confirmDialog } from '../components/feedback';
import { outputDocument } from '../print/print';
import { voucherHtml } from '../print/templates';
import { useForm } from 'react-hook-form';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const monthStart = () => iso(new Date(Date.now() - 30 * 86400000));
type VRow = Awaited<ReturnType<ReturnType<typeof api>['accounts']['vouchers']>>[number];

function BranchPicker({ value, onChange, allowAll = true }: { value: string; onChange: (v: string) => void; allowAll?: boolean }) {
  const b = useQ(['branches-all'], (a) => a.org.units());
  const session = useApp((s) => s.session);
  const units = (b.data ?? []).filter((u) => !session?.branchIds || session.branchIds.includes(u.id));
  return (
    <Dropdown size="small" value={units.find((u) => u.id === value)?.name ?? (allowAll ? 'All branches' : '')} onOptionSelect={(_, d) => onChange(d.optionValue ?? '')} style={{ minWidth: 170 }}>
      {allowAll && <Option value="">All branches</Option>}
      {units.map((u) => <Option key={u.id} value={u.id}>{u.name}</Option>)}
    </Dropdown>
  );
}

export function VouchersPage() {
  const nav = useNavigate();
  const can = useCan();
  const [from, setFrom] = React.useState(monthStart());
  const [to, setTo] = React.useState(iso(new Date()));
  const [type, setType] = React.useState('');
  const q = useQ(['vouchers', from, to, type], (a) => a.accounts.vouchers({ from, to, type: type || undefined }));
  const fmt = useGridFmt();
  const exporter = useExporter('Voucher register', `${from} to ${to}`);
  const cols: GridColumn<VRow>[] = [
    { key: 'voucher_date', label: 'Date', type: 'date' }, { key: 'voucher_no', label: 'Voucher no', width: 140 }, { key: 'type', label: 'Type', width: 70, render: (r) => <Badge appearance="tint" shape="rounded">{r.type}</Badge> },
    { key: 'narration', label: 'Narration', width: 320 }, { key: 'source', label: 'Source', width: 140 }, { key: 'branch', label: 'Branch', width: 160 }, { key: 'fund', label: 'Fund', width: 160, hidden: true },
    { key: 'total', label: 'Amount', type: 'money', total: true }, { key: 'status', label: 'Status', width: 100, render: (r) => <StatusBadge status={r.status} /> }, { key: 'posted_by', label: 'Posted by', width: 160, hidden: true },
  ];
  return (
    <Page title="Vouchers" subtitle="Receipt, payment, journal and contra vouchers" fill actions={can('accounts', 'create') ? [{ key: 'new', label: 'Post voucher', icon: <Add20Regular />, primary: true, hotkey: 'Ctrl+N', onClick: () => nav('/accounts/vouchers/new') }] : []}>
      <div style={{ flex: 1, minHeight: 420, display: 'flex' }}>
        <DataGrid gridKey="vouchers" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onRowClick={(r) => nav(`/accounts/vouchers/${r.id}`)} onExport={exporter}
          toolbar={<>
            <Input size="small" type="date" value={from} onChange={(_, d) => setFrom(d.value)} /><Input size="small" type="date" value={to} onChange={(_, d) => setTo(d.value)} />
            <Dropdown size="small" value={type || 'All types'} onOptionSelect={(_, d) => setType(d.optionValue ?? '')} style={{ minWidth: 100 }}><Option value="">All types</Option>{['RV', 'PV', 'JV', 'CV'].map((x) => <Option key={x}>{x}</Option>)}</Dropdown>
          </>} />
      </div>
    </Page>
  );
}

export function VoucherDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const f = useFmt();
  const nav = useNavigate();
  const lh = useLetterhead();
  const q = useQ(['voucher', id], (a) => a.accounts.voucher({ id: id! }));
  const rev = useM((a, reason: string) => a.accounts.reverseVoucher({ id: id!, reason }), { success: 'Reversal voucher posted', onSuccess: (rid) => nav(`/accounts/vouchers/${rid}`) });
  if (!q.data) return <Page title="…"><Skeleton h={240} /></Page>;
  const { voucher: v, lines } = q.data;
  const total = lines.reduce((s, l) => s + l.debit, 0);
  return (
    <Page back title={v.voucher_no} subtitle={`${v.type} · ${f.date(v.voucher_date)} · ${v.branch}`} actions={[
      { key: 'print', label: 'Print', icon: <Print20Regular />, hotkey: 'Ctrl+P', onClick: () => outputDocument(voucherHtml(v, lines, lh), { fileName: v.voucher_no, mode: 'print' }) },
      { key: 'pdf', label: 'PDF', icon: <Print20Regular />, onClick: () => outputDocument(voucherHtml(v, lines, lh), { fileName: v.voucher_no, mode: 'pdf' }) },
      ...(can('accounts', 'approve') && v.status === 'posted' && !v.reversal_of ? [{ key: 'rev', label: 'Reverse', icon: <ArrowUndo20Regular />, danger: true, onClick: async () => { const r = await confirmDialog({ title: 'Reverse this voucher?', body: 'A mirror voucher is posted today; the original is kept.', input: 'Reason', danger: true, confirm: 'Reverse' }); if (r) rev.mutate(r); } }] : []),
    ]}>
      {v.status === 'reversed' && <MessageBar layout="multiline" intent="warning"><MessageBarBody>This voucher was reversed. <Button size="small" appearance="transparent" onClick={() => nav(`/accounts/vouchers/${v.reversed_by}`)}>Open reversal</Button></MessageBarBody></MessageBar>}
      {v.reversal_of && <MessageBar layout="multiline"><MessageBarBody>Reversal of <Button size="small" appearance="transparent" onClick={() => nav(`/accounts/vouchers/${v.reversal_of}`)}>original voucher</Button></MessageBarBody></MessageBar>}
      <Card><KV cols={3} items={[['Voucher no', v.voucher_no], ['Type', v.type], ['Date', f.date(v.voucher_date)], ['Branch', v.branch], ['Fund', v.fund ?? 'General'], ['Source', v.source], ['Method', v.method ? `${v.method} ${v.txn_ref ?? ''}` : '—'], ['Posted by', v.posted_by], ['Status', <StatusBadge key="s" status={v.status} />]]} /></Card>
      <Card padding={0}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead><tr style={{ background: tokens.colorNeutralBackground2 }}>{['Code', 'Account', 'Debit', 'Credit'].map((h, i) => <th key={h} style={{ padding: '10px 14px', textAlign: i >= 2 ? 'right' : 'left' }}>{h}</th>)}</tr></thead>
          <tbody>{lines.map((l) => <tr key={l.id} style={{ borderTop: `1px solid ${tokens.colorNeutralStroke3}` }}><td style={{ padding: '8px 14px' }}>{l.code}</td><td style={{ padding: '8px 14px' }}>{l.name}</td><td style={{ padding: '8px 14px', textAlign: 'right' }}>{l.debit ? f.money2(l.debit) : ''}</td><td style={{ padding: '8px 14px', textAlign: 'right' }}>{l.credit ? f.money2(l.credit) : ''}</td></tr>)}</tbody>
          <tfoot><tr style={{ borderTop: `2px solid ${tokens.colorNeutralStroke1}`, fontWeight: 700 }}><td /><td style={{ padding: '10px 14px' }}>Total</td><td style={{ padding: '10px 14px', textAlign: 'right' }}>{f.money2(total)}</td><td style={{ padding: '10px 14px', textAlign: 'right' }}>{f.money2(total)}</td></tr></tfoot>
        </table>
        <div style={{ padding: 14 }}><Text>{v.narration}</Text><br /><Caption1 style={{ fontStyle: 'italic' }}>{amountInWords(total)}</Caption1></div>
      </Card>
      <Card title="Attachments"><DocumentsPanel entityType="voucher" entityId={v.id} /></Card>
    </Page>
  );
}

interface Line { accountId: string; debit: number | null; credit: number | null; narration: string }
export function VoucherFormPage() {
  const nav = useNavigate();
  const f = useFmt();
  const session = useApp((s) => s.session)!;
  const accts = useQ(['posting-accounts'], (a) => a.accounts.postingAccounts());
  const funds = useQ(['funds'], (a) => a.accounts.funds());
  const branches = useQ(['branches-all'], (a) => a.org.units());
  const [type, setType] = React.useState<'RV' | 'PV' | 'JV' | 'CV'>('PV');
  const [date, setDate] = React.useState(iso(new Date()));
  const [branchId, setBranchId] = React.useState(session.branchIds?.[0] ?? session.orgUnitId ?? '');
  const [fundId, setFundId] = React.useState('');
  const [narration, setNarration] = React.useState('');
  const [lines, setLines] = React.useState<Line[]>([{ accountId: '', debit: null, credit: null, narration: '' }, { accountId: '', debit: null, credit: null, narration: '' }]);
  const dr = lines.reduce((s, l) => s + (l.debit ?? 0), 0);
  const cr = lines.reduce((s, l) => s + (l.credit ?? 0), 0);
  const save = useM((a) => a.accounts.createVoucher({ type, date, branchId, fundId: fundId || null, narration, lines: lines.filter((l) => l.accountId && ((l.debit ?? 0) || (l.credit ?? 0))).map((l) => ({ accountId: l.accountId, debit: l.debit ?? 0, credit: l.credit ?? 0, narration: l.narration || null })) }), { success: 'Voucher posted', onSuccess: (id) => nav(`/accounts/vouchers/${id}`, { replace: true }) });
  const upd = (i: number, p: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const opts = (accts.data ?? []).map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
  const units = (branches.data ?? []).filter((u) => !session.branchIds || session.branchIds.includes(u.id));
  const ok = dr > 0 && dr === cr && narration.length >= 3 && !!branchId;
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (ok) save.mutate(undefined); } };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [ok, save]);
  return (
    <Page back title="Post voucher" subtitle="Double-entry: total debit must equal total credit" actions={[{ key: 'save', label: 'Post voucher', icon: <Save20Regular />, primary: true, hotkey: 'Ctrl+S', disabled: !ok || save.isPending, onClick: () => save.mutate(undefined) }]}>
      <Card>
        <FormGridPlain>
          <Field label="Voucher type"><Dropdown value={{ RV: 'Receipt (RV)', PV: 'Payment (PV)', JV: 'Journal (JV)', CV: 'Contra (CV)' }[type]} onOptionSelect={(_, d) => setType(d.optionValue as 'RV')}><Option value="RV">Receipt (RV)</Option><Option value="PV">Payment (PV)</Option><Option value="JV">Journal (JV)</Option><Option value="CV">Contra (CV)</Option></Dropdown></Field>
          <Field label="Date"><Input type="date" value={date} onChange={(_, d) => setDate(d.value)} /></Field>
          <Field label="Branch" required><Dropdown value={units.find((u) => u.id === branchId)?.name ?? ''} onOptionSelect={(_, d) => setBranchId(d.optionValue!)}>{units.map((u) => <Option key={u.id} value={u.id}>{u.name}</Option>)}</Dropdown></Field>
          <Field label="Fund"><Dropdown value={funds.data?.find((x) => x.id === fundId)?.name ?? 'General fund'} onOptionSelect={(_, d) => setFundId(d.optionValue ?? '')}><Option value="">General fund</Option>{(funds.data ?? []).filter((x) => !x.is_default).map((x) => <Option key={x.id} value={x.id}>{x.name}</Option>)}</Dropdown></Field>
        </FormGridPlain>
        <Field label="Narration" required><Input value={narration} onChange={(_, d) => setNarration(d.value)} placeholder="e.g. Office rent for November paid by cheque" /></Field>
      </Card>
      <Card title="Lines" actions={<Button size="small" icon={<Add20Regular />} onClick={() => setLines([...lines, { accountId: '', debit: null, credit: null, narration: '' }])}>Add line</Button>}>
        <div style={{ display: 'grid', gap: 8 }}>
          {lines.map((l, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 2fr) 1fr 1fr minmax(140px, 1fr) auto', gap: 8, alignItems: 'end' }}>
              <Field label={i === 0 ? 'Account' : undefined}><Combobox placeholder="Search account…" value={opts.find((o) => o.id === l.accountId)?.label ?? ''} onOptionSelect={(_, d) => upd(i, { accountId: d.optionValue! })}>{opts.map((o) => <Option key={o.id} value={o.id}>{o.label}</Option>)}</Combobox></Field>
              <Field label={i === 0 ? 'Debit' : undefined}><MoneyInput value={l.debit} onChange={(v) => upd(i, { debit: v, credit: v ? null : l.credit })} /></Field>
              <Field label={i === 0 ? 'Credit' : undefined}><MoneyInput value={l.credit} onChange={(v) => upd(i, { credit: v, debit: v ? null : l.debit })} /></Field>
              <Field label={i === 0 ? 'Line note' : undefined}><Input value={l.narration} onChange={(_, d) => upd(i, { narration: d.value })} /></Field>
              <Button appearance="subtle" icon={<Delete20Regular />} disabled={lines.length <= 2} onClick={() => setLines(lines.filter((_, k) => k !== i))} aria-label="Remove line" />
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 24, padding: '12px 4px', borderTop: `1px solid ${tokens.colorNeutralStroke2}`, marginTop: 8 }}>
          <Text>Debit <b>{f.money2(dr)}</b></Text><Text>Credit <b>{f.money2(cr)}</b></Text>
          <Text style={{ color: dr === cr ? tokens.colorPaletteGreenForeground1 : tokens.colorPaletteRedForeground1, fontWeight: 600 }}>{dr === cr ? (dr ? '✓ Balanced' : '') : `Difference ${f.money2(dr - cr)}`}</Text>
        </div>
        {dr > 0 && <Caption1 style={{ fontStyle: 'italic' }}>{amountInWords(dr)}</Caption1>}
      </Card>
    </Page>
  );
}
const FormGridPlain = ({ children }: { children: React.ReactNode }) => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, marginBottom: 12 }}>{children}</div>;

export function LedgerPage() {
  const f = useFmt();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('book') ?? 'ledger';
  const [from, setFrom] = React.useState(monthStart());
  const [to, setTo] = React.useState(iso(new Date()));
  const [branchId, setBranchId] = React.useState('');
  const accts = useQ(['posting-accounts'], (a) => a.accounts.postingAccounts());
  const [accountId, setAccountId] = React.useState('');
  const acc = accountId || accts.data?.find((a) => a.system_key === 'cash')?.id || '';
  const ledger = useQ(['ledger', tab, acc, from, to, branchId], (a) => (tab === 'ledger' ? a.accounts.ledger({ accountId: acc, from, to, branchId: branchId || null }) : a.accounts.cashBook({ from, to, branchId: branchId || null, kind: tab as 'cash' })), { enabled: tab !== 'ledger' || !!acc });
  const day = useQ(['daybook', to, branchId], (a) => a.accounts.dayBook({ date: to, branchId: branchId || null }), { enabled: tab === 'day' });
  const fmt = useGridFmt();
  const title = { ledger: 'General ledger', cash: 'Cash book', bank: 'Bank book', wallet: 'Mobile wallet book', day: 'Day book' }[tab] ?? 'Ledger';
  const exporter = useExporter(title, `${from} to ${to}`);
  type LR = NonNullable<typeof ledger.data>['rows'][number];
  const cols: GridColumn<LR>[] = [
    { key: 'voucher_date', label: 'Date', type: 'date' }, { key: 'voucher_no', label: 'Voucher', width: 140 }, { key: 'narration', label: 'Particulars', width: 340 }, { key: 'branch', label: 'Branch', width: 160 },
    { key: 'debit', label: 'Debit', type: 'money', total: true }, { key: 'credit', label: 'Credit', type: 'money', total: true }, { key: 'balance', label: 'Balance', type: 'money' },
  ];
  type DR = NonNullable<typeof day.data>['rows'][number];
  const dcols: GridColumn<DR>[] = [{ key: 'voucher_no', label: 'Voucher', width: 140 }, { key: 'type', label: 'Type', width: 60 }, { key: 'narration', label: 'Narration', width: 300 }, { key: 'code', label: 'A/C', width: 80 }, { key: 'name', label: 'Account', width: 240 }, { key: 'debit', label: 'Debit', type: 'money', total: true }, { key: 'credit', label: 'Credit', type: 'money', total: true }];
  return (
    <Page title="Ledger & Books" fill>
      <TabList selectedValue={tab} onTabSelect={(_, d) => setSp({ book: d.value as string })} size="small"><Tab value="ledger">General ledger</Tab><Tab value="cash">Cash book</Tab><Tab value="bank">Bank book</Tab><Tab value="wallet">bKash/Nagad book</Tab><Tab value="day">Day book</Tab></TabList>
      {tab !== 'day' && ledger.data && (
        <Grid min={170} gap={8}>
          <Kpi label="Opening balance" value={f.money2(ledger.data.opening)} /><Kpi label="Total debit" value={f.money2(ledger.data.totalDebit)} /><Kpi label="Total credit" value={f.money2(ledger.data.totalCredit)} /><Kpi label="Closing balance" value={f.money2(ledger.data.closing)} />
        </Grid>
      )}
      <div style={{ flex: 1, minHeight: 400, display: 'flex' }}>
        {tab === 'day' ? (
          <DataGrid gridKey="daybook" rows={day.data?.rows ?? []} columns={dcols} fmt={fmt} loading={day.isLoading} onRowClick={(r) => nav(`/accounts/vouchers/${r.voucher_id}`)} onExport={exporter} toolbar={<><Input size="small" type="date" value={to} onChange={(_, d) => setTo(d.value)} /><BranchPicker value={branchId} onChange={setBranchId} /></>} />
        ) : (
          <DataGrid gridKey="ledger" rows={ledger.data?.rows ?? []} columns={cols} fmt={fmt} loading={ledger.isLoading} onRowClick={(r) => nav(`/accounts/vouchers/${r.voucher_id}`)} onExport={exporter}
            toolbar={<>
              {tab === 'ledger' && <Combobox size="small" placeholder="Account" value={accts.data?.find((a) => a.id === acc) ? `${accts.data.find((a) => a.id === acc)!.code} · ${accts.data.find((a) => a.id === acc)!.name}` : ''} onOptionSelect={(_, d) => setAccountId(d.optionValue!)} style={{ minWidth: 260 }}>{(accts.data ?? []).map((a) => <Option key={a.id} value={a.id}>{`${a.code} · ${a.name}`}</Option>)}</Combobox>}
              <Input size="small" type="date" value={from} onChange={(_, d) => setFrom(d.value)} /><Input size="small" type="date" value={to} onChange={(_, d) => setTo(d.value)} /><BranchPicker value={branchId} onChange={setBranchId} />
            </>} />
        )}
      </div>
    </Page>
  );
}

export function ChartPage() {
  const can = useCan();
  const q = useQ(['chart'], (a) => a.accounts.chart());
  const fmt = useGridFmt();
  const exporter = useExporter('Chart of accounts');
  const [edit, setEdit] = React.useState(false);
  type CR = NonNullable<typeof q.data>[number];
  const cols: GridColumn<CR>[] = [
    { key: 'code', label: 'Code', width: 90, pin: true }, { key: 'name', label: 'Account', width: 360, render: (r) => <span style={{ paddingLeft: r.parent_id ? 20 : 0, fontWeight: r.is_group ? 600 : 400 }}>{r.name}</span> },
    { key: 'name_bn', label: 'বাংলা', width: 260 }, { key: 'type', label: 'Type', width: 100 }, { key: 'system_key', label: 'System link', width: 160, hidden: true }, { key: 'balance', label: 'Balance', type: 'money' },
  ];
  return (
    <Page title="Chart of Accounts" subtitle="Microfinance-ready template – add heads as needed" fill actions={can('accounts', 'create') ? [{ key: 'new', label: 'New account', icon: <Add20Regular />, primary: true, onClick: () => setEdit(true) }] : []}>
      <div style={{ flex: 1, minHeight: 400, display: 'flex' }}><DataGrid gridKey="coa" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onExport={exporter} /></div>
      {edit && <AccountDialog groups={(q.data ?? []).filter((a) => a.is_group)} onClose={() => setEdit(false)} />}
    </Page>
  );
}

function AccountDialog({ groups, onClose }: { groups: { id: string; code: string; name: string; type: string }[]; onClose: () => void }) {
  const { control, handleSubmit, watch } = useForm({ defaultValues: { code: '', name: '', name_bn: '', parent_id: groups[0]?.id ?? '', is_bank: 'no' } });
  const parent = groups.find((g) => g.id === watch('parent_id'));
  const save = useM((a, v: Record<string, string>) => a.accounts.saveAccount({ code: v.code, name: v.name, name_bn: v.name_bn, parent_id: v.parent_id, type: parent?.type, is_bank: v.is_bank === 'yes', is_group: false }), { success: 'Account created', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 520 }}><form onSubmit={handleSubmit((v) => save.mutate(v))}><DialogBody><DialogTitle>New account head</DialogTitle>
      <DialogContent><FormGrid>
        <SelectF control={control} name="parent_id" label="Under group" options={groups.map((g) => ({ value: g.id, label: `${g.code} · ${g.name}` }))} />
        <TextF control={control} name="code" label="Code" required hint="Numeric, unique" /><TextF control={control} name="name" label="Name" required /><TextF control={control} name="name_bn" label="নাম (বাংলা)" />
        <SelectF control={control} name="is_bank" label="Bank account?" options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes – include in reconciliation' }]} />
      </FormGrid></DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" type="submit" disabled={save.isPending}>Create</Button></DialogActions>
    </DialogBody></form></DialogSurface></Dialog>
  );
}

export function ReconciliationPage() {
  const f = useFmt();
  const can = useCan();
  const [from, setFrom] = React.useState(iso(new Date(Date.now() - 60 * 86400000)));
  const [to, setTo] = React.useState(iso(new Date()));
  const [accountId, setAccountId] = React.useState<string | undefined>();
  const [branchId, setBranchId] = React.useState('');
  const q = useQ(['recon', accountId, from, to, branchId], (a) => a.accounts.reconciliation({ accountId, from, to, branchId: branchId || null }));
  const [sel, setSel] = React.useState<Set<string>>(new Set());
  const [stmtDate, setStmtDate] = React.useState(iso(new Date()));
  const mark = useM((a, date: string | null) => a.accounts.markReconciled({ lineIds: [...sel], date }), { success: 'Reconciliation updated', onSuccess: () => setSel(new Set()) });
  const fmt = useGridFmt();
  type RR = NonNullable<typeof q.data>['rows'][number];
  const cols: GridColumn<RR>[] = [{ key: 'voucher_date', label: 'Date', type: 'date' }, { key: 'voucher_no', label: 'Voucher', width: 140 }, { key: 'narration', label: 'Particulars', width: 320 }, { key: 'debit', label: 'Deposit', type: 'money', total: true }, { key: 'credit', label: 'Withdrawal', type: 'money', total: true }, { key: 'reconciled_on', label: 'Cleared on', type: 'date' }];
  return (
    <Page title="Bank Reconciliation" subtitle="Tick lines that appear on the bank statement" fill>
      {q.data && <Grid min={180} gap={8}><Kpi label="Balance as per books" value={f.money2(q.data.bookBalance)} /><Kpi label="Unreconciled (net)" value={f.money2(q.data.unreconciled ?? 0)} tone={(q.data.unreconciled ?? 0) ? 'warn' : 'good'} /><Kpi label="Expected bank statement balance" value={f.money2(q.data.reconciledBalance)} /></Grid>}
      <div style={{ flex: 1, minHeight: 400, display: 'flex' }}>
        <DataGrid gridKey="recon" rows={q.data?.rows ?? []} columns={cols} fmt={fmt} loading={q.isLoading} selectable selected={sel} onSelectedChange={setSel}
          toolbar={<>
            <Dropdown size="small" value={q.data?.banks.find((b) => b.id === (accountId ?? q.data?.accountId))?.name ?? ''} onOptionSelect={(_, d) => setAccountId(d.optionValue)}>{(q.data?.banks ?? []).map((b) => <Option key={b.id} value={b.id}>{`${b.code} · ${b.name}`}</Option>)}</Dropdown>
            <Input size="small" type="date" value={from} onChange={(_, d) => setFrom(d.value)} /><Input size="small" type="date" value={to} onChange={(_, d) => setTo(d.value)} /><BranchPicker value={branchId} onChange={setBranchId} />
            {can('accounts', 'edit') && sel.size > 0 && <><Input size="small" type="date" value={stmtDate} onChange={(_, d) => setStmtDate(d.value)} /><Button size="small" appearance="primary" icon={<Checkmark20Regular />} onClick={() => mark.mutate(stmtDate)}>Mark {sel.size} cleared</Button><Button size="small" onClick={() => mark.mutate(null)}>Unmark</Button></>}
          </>} />
      </div>
    </Page>
  );
}

export function AssetsPage() {
  const can = useCan();
  const f = useFmt();
  const q = useQ(['assets'], (a) => a.accounts.assets());
  const fmt = useGridFmt();
  const exporter = useExporter('Fixed asset register');
  const [add, setAdd] = React.useState(false);
  const [month, setMonth] = React.useState(new Date().toISOString().slice(0, 7));
  const dep = useM((a) => a.accounts.runDepreciation({ month }), { success: (r) => `Depreciation ${f.money(r.total)} posted` });
  const dispose = useM((a, id: string) => a.accounts.disposeAsset({ id }), { success: 'Asset disposed' });
  type AR = NonNullable<typeof q.data>[number];
  const cols: GridColumn<AR>[] = [
    { key: 'code', label: 'Code', width: 100 }, { key: 'name', label: 'Asset', width: 220 }, { key: 'category', label: 'Category', width: 120 }, { key: 'branch', label: 'Branch', width: 170 }, { key: 'acquired_on', label: 'Acquired', type: 'date' },
    { key: 'cost', label: 'Cost', type: 'money', total: true }, { key: 'accumulated_dep', label: 'Acc. depreciation', type: 'money', total: true }, { key: 'wdv', label: 'WDV', type: 'money', total: true, accessor: (r) => r.cost - r.accumulated_dep },
    { key: 'life_months', label: 'Life (m)', type: 'number', width: 80 }, { key: 'status', label: 'Status', width: 130, render: (r) => (can('assets', 'delete') && r.status === 'active' ? <Button size="small" appearance="subtle" onClick={async (e) => { e.stopPropagation(); if ((await confirmDialog({ title: `Dispose ${r.name}?` })) !== false) dispose.mutate(r.id); }}>Dispose</Button> : <StatusBadge status={r.status} />) },
  ];
  return (
    <Page title="Fixed Assets" subtitle="Register with straight-line depreciation" fill actions={[
      ...(can('assets', 'create') ? [{ key: 'add', label: 'Register asset', icon: <Add20Regular />, primary: true, onClick: () => setAdd(true) }] : []),
      ...(can('assets', 'edit') ? [{ key: 'dep', label: `Run depreciation (${month})`, icon: <Calculator20Regular />, onClick: () => dep.mutate(undefined) }] : []),
    ]}>
      {can('assets', 'edit') && <Field label="Depreciation month" style={{ maxWidth: 220 }}><Input type="month" value={month} onChange={(_, d) => setMonth(d.value)} /></Field>}
      <div style={{ flex: 1, minHeight: 400, display: 'flex' }}><DataGrid gridKey="assets" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onExport={exporter} /></div>
      {add && <AssetDialog onClose={() => setAdd(false)} />}
    </Page>
  );
}

function AssetDialog({ onClose }: { onClose: () => void }) {
  const accts = useQ(['posting-accounts'], (a) => a.accounts.postingAccounts());
  const branches = useQ(['branches-all'], (a) => a.org.units());
  const fa = (accts.data ?? []).filter((a) => a.code.startsWith('15') && a.code !== '1590');
  const { control, handleSubmit } = useForm({ defaultValues: { name: '', category: 'Computer', account_id: '', branch_id: '', acquired_on: iso(new Date()), cost: null as number | null, salvage: 0, life_months: 60, location: '', method: 'cash' } });
  const save = useM((a, v: Record<string, unknown>) => a.accounts.saveAsset(v), { success: 'Asset registered and purchase voucher posted', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 640 }}><form onSubmit={handleSubmit((v) => save.mutate(v))}><DialogBody><DialogTitle>Register fixed asset</DialogTitle>
      <DialogContent><FormGrid>
        <TextF control={control} name="name" label="Asset name" required /><SelectF control={control} name="category" label="Category" options={['Computer', 'Furniture', 'Vehicle', 'Equipment'].map((x) => ({ value: x, label: x }))} />
        <SelectF control={control} name="account_id" label="Asset account" required options={fa.map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }))} />
        <SelectF control={control} name="branch_id" label="Branch" required options={(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))} />
        <TextF control={control} name="acquired_on" label="Acquired on" type="date" /><MoneyF control={control} name="cost" label="Cost" required /><MoneyF control={control} name="salvage" label="Salvage value" />
        <NumberF control={control} name="life_months" label="Useful life (months)" min={1} /><TextF control={control} name="location" label="Location" />
        <SelectF control={control} name="method" label="Paid by" options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank' }]} />
      </FormGrid></DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" type="submit" disabled={save.isPending}>Register</Button></DialogActions>
    </DialogBody></form></DialogSurface></Dialog>
  );
}

export function PeriodsPage() {
  const can = useCan();
  const f = useFmt();
  const q = useQ(['periods'], (a) => a.accounts.periods());
  const set = useM((a, x: { period: string; status: 'open' | 'closed' }) => a.accounts.setPeriod(x), { success: 'Period updated' });
  return (
    <Page title="Period Close" subtitle="Closed periods are locked – no postings allowed until reopened">
      {q.isLoading ? <Skeleton h={300} /> : (
        <Card padding={0}>
          {q.data!.map((p) => (
            <div key={p.period} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 16px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}>
              {p.status === 'closed' ? <LockClosed20Regular /> : <LockOpen20Regular />}
              <div style={{ flex: 1 }}><Text weight="semibold">{f.month(p.period)}</Text>{p.closed_at && <Caption1 style={{ display: 'block' }}>Closed by {p.closed_by_name ?? '—'} on {f.time(p.closed_at)}</Caption1>}</div>
              <StatusBadge status={p.status} />
              {can('period_close', 'approve') && <Button size="small" onClick={async () => { if ((await confirmDialog({ title: `${p.status === 'closed' ? 'Reopen' : 'Close'} ${f.month(p.period)}?`, body: p.status === 'open' ? 'Trial balance is verified before closing.' : 'Reopening allows back-dated postings and is audited.' })) !== false) set.mutate({ period: p.period, status: p.status === 'closed' ? 'open' : 'closed' }); }}>{p.status === 'closed' ? 'Reopen' : 'Close period'}</Button>}
            </div>
          ))}
        </Card>
      )}
    </Page>
  );
}
