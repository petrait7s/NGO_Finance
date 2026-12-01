import * as React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Button, Caption1, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Dropdown, Field, Input, Option, Text, tokens, TabList, Tab, Textarea } from '@fluentui/react-components';
import { Add20Regular, Edit20Regular, ArrowSwap20Regular, Save20Regular, Print20Regular, Calculator20Regular, Checkmark20Regular, Dismiss20Regular, Money20Regular } from '@fluentui/react-icons';
import { DataGrid, Card, Grid, Kpi, StatusBadge, Skeleton, type GridColumn } from '@microflow/ui';
import { Page, Avatar, KV, useGridFmt, useExporter, useLetterhead } from '../components/common';
import { TextF, SelectF, MoneyF, NumberF, FormGrid, MoneyInput } from '../components/fields';
import { DocumentsPanel } from '../components/Documents';
import { useQ, useM, api } from '../state/hooks';
import { useCan } from '../state/store';
import { useFmt } from '../state/format';
import { confirmDialog } from '../components/feedback';
import { outputDocument } from '../print/print';
import { payslipHtml } from '../print/templates';

type St = Awaited<ReturnType<ReturnType<typeof api>['hr']['staff']>>[number];

export function StaffPage() {
  const nav = useNavigate();
  const can = useCan();
  const q = useQ(['staff'], (a) => a.hr.staff({}));
  const fmt = useGridFmt();
  const exporter = useExporter('Staff list');
  const [edit, setEdit] = React.useState(false);
  const cols: GridColumn<St>[] = [
    { key: 'staff_no', label: 'ID', width: 100, pin: true }, { key: 'name', label: 'Name', width: 220, render: (r) => <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Avatar name={r.name} photo={r.photo} size={24} />{r.name}</span> },
    { key: 'designation', label: 'Designation', width: 190 }, { key: 'unit', label: 'Posting', width: 180 }, { key: 'username', label: 'User', width: 140 }, { key: 'mobile', label: 'Mobile', width: 140 },
    { key: 'joined_on', label: 'Joined', type: 'date' }, { key: 'basic_salary', label: 'Basic', type: 'money', total: true }, { key: 'status', label: 'Status', width: 90, render: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <Page title="Staff" subtitle={`${q.data?.length ?? '…'} staff`} fill actions={can('hr', 'create') ? [{ key: 'new', label: 'New staff', icon: <Add20Regular />, primary: true, onClick: () => setEdit(true) }] : []}>
      <div style={{ flex: 1, minHeight: 400, display: 'flex' }}>
        <DataGrid gridKey="staff" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onRowClick={(r) => nav(`/hr/staff/${r.id}`)} onExport={exporter} mobileCard={(r) => <Card padding={12}><div style={{ display: 'flex', gap: 10 }}><Avatar name={r.name} size={36} /><div><Text weight="semibold" block>{r.name}</Text><Caption1>{r.designation} · {r.unit}</Caption1></div></div></Card>} />
      </div>
      {edit && <StaffDialog onClose={() => setEdit(false)} />}
    </Page>
  );
}

function StaffDialog({ staff, onClose }: { staff?: St; onClose: () => void }) {
  const units = useQ(['branches-all'], (a) => a.org.units());
  const { control, handleSubmit } = useForm({ defaultValues: { name: staff?.name ?? '', name_bn: staff?.name_bn ?? '', designation: staff?.designation ?? 'Field Officer (Credit)', org_unit_id: staff?.org_unit_id ?? '', joined_on: staff?.joined_on ?? new Date().toISOString().slice(0, 10), mobile: staff?.mobile ?? '', nid: staff?.nid ?? '', gender: staff?.gender ?? 'M', basic_salary: staff?.basic_salary ?? 2000000, house_rent: staff?.house_rent ?? 800000, medical: staff?.medical ?? 150000, conveyance: staff?.conveyance ?? 100000, pf: (staff?.pf_bp ?? 1000) / 100, tax: (staff?.tax_bp ?? 0) / 100, bank_account: staff?.bank_account ?? '', blood_group: staff?.blood_group ?? '', address: staff?.address ?? '' } });
  const save = useM((a, v: Record<string, unknown>) => a.hr.saveStaff({ ...v, id: staff?.id, pf_bp: Math.round(Number(v.pf) * 100), tax_bp: Math.round(Number(v.tax) * 100), pf: undefined, tax: undefined }), { success: 'Staff saved', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 760 }}><form onSubmit={handleSubmit((v) => save.mutate(v))}><DialogBody><DialogTitle>{staff ? 'Edit staff' : 'New staff'}</DialogTitle>
      <DialogContent><FormGrid cols={3}>
        <TextF control={control} name="name" label="Name" required /><TextF control={control} name="name_bn" label="নাম (বাংলা)" /><TextF control={control} name="designation" label="Designation" required />
        <SelectF control={control} name="org_unit_id" label="Posting" required disabled={!!staff} options={(units.data ?? []).map((u) => ({ value: u.id, label: u.name }))} />
        <TextF control={control} name="joined_on" label="Joined" type="date" /><TextF control={control} name="mobile" label="Mobile" /><TextF control={control} name="nid" label="NID" />
        <SelectF control={control} name="gender" label="Gender" options={[{ value: 'M', label: 'Male' }, { value: 'F', label: 'Female' }]} />
        <MoneyF control={control} name="basic_salary" label="Basic salary" /><MoneyF control={control} name="house_rent" label="House rent" /><MoneyF control={control} name="medical" label="Medical" /><MoneyF control={control} name="conveyance" label="Conveyance" />
        <NumberF control={control} name="pf" label="PF % of basic" /><NumberF control={control} name="tax" label="Tax % (TDS)" /><TextF control={control} name="bank_account" label="Bank account" /><TextF control={control} name="blood_group" label="Blood group" />
      </FormGrid></DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" type="submit" icon={<Save20Regular />} disabled={save.isPending}>Save</Button></DialogActions>
    </DialogBody></form></DialogSurface></Dialog>
  );
}

