import * as React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Caption1, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Input, Text, Title3, tokens, Badge, Spinner, MessageBar, MessageBarBody, Textarea, Switch } from '@fluentui/react-components';
import { CheckmarkCircle24Filled, Wallet24Regular, Location20Regular, Print20Regular, Share20Regular, Edit20Regular, CalendarCheckmark20Regular, Checkmark20Regular, Dismiss20Regular, ChevronRight20Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { Card, Grid, Kpi, EmptyState, Skeleton, StatusBadge, Progress } from '@microflow/ui';
import { PAYMENT_METHODS, weekday, type SheetRow } from '@microflow/core';
import { Page, Avatar, Money, useLetterhead, useOrg } from '../components/common';
import { MoneyInput } from '../components/fields';
import { useQ, useM, api, useIsMobile } from '../state/hooks';
import { useApp, useCan } from '../state/store';
import { useFmt } from '../state/format';
import { getLocation, hapticSuccess } from '../platform/native';
import { notify, confirmDialog } from '../components/feedback';
import { outputDocument } from '../print/print';
import { receiptHtml } from '../print/templates';

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function CollectionPage() {
  const nav = useNavigate();
  const f = useFmt();
  const { t } = useTranslation();
  const [sp, setSp] = useSearchParams();
  const date = sp.get('date') ?? todayISO();
  const q = useQ(['collection-samities', date], (a) => a.collection.samitiesFor({ date }));
  const online = useApp((s) => s.online);
  const row = (s: NonNullable<typeof q.data>['today'][number], i?: number) => {
    const due = Number(s.due ?? 0);
    const got = Number(s.collected ?? 0);
    const pct = due + got ? Math.min(1, got / Math.max(1, due + got)) : 0;
    return (
      <Card key={s.id} onClick={() => nav(`/collection/${s.id}?date=${date}`)} padding={14}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          {i !== undefined && <div style={{ width: 32, height: 32, borderRadius: 16, background: tokens.colorBrandBackground2, color: tokens.colorBrandForeground1, display: 'grid', placeItems: 'center', fontWeight: 700 }}>{i + 1}</div>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <Text weight="semibold" block>{s.name}</Text>
            <Caption1>{s.code} · {s.village} · {f.day(s.meeting_day)} {s.meeting_time ?? ''} · {s.members} members</Caption1>
            <div style={{ marginTop: 6 }}><Progress value={pct} tone={pct >= 1 ? 'good' : undefined} /></div>
          </div>
          <div style={{ textAlign: 'right' }}><Caption1>Due</Caption1><br /><Money v={s.due} strong /><br /><Caption1 style={{ color: tokens.colorPaletteGreenForeground1 }}>✓ {f.money(s.collected)}</Caption1></div>
          <ChevronRight20Regular />
        </div>
      </Card>
    );
  };
  return (
    <Page title="Collection Sheet" subtitle={`${f.day(weekday(date))}, ${f.date(date)}`}>
      {!online && <MessageBar layout="multiline" intent="warning"><MessageBarBody>Offline mode – collections are saved on this device and will sync later.</MessageBarBody></MessageBar>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
        <Field label={t('Date')}><Input type="date" value={date} onChange={(_, d) => setSp({ date: d.value })} /></Field>
        {date !== todayISO() && <Button onClick={() => setSp({})}>{t('Today')}</Button>}
      </div>
      {q.isLoading ? <Skeleton h={200} /> : (
        <>
          <Text weight="semibold">Meeting {f.day(weekday(date))} ({q.data!.today.length})</Text>
          {q.data!.today.length === 0 ? <Card><EmptyState icon={<Wallet24Regular />} title={weekday(date) === 5 ? 'Friday – weekly holiday' : 'No samity meets on this day'} body="You can still collect from any samity below." /></Card> : <div style={{ display: 'grid', gap: 8 }}>{q.data!.today.map((s, i) => row(s, i))}</div>}
          {q.data!.others.length > 0 && <><Text weight="semibold" style={{ marginTop: 8 }}>Other samities</Text><div style={{ display: 'grid', gap: 8 }}>{q.data!.others.map((s) => row(s))}</div></>}
        </>
      )}
    </Page>
  );
}

interface Pending { row: SheetRow; loan: number; savings: number }

export function CollectionSheetPage() {
  const { samityId } = useParams();
  const [sp] = useSearchParams();
  const date = sp.get('date') ?? todayISO();
  const f = useFmt();
  const nav = useNavigate();
  const mobile = useIsMobile();
  const can = useCan();
  const lh = useLetterhead();
  const org = useOrg();
  const q = useQ(['sheet', samityId, date], (a) => a.collection.sheet({ date, samityId: samityId! }));
  const [gps, setGps] = React.useState<{ lat: number; lng: number } | null>(null);
  const [useGps, setUseGps] = React.useState(true);
  const [edit, setEdit] = React.useState<Pending | null>(null);
  const [receipt, setReceipt] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (useGps) void getLocation().then(setGps);
  }, [useGps]);
  const collect = useM((a, x: Pending & { method: string; txnRef?: string; confirmDuplicate?: boolean }) => a.collection.collect({ date, samityId, memberId: x.row.memberId, loanId: x.row.loanId, loanAmount: x.loan, savingsAccountId: x.row.savingsAccountId, savingsAmount: x.savings, method: x.method as 'cash', txnRef: x.txnRef || null, gps: useGps ? gps : null, confirmDuplicate: x.confirmDuplicate }), {
    silent: true,
    onSuccess: (r) => { void hapticSuccess(); notify(`${f.money(r.total)} collected`, 'success', `Receipt ${r.receiptNo}`); setReceipt(r.receiptNo); setEdit(null); },
  });
  const run = async (p: Pending, method = 'cash', txnRef?: string) => {
    setBusyId(p.row.memberId);
    try {
      await collect.mutateAsync({ ...p, method, txnRef });
    } catch (e) {
      const msg = (e as Error).message;
      if (/just recorded/.test(msg) && (await confirmDialog({ title: 'Possible duplicate', body: msg, confirm: 'Record anyway' })) !== false) await collect.mutateAsync({ ...p, method, txnRef, confirmDuplicate: true }).catch((x: Error) => notify(x.message, 'error'));
      else if (!/just recorded/.test(msg)) notify(msg, 'error');
    } finally {
      setBusyId(null);
    }
  };
  if (q.isLoading) return <Page title="…"><Skeleton h={300} /></Page>;
  const { samity, rows } = q.data!;
  const expected = rows.reduce((s, r) => s + r.dueToday + r.overdue + r.savingsDue, 0);
  const collected = rows.reduce((s, r) => s + r.collectedLoan + r.collectedSavings, 0);
  const done = rows.filter((r) => r.collectedLoan + r.collectedSavings > 0).length;
  const printReceipt = async (no: string, mode: 'print' | 'pdf') => outputDocument(receiptHtml(await api().collection.receipt({ receiptNo: no }), lh, org.footer), { fileName: no, mode });
  return (
    <Page back title={samity.name} subtitle={`${f.date(date)} · ${samity.village} · ${samity.officer ?? ''}`} actions={[{ key: 'close', label: 'Day close', icon: <CalendarCheckmark20Regular />, onClick: () => nav('/day-close') }]}>
      <Grid min={150} gap={8}>
        <Kpi label="Expected" value={f.money(expected)} sub={`${rows.length} members`} />
        <Kpi label="Collected" value={f.money(collected)} tone="good" sub={`${done} / ${rows.length} done`} />
        <Card padding={12}>
          <Caption1 style={{ fontWeight: 600, color: tokens.colorNeutralForeground3 }}>GPS stamp</Caption1>
          <Switch checked={useGps} onChange={(_, d) => setUseGps(d.checked)} label={useGps ? (gps ? `${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}` : 'Locating…') : 'Off'} />
          {useGps && !gps && <Caption1><Location20Regular /> Location unavailable – collection still allowed</Caption1>}
        </Card>
      </Grid>
      <div style={{ display: 'grid', gap: 8 }}>
        {rows.map((r) => {
          const loanDue = r.dueToday + r.overdue;
          const isDone = r.collectedLoan + r.collectedSavings > 0;
          const nothing = loanDue + r.savingsDue === 0;
          return (
            <Card key={r.memberId} padding={mobile ? 10 : 12} style={isDone ? { background: tokens.colorPaletteGreenBackground1, borderColor: tokens.colorPaletteGreenBorder1 } : undefined}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <Avatar name={r.name} photo={r.photo} size={40} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text weight="semibold" block truncate wrap={false}>{r.name}</Text>
                  <Caption1 style={{ display: 'block' }}>{r.memberNo}{r.loanNo ? ` · ${r.loanNo}` : ' · savings only'}</Caption1>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                    {r.dueToday > 0 && <Badge appearance="tint" size="small">Inst. {f.money(r.dueToday)}</Badge>}
                    {r.overdue > 0 && <Badge appearance="tint" color="danger" size="small">Overdue {f.money(r.overdue)} · {r.daysOverdue}d</Badge>}
                    {r.savingsDue > 0 && <Badge appearance="tint" color="success" size="small">Sav. {f.money(r.savingsDue)}</Badge>}
                    {isDone && <Badge appearance="filled" color="success" size="small">✓ {f.money(r.collectedLoan + r.collectedSavings)}</Badge>}
                  </div>
                </div>
                {can('collection', 'create') && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    {isDone && r.receiptNos[0] && <Button size={mobile ? 'large' : 'medium'} icon={<Print20Regular />} onClick={() => setReceipt(r.receiptNos[r.receiptNos.length - 1])} aria-label="Receipt" />}
                    <Button size={mobile ? 'large' : 'medium'} icon={<Edit20Regular />} onClick={() => setEdit({ row: r, loan: loanDue, savings: r.savingsDue })} aria-label="Edit amount" />
                    <Button size={mobile ? 'large' : 'medium'} appearance="primary" disabled={nothing || busyId === r.memberId} icon={busyId === r.memberId ? <Spinner size="tiny" /> : <CheckmarkCircle24Filled />} style={{ minWidth: mobile ? 56 : 120 }} onClick={() => void run({ row: r, loan: loanDue, savings: r.savingsDue })}>
                      {!mobile && (nothing ? 'Nothing due' : f.money(loanDue + r.savingsDue))}
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          );
        })}
      </div>
      {edit && <CollectDialog p={edit} onClose={() => setEdit(null)} onSubmit={(p, m, ref) => void run(p, m, ref)} busy={collect.isPending} />}
      <Dialog open={!!receipt} onOpenChange={(_, d) => !d.open && setReceipt(null)}>
        <DialogSurface style={{ maxWidth: 380 }}>
          <DialogBody>
            <DialogTitle><CheckmarkCircle24Filled style={{ color: tokens.colorPaletteGreenForeground1, verticalAlign: 'middle' }} /> Collected</DialogTitle>
            <DialogContent><ReceiptPreview receiptNo={receipt} /></DialogContent>
            <DialogActions>
              <Button icon={<Share20Regular />} onClick={() => receipt && void printReceipt(receipt, 'pdf')}>PDF / Share</Button>
              <Button appearance="primary" icon={<Print20Regular />} onClick={() => receipt && void printReceipt(receipt, 'print')}>Print</Button>
              <Button onClick={() => setReceipt(null)}>Done</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </Page>
  );
}

function ReceiptPreview({ receiptNo }: { receiptNo: string | null }) {
  const f = useFmt();
  const q = useQ(['receipt', receiptNo], (a) => a.collection.receipt({ receiptNo: receiptNo! }), { enabled: !!receiptNo });
  if (!q.data) return <Spinner />;
  const r = q.data;
  return (
    <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
      <Text weight="semibold">{r.receiptNo}</Text>
      <Caption1>{r.member.name} · {r.member.member_no} · {f.time(r.time)}</Caption1>
      {r.items.map((i, k) => <div key={k} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{i.label}</span><Money v={i.amount} /></div>)}
      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${tokens.colorNeutralStroke2}`, paddingTop: 6 }}><Text weight="bold">Total</Text><Text weight="bold"><Money v={r.total} /></Text></div>
      <Caption1 style={{ fontStyle: 'italic' }}>{r.wordsEn}</Caption1>
      <Caption1 style={{ fontStyle: 'italic' }}>{r.wordsBn}</Caption1>
      {r.loanOutstanding !== null && <Caption1>Loan balance: {f.money(r.loanOutstanding)}</Caption1>}
    </div>
  );
}

function CollectDialog({ p, onClose, onSubmit, busy }: { p: Pending; onClose: () => void; onSubmit: (p: Pending, method: string, ref?: string) => void; busy: boolean }) {
  const f = useFmt();
  const [loan, setLoan] = React.useState<number | null>(p.loan);
  const [sav, setSav] = React.useState<number | null>(p.savings);
  const [method, setMethod] = React.useState('cash');
  const [ref, setRef] = React.useState('');
  const keypad = (digit: string) => setLoan((v) => (digit === 'C' ? 0 : digit === '⌫' ? Math.floor((v ?? 0) / 1000) * 100 : ((v ?? 0) / 100) * 10 * 100 + Number(digit) * 100));
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}>
      <DialogSurface style={{ maxWidth: 420 }}>
        <DialogBody>
          <DialogTitle>{p.row.name}</DialogTitle>
          <DialogContent style={{ display: 'grid', gap: 12 }}>
            <Caption1>Installment {f.money(p.row.installment)} · overdue {f.money(p.row.overdue)} · loan balance {f.money(p.row.outstanding)}</Caption1>
            {p.row.loanId && <MoneyInput label="Loan installment" value={loan} onChange={setLoan} size="large" autoFocus />}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((k) => <Button key={k} size="large" onClick={() => keypad(k)} style={{ height: 48, fontSize: 18 }}>{k}</Button>)}
            </div>
            {p.row.savingsAccountId && <MoneyInput label="Savings deposit" value={sav} onChange={setSav} />}
            <Field label="Method"><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{PAYMENT_METHODS.map((m) => <Button key={m} size="small" appearance={method === m ? 'primary' : 'secondary'} onClick={() => setMethod(m)}>{m === 'bkash' ? 'bKash' : m[0].toUpperCase() + m.slice(1)}</Button>)}</div></Field>
            {method !== 'cash' && <Field label="Transaction ID" required><Input value={ref} onChange={(_, d) => setRef(d.value)} /></Field>}
            {(loan ?? 0) > p.row.outstanding && <MessageBar layout="multiline" intent="error"><MessageBarBody>Amount exceeds loan outstanding – use early settlement.</MessageBarBody></MessageBar>}
            {(loan ?? 0) > p.loan && (loan ?? 0) <= p.row.outstanding && <Caption1>Extra {f.money((loan ?? 0) - p.loan)} will be recorded as advance.</Caption1>}
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>Cancel</Button>
            <Button appearance="primary" disabled={busy || (loan ?? 0) + (sav ?? 0) <= 0 || (method !== 'cash' && !ref)} onClick={() => onSubmit({ ...p, loan: loan ?? 0, savings: sav ?? 0 }, method, ref)}>Collect {f.money((loan ?? 0) + (sav ?? 0))}</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

const NOTES = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];
export function DayClosePage() {
  const f = useFmt();
  const can = useCan();
  const [date, setDate] = React.useState(todayISO());
  const info = useQ(['day-session', date], (a) => a.collection.session({ date }));
  const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const list = useQ(['day-sessions', from], (a) => a.collection.sessions({ from, to: todayISO() }));
  const [counts, setCounts] = React.useState<Record<string, number>>({});
  const [reason, setReason] = React.useState('');
  const actual = NOTES.reduce((s, n) => s + n * 100 * (counts[n] ?? 0), 0);
  const expected = info.data?.expectedCash ?? 0;
  const diff = actual - expected;
  const close = useM((a) => a.collection.closeDay({ date, actualCash: actual, reason: reason || null, denomination: Object.fromEntries(Object.entries(counts).filter(([, v]) => v)) }), { success: 'Day closed – sent for supervisor verification' });
  const verify = useM((a, x: { id: string; approve: boolean; comment?: string }) => a.collection.verifyDay(x), { success: 'Updated' });
  const status = info.data?.sessions[0]?.status ?? 'open';
  return (
    <Page title="Day Close" subtitle="End-of-day cash closing with supervisor verification">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 12, alignItems: 'start' }}>
        {can('day_close', 'create') && (
          <Card title="My cash closing" actions={<StatusBadge status={status} />}>
            <Field label="Date"><Input type="date" value={date} onChange={(_, d) => setDate(d.value)} /></Field>
            {info.data && (
              <Grid min={130} gap={8}>
                <Kpi label="Loan (cash)" value={f.money(Number(info.data.loan.find((m) => m.method === 'cash')?.amt ?? 0))} />
                <Kpi label="Savings (cash)" value={f.money(Number(info.data.savings.find((m) => m.method === 'cash')?.amt ?? 0))} />
                <Kpi label="Withdrawals" value={f.money(info.data.withdrawals)} />
                <Kpi label="Expected cash" value={f.money(expected)} />
              </Grid>
            )}
            <Text weight="semibold">Cash count (denomination)</Text>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 8 }}>
              {NOTES.map((n) => <Field key={n} label={`৳${n} ×`}><Input type="number" min={0} inputMode="numeric" value={counts[n] ? String(counts[n]) : ''} onChange={(_, d) => setCounts({ ...counts, [n]: Math.max(0, Number(d.value) || 0) })} disabled={status !== 'open'} /></Field>)}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderRadius: 8, background: diff === 0 ? tokens.colorPaletteGreenBackground1 : tokens.colorPaletteDarkOrangeBackground1 }}>
              <div><Caption1>Actual cash</Caption1><Title3 block>{f.money(actual)}</Title3></div>
              <div style={{ textAlign: 'right' }}><Caption1>Difference</Caption1><Title3 block style={{ color: diff === 0 ? tokens.colorPaletteGreenForeground1 : tokens.colorPaletteRedForeground1 }}>{f.money(diff)}</Title3></div>
            </div>
            {diff !== 0 && <Field label="Reason for difference" required><Textarea value={reason} onChange={(_, d) => setReason(d.value)} /></Field>}
            <Button appearance="primary" icon={<CalendarCheckmark20Regular />} disabled={status !== 'open' || close.isPending || (diff !== 0 && reason.length < 3)} onClick={() => close.mutate(undefined)}>Close day</Button>
          </Card>
        )}
        <Card title="Recent day closings">
          {(list.data ?? []).length === 0 ? <EmptyState title="No closings in the last 30 days" /> : list.data!.map((s) => (
            <div key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 160 }}><Text weight="semibold" block>{s.officer} · {f.date(s.session_date)}</Text><Caption1>{s.branch} · expected {f.money(s.expected_cash)} · actual {f.money(s.actual_cash ?? 0)}{s.difference ? ` · diff ${f.money(s.difference)}` : ''}{s.reason ? ` · ${s.reason}` : ''}</Caption1></div>
              <StatusBadge status={s.status} />
              {s.status === 'closed' && can('day_close', 'approve') && (
                <>
                  <Button size="small" appearance="primary" icon={<Checkmark20Regular />} onClick={() => verify.mutate({ id: s.id, approve: true })}>Verify</Button>
                  <Button size="small" icon={<Dismiss20Regular />} onClick={async () => { const c = await confirmDialog({ title: 'Reopen this day?', input: 'Comment' }); if (c) verify.mutate({ id: s.id, approve: false, comment: c }); }}>Reopen</Button>
                </>
              )}
            </div>
          ))}
        </Card>
      </div>
    </Page>
  );
}
