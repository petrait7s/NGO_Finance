import * as React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Caption1, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Dropdown, Field, Input, Option, Text, tokens, Combobox } from '@fluentui/react-components';
import { Add20Regular, ArrowDownload20Regular, ArrowUpload20Regular, Print20Regular, Calculator20Regular, LockClosed20Regular } from '@fluentui/react-icons';
import { DataGrid, Card, Grid, Kpi, StatusBadge, Skeleton, type GridColumn } from '@microflow/ui';
import { PAYMENT_METHODS } from '@microflow/core';
import { Page, Avatar, Money, KV, useGridFmt, useExporter, useLetterhead } from '../components/common';
import { MoneyInput } from '../components/fields';
import { useQ, useM, api, useDebounced } from '../state/hooks';
import { useCan } from '../state/store';
import { useFmt } from '../state/format';
import { confirmDialog, notify } from '../components/feedback';
import { outputDocument } from '../print/print';
import { passbookHtml } from '../print/templates';

type SRow = Awaited<ReturnType<ReturnType<typeof api>['savings']['list']>>[number];

export function SavingsPage() {
  const nav = useNavigate();
  const can = useCan();
  const f = useFmt();
  const [sp, setSp] = useSearchParams();
  const q = useQ(['savings-list'], (a) => a.savings.list({}));
  const fmt = useGridFmt();
  const exporter = useExporter('Savings accounts');
  const [interest, setInterest] = React.useState(false);
  const cols: GridColumn<SRow>[] = [
    { key: 'account_no', label: 'Account', width: 140, pin: true }, { key: 'member', label: 'Member', width: 200 }, { key: 'member_no', label: 'Member no', width: 110, hidden: true },
    { key: 'product', label: 'Product', width: 220 }, { key: 'samity', label: 'Samity', width: 170 }, { key: 'branch', label: 'Branch', width: 140, hidden: true },
    { key: 'weekly_amount', label: 'Weekly', type: 'money' }, { key: 'balance', label: 'Balance', type: 'money', total: true }, { key: 'opened_on', label: 'Opened', type: 'date' }, { key: 'last_interest_on', label: 'Interest to', type: 'date' },
    { key: 'status', label: 'Status', width: 100, render: (r) => <StatusBadge status={r.status} /> },
  ];
  const total = (q.data ?? []).reduce((s, r) => s + r.balance, 0);
  return (
    <Page title="Savings" subtitle={`${q.data?.length ?? '…'} accounts · ${f.money(total)}`} fill actions={[
      ...(can('savings', 'create') ? [{ key: 'open', label: 'Open account', icon: <Add20Regular />, primary: true, onClick: () => setSp({ open: '' }) }] : []),
      ...(can('savings', 'approve') ? [{ key: 'int', label: 'Post interest', icon: <Calculator20Regular />, onClick: () => setInterest(true) }] : []),
    ]}>
      <div style={{ flex: 1, minHeight: 420, display: 'flex' }}>
        <DataGrid gridKey="savings" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onRowClick={(r) => nav(`/savings/${r.id}`)} onExport={exporter}
          mobileCard={(r) => <Card padding={12}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><div style={{ minWidth: 0 }}><Text weight="semibold" block truncate wrap={false}>{r.member}</Text><Caption1>{r.account_no} · {r.kind}</Caption1></div><Money v={r.balance} strong /></div></Card>} />
      </div>
      {sp.has('open') && <OpenDialog memberId={sp.get('open') || ''} onClose={() => setSp({})} />}
      {interest && <InterestDialog onClose={() => setInterest(false)} />}
    </Page>
  );
}