export function StaffDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const f = useFmt();
  const nav = useNavigate();
  const q = useQ(['staff-detail', id], (a) => a.hr.staffDetail({ id: id! }));
  const units = useQ(['branches-all'], (a) => a.org.units());
  const [tab, setTab] = React.useState('profile');
  const [dlg, setDlg] = React.useState<null | 'edit' | 'transfer' | 'advance'>(null);
  if (!q.data) return <Page title="…"><Skeleton h={240} /></Page>;
  const { staff: s, postings, leaves, advances, payslips, attendance } = q.data;
  return (
    <Page back title={s.name} subtitle={`${s.staff_no} · ${s.designation} · ${s.unit}`} actions={[
      ...(can('hr', 'edit') ? [{ key: 'edit', label: 'Edit', icon: <Edit20Regular />, onClick: () => setDlg('edit') }, { key: 'tr', label: 'Transfer', icon: <ArrowSwap20Regular />, onClick: () => setDlg('transfer') }] : []),
      ...(can('payroll', 'create') ? [{ key: 'adv', label: 'Salary advance', icon: <Money20Regular />, onClick: () => setDlg('advance') }] : []),
    ]}>
      <Grid min={170}>
        <Kpi label="Gross salary" value={q.data.salaryHidden ? '•••' : f.money(s.basic_salary + s.house_rent + s.medical + s.conveyance)} />
        <Kpi label="Present (30 days)" value={f.num(Number(attendance.find((a) => a.status === 'present')?.n ?? 0) + Number(attendance.find((a) => a.status === 'field')?.n ?? 0))} />
        <Kpi label="Leave pending" value={f.num(leaves.filter((l) => l.status === 'pending').length)} />
        <Kpi label="Advance balance" value={f.money(advances.reduce((x, a) => x + a.balance, 0))} />
      </Grid>
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as string)}><Tab value="profile">Profile</Tab><Tab value="postings">Postings</Tab><Tab value="leave">Leave</Tab><Tab value="payslips">Payslips</Tab><Tab value="docs">Documents</Tab></TabList>
      {tab === 'profile' && <Card><KV cols={3} items={[['Name', `${s.name} ${s.name_bn ? '· ' + s.name_bn : ''}`], ['Designation', s.designation], ['Posting', s.unit], ['Joined', f.date(s.joined_on)], ['Mobile', s.mobile], ['NID', s.nid ?? '•••'], ['Gender', s.gender], ['Blood group', s.blood_group], ['Bank account', s.bank_account], ['Basic', q.data.salaryHidden ? '•••' : f.money(s.basic_salary)], ['PF', `${s.pf_bp / 100}%`], ['Tax', `${s.tax_bp / 100}%`]]} /></Card>}
      {tab === 'postings' && <Card>{postings.map((p) => <div key={p.id} style={{ padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}><Text weight="semibold">{p.unit}</Text> <Caption1>{f.date(p.from_date)} → {p.to_date ? f.date(p.to_date) : 'present'} · {p.note}</Caption1></div>)}</Card>}
      {tab === 'leave' && <Card>{leaves.length === 0 ? <Caption1>No leave records</Caption1> : leaves.map((l) => <div key={l.id} style={{ display: 'flex', gap: 8, padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}><div style={{ flex: 1 }}><Text>{l.leave_type} · {l.days} days</Text><br /><Caption1>{f.date(l.from_date)} – {f.date(l.to_date)} · {l.reason}</Caption1></div><StatusBadge status={l.status} /></div>)}</Card>}
      {tab === 'payslips' && <Card>{payslips.length === 0 ? <Caption1>{q.data.salaryHidden ? 'Salary information hidden for your role' : 'No payslips'}</Caption1> : payslips.map((p) => <div key={p.id} style={{ display: 'flex', gap: 8, padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, alignItems: 'center', cursor: 'pointer' }} onClick={() => nav(`/hr/payroll/${p.run_id}`)}><Text style={{ flex: 1 }}>{f.month(p.month)}</Text><Text>Net {f.money(p.net)}</Text><StatusBadge status={p.run_status} /></div>)}</Card>}
      {tab === 'docs' && <Card><DocumentsPanel entityType="staff" entityId={s.id} /></Card>}
      {dlg === 'edit' && <StaffDialog staff={s as unknown as St} onClose={() => setDlg(null)} />}
      {dlg === 'transfer' && <TransferDialog staffId={s.id} units={(units.data ?? []).filter((u) => u.id !== s.org_unit_id)} onClose={() => setDlg(null)} />}
      {dlg === 'advance' && <AdvanceDialog staffId={s.id} onClose={() => setDlg(null)} />}
    </Page>
  );
}

