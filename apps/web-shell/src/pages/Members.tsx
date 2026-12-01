import * as React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, Caption1, Dropdown, Option, Tab, TabList, Text, Title3, tokens, MessageBar, MessageBarBody, Field, Dialog, DialogSurface, DialogBody, DialogTitle, DialogContent, DialogActions, Badge } from '@fluentui/react-components';
import { PersonAdd20Regular, Edit20Regular, Money20Regular, Savings20Regular, ArrowSwap20Regular, PersonDelete20Regular, Camera20Regular, Save20Regular, Print20Regular, Call20Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { DataGrid, Card, StatusBadge, EmptyState, Skeleton, type GridColumn } from '@microflow/ui';
import { districtNames, isValidNid, normalizeMobile, unionsOf, upazilasOf, mobileOperator, toBanglaCalendar } from '@microflow/core';
import { Page, Avatar, Money, KV, useGridFmt, useExporter, useLetterhead } from '../components/common';
import { TextF, SelectF, NumberF, MoneyF, FormGrid } from '../components/fields';
import { DocumentsPanel } from '../components/Documents';
import { useQ, useM, api, useDraft, useIsMobile } from '../state/hooks';
import { useCan } from '../state/store';
import { useFmt } from '../state/format';
import { takePhoto } from '../platform/native';
import { confirmDialog } from '../components/feedback';
import { outputDocument, wrap, esc } from '../print/print';

type MemberRow = Awaited<ReturnType<ReturnType<typeof api>['members']['list']>>[number];

export function MembersPage() {
  const nav = useNavigate();
  const can = useCan();
  const { t } = useTranslation();
  const [sp, setSp] = useSearchParams();
  const samityId = sp.get('samity') ?? undefined;
  const status = sp.get('status') ?? 'active';
  const samities = useQ(['samity-options'], (a) => a.samity.options());
  const q = useQ(['members', samityId, status], (a) => a.members.list({ samityId, status: status === 'all' ? undefined : status }));
  const fmt = useGridFmt();
  const exporter = useExporter('Member list');
  const cols: GridColumn<MemberRow>[] = [
    { key: 'member_no', label: 'Member no', width: 120, pin: true },
    { key: 'name', label: t('Name'), width: 220, render: (r) => <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Avatar name={r.name} size={24} />{r.name}</span> },
    { key: 'guardian_name', label: "Father/Husband", width: 170 },
    { key: 'samity', label: t('Samity'), width: 190 },
    { key: 'branch', label: t('Branch'), width: 150, hidden: true },
    { key: 'mobile', label: t('Mobile'), width: 140 },
    { key: 'nid', label: t('NID'), width: 150, hidden: true },
    { key: 'village', label: t('Village'), width: 150 },
    { key: 'occupation', label: t('Occupation'), width: 160 },
    { key: 'loan_outstanding', label: 'Loan outstanding', type: 'money', total: true },
    { key: 'savings_balance', label: t('Savings balance'), type: 'money', total: true },
    { key: 'admitted_on', label: 'Admitted', type: 'date' },
    { key: 'status', label: t('Status'), width: 100, render: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <Page title="Members" subtitle={`${q.data?.length ?? '…'} members`} fill actions={[
      ...(can('members', 'create') ? [{ key: 'new', label: 'New member', icon: <PersonAdd20Regular />, primary: true, hotkey: 'Ctrl+N', onClick: () => nav('/members/new') }] : []),
    ]}>
      <div style={{ flex: 1, minHeight: 420, display: 'flex' }}>
        <DataGrid gridKey="members" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onRowClick={(r) => nav(`/members/${r.id}`)} onExport={exporter}
          toolbar={<>
            <Dropdown size="small" placeholder="All samities" value={samities.data?.find((s) => s.id === samityId)?.name ?? 'All samities'} onOptionSelect={(_, d) => { const n = new URLSearchParams(sp); if (d.optionValue) n.set('samity', d.optionValue); else n.delete('samity'); setSp(n); }} style={{ minWidth: 180 }}>
              <Option value="">All samities</Option>
              {(samities.data ?? []).map((s) => <Option key={s.id} value={s.id}>{s.name}</Option>)}
            </Dropdown>
            <Dropdown size="small" value={status} onOptionSelect={(_, d) => { const n = new URLSearchParams(sp); n.set('status', d.optionValue!); setSp(n); }} style={{ minWidth: 110 }}>
              {['active', 'dropout', 'inactive', 'all'].map((s) => <Option key={s} value={s}>{s}</Option>)}
            </Dropdown>
          </>}
          mobileCard={(r) => (
            <Card padding={12}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <Avatar name={r.name} size={40} />
                <div style={{ flex: 1, minWidth: 0 }}><Text weight="semibold" block truncate wrap={false}>{r.name}</Text><Caption1>{r.member_no} · {r.samity}</Caption1></div>
                <div style={{ textAlign: 'right' }}><Money v={r.loan_outstanding} strong /><br /><Caption1>Sav <Money v={r.savings_balance} /></Caption1></div>
              </div>
            </Card>
          )} />
      </div>
    </Page>
  );
}

export function MemberDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const can = useCan();
  const f = useFmt();
  const { t } = useTranslation();
  const lh = useLetterhead();
  const q = useQ(['member', id], (a) => a.members.get({ id: id! }));
  const [tab, setTab] = React.useState('overview');
  const [transfer, setTransfer] = React.useState(false);
  const setStatus = useM((a, x: { status: 'dropout' | 'active'; reason: string }) => a.members.setStatus({ memberId: id, ...x }), { success: 'Status updated' });
  if (q.isLoading) return <Page title="…"><Skeleton h={200} /></Page>;
  if (!q.data) return <Page title="Member"><EmptyState title="Member not found" /></Page>;
  const { member: m, loans, savings, history, transfers } = q.data;
  const active = loans.find((l) => l.status === 'disbursed');
  const printProfile = () => outputDocument(wrap(`<h2>Member Profile · সদস্য প্রোফাইল</h2><div class="meta">${[['Member no', m.member_no], ['Name', `${m.name} ${m.name_bn ? '(' + m.name_bn + ')' : ''}`], ["Father/Husband", m.guardian_name], ['Mother', m.mother_name], ['Date of birth', f.date(m.dob)], ['NID', m.nid], ['Mobile', m.mobile], ['Address', `${m.village}, ${m.union_name ?? ''}, ${m.upazila}, ${m.district}`], ['Samity', m.samity], ['Branch', m.branch], ['Occupation', m.occupation], ['Admitted', f.date(m.admitted_on)], ['Nominee', `${m.nominee_name} (${m.nominee_relation})`]].map(([k, v]) => `<div><span>${esc(k)}:</span> ${esc(v)}</div>`).join('')}</div><h3>Loans</h3><table><thead><tr><th>Loan</th><th>Cycle</th><th>Status</th><th class="n">Principal</th><th class="n">Outstanding</th></tr></thead><tbody>${loans.map((l) => `<tr><td>${esc(l.loan_no)}</td><td>${l.cycle}</td><td>${esc(l.status)}</td><td class="n">${f.money2(l.principal || l.applied_amount)}</td><td class="n">${f.money2(l.outstanding_principal)}</td></tr>`).join('')}</tbody></table><h3>Savings</h3><table><tbody>${savings.map((s) => `<tr><td>${esc(s.account_no)}</td><td>${esc(s.product)}</td><td class="n">${f.money2(s.balance)}</td></tr>`).join('')}</tbody></table>`, lh, { title: `Member ${m.member_no}` }), { fileName: `member-${m.member_no}`, mode: 'pdf' });
  return (
    <Page back title={m.name} subtitle={`${m.member_no} · ${m.samity} · ${m.branch}`} actions={[
      ...(can('loans', 'create') && m.status === 'active' ? [{ key: 'loan', label: 'New loan', icon: <Money20Regular />, primary: true, onClick: () => nav(`/loans/new?member=${m.id}`) }] : []),
      ...(can('members', 'edit') ? [{ key: 'edit', label: 'Edit', icon: <Edit20Regular />, onClick: () => nav(`/members/${m.id}/edit`) }, { key: 'tr', label: 'Transfer', icon: <ArrowSwap20Regular />, onClick: () => setTransfer(true) }] : []),
      ...(can('members', 'edit') && m.status === 'active' ? [{ key: 'drop', label: 'Dropout', icon: <PersonDelete20Regular />, danger: true, onClick: async () => { const r = await confirmDialog({ title: `Mark ${m.name} as dropout?`, body: 'Member must have no active loan and zero savings balance.', input: 'Reason', danger: true, confirm: 'Mark dropout' }); if (r) setStatus.mutate({ status: 'dropout', reason: r }); } }] : []),
      ...(can('members', 'edit') && m.status !== 'active' ? [{ key: 'react', label: 'Re-activate', onClick: async () => { const r = await confirmDialog({ title: 'Re-activate member?', input: 'Reason' }); if (r) setStatus.mutate({ status: 'active', reason: r }); } }] : []),
      ...(can('members', 'print') ? [{ key: 'print', label: 'Print', icon: <Print20Regular />, hotkey: 'Ctrl+P', onClick: printProfile }] : []),
    ]}>
      <Card>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <Avatar name={m.name} photo={m.photo} size={72} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <Title3>{m.name} {m.name_bn && <Text weight="regular" style={{ color: tokens.colorNeutralForeground3 }}>· {m.name_bn}</Text>}</Title3>
            <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}><StatusBadge status={m.status} /><Badge appearance="outline">{m.occupation}</Badge>{active && <Badge color={active.days_overdue > 0 ? 'danger' : 'success'} appearance="tint">{active.days_overdue > 0 ? `${active.days_overdue} days overdue` : 'Regular payer'}</Badge>}</div>
            <Caption1 style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}><Call20Regular /> {m.mobile} {m.mobile && !m.mobile.includes('•') && <>· {mobileOperator(m.mobile)}</>}</Caption1>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, auto)', gap: '4px 24px' }}>
            <Caption1>Loan outstanding</Caption1><Caption1>Savings</Caption1><Caption1>Cycles</Caption1>
            <Text weight="semibold" size={500}><Money v={loans.filter((l) => l.status === 'disbursed').reduce((s, l) => s + l.outstanding_principal + l.outstanding_interest, 0)} /></Text>
            <Text weight="semibold" size={500}><Money v={savings.reduce((s, a) => s + a.balance, 0)} /></Text>
            <Text weight="semibold" size={500}>{loans.filter((l) => ['disbursed', 'closed'].includes(l.status)).length}</Text>
          </div>
        </div>
      </Card>
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as string)}>
        <Tab value="overview">{t('Overview')}</Tab><Tab value="loans">{t('Loans')} ({loans.length})</Tab><Tab value="savings">{t('Savings')} ({savings.length})</Tab><Tab value="docs">{t('Documents')}</Tab><Tab value="history">{t('History')}</Tab>
      </TabList>
      {tab === 'overview' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 12 }}>
          <Card title={t('Personal')}><KV items={[["Father's / Husband's name", `${m.guardian_name} (${m.guardian_relation})`], ['Mother', m.mother_name], ['Date of birth', `${f.date(m.dob)}`], ['NID', m.nid], ['Gender', m.gender === 'F' ? 'Female' : m.gender === 'M' ? 'Male' : 'Other'], ['Marital status', m.marital_status], ['Education', m.education], ['Religion', m.religion], ['Admitted', `${f.date(m.admitted_on)} · ${toBanglaCalendar(m.admitted_on).label}`]]} /></Card>
          <Card title={t('Address')}><KV items={[['Village', m.village], ['Union', m.union_name], ['Upazila', m.upazila], ['District', m.district], ['Division', m.division], ['Meeting day', f.day(m.meeting_day)]]} /></Card>
          <Card title={t('Household')}><KV items={[['Occupation', m.occupation], ['Monthly income', m.monthly_income !== null ? <Money v={m.monthly_income} /> : '•••'], ['Household size', m.household_size], ['Earning members', m.earning_members], ['House type', m.house_type], ['Land (decimal)', m.land_decimal]]} /></Card>
          <Card title={t('Nominee')}><KV items={[['Name', m.nominee_name], ['Relation', m.nominee_relation], ['NID', m.nominee_nid], ['Mobile', m.nominee_mobile]]} /></Card>
        </div>
      )}
      {tab === 'loans' && (
        <Card padding={0}>
          {loans.length === 0 ? <EmptyState title="No loans yet" action={can('loans', 'create') ? 'Apply for loan' : undefined} onAction={() => nav(`/loans/new?member=${m.id}`)} /> : loans.map((l) => (
            <div key={l.id} onClick={() => nav(`/loans/${l.id}`)} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '12px 16px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: 'pointer' }}>
              <Badge shape="circular" appearance="tint">C{l.cycle}</Badge>
              <div style={{ flex: 1 }}><Text weight="semibold" block>{l.loan_no} · {l.product}</Text><Caption1>{l.purpose} · {f.date(l.disbursed_on ?? l.applied_on)}</Caption1></div>
              <div style={{ textAlign: 'right' }}><Money v={l.principal || l.applied_amount} strong /><br /><Caption1>Bal. <Money v={l.outstanding_principal} /></Caption1></div>
              <StatusBadge status={l.status} />
            </div>
          ))}
        </Card>
      )}
      {tab === 'savings' && (
        <Card padding={0}>
          {savings.map((s) => (
            <div key={s.id} onClick={() => nav(`/savings/${s.id}`)} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '12px 16px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: 'pointer' }}>
              <Savings20Regular />
              <div style={{ flex: 1 }}><Text weight="semibold" block>{s.account_no}</Text><Caption1>{s.product}</Caption1></div>
              <Money v={s.balance} strong /><StatusBadge status={s.status} />
            </div>
          ))}
          {can('savings', 'create') && <div style={{ padding: 12 }}><Button onClick={() => nav(`/savings?open=${m.id}`)} icon={<Savings20Regular />}>Open savings account</Button></div>}
        </Card>
      )}
      {tab === 'docs' && <Card><DocumentsPanel entityType="member" entityId={m.id} /></Card>}
      {tab === 'history' && (
        <Card>
          {[...history.map((h) => ({ at: h.at, text: `${h.from_status ?? '—'} → ${h.to_status}: ${h.note ?? ''}` })), ...transfers.map((x) => ({ at: x.transfer_date, text: `Transferred ${x.from_samity} → ${x.to_samity}: ${x.reason ?? ''}` }))].sort((a, b) => (a.at < b.at ? 1 : -1)).map((h, i) => (
            <div key={i} style={{ display: 'flex', gap: 12, padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}><Caption1 style={{ width: 110 }}>{f.date(h.at.slice(0, 10))}</Caption1><Text>{h.text}</Text></div>
          ))}
        </Card>
      )}
      <TransferDialog open={transfer} onClose={() => setTransfer(false)} memberId={m.id} current={m.samity_id} />
    </Page>
  );
}