function OpenDialog({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const nav = useNavigate();
  const [mid, setMid] = React.useState(memberId);
  const [mq, setMq] = React.useState('');
  const dmq = useDebounced(mq);
  const members = useQ(['member-search', dmq], (a) => a.members.list({ q: dmq || undefined, status: 'active', limit: 50 }));
  const products = useQ(['savings-products'], (a) => a.savings.products());
  const [pid, setPid] = React.useState('');
  const [weekly, setWeekly] = React.useState<number | null>(null);
  const [initial, setInitial] = React.useState<number | null>(null);
  const sel = members.data?.find((m) => m.id === mid);
  const open = useM((a) => a.savings.open({ memberId: mid, productId: pid, weeklyAmount: weekly ?? 0, initialDeposit: initial ?? 0 }), { success: 'Savings account opened', onSuccess: (id) => nav(`/savings/${id}`) });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 460 }}><DialogBody><DialogTitle>Open savings account</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="Member" required><Combobox value={sel ? `${sel.name} (${sel.member_no})` : mq} onChange={(e) => { setMq((e.target as HTMLInputElement).value); setMid(''); }} onOptionSelect={(_, d) => setMid(d.optionValue!)} placeholder="Search member…">{(members.data ?? []).map((m) => <Option key={m.id} value={m.id} text={m.name}>{m.name} · {m.member_no}</Option>)}</Combobox></Field>
        <Field label="Product" required><Dropdown value={products.data?.find((p) => p.id === pid)?.name ?? ''} onOptionSelect={(_, d) => setPid(d.optionValue!)}>{(products.data ?? []).filter((p) => p.is_active).map((p) => <Option key={p.id} value={p.id} text={p.name}>{p.name} · {p.rate_bp / 100}%</Option>)}</Dropdown></Field>
        <MoneyInput label="Weekly / monthly installment" value={weekly} onChange={setWeekly} />
        <MoneyInput label="Initial deposit" value={initial} onChange={setInitial} />
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!mid || !pid || open.isPending} onClick={() => open.mutate(undefined)}>Open account</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}

function InterestDialog({ onClose }: { onClose: () => void }) {
  const f = useFmt();
  const [upTo, setUpTo] = React.useState(() => {
    const d = new Date();
    d.setDate(0);
    return d.toISOString().slice(0, 10);
  });
  const m = useM((a) => a.savings.postInterest({ upTo }), { success: (r) => `Interest ${f.money(r.total)} posted to ${r.count} accounts`, onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 420 }}><DialogBody><DialogTitle>Post savings interest</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="Calculate up to"><Input type="date" value={upTo} onChange={(_, d) => setUpTo(d.value)} /></Field>
        <Caption1>Interest = average daily balance × product rate × days / 365, from each account’s last posting date. A journal voucher (Dr Interest on savings / Cr Savings) is posted per branch.</Caption1>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={m.isPending} onClick={() => m.mutate(undefined)}>Calculate & post</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}