function TransferDialog({ staffId, units, onClose }: { staffId: string; units: { id: string; name: string }[]; onClose: () => void }) {
  const [to, setTo] = React.useState('');
  const [date, setDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = React.useState('');
  const m = useM((a) => a.hr.transfer({ staffId, toUnitId: to, date, note }), { success: 'Staff transferred', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 420 }}><DialogBody><DialogTitle>Transfer staff</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="New posting" required><Dropdown value={units.find((u) => u.id === to)?.name ?? ''} onOptionSelect={(_, d) => setTo(d.optionValue!)}>{units.map((u) => <Option key={u.id} value={u.id}>{u.name}</Option>)}</Dropdown></Field>
        <Field label="Effective date"><Input type="date" value={date} onChange={(_, d) => setDate(d.value)} /></Field>
        <Field label="Order / note"><Input value={note} onChange={(_, d) => setNote(d.value)} /></Field>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!to || m.isPending} onClick={() => m.mutate(undefined)}>Transfer</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}
function AdvanceDialog({ staffId, onClose }: { staffId: string; onClose: () => void }) {
  const [amount, setAmount] = React.useState<number | null>(null);
  const [monthly, setMonthly] = React.useState<number | null>(null);
  const m = useM((a) => a.hr.addAdvance({ staffId, amount: amount!, monthly: monthly!, date: new Date().toISOString().slice(0, 10) }), { success: 'Advance paid and voucher posted', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 400 }}><DialogBody><DialogTitle>Salary advance</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}><MoneyInput label="Amount" value={amount} onChange={setAmount} /><MoneyInput label="Monthly deduction" value={monthly} onChange={setMonthly} /></DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!amount || !monthly || m.isPending} onClick={() => m.mutate(undefined)}>Pay advance</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}