function TransferDialog({ open, onClose, memberId, current }: { open: boolean; onClose: () => void; memberId: string; current: string }) {
  const samities = useQ(['samity-options'], (a) => a.samity.options());
  const [to, setTo] = React.useState('');
  const [reason, setReason] = React.useState('');
  const m = useM((a) => a.members.transfer({ memberId, toSamityId: to, reason }), { success: 'Member transferred', onSuccess: onClose });
  return (
    <Dialog open={open} onOpenChange={(_, d) => !d.open && onClose()}>
      <DialogSurface style={{ maxWidth: 460 }}><DialogBody><DialogTitle>Transfer member</DialogTitle>
        <DialogContent style={{ display: 'grid', gap: 12 }}>
          <Field label="To samity" required><Dropdown value={samities.data?.find((s) => s.id === to)?.name ?? ''} onOptionSelect={(_, d) => setTo(d.optionValue!)}>{(samities.data ?? []).filter((s) => s.id !== current).map((s) => <Option key={s.id} value={s.id} text={s.name}>{s.name} · {s.branch}</Option>)}</Dropdown></Field>
          <Field label="Reason" required><textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} style={{ fontFamily: 'inherit', padding: 8, borderRadius: 4 }} /></Field>
          <Caption1>Active loans and savings accounts move with the member.</Caption1>
        </DialogContent>
        <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!to || reason.length < 3 || m.isPending} onClick={() => m.mutate(undefined)}>Transfer</Button></DialogActions>
      </DialogBody></DialogSurface>
    </Dialog>
  );
}