export function SavingsDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const f = useFmt();
  const lh = useLetterhead();
  const nav = useNavigate();
  const q = useQ(['savings', id], (a) => a.savings.get({ id: id! }));
  const [dlg, setDlg] = React.useState<'deposit' | 'withdrawal' | null>(null);
  const close = useM((a) => a.savings.close({ id: id! }), { success: 'Account closed and balance paid out' });
  const decide = useM((a, x: { txnId: string; approve: boolean }) => a.savings.decideWithdrawal(x), { success: 'Withdrawal decided' });
  if (!q.data) return <Page title="…"><Skeleton h={240} /></Page>;
  const { account: a, txns } = q.data;
  const fmt = { money: (v: number) => f.money(v), number: (v: number) => f.num(v), date: (v: string) => f.date(v), percent: (v: number) => f.pct(v) };
  type T = (typeof txns)[number];
  const cols: GridColumn<T>[] = [
    { key: 'txn_date', label: 'Date', type: 'date' }, { key: 'receipt_no', label: 'Receipt', width: 170 }, { key: 'type', label: 'Type', width: 100 },
    { key: 'method', label: 'Method', width: 80 }, { key: 'credit', label: 'Deposit', type: 'money', total: true, accessor: (t) => (t.status === 'posted' && (t.type === 'deposit' || t.type === 'interest') ? t.amount : null) },
    { key: 'debit', label: 'Withdrawal', type: 'money', total: true, accessor: (t) => (t.status === 'posted' && (t.type === 'withdrawal' || t.type === 'closure') ? t.amount : null) },
    { key: 'balance_after', label: 'Balance', type: 'money' }, { key: 'status', label: 'Status', width: 140, render: (t) => (t.status === 'pending_approval' && can('savings', 'approve') ? <span style={{ display: 'flex', gap: 4 }}><Button size="small" appearance="primary" onClick={() => decide.mutate({ txnId: t.id, approve: true })}>Approve</Button><Button size="small" onClick={() => decide.mutate({ txnId: t.id, approve: false })}>Reject</Button></span> : <StatusBadge status={t.status} />) },
    { key: 'note', label: 'Note', width: 200, hidden: true },
  ];
  return (
    <Page back title={a.account_no} subtitle={`${a.member} · ${a.product}`} actions={[
      ...(can('savings', 'create') && a.status === 'active' ? [{ key: 'dep', label: 'Deposit', icon: <ArrowDownload20Regular />, primary: true, onClick: () => setDlg('deposit') }, { key: 'wd', label: 'Withdraw', icon: <ArrowUpload20Regular />, onClick: () => setDlg('withdrawal') }] : []),
      ...(can('savings', 'print') ? [{ key: 'pb', label: 'Passbook', icon: <Print20Regular />, hotkey: 'Ctrl+P', onClick: () => outputDocument(passbookHtml(q.data, lh), { fileName: `passbook-${a.account_no}`, mode: 'pdf' }) }] : []),
      ...(can('savings', 'approve') && a.status === 'active' ? [{ key: 'close', label: 'Close account', icon: <LockClosed20Regular />, danger: true, onClick: async () => { if ((await confirmDialog({ title: `Close ${a.account_no}?`, body: `Pays out ${f.money(a.balance)} in cash.`, danger: true, confirm: 'Close & pay out' })) !== false) close.mutate(undefined); } }] : []),
    ]}>
      <Card>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <Avatar name={a.member} photo={a.photo} size={56} />
          <div style={{ flex: 1, cursor: 'pointer' }} onClick={() => nav(`/members/${a.member_id}`)}><Text weight="semibold" size={500} block>{a.member}</Text><Caption1>{a.member_no} · {a.samity} · {a.branch}</Caption1></div>
          <div style={{ textAlign: 'right' }}><Caption1>Balance</Caption1><Text block size={700} weight="bold" style={{ color: tokens.colorBrandForeground1 }}><Money v={a.balance} /></Text></div>
        </div>
      </Card>
      <Grid min={180}>
        <Kpi label="Interest rate" value={`${a.rate_bp / 100}% p.a.`} sub={`Posted up to ${f.date(a.last_interest_on)}`} />
        <Kpi label="Minimum balance" value={f.money(a.min_balance)} />
        <Kpi label="Withdrawal approval above" value={a.approval_above ? f.money(a.approval_above) : '—'} />
        <Kpi label="Status" value={<StatusBadge status={a.status} />} sub={`Opened ${f.date(a.opened_on)}`} />
      </Grid>
      <div style={{ height: 'max(420px, calc(100vh - 240px))', display: 'flex' }}><DataGrid gridKey="savings-txns" rows={txns} columns={cols} fmt={fmt} /></div>
      <Card title="Account"><KV cols={3} items={[['Product', a.product], ['Type', a.kind], ['Weekly amount', f.money(a.weekly_amount)], ['Opened', f.date(a.opened_on)], ['Closed', f.date(a.closed_on)]]} /></Card>
      {dlg && <TxnDialog accountId={a.id} type={dlg} onClose={() => setDlg(null)} />}
    </Page>
  );
}

function TxnDialog({ accountId, type, onClose }: { accountId: string; type: 'deposit' | 'withdrawal'; onClose: () => void }) {
  const [amount, setAmount] = React.useState<number | null>(null);
  const [method, setMethod] = React.useState('cash');
  const [ref, setRef] = React.useState('');
  const m = useM((a) => a.savings.transact({ accountId, type, amount: amount!, method: method as 'cash', txnRef: ref || null }), { onSuccess: (r) => { notify(r.status === 'pending_approval' ? 'Withdrawal sent for approval' : `${type === 'deposit' ? 'Deposit' : 'Withdrawal'} posted`, r.status === 'pending_approval' ? 'warning' : 'success', `Receipt ${r.receiptNo}`); onClose(); } });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 400 }}><DialogBody><DialogTitle>{type === 'deposit' ? 'Savings deposit' : 'Savings withdrawal'}</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <MoneyInput label="Amount" value={amount} onChange={setAmount} size="large" autoFocus />
        <Field label="Method"><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{PAYMENT_METHODS.map((x) => <Button key={x} size="small" appearance={method === x ? 'primary' : 'secondary'} onClick={() => setMethod(x)}>{x === 'bkash' ? 'bKash' : x[0].toUpperCase() + x.slice(1)}</Button>)}</div></Field>
        {method !== 'cash' && <Field label="Transaction ID" required><Input value={ref} onChange={(_, d) => setRef(d.value)} /></Field>}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!amount || m.isPending || (method !== 'cash' && !ref)} onClick={() => m.mutate(undefined)}>Post</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}