const ATT: [string, string][] = [['present', 'P'], ['late', 'L'], ['field', 'F'], ['leave', 'Lv'], ['absent', 'A']];
export function AttendancePage() {
  const can = useCan();
  const f = useFmt();
  const [tab, setTab] = React.useState('attendance');
  const [date, setDate] = React.useState(new Date().toISOString().slice(0, 10));
  const q = useQ(['attendance', date], (a) => a.hr.attendance({ date }));
  const leaves = useQ(['leaves'], (a) => a.hr.leaves({}));
  const staff = useQ(['staff'], (a) => a.hr.staff({}));
  const [marks, setMarks] = React.useState<Record<string, string>>({});
  React.useEffect(() => setMarks({}), [date]);
  const save = useM((a) => a.hr.markAttendance({ date, entries: Object.entries(marks).map(([staffId, status]) => ({ staffId, status: status as 'present' })) }), { success: 'Attendance saved', onSuccess: () => setMarks({}) });
  const decide = useM((a, x: { id: string; approve: boolean }) => a.hr.decideLeave(x), { success: 'Leave decided' });
  const [req, setReq] = React.useState(false);
  return (
    <Page title="Attendance & Leave" actions={tab === 'attendance' && can('attendance', 'create') ? [{ key: 'save', label: `Save (${Object.keys(marks).length})`, icon: <Save20Regular />, primary: true, disabled: !Object.keys(marks).length || save.isPending, onClick: () => save.mutate(undefined) }] : tab === 'leave' && can('attendance', 'create') ? [{ key: 'req', label: 'Request leave', icon: <Add20Regular />, primary: true, onClick: () => setReq(true) }] : []}>
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as string)}><Tab value="attendance">Daily attendance</Tab><Tab value="leave">Leave ({(leaves.data ?? []).filter((l) => l.status === 'pending').length} pending)</Tab></TabList>
      {tab === 'attendance' && (
        <>
          <Field label="Date" style={{ maxWidth: 200 }}><Input type="date" value={date} onChange={(_, d) => setDate(d.value)} /></Field>
          <Card padding={0}>
            {(q.data ?? []).map((s) => {
              const cur = marks[s.id] ?? s.status ?? '';
              return (
                <div key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 14px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, flexWrap: 'wrap' }}>
                  <Avatar name={s.name} size={28} />
                  <div style={{ flex: 1, minWidth: 160 }}><Text block>{s.name}</Text><Caption1>{s.designation} · {s.unit}{s.in_time ? ` · in ${s.in_time}` : ''}</Caption1></div>
                  <div style={{ display: 'flex', gap: 4 }}>{ATT.map(([k, l]) => <Button key={k} size="small" disabled={!can('attendance', 'create')} appearance={cur === k ? 'primary' : 'secondary'} style={{ minWidth: 40 }} onClick={() => setMarks({ ...marks, [s.id]: k })} title={k}>{l}</Button>)}</div>
                </div>
              );
            })}
          </Card>
        </>
      )}
      {tab === 'leave' && (
        <Card padding={0}>
          {(leaves.data ?? []).map((l) => (
            <div key={l.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 14px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 200 }}><Text weight="semibold" block>{l.name} · {l.leave_type} ({l.days} d)</Text><Caption1>{l.unit} · {f.date(l.from_date)} – {f.date(l.to_date)} · {l.reason}</Caption1></div>
              <StatusBadge status={l.status} />
              {l.status === 'pending' && can('attendance', 'approve') && <><Button size="small" appearance="primary" icon={<Checkmark20Regular />} onClick={() => decide.mutate({ id: l.id, approve: true })}>Approve</Button><Button size="small" icon={<Dismiss20Regular />} onClick={() => decide.mutate({ id: l.id, approve: false })}>Reject</Button></>}
            </div>
          ))}
        </Card>
      )}
      {req && <LeaveDialog staff={staff.data ?? []} onClose={() => setReq(false)} />}
    </Page>
  );
}
function LeaveDialog({ staff, onClose }: { staff: St[]; onClose: () => void }) {
  const [v, setV] = React.useState({ staffId: '', type: 'casual', from: new Date().toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10), reason: '' });
  const m = useM((a) => a.hr.requestLeave({ ...v, type: v.type as 'casual' }), { success: 'Leave requested', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 440 }}><DialogBody><DialogTitle>Request leave</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="Staff" required><Dropdown value={staff.find((s) => s.id === v.staffId)?.name ?? ''} onOptionSelect={(_, d) => setV({ ...v, staffId: d.optionValue! })}>{staff.map((s) => <Option key={s.id} value={s.id}>{s.name}</Option>)}</Dropdown></Field>
        <Field label="Type"><Dropdown value={v.type} onOptionSelect={(_, d) => setV({ ...v, type: d.optionValue! })}>{['casual', 'sick', 'earned', 'maternity', 'unpaid'].map((t) => <Option key={t}>{t}</Option>)}</Dropdown></Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}><Field label="From"><Input type="date" value={v.from} onChange={(_, d) => setV({ ...v, from: d.value })} /></Field><Field label="To"><Input type="date" value={v.to} onChange={(_, d) => setV({ ...v, to: d.value })} /></Field></div>
        <Field label="Reason" required><Textarea value={v.reason} onChange={(_, d) => setV({ ...v, reason: d.value })} /></Field>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!v.staffId || v.reason.length < 3 || m.isPending} onClick={() => m.mutate(undefined)}>Submit</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}