const schema = z.object({
  samity_id: z.string().min(1, 'Select a samity'), name: z.string().trim().min(3, 'Enter full name'), name_bn: z.string().optional().nullable(), guardian_name: z.string().trim().min(3, 'Required'),
  guardian_relation: z.enum(['husband', 'father']), mother_name: z.string().optional().nullable(), gender: z.enum(['F', 'M', 'O']), dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select date of birth'),
  nid: z.string().refine(isValidNid, 'NID must be 10, 13 or 17 digits'), mobile: z.string().refine((v) => !!normalizeMobile(v), 'Mobile must be 01XXXXXXXXX'), district: z.string().min(1, 'Required'),
  upazila: z.string().min(1, 'Required'), union_name: z.string().optional().nullable(), village: z.string().min(2, 'Required'), occupation: z.string().min(2, 'Required'), monthly_income: z.number().nullable().optional(),
  household_size: z.number().nullable().optional(), earning_members: z.number().nullable().optional(), house_type: z.string().optional().nullable(), land_decimal: z.number().nullable().optional(), education: z.string().optional().nullable(),
  marital_status: z.string().optional().nullable(), religion: z.string().optional().nullable(), nominee_name: z.string().min(3, 'Required'), nominee_relation: z.string().min(2, 'Required'), nominee_nid: z.string().optional().nullable(),
  nominee_mobile: z.string().optional().nullable(), photo: z.string().optional().nullable(), address: z.string().optional().nullable(),
});
type F = z.infer<typeof schema>;
const blank: F = { samity_id: '', name: '', name_bn: '', guardian_name: '', guardian_relation: 'husband', mother_name: '', gender: 'F', dob: '', nid: '', mobile: '', district: '', upazila: '', union_name: '', village: '', occupation: '', monthly_income: null, household_size: null, earning_members: null, house_type: 'Tin-shed', land_decimal: null, education: '', marital_status: 'Married', religion: 'Islam', nominee_name: '', nominee_relation: '', nominee_nid: '', nominee_mobile: '', photo: null, address: '' };

