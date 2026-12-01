import * as React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Caption1, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Dropdown, Field, Input, Option, Tab, TabList, Text, Title3, tokens, Badge, MessageBar, MessageBarBody, Combobox, Spinner } from '@fluentui/react-components';
import { DocumentAdd20Regular, Checkmark20Regular, Dismiss20Regular, MoneyHand20Regular, Print20Regular, ArrowRepeatAll20Regular, Delete20Regular, Receipt20Regular, CalendarArrowRight20Regular, DocumentText20Regular, ArrowUndo20Regular, CheckmarkCircle20Filled, Circle20Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { DataGrid, Card, Grid, Kpi, StatusBadge, Skeleton, EmptyState, Progress, type GridColumn } from '@microflow/ui';
import { PAYMENT_METHODS } from '@microflow/core';
import { Page, Avatar, Money, KV, useGridFmt, useExporter, useLetterhead, useOrg } from '../components/common';
import { MoneyInput } from '../components/fields';
import { DocumentsPanel } from '../components/Documents';
import { useQ, useM, api, useDebounced } from '../state/hooks';
import { useCan } from '../state/store';
import { useFmt } from '../state/format';
import { confirmDialog, notify } from '../components/feedback';
import { outputDocument } from '../print/print';
import { loanAgreementHtml, loanStatementHtml, receiptHtml } from '../print/templates';

type LRow = Awaited<ReturnType<ReturnType<typeof api>['loans']['list']>>[number];
const STATUS_TABS = ['disbursed', 'pipeline', 'closed', 'written_off', 'rejected', 'all'];

export function LoansPage() {
  const nav = useNavigate();
  const can = useCan();
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? 'disbursed';
  const par = sp.get('par') ?? undefined;
  const overdueOnly = sp.get('overdue') === '1';
  const q = useQ(['loans', status, par, overdueOnly], (a) => a.loans.list({ status: status === 'all' ? undefined : status, par, overdueOnly }));
  const fmt = useGridFmt();
  const exporter = useExporter('Loan list');
  const cols: GridColumn<LRow>[] = [
    { key: 'loan_no', label: 'Loan no', width: 130, pin: true }, { key: 'member', label: 'Member', width: 200, render: (r) => <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Avatar name={r.member} size={24} />{r.member}</span> },
    { key: 'member_no', label: 'Member no', width: 110, hidden: true }, { key: 'samity', label: 'Samity', width: 170 }, { key: 'branch', label: 'Branch', width: 150, hidden: true },
    { key: 'product_code', label: 'Product', width: 80 }, { key: 'cycle', label: 'Cycle', type: 'number', width: 70 }, { key: 'principal', label: 'Principal', type: 'money', total: true, accessor: (r) => r.principal || r.applied_amount },
    { key: 'installment_amount', label: 'Installment', type: 'money' }, { key: 'outstanding_principal', label: 'Outstanding', type: 'money', total: true }, { key: 'overdue_amount', label: 'Overdue', type: 'money', total: true },
    { key: 'days_overdue', label: 'Days late', type: 'number', width: 80 }, { key: 'disbursed_on', label: 'Disbursed', type: 'date' }, { key: 'next_due_on', label: 'Next due', type: 'date' },
    { key: 'status', label: 'Status', width: 130, render: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <Page title="Loans" subtitle={par ? `Filtered: ${par}` : overdueOnly ? 'Overdue only' : undefined} fill actions={can('loans', 'create') ? [{ key: 'new', label: 'Apply for loan', icon: <DocumentAdd20Regular />, primary: true, hotkey: 'Ctrl+N', onClick: () => nav('/loans/new') }] : []}>
      <TabList size="small" selectedValue={status} onTabSelect={(_, d) => setSp({ status: d.value as string })}>
        {STATUS_TABS.map((s) => <Tab key={s} value={s}>{s === 'pipeline' ? 'In pipeline' : s === 'disbursed' ? 'Active' : s.replace('_', ' ').replace(/^./, (c) => c.toUpperCase())}</Tab>)}
      </TabList>
      <div style={{ flex: 1, minHeight: 420, display: 'flex' }}>
        <DataGrid gridKey="loans" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onRowClick={(r) => nav(`/loans/${r.id}`)} onExport={exporter} rowClass={(r) => (r.days_overdue > 30 ? 'mf-row-risk' : undefined)}
          mobileCard={(r) => (
            <Card padding={12}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <Avatar name={r.member} size={36} />
                <div style={{ flex: 1, minWidth: 0 }}><Text weight="semibold" block truncate wrap={false}>{r.member}</Text><Caption1>{r.loan_no} · {r.product_code} · C{r.cycle}</Caption1></div>
                <div style={{ textAlign: 'right' }}><Money v={r.outstanding_principal || r.applied_amount} strong /><br />{r.days_overdue > 0 ? <Caption1 style={{ color: tokens.colorPaletteRedForeground1 }}>{r.days_overdue}d late</Caption1> : <StatusBadge status={r.status} />}</div>
              </div>
            </Card>
          )} />
      </div>
    </Page>
  );
}

export function LoanApplyPage() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const f = useFmt();
  const [memberId, setMemberId] = React.useState(sp.get('member') ?? '');
  const [mq, setMq] = React.useState('');
  const dmq = useDebounced(mq, 250);
  const members = useQ(['member-search', dmq], (a) => a.members.list({ q: dmq || undefined, status: 'active', limit: 50 }));
  const member = useQ(['member', memberId], (a) => a.members.get({ id: memberId }), { enabled: !!memberId });
  const products = useQ(['loan-products'], (a) => a.loans.products());
  const funds = useQ(['funds'], (a) => a.loans.funds());
  const [productId, setProductId] = React.useState('');
  const [amount, setAmount] = React.useState<number | null>(null);
  const [purpose, setPurpose] = React.useState('');
  const [guarantor, setGuarantor] = React.useState('');
  const [fundId, setFundId] = React.useState('');
  const product = products.data?.find((p) => p.id === productId);
  const dAmount = useDebounced(amount, 300);
  const preview = useQ(['schedule-preview', productId, dAmount, member.data?.member.meeting_day], (a) => a.loans.previewSchedule({ productId, amount: dAmount!, meetingDay: member.data?.member.meeting_day }), { enabled: !!productId && !!dAmount && dAmount > 0 });
  const apply = useM((a) => a.loans.apply({ memberId, productId, amount: amount!, purpose, guarantorName: guarantor || null, fundId: fundId || null }), { success: 'Loan application submitted', onSuccess: (id) => nav(`/loans/${id}`, { replace: true }) });
  const range = product ? `${f.money(product.min_amount)} – ${f.money(product.max_amount)}` : '';
  const amountErr = product && amount !== null && (amount < product.min_amount || amount > product.max_amount) ? `Allowed ${range}` : undefined;
  const m = member.data?.member;
  return (
    <Page back title="Apply for loan" subtitle="Application → verification → approval → disbursement" actions={[{ key: 'submit', label: 'Submit application', icon: <Checkmark20Regular />, primary: true, hotkey: 'Ctrl+S', disabled: !memberId || !productId || !amount || !!amountErr || purpose.length < 3 || apply.isPending, onClick: () => apply.mutate(undefined) }]}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 12, alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 12 }}>
          <Card title="Borrower">
            <Field label="Member" required>
              <Combobox placeholder="Search by name, member no, mobile…" value={m ? `${m.name} (${m.member_no})` : mq} onChange={(e) => { setMq((e.target as HTMLInputElement).value); setMemberId(''); }} onOptionSelect={(_, d) => d.optionValue && setMemberId(d.optionValue)}>
                {(members.data ?? []).slice(0, 50).map((x) => <Option key={x.id} value={x.id} text={x.name}>{x.name} · {x.member_no} · {x.samity}</Option>)}
              </Combobox>
            </Field>
            {m && (
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 8 }}>
                <Avatar name={m.name} photo={m.photo} size={48} />
                <div style={{ flex: 1 }}><Text weight="semibold" block>{m.name}</Text><Caption1>{m.samity} · {m.occupation} · admitted {f.date(m.admitted_on)}</Caption1></div>
                <div style={{ textAlign: 'right' }}><Caption1>Savings</Caption1><br /><Money v={member.data!.savings.reduce((s, a) => s + a.balance, 0)} strong /></div>
              </div>
            )}
            {member.data?.loans.some((l) => ['disbursed', 'applied', 'pending_approval', 'approved'].includes(l.status)) && <MessageBar layout="multiline" intent="info" style={{ marginTop: 8 }}><MessageBarBody>Member has {member.data.loans.filter((l) => ['disbursed', 'applied', 'pending_approval', 'approved'].includes(l.status)).map((l) => `${l.loan_no} (${l.status})`).join(', ')}</MessageBarBody></MessageBar>}
          </Card>
          <Card title="Loan">
            <div style={{ display: 'grid', gap: 12 }}>
              <Field label="Product" required>
                <Dropdown value={product?.name ?? ''} onOptionSelect={(_, d) => setProductId(d.optionValue!)}>{(products.data ?? []).filter((p) => p.is_active).map((p) => <Option key={p.id} value={p.id} text={p.name}>{p.name} · {p.frequency} · {p.rate_bp / 100}% {p.interest_method}</Option>)}</Dropdown>
              </Field>
              <MoneyInput label="Amount" required value={amount} onChange={setAmount} hint={range} error={amountErr} />
              <Field label="Purpose" required><Input value={purpose} onChange={(_, d) => setPurpose(d.value)} placeholder="e.g. Buy a dairy cow" /></Field>
              <Field label="Guarantor"><Input value={guarantor} onChange={(_, d) => setGuarantor(d.value)} /></Field>
              <Field label="Funding source"><Dropdown value={funds.data?.find((x) => x.id === fundId)?.name ?? 'General fund'} onOptionSelect={(_, d) => setFundId(d.optionValue!)}>{(funds.data ?? []).map((x) => <Option key={x.id} value={x.id}>{x.name}</Option>)}</Dropdown></Field>
            </div>
          </Card>
        </div>
        <Card title="Repayment preview" actions={preview.isFetching ? <Spinner size="tiny" /> : null}>
          {!preview.data ? <EmptyState icon={<CalendarArrowRight20Regular />} title="Choose a product and amount" body="The schedule is calculated live with holidays and the samity meeting day." /> : (
            <>
              <Grid min={130} gap={8}>
                <Kpi label="Installment" value={f.money(preview.data.rows[0].total)} sub={`${preview.data.rows.length} × ${product?.frequency}`} />
                <Kpi label="Service charge" value={f.money(preview.data.totals.interest)} />
                <Kpi label="Total repayable" value={f.money(preview.data.totals.total)} />
                <Kpi label="Fee + insurance" value={f.money(preview.data.fee + preview.data.insurance)} sub={`Net cash ${f.money((amount ?? 0) - preview.data.fee - preview.data.insurance)}`} />
              </Grid>
              <div style={{ maxHeight: 360, overflow: 'auto', marginTop: 8 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr style={{ textAlign: 'left', color: tokens.colorNeutralForeground3 }}><th>#</th><th>Due</th><th style={{ textAlign: 'right' }}>Principal</th><th style={{ textAlign: 'right' }}>Service ch.</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
                  <tbody>{preview.data.rows.map((r) => <tr key={r.no} style={{ borderTop: `1px solid ${tokens.colorNeutralStroke3}` }}><td>{r.no}</td><td>{f.date(r.dueDate)}</td><td style={{ textAlign: 'right' }}>{f.money(r.principal)}</td><td style={{ textAlign: 'right' }}>{f.money(r.interest)}</td><td style={{ textAlign: 'right', fontWeight: 600 }}>{f.money(r.total)}</td></tr>)}</tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      </div>
    </Page>
  );
}

export function LoanDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const can = useCan();
  const f = useFmt();
  const lh = useLetterhead();
  const org = useOrg();
  const { t } = useTranslation();
  const q = useQ(['loan', id], (a) => a.loans.get({ id: id! }));
  const [tab, setTab] = React.useState('schedule');
  const [dlg, setDlg] = React.useState<null | 'disburse' | 'repay' | 'settle' | 'reschedule'>(null);
  const verify = useM((a) => a.loans.verify({ id: id! }), { success: 'Loan verified – sent for approval' });
  const approve = useM((a, comment: string) => a.loans.approve({ id: id!, comment }), { success: (r) => (r === 'approved' ? 'Loan approved' : 'Recommended – escalated to next level') });
  const reject = useM((a, reason: string) => a.loans.reject({ id: id!, reason }), { success: 'Application rejected' });
  const writeOff = useM((a, reason: string) => a.loans.writeOff({ id: id!, reason }), { success: 'Loan written off' });
  const revPay = useM((a, x: { paymentId: string; reason: string }) => a.loans.reversePayment(x), { success: 'Payment reversed' });
  if (q.isLoading) return <Page title="…"><Skeleton h={240} /></Page>;
  if (!q.data) return <Page title="Loan"><EmptyState title="Loan not found" /></Page>;
  const { loan: l, member: m, product: p, schedule, payments, events, chain, canAct } = q.data;
  const repaid = l.principal ? (l.paid_principal / l.principal) : 0;
  const printStatement = (bn: boolean) => outputDocument(loanStatementHtml(q.data, lh, bn), { fileName: `loan-statement-${l.loan_no}`, mode: 'pdf' });
  const printReceipt = async (receiptNo: string) => outputDocument(receiptHtml(await api().collection.receipt({ receiptNo }), lh, org.footer), { fileName: receiptNo, mode: 'print' });
  const actions = [
    ...(l.status === 'applied' && can('loans', 'edit') ? [{ key: 'verify', label: 'Verify', icon: <Checkmark20Regular />, primary: true, onClick: () => verify.mutate(undefined) }] : []),
    ...(l.status === 'pending_approval' && canAct ? [{ key: 'approve', label: chain.length > l.current_step && l.current_step < l.required_steps ? 'Recommend' : 'Approve', icon: <Checkmark20Regular />, primary: true, onClick: async () => { const c = await confirmDialog({ title: `Approve ${f.money(l.applied_amount)} for ${m.name}?`, input: 'Comment' }); if (c) approve.mutate(c); } }] : []),
    ...(['applied', 'pending_approval', 'approved'].includes(l.status) && (can('loans', 'approve') || can('loans', 'edit')) ? [{ key: 'reject', label: 'Reject', icon: <Dismiss20Regular />, danger: true, onClick: async () => { const r = await confirmDialog({ title: 'Reject application?', input: 'Rejection reason', danger: true, confirm: 'Reject' }); if (r) reject.mutate(r); } }] : []),
    ...(l.status === 'approved' && can('loans', 'create') ? [{ key: 'disburse', label: 'Disburse', icon: <MoneyHand20Regular />, primary: true, onClick: () => setDlg('disburse') }] : []),
    ...(l.status === 'disbursed' && can('collection', 'create') ? [{ key: 'repay', label: 'Repay', icon: <Receipt20Regular />, primary: true, onClick: () => setDlg('repay') }, { key: 'settle', label: 'Early settlement', icon: <CheckmarkCircle20Filled />, onClick: () => setDlg('settle') }] : []),
    ...(l.status === 'disbursed' && can('loans', 'approve') ? [{ key: 'resched', label: 'Reschedule', icon: <ArrowRepeatAll20Regular />, onClick: () => setDlg('reschedule') }, { key: 'wo', label: 'Write off', icon: <Delete20Regular />, danger: true, onClick: async () => { const r = await confirmDialog({ title: `Write off ${f.money(l.outstanding_principal)}?`, body: `Requires ≥ 90 days overdue (current: ${l.days_overdue}). Posts Dr Loan Loss Provision / Cr Loans.`, input: 'Justification', danger: true, confirm: 'Write off' }); if (r) writeOff.mutate(r); } }] : []),
    ...(can('loans', 'print') ? [{ key: 'stmt', label: 'Statement', icon: <Print20Regular />, hotkey: 'Ctrl+P', onClick: () => printStatement(false) }, { key: 'stmtbn', label: 'বিবরণী (বাংলা)', icon: <Print20Regular />, onClick: () => printStatement(true) }, { key: 'agr', label: 'Agreement', icon: <DocumentText20Regular />, onClick: () => outputDocument(loanAgreementHtml(q.data, lh), { fileName: `agreement-${l.loan_no}`, mode: 'pdf' }) }] : []),
  ];
  const stages = ['applied', 'pending_approval', 'approved', 'disbursed', 'closed'];
  const stageIdx = l.status === 'rejected' ? -1 : l.status === 'written_off' ? 4 : stages.indexOf(l.status);
  return (
    <Page back title={`${l.loan_no}`} subtitle={`${m.name} · ${p.name} · cycle ${l.cycle}`} actions={actions}>
      <Card>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <Avatar name={m.name} photo={m.photo} size={56} />
          <div style={{ flex: 1, minWidth: 220, cursor: 'pointer' }} onClick={() => nav(`/members/${m.id}`)}>
            <Title3>{m.name}</Title3><br /><Caption1>{m.member_no} · {q.data.samity.name} · {q.data.branch.name}</Caption1>
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}><StatusBadge status={l.status} />{l.days_overdue > 0 && <Badge color="danger" appearance="tint">{l.days_overdue} days overdue</Badge>}{l.rescheduled ? <Badge appearance="outline">Rescheduled</Badge> : null}</div>
          </div>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
            {['Applied', 'Approval', 'Approved', 'Disbursed', 'Closed'].map((s, i) => (
              <React.Fragment key={s}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: i <= stageIdx ? tokens.colorBrandForeground1 : tokens.colorNeutralForeground4, fontSize: 12, fontWeight: i === stageIdx ? 600 : 400 }}>{i <= stageIdx ? <CheckmarkCircle20Filled /> : <Circle20Regular />}{s}</div>
                {i < 4 && <div style={{ width: 16, height: 2, background: i < stageIdx ? tokens.colorBrandBackground : tokens.colorNeutralStroke2 }} />}
              </React.Fragment>
            ))}
          </div>
        </div>
      </Card>
      {l.status === 'pending_approval' && (
        <MessageBar layout="multiline" intent={canAct ? 'warning' : 'info'}><MessageBarBody>Approval step {l.current_step} of {l.required_steps}: {chain[l.current_step - 1]?.name ?? 'Approver'} (up to {f.money(chain[l.current_step - 1]?.max_amount ?? 0)}). {canAct ? 'You can act on this step.' : 'Waiting for the responsible approver.'}</MessageBarBody></MessageBar>
      )}
      {l.status === 'rejected' && <MessageBar layout="multiline" intent="error"><MessageBarBody>Rejected: {l.reject_reason}</MessageBarBody></MessageBar>}
      <Grid min={170}>
        <Kpi label={l.principal ? 'Principal' : 'Applied amount'} value={f.money(l.principal || l.applied_amount)} sub={`${l.installment_count} × ${l.frequency} · ${l.rate_bp / 100}% ${l.interest_method}`} />
        <Kpi label="Outstanding" value={f.money(l.outstanding_principal + l.outstanding_interest)} sub={`P ${f.money(l.outstanding_principal)} · SC ${f.money(l.outstanding_interest)}`} />
        <Kpi label="Overdue" value={f.money(l.overdue_amount)} tone={l.overdue_amount > 0 ? 'bad' : 'good'} sub={l.next_due_on ? `Next due ${f.date(l.next_due_on)}` : undefined} />
        <Card><Caption1 style={{ color: tokens.colorNeutralForeground3, fontWeight: 600 }}>Repaid</Caption1><Text size={600} weight="semibold">{f.pct(repaid, 0)}</Text><Progress value={repaid} tone="good" /><Caption1>{f.money(l.paid_principal + l.paid_interest)} collected</Caption1></Card>
      </Grid>
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as string)}>
        <Tab value="schedule">{t('Repayment schedule')}</Tab><Tab value="payments">{t('Payments')} ({payments.length})</Tab><Tab value="timeline">{t('Timeline')}</Tab><Tab value="details">{t('Details')}</Tab><Tab value="docs">{t('Documents')}</Tab>
      </TabList>
      {tab === 'schedule' && (schedule.length === 0 ? <Card><EmptyState title={l.status === 'closed' ? 'Historic loan (migrated summary)' : 'Schedule is generated at disbursement'} body={l.status === 'closed' ? `Fully repaid on ${f.date(l.closed_on)}.` : undefined} /></Card> : (
        <Card padding={0}>
          <div style={{ maxHeight: 520, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead style={{ position: 'sticky', top: 0, background: tokens.colorNeutralBackground2 }}><tr>{['#', 'Due date', 'Principal', 'Service charge', 'Total', 'Paid', 'Balance due', 'Status'].map((h, i) => <th key={h} style={{ padding: '8px 12px', textAlign: i >= 2 && i <= 6 ? 'right' : 'left', fontWeight: 600, color: tokens.colorNeutralForeground3 }}>{h}</th>)}</tr></thead>
              <tbody>{schedule.map((s) => {
                const paid = s.principal_paid + s.interest_paid;
                const late = s.status !== 'paid' && s.status !== 'written_off' && s.due_date < new Date().toISOString().slice(0, 10);
                return (
                  <tr key={s.id} style={{ borderTop: `1px solid ${tokens.colorNeutralStroke3}`, background: late ? tokens.colorPaletteRedBackground1 : undefined }}>
                    <td style={{ padding: '6px 12px' }}>{s.installment_no}</td><td style={{ padding: '6px 12px' }}>{f.date(s.due_date)}</td>
                    <td style={{ padding: '6px 12px', textAlign: 'right' }}>{f.money(s.principal_due)}</td><td style={{ padding: '6px 12px', textAlign: 'right' }}>{f.money(s.interest_due)}</td>
                    <td style={{ padding: '6px 12px', textAlign: 'right', fontWeight: 600 }}>{f.money(s.total_due)}</td><td style={{ padding: '6px 12px', textAlign: 'right' }}>{f.money(paid)}</td>
                    <td style={{ padding: '6px 12px', textAlign: 'right' }}>{f.money(s.total_due - paid)}</td><td style={{ padding: '6px 12px' }}><StatusBadge status={late ? 'overdue' : s.status} /></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </Card>
      ))}
      {tab === 'payments' && (
        <Card padding={0}>
          {payments.length === 0 ? <EmptyState title="No payments yet" /> : payments.map((pm) => (
            <div key={pm.id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 16px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, opacity: pm.reversed ? 0.5 : 1 }}>
              <Receipt20Regular />
              <div style={{ flex: 1 }}><Text weight="semibold" block>{pm.receipt_no} {pm.reversed ? '· REVERSED' : ''}</Text><Caption1>{f.date(pm.paid_on)} · {pm.method.toUpperCase()}{pm.txn_ref ? ` ${pm.txn_ref}` : ''} · P {f.money(pm.principal)} · SC {f.money(pm.interest)}{pm.advance ? ` · advance ${f.money(pm.advance)}` : ''}{pm.gps_lat ? ` · GPS ${pm.gps_lat.toFixed(4)},${pm.gps_lng?.toFixed(4)}` : ''}</Caption1></div>
              <Money v={pm.amount} strong />
              <Button size="small" icon={<Print20Regular />} onClick={() => void printReceipt(pm.receipt_no)} aria-label="Print receipt" />
              {!pm.reversed && can('loans', 'approve') && pm === payments.find((x) => !x.reversed) && <Button size="small" icon={<ArrowUndo20Regular />} onClick={async () => { const r = await confirmDialog({ title: `Reverse ${pm.receipt_no}?`, body: 'Creates a reversing voucher; the original stays in history.', input: 'Reason', danger: true, confirm: 'Reverse' }); if (r) revPay.mutate({ paymentId: pm.id, reason: r }); }} aria-label="Reverse" />}
            </div>
          ))}
        </Card>
      )}
      {tab === 'timeline' && (
        <Card>
          {events.map((e) => (
            <div key={e.id} style={{ display: 'flex', gap: 12, padding: '10px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}>
              <div style={{ width: 10, height: 10, borderRadius: 5, marginTop: 6, background: e.action === 'rejected' || e.action === 'written_off' ? tokens.colorPaletteRedBackground3 : tokens.colorBrandBackground }} />
              <div style={{ flex: 1 }}><Text weight="semibold" style={{ textTransform: 'capitalize' }}>{e.action.replace('_', ' ')}</Text> <Caption1>by {e.actor_name} ({e.role_name})</Caption1>{e.comment && <div><Caption1>“{e.comment}”</Caption1></div>}</div>
              <Caption1>{f.time(e.at)}</Caption1>
            </div>
          ))}
        </Card>
      )}
      {tab === 'details' && <Card><KV cols={3} items={[['Product', p.name], ['Purpose', l.purpose], ['Business', l.business_type], ['Guarantor', l.guarantor_name], ['Applied', f.date(l.applied_on)], ['Verified', f.date(l.verified_on)], ['Approved', f.date(l.approved_on)], ['Approved amount', l.approved_amount ? f.money(l.approved_amount) : '—'], ['Disbursed', f.date(l.disbursed_on)], ['Method', l.disburse_method], ['First due', f.date(l.first_due_on)], ['Maturity', f.date(l.maturity_on)], ['Fee', f.money(l.fee_amount)], ['Insurance', f.money(l.insurance_amount)], ['Fund', q.data.fund?.name ?? 'General'], ['Advance balance', f.money(l.advance_balance)]]} /></Card>}
      {tab === 'docs' && <Card><DocumentsPanel entityType="loan" entityId={l.id} /></Card>}
      {dlg === 'disburse' && <DisburseDialog loanId={l.id} amount={l.approved_amount ?? l.applied_amount} onClose={() => setDlg(null)} />}
      {dlg === 'repay' && <RepayDialog loanId={l.id} suggested={Math.max(l.overdue_amount, l.installment_amount)} onClose={() => setDlg(null)} onReceipt={printReceipt} />}
      {dlg === 'settle' && <SettleDialog loanId={l.id} onClose={() => setDlg(null)} onReceipt={printReceipt} />}
      {dlg === 'reschedule' && <RescheduleDialog loanId={l.id} onClose={() => setDlg(null)} />}
    </Page>
  );
}

function MethodPicker({ method, setMethod, txnRef, setTxnRef }: { method: string; setMethod: (m: string) => void; txnRef: string; setTxnRef: (s: string) => void }) {
  return (
    <>
      <Field label="Payment method">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{PAYMENT_METHODS.map((m) => <Button key={m} size="small" appearance={method === m ? 'primary' : 'secondary'} onClick={() => setMethod(m)}>{m === 'bkash' ? 'bKash' : m.charAt(0).toUpperCase() + m.slice(1)}</Button>)}</div>
      </Field>
      {method !== 'cash' && <Field label="Transaction reference" required><Input value={txnRef} onChange={(_, d) => setTxnRef(d.value)} placeholder={method === 'bank' ? 'Cheque / transfer no.' : 'TrxID'} /></Field>}
    </>
  );
}

function DisburseDialog({ loanId, amount, onClose }: { loanId: string; amount: number; onClose: () => void }) {
  const f = useFmt();
  const [method, setMethod] = React.useState('cash');
  const [ref, setRef] = React.useState('');
  const [date, setDate] = React.useState(new Date().toISOString().slice(0, 10));
  const m = useM((a) => a.loans.disburse({ id: loanId, method: method as 'cash', txnRef: ref || null, date }), { success: (r) => `Disbursed – net cash ${f.money(r.net)}`, onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 460 }}><DialogBody><DialogTitle>Disburse {f.money(amount)}</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="Disbursement date"><Input type="date" value={date} onChange={(_, d) => setDate(d.value)} /></Field>
        <MethodPicker method={method} setMethod={setMethod} txnRef={ref} setTxnRef={setRef} />
        <Caption1>The repayment schedule is generated now (aligned to the samity meeting day, skipping holidays) and the disbursement voucher is posted automatically. Processing fee and insurance are collected at source.</Caption1>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={m.isPending || (method !== 'cash' && !ref)} onClick={() => m.mutate(undefined)}>Disburse</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}

function RepayDialog({ loanId, suggested, onClose, onReceipt }: { loanId: string; suggested: number; onClose: () => void; onReceipt: (r: string) => void }) {
  const [amount, setAmount] = React.useState<number | null>(suggested);
  const [method, setMethod] = React.useState('cash');
  const [ref, setRef] = React.useState('');
  const f = useFmt();
  const m = useM((a) => a.loans.repay({ loanId, amount: amount!, method: method as 'cash', txnRef: ref || null }), { onSuccess: (r) => { notify(`Collected ${f.money(r.principal + r.interest)}`, 'success', `Receipt ${r.receiptNo}${r.advance ? ` · advance ${f.money(r.advance)}` : ''}`); onReceipt(r.receiptNo); onClose(); } });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 420 }}><DialogBody><DialogTitle>Record repayment</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <MoneyInput label="Amount" value={amount} onChange={setAmount} autoFocus size="large" />
        <MethodPicker method={method} setMethod={setMethod} txnRef={ref} setTxnRef={setRef} />
        <Caption1>Allocated oldest installment first – service charge, then principal. Amounts beyond today’s dues are recorded as advance.</Caption1>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!amount || m.isPending || (method !== 'cash' && !ref)} onClick={() => m.mutate(undefined)}>Collect & print receipt</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}

function SettleDialog({ loanId, onClose, onReceipt }: { loanId: string; onClose: () => void; onReceipt: (r: string) => void }) {
  const f = useFmt();
  const q = useQ(['settle-quote', loanId], (a) => a.loans.settlementQuote({ id: loanId }));
  const [method, setMethod] = React.useState('cash');
  const [ref, setRef] = React.useState('');
  const m = useM((a) => a.loans.settle({ id: loanId, method: method as 'cash', txnRef: ref || null }), { success: 'Loan settled and closed', onSuccess: (r) => { onReceipt(r.receiptNo); onClose(); } });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 440 }}><DialogBody><DialogTitle>Early settlement</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        {!q.data ? <Spinner /> : <KV items={[['Outstanding principal', f.money(q.data.principal)], ['Service charge due', f.money(q.data.interestDue)], ['Accrued (current period)', f.money(q.data.interestAccrued)], ['Rebate (waived)', f.money(q.data.rebate)], ['Settlement amount', <Text key="t" weight="bold" size={500}>{f.money(q.data.total)}</Text>]]} />}
        <MethodPicker method={method} setMethod={setMethod} txnRef={ref} setTxnRef={setRef} />
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!q.data || m.isPending} onClick={() => m.mutate(undefined)}>Settle {q.data ? f.money(q.data.total) : ''}</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}

function RescheduleDialog({ loanId, onClose }: { loanId: string; onClose: () => void }) {
  const [n, setN] = React.useState('24');
  const [first, setFirst] = React.useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [reason, setReason] = React.useState('');
  const m = useM((a) => a.loans.reschedule({ id: loanId, installments: Number(n), firstDueOn: first, reason }), { success: 'Loan rescheduled', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 440 }}><DialogBody><DialogTitle>Reschedule loan</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="New number of installments"><Input type="number" value={n} onChange={(_, d) => setN(d.value)} min={1} max={260} /></Field>
        <Field label="First due date"><Input type="date" value={first} onChange={(_, d) => setFirst(d.value)} /></Field>
        <Field label="Reason" required><Input value={reason} onChange={(_, d) => setReason(d.value)} placeholder="e.g. Flood damage – income disrupted" /></Field>
        <Caption1>Outstanding principal is re-amortised; paid installments are kept in history.</Caption1>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={reason.length < 3 || m.isPending} onClick={() => m.mutate(undefined)}>Reschedule</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}