export function PayrollPage() {
  const nav = useNavigate();
  const can = useCan();
  const f = useFmt();
  const q = useQ(['payroll-runs'], (a) => a.hr.payrollRuns());
  const [month, setMonth] = React.useState(new Date().toISOString().slice(0, 7));
  const gen = useM((a) => a.hr.generatePayroll({ month }), { success: 'Payroll generated (draft)', onSuccess: (id) => nav(`/hr/payroll/${id}`) });
  return (
    <Page title="Payroll" subtitle="Monthly salary with attendance, collection incentive, advances, PF and tax" actions={can('payroll', 'create') ? [{ key: 'gen', label: `Generate ${month}`, icon: <Calculator20Regular />, primary: true, disabled: gen.isPending, onClick: () => gen.mutate(undefined) }] : []}>
      {can('payroll', 'create') && <Field label="Month" style={{ maxWidth: 200 }}><Input type="month" value={month} onChange={(_, d) => setMonth(d.value)} /></Field>}
      {q.isLoading ? <Skeleton h={200} /> : (
        <Card padding={0}>
          {q.data!.map((r) => (
            <div key={r.id} onClick={() => nav(`/hr/payroll/${r.id}`)} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '12px 16px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: 'pointer', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 160 }}><Text weight="semibold" block>{f.month(r.month)}</Text><Caption1>{r.staff_count} staff{r.posted_at ? ` · posted ${f.time(r.posted_at)}` : ''}</Caption1></div>
              <div style={{ textAlign: 'right' }}><Caption1>Gross {f.money(r.total_gross)}</Caption1><br /><Text weight="semibold">Net {f.money(r.total_net)}</Text></div>
              <StatusBadge status={r.status} />
            </div>
          ))}
        </Card>
      )}
    </Page>
  );
}

export function PayrollRunPage() {
  const { id } = useParams();
  const can = useCan();
  const f = useFmt();
  const lh = useLetterhead();
  const q = useQ(['payroll-run', id], (a) => a.hr.payrollRun({ id: id! }));
  const post = useM((a) => a.hr.postPayroll({ id: id! }), { success: 'Payroll posted to ledger' });
  const regen = useM((a, month: string) => a.hr.generatePayroll({ month }), { success: 'Payroll recalculated' });
  const fmt = useGridFmt();
  const exporter = useExporter(`Payroll ${q.data?.run.month ?? ''}`);
  if (!q.data) return <Page title="…"><Skeleton h={240} /></Page>;
  const { run, slips } = q.data;
  type PS = (typeof slips)[number];
  const cols: GridColumn<PS>[] = [
    { key: 'staff_no', label: 'ID', width: 90 }, { key: 'name', label: 'Name', width: 200 }, { key: 'designation', label: 'Designation', width: 170 }, { key: 'unit', label: 'Posting', width: 160 },
    { key: 'present_days', label: 'Days', type: 'number', width: 60 }, { key: 'gross', label: 'Gross', type: 'money', total: true }, { key: 'incentive', label: 'Incentive', type: 'money', total: true },
    { key: 'advance_deduction', label: 'Advance', type: 'money', total: true }, { key: 'pf', label: 'PF', type: 'money', total: true }, { key: 'tax', label: 'Tax', type: 'money', total: true }, { key: 'other_deduction', label: 'Absence', type: 'money', total: true },
    { key: 'net', label: 'Net pay', type: 'money', total: true }, { key: 'slip', label: '', width: 70, render: (r) => <Button size="small" appearance="subtle" icon={<Print20Regular />} onClick={(e) => { e.stopPropagation(); void outputDocument(payslipHtml(r, f.month(run.month), lh), { fileName: `payslip-${r.staff_no}-${run.month}`, mode: 'pdf' }); }} aria-label="Payslip" /> },
  ];
  return (
    <Page back title={`Payroll – ${f.month(run.month)}`} subtitle={`${slips.length} staff`} fill actions={[
      ...(run.status === 'draft' && can('payroll', 'approve') ? [{ key: 'post', label: 'Post payroll', icon: <Checkmark20Regular />, primary: true, onClick: async () => { if ((await confirmDialog({ title: `Post payroll ${f.money(run.total_net)}?`, body: 'Posts salary vouchers per branch and recovers advances. Cannot be undone except by reversing vouchers.' })) !== false) post.mutate(undefined); } }] : []),
      ...(run.status === 'draft' && can('payroll', 'create') ? [{ key: 'regen', label: 'Recalculate', icon: <Calculator20Regular />, onClick: () => regen.mutate(run.month) }] : []),
    ]}>
      <Grid min={170}><Kpi label="Gross" value={f.money(run.total_gross)} /><Kpi label="Deductions" value={f.money(run.total_deduction)} /><Kpi label="Net payable" value={f.money(run.total_net)} /><Kpi label="Status" value={<StatusBadge status={run.status} />} /></Grid>
      <div style={{ flex: 1, minHeight: 400, display: 'flex' }}><DataGrid gridKey="payslips" rows={slips} columns={cols} fmt={fmt} onExport={exporter} /></div>
    </Page>
  );
}