export function MemberFormPage() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const mobile = useIsMobile();
  const { t } = useTranslation();
  const existing = useQ(['member', id], (a) => a.members.get({ id: id! }), { enabled: !!id });
  const samities = useQ(['samity-options'], (a) => a.samity.options());
  const { control, handleSubmit, reset, setValue, formState } = useForm<F>({ resolver: zodResolver(schema), defaultValues: { ...blank, samity_id: sp.get('samity') ?? '' } });
  const values = useWatch({ control }) as F;
  const clearDraft = useDraft(id ? `member-${id}` : 'member-new', values, (v) => reset(v), !id);
  React.useEffect(() => {
    if (existing.data) reset({ ...blank, ...(existing.data.member as unknown as F), monthly_income: existing.data.member.monthly_income });
  }, [existing.data, reset]);
  React.useEffect(() => {
    if (id || !values.samity_id) return;
    const s = samities.data?.find((x) => x.id === values.samity_id);
    if (s && !values.district) {
      setValue('district', s.district ?? '');
      setValue('upazila', s.upazila ?? '');
      setValue('union_name', s.union_name ?? '');
      setValue('village', s.village ?? '');
    }
  }, [values.samity_id, samities.data, id, setValue, values.district]);
  const [dupes, setDupes] = React.useState<{ name: string; member_no: string; samity: string; reason: string }[]>([]);
  React.useEffect(() => {
    const t0 = setTimeout(() => {
      if ((values.nid && isValidNid(values.nid)) || (values.mobile && normalizeMobile(values.mobile))) void api().members.checkDuplicates({ nid: values.nid, mobile: values.mobile, name: values.name, excludeId: id }).then(setDupes).catch(() => undefined);
    }, 400);
    return () => clearTimeout(t0);
  }, [values.nid, values.mobile, values.name, id]);
  const save = useM((a, v: F & { allowDuplicate?: boolean }) => a.members.save({ ...v, id }), { success: id ? 'Member updated' : 'Member admitted', onSuccess: (newId) => { clearDraft(); nav(`/members/${newId}`, { replace: true }); } });
  const submit = handleSubmit((v) => save.mutate({ ...v, allowDuplicate: dupes.length > 0 }));
  React.useEffect(() => {
    const on = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); void submit(); } };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [submit]);
  React.useEffect(() => {
    const on = (e: BeforeUnloadEvent) => { if (formState.isDirty && !save.isSuccess) e.preventDefault(); };
    window.addEventListener('beforeunload', on);
    return () => window.removeEventListener('beforeunload', on);
  }, [formState.isDirty, save.isSuccess]);
  const ups = upazilasOf(values.district ?? '');
  const unions = unionsOf(values.district ?? '', values.upazila ?? '');
  const opt = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));
  return (
    <Page back title={id ? 'Edit member' : 'New member'} subtitle={id ? existing.data?.member.member_no : 'Admission form · draft autosaves'} actions={[{ key: 'save', label: 'Save', icon: <Save20Regular />, primary: true, hotkey: 'Ctrl+S', disabled: save.isPending, onClick: () => void submit() }]}>
      {dupes.length > 0 && <MessageBar layout="multiline" intent="warning"><MessageBarBody><b>Possible duplicate:</b> {dupes.map((d) => `${d.name} (${d.member_no}, ${d.samity}) – ${d.reason}`).join('; ')}. Saving will proceed anyway.</MessageBarBody></MessageBar>}
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <Card title={t('Personal')}>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 8 }}>
            <Avatar name={values.name || '?'} photo={values.photo} size={72} />
            <Button icon={<Camera20Regular />} onClick={async () => { const p = await takePhoto(); if (p) setValue('photo', p, { shouldDirty: true }); }}>{t('Take photo')}</Button>
            {values.photo && <Button appearance="subtle" onClick={() => setValue('photo', null)}>Remove</Button>}
          </div>
          <FormGrid cols={mobile ? 1 : 3}>
            <SelectF control={control} name="samity_id" label="Samity" required search options={(samities.data ?? []).map((s) => ({ value: s.id, label: `${s.name} · ${s.branch}` }))} />
            <TextF control={control} name="name" label="Name" required />
            <TextF control={control} name="name_bn" label="নাম (বাংলা)" />
            <TextF control={control} name="guardian_name" label="Father's / Husband's name" required />
            <SelectF control={control} name="guardian_relation" label="Relation" options={[{ value: 'husband', label: 'Husband' }, { value: 'father', label: 'Father' }]} />
            <TextF control={control} name="mother_name" label="Mother's name" />
            <SelectF control={control} name="gender" label="Gender" options={[{ value: 'F', label: 'Female' }, { value: 'M', label: 'Male' }, { value: 'O', label: 'Other' }]} />
            <TextF control={control} name="dob" label="Date of birth" type="date" required />
            <TextF control={control} name="nid" label="NID" required hint="10, 13 or 17 digits" />
            <TextF control={control} name="mobile" label="Mobile" required hint="01XXXXXXXXX" />
            <SelectF control={control} name="marital_status" label="Marital status" options={opt(['Married', 'Widow', 'Divorced', 'Unmarried'])} />
            <SelectF control={control} name="education" label="Education" options={opt(['None', 'Can sign only', 'Primary', 'SSC', 'HSC', 'Graduate'])} />
          </FormGrid>
        </Card>
        <Card title={t('Address')}>
          <FormGrid cols={3}>
            <SelectF control={control} name="district" label="District" required search options={opt(districtNames())} />
            {ups.length ? <SelectF control={control} name="upazila" label="Upazila" required options={opt(ups)} /> : <TextF control={control} name="upazila" label="Upazila" required />}
            {unions.length ? <SelectF control={control} name="union_name" label="Union" options={opt(unions)} /> : <TextF control={control} name="union_name" label="Union" />}
            <TextF control={control} name="village" label="Village" required />
            <TextF control={control} name="address" label="House / para" />
            <SelectF control={control} name="religion" label="Religion" options={opt(['Islam', 'Hinduism', 'Buddhism', 'Christianity', 'Other'])} />
          </FormGrid>
        </Card>
        <Card title={t('Household')}>
          <FormGrid cols={3}>
            <TextF control={control} name="occupation" label="Occupation" required />
            <MoneyF control={control} name="monthly_income" label="Monthly household income" />
            <NumberF control={control} name="household_size" label="Household size" min={1} max={30} />
            <NumberF control={control} name="earning_members" label="Earning members" min={0} max={20} />
            <SelectF control={control} name="house_type" label="House type" options={opt(['Tin-shed', 'Semi-pucca', 'Mud', 'Pucca'])} />
            <NumberF control={control} name="land_decimal" label="Land (decimal)" min={0} />
          </FormGrid>
        </Card>
        <Card title={t('Nominee')}>
          <FormGrid cols={3}>
            <TextF control={control} name="nominee_name" label="Nominee name" required />
            <TextF control={control} name="nominee_relation" label="Relation" required />
            <TextF control={control} name="nominee_nid" label="Nominee NID" />
            <TextF control={control} name="nominee_mobile" label="Nominee mobile" />
          </FormGrid>
        </Card>
        {Object.keys(formState.errors).length > 0 && <MessageBar layout="multiline" intent="error"><MessageBarBody>Please fix {Object.keys(formState.errors).length} field(s) highlighted above.</MessageBarBody></MessageBar>}
        <div style={{ display: 'flex', gap: 8 }}><Button appearance="primary" type="submit" disabled={save.isPending} icon={<Save20Regular />}>{t('Save')}</Button><Button onClick={() => { clearDraft(); nav(-1); }}>{t('Cancel')}</Button></div>
      </form>
    </Page>
  );
}
