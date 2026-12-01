import * as React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm, useFieldArray } from 'react-hook-form';
import { Button, Caption1, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Dropdown, Field, Input, Option, Text, tokens, TabList, Tab, Textarea, Combobox } from '@fluentui/react-components';
import { Add20Regular, Edit20Regular, Print20Regular, MoneyHand20Regular, Receipt20Regular, PeopleAdd20Regular, CalendarAdd20Regular, Target20Regular, DocumentTable20Regular, Delete20Regular, Camera20Regular } from '@fluentui/react-icons';
import { DataGrid, Card, Grid, Kpi, StatusBadge, Skeleton, Progress, EmptyState, Chart, type GridColumn } from '@microflow/ui';
import { Page, KV, useGridFmt, useExporter, useLetterhead } from '../components/common';
import { TextF, SelectF, MoneyF, FormGrid, MoneyInput } from '../components/fields';
import { DocumentsPanel } from '../components/Documents';
import { useQ, useM, api, useDebounced } from '../state/hooks';
import { useApp, useCan } from '../state/store';
import { useFmt } from '../state/format';
import { outputDocument } from '../print/print';
import { donorReportHtml } from '../print/templates';
import { exportTable } from '../print/export';
import { takePhoto } from '../platform/native';

export function ProjectsPage() {
  const nav = useNavigate();
  const can = useCan();
  const f = useFmt();
  const q = useQ(['projects'], (a) => a.grants.projects());
  const [edit, setEdit] = React.useState(false);
  const total = (q.data ?? []).reduce((s, p) => s + p.budget_total, 0);
  const spent = (q.data ?? []).reduce((s, p) => s + Number(p.spent), 0);
  return (
    <Page title="Projects & Grants" subtitle="Donor-funded projects, budgets and utilization" actions={[
      ...(can('grants', 'create') ? [{ key: 'new', label: 'New project', icon: <Add20Regular />, primary: true, onClick: () => setEdit(true) }] : []),
      { key: 'donors', label: 'Donors', onClick: () => nav('/grants/donors') },
    ]}>
      <Grid min={190}>
        <Kpi label="Active projects" value={f.num((q.data ?? []).filter((p) => p.status === 'active').length)} />
        <Kpi label="Total budget" value={f.money(total, { compact: true })} />
        <Kpi label="Spent to date" value={f.money(spent, { compact: true })} sub={f.pct(total ? spent / total : 0)} />
        <Kpi label="Beneficiaries" value={f.num((q.data ?? []).reduce((s, p) => s + Number(p.beneficiaries), 0))} />
      </Grid>
      {q.isLoading ? <Skeleton h={200} /> : (
        <Grid min={340}>
          {q.data!.map((p) => {
            const u = p.budget_total ? Number(p.spent) / p.budget_total : 0;
            return (
              <Card key={p.id} onClick={() => nav(`/grants/${p.id}`)} title={<div><Text weight="semibold">{p.name}</Text><br /><Caption1>{p.code} · {p.donor}</Caption1></div>} actions={<StatusBadge status={p.status} />}>
                <Caption1>{p.sector} · {p.districts}</Caption1>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><Caption1>Budget {f.money(p.budget_total, { compact: true })}</Caption1><Caption1>Spent {f.money(Number(p.spent), { compact: true })} ({f.pct(u, 0)})</Caption1></div>
                <Progress value={u} tone={u > 0.9 ? 'warn' : undefined} />
                <Caption1>{f.date(p.start_on)} → {f.date(p.end_on)} · {p.beneficiaries} beneficiaries</Caption1>
              </Card>
            );
          })}
        </Grid>
      )}
      {edit && <ProjectDialog onClose={() => setEdit(false)} />}
    </Page>
  );
}

function ProjectDialog({ project, onClose }: { project?: { id: string; code: string; name: string; name_bn: string | null; donor_id: string; start_on: string; end_on: string; description: string | null; districts: string | null; agreement_no: string | null; sector: string | null; lines: { id: string; code: string; name: string; amount: number }[] }; onClose: () => void }) {
  const nav = useNavigate();
  const donors = useQ(['donors'], (a) => a.grants.donors());
  const { control, handleSubmit, register } = useForm({ defaultValues: { code: project?.code ?? '', name: project?.name ?? '', name_bn: project?.name_bn ?? '', donor_id: project?.donor_id ?? '', start_on: project?.start_on ?? new Date().toISOString().slice(0, 10), end_on: project?.end_on ?? '', description: project?.description ?? '', districts: project?.districts ?? '', agreement_no: project?.agreement_no ?? '', sector: project?.sector ?? '', lines: project?.lines ?? [{ code: 'A1', name: '', amount: 0 }] } });
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  const save = useM((a, v: Record<string, unknown>) => a.grants.saveProject({ ...v, id: project?.id }), { success: 'Project saved', onSuccess: (id) => { onClose(); nav(`/grants/${id}`); } });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 820 }}><form onSubmit={handleSubmit((v) => save.mutate(v))}><DialogBody><DialogTitle>{project ? 'Edit project' : 'New project'}</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <FormGrid cols={3}>
          <TextF control={control} name="code" label="Code" required /><TextF control={control} name="name" label="Project name" required /><TextF control={control} name="name_bn" label="নাম (বাংলা)" />
          <SelectF control={control} name="donor_id" label="Donor" required options={(donors.data ?? []).map((d) => ({ value: d.id, label: d.name }))} />
          <TextF control={control} name="agreement_no" label="Agreement no" /><TextF control={control} name="sector" label="Sector" />
          <TextF control={control} name="start_on" label="Start" type="date" required /><TextF control={control} name="end_on" label="End" type="date" required /><TextF control={control} name="districts" label="Districts" />
        </FormGrid>
        <TextF control={control} name="description" label="Description" multiline />
        <Text weight="semibold">Budget lines</Text>
        {fields.map((fl, i) => (
          <div key={fl.id} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 180px auto', gap: 8, alignItems: 'end' }}>
            <Input {...register(`lines.${i}.code` as const)} placeholder="Code" />
            <Input {...register(`lines.${i}.name` as const)} placeholder="Budget head" />
            <MoneyF control={control} name={`lines.${i}.amount` as const} label="" />
            <Button appearance="subtle" icon={<Delete20Regular />} onClick={() => remove(i)} disabled={fields.length === 1} aria-label="Remove line" />
          </div>
        ))}
        <Button size="small" icon={<Add20Regular />} onClick={() => append({ code: `L${fields.length + 1}`, name: '', amount: 0 } as never)} style={{ justifySelf: 'start' }}>Add line</Button>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" type="submit" disabled={save.isPending}>Save project</Button></DialogActions>
    </DialogBody></form></DialogSurface></Dialog>
  );
}

export function ProjectDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const f = useFmt();
  const nav = useNavigate();
  const lh = useLetterhead();
  const q = useQ(['project', id], (a) => a.grants.project({ id: id! }));
  const [tab, setTab] = React.useState('budget');
  const [dlg, setDlg] = React.useState<null | 'expense' | 'grant' | 'ben' | 'act' | 'ind' | 'edit'>(null);
  const status = useM((a, s: 'active' | 'closed') => a.grants.setProjectStatus({ id: id!, status: s }), { success: 'Project status updated' });
  const fmt = useGridFmt();
  if (!q.data) return <Page title="…"><Skeleton h={240} /></Page>;
  const { project: p, lines, expenses, beneficiaries, activities, indicators } = q.data;
  const spent = lines.reduce((s, l) => s + Number(l.spent), 0);
  const donorReport = async (kind: 'pdf' | 'xlsx') => {
    const r = await api().grants.donorReport({ id: p.id });
    if (kind === 'pdf') return outputDocument(donorReportHtml(r, lh), { fileName: `donor-report-${p.code}`, mode: 'pdf' });
    await exportTable('xlsx', `Donor report ${p.code}`, r.byLine as unknown as Record<string, unknown>[], [{ key: 'code', label: 'Line' }, { key: 'name', label: 'Budget head' }, { key: 'budget', label: 'Budget', type: 'money', total: true }, { key: 'period', label: 'This period', type: 'money', total: true }, { key: 'cumulative', label: 'Cumulative', type: 'money', total: true }, { key: 'balance', label: 'Balance', type: 'money', total: true }, { key: 'utilization', label: 'Utilization', type: 'percent' }], (c, v) => (c.type === 'money' ? f.money2(Number(v)) : c.type === 'percent' ? f.pct(Number(v)) : String(v)), lh, `${p.donor} · ${r.from} to ${r.to}`);
  };
  type ER = (typeof expenses)[number];
  type BR = (typeof beneficiaries)[number];
  return (
    <Page back title={p.name} subtitle={`${p.code} · ${p.donor} · ${f.date(p.start_on)} – ${f.date(p.end_on)}`} actions={[
      ...(can('reports_donor', 'view') ? [{ key: 'rep', label: 'Donor report (PDF)', icon: <Print20Regular />, primary: true, onClick: () => void donorReport('pdf') }, { key: 'repx', label: 'Donor report (Excel)', icon: <DocumentTable20Regular />, onClick: () => void donorReport('xlsx') }] : []),
      ...(can('grants', 'create') && p.status === 'active' ? [{ key: 'exp', label: 'Record expense', icon: <Receipt20Regular />, onClick: () => setDlg('expense') }, { key: 'grant', label: 'Grant received', icon: <MoneyHand20Regular />, onClick: () => setDlg('grant') }] : []),
      ...(can('grants', 'edit') ? [{ key: 'edit', label: 'Edit', icon: <Edit20Regular />, onClick: () => setDlg('edit') }] : []),
      ...(can('grants', 'approve') ? [{ key: 'close', label: p.status === 'active' ? 'Close project' : 'Re-open', onClick: () => status.mutate(p.status === 'active' ? 'closed' : 'active') }] : []),
    ]}>
      <Grid min={180}>
        <Kpi label="Budget" value={f.money(p.budget_total)} />
        <Kpi label="Grant received" value={f.money(p.grant_received)} sub={f.pct(p.budget_total ? p.grant_received / p.budget_total : 0) + ' of budget'} />
        <Kpi label="Spent" value={f.money(spent)} sub={`Utilization ${f.pct(p.budget_total ? spent / p.budget_total : 0)}`} />
        <Kpi label="Fund balance" value={f.money(p.grant_received - spent)} tone={p.grant_received - spent < 0 ? 'bad' : 'good'} />
        <Kpi label="Beneficiaries" value={f.num(beneficiaries.length)} sub={`${beneficiaries.filter((b) => b.gender === 'F').length} women`} />
      </Grid>
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as string)}><Tab value="budget">Budget vs actual</Tab><Tab value="expenses">Expenses ({expenses.length})</Tab><Tab value="ben">Beneficiaries</Tab><Tab value="act">Activities</Tab><Tab value="ind">Indicators</Tab><Tab value="docs">Documents</Tab><Tab value="about">About</Tab></TabList>
      {tab === 'budget' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 12 }}>
          <Card padding={0}>
            {lines.map((l) => {
              const u = l.amount ? Number(l.spent) / l.amount : 0;
              return (
                <div key={l.id} style={{ padding: '10px 16px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><Text weight="semibold">{l.code} · {l.name}</Text><Text>{f.money(Number(l.spent))} / {f.money(l.amount)}</Text></div>
                  <Progress value={u} tone={u > 0.95 ? 'bad' : u > 0.8 ? 'warn' : undefined} />
                </div>
              );
            })}
          </Card>
          <Card title="Utilization by line"><Chart height={280} option={{ tooltip: { trigger: 'axis', valueFormatter: (v: number) => f.money(v) }, xAxis: { type: 'category', data: lines.map((l) => l.code) }, yAxis: { type: 'value', axisLabel: { formatter: (v: number) => f.money(v, { compact: true, symbol: false }) } }, series: [{ name: 'Budget', type: 'bar', data: lines.map((l) => l.amount), itemStyle: { opacity: 0.3 }, barGap: '-100%' }, { name: 'Spent', type: 'bar', data: lines.map((l) => Number(l.spent)) }] }} /></Card>
        </div>
      )}
      {tab === 'expenses' && <div style={{ height: 'max(420px, calc(100vh - 240px))', display: 'flex' }}><DataGrid gridKey="proj-exp" rows={expenses} columns={[{ key: 'expense_date', label: 'Date', type: 'date' }, { key: 'line_code', label: 'Line', width: 70 }, { key: 'line', label: 'Budget head', width: 220 }, { key: 'description', label: 'Description', width: 300 }, { key: 'amount', label: 'Amount', type: 'money', total: true }] as GridColumn<ER>[]} fmt={fmt} onRowClick={(r) => r.voucher_id && nav(`/accounts/vouchers/${r.voucher_id}`)} /></div>}
      {tab === 'ben' && (
        <>
          {can('grants', 'edit') && <Button icon={<PeopleAdd20Regular />} onClick={() => setDlg('ben')} style={{ justifySelf: 'start' }}>Enroll beneficiaries</Button>}
          <div style={{ height: 'max(420px, calc(100vh - 240px))', display: 'flex' }}><DataGrid gridKey="proj-ben" rows={beneficiaries} columns={[{ key: 'member_no', label: 'Member no', width: 120 }, { key: 'name', label: 'Name', width: 200 }, { key: 'gender', label: 'Sex', width: 60 }, { key: 'samity', label: 'Samity', width: 180 }, { key: 'village', label: 'Village', width: 140 }, { key: 'district', label: 'District', width: 120 }, { key: 'category', label: 'Category', width: 120 }, { key: 'enrolled_on', label: 'Enrolled', type: 'date' }] as GridColumn<BR>[]} fmt={fmt} onRowClick={(r) => nav(`/members/${r.member_id}`)} /></div>
        </>
      )}
      {tab === 'act' && (
        <>
          {can('grants', 'create') && <Button icon={<CalendarAdd20Regular />} onClick={() => setDlg('act')} style={{ justifySelf: 'start' }}>Log activity</Button>}
          {activities.length === 0 ? <EmptyState title="No activities logged" /> : <Grid min={300}>{activities.map((a) => <Card key={a.id} title={a.title} actions={<Caption1>{f.date(a.activity_date)}</Caption1>}>{a.photo && <img src={a.photo} alt="" style={{ width: '100%', borderRadius: 8, maxHeight: 180, objectFit: 'cover' }} />}<Caption1>{a.location} · {a.participants_female} women, {a.participants_male} men</Caption1><Text size={200}>{a.description}</Text></Card>)}</Grid>}
        </>
      )}
      {tab === 'ind' && (
        <>
          {can('grants', 'edit') && <Button icon={<Target20Regular />} onClick={() => setDlg('ind')} style={{ justifySelf: 'start' }}>Add indicator</Button>}
          <Card>{indicators.map((i) => <div key={i.id} style={{ padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, display: 'grid', gap: 4 }}><div style={{ display: 'flex', justifyContent: 'space-between' }}><Text>{i.name}</Text><Text weight="semibold">{i.achieved} / {i.target} {i.unit}</Text></div><Progress value={i.target ? i.achieved / i.target : 0} tone="good" /></div>)}</Card>
        </>
      )}
      {tab === 'docs' && <Card><DocumentsPanel entityType="project" entityId={p.id} /></Card>}
      {tab === 'about' && <Card><KV items={[['Agreement', p.agreement_no], ['Donor', `${p.donor} (${p.donor_country ?? ''})`], ['Sector', p.sector], ['Districts', p.districts], ['Status', p.status], ['Description', p.description]]} /></Card>}
      {dlg === 'expense' && <ExpenseDialog projectId={p.id} lines={lines} onClose={() => setDlg(null)} />}
      {dlg === 'grant' && <GrantDialog projectId={p.id} onClose={() => setDlg(null)} />}
      {dlg === 'ben' && <BeneficiaryDialog projectId={p.id} onClose={() => setDlg(null)} />}
      {dlg === 'act' && <ActivityDialog projectId={p.id} onClose={() => setDlg(null)} />}
      {dlg === 'ind' && <IndicatorDialog projectId={p.id} onClose={() => setDlg(null)} />}
      {dlg === 'edit' && <ProjectDialog project={{ ...p, lines: lines.map((l) => ({ id: l.id, code: l.code, name: l.name, amount: l.amount })) }} onClose={() => setDlg(null)} />}
    </Page>
  );
}

function useHoBranch() {
  const s = useApp((x) => x.session);
  return s?.orgUnitId ?? s?.branchIds?.[0] ?? '';
}
function ExpenseDialog({ projectId, lines, onClose }: { projectId: string; lines: { id: string; code: string; name: string; amount: number; spent: number | null }[]; onClose: () => void }) {
  const f = useFmt();
  const branch = useHoBranch();
  const [lineId, setLineId] = React.useState('');
  const [amount, setAmount] = React.useState<number | null>(null);
  const [desc, setDesc] = React.useState('');
  const [date, setDate] = React.useState(new Date().toISOString().slice(0, 10));
  const line = lines.find((l) => l.id === lineId);
  const m = useM((a) => a.grants.addExpense({ projectId, budgetLineId: lineId, date, amount: amount!, description: desc, branchId: branch }), { success: 'Expense recorded and voucher posted', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 460 }}><DialogBody><DialogTitle>Record project expense</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="Budget line" required><Dropdown value={line ? `${line.code} · ${line.name}` : ''} onOptionSelect={(_, d) => setLineId(d.optionValue!)}>{lines.map((l) => <Option key={l.id} value={l.id} text={l.name}>{l.code} · {l.name} (remaining {f.money(l.amount - Number(l.spent))})</Option>)}</Dropdown></Field>
        <Field label="Date"><Input type="date" value={date} onChange={(_, d) => setDate(d.value)} /></Field>
        <MoneyInput label="Amount" value={amount} onChange={setAmount} />
        <Field label="Description" required><Input value={desc} onChange={(_, d) => setDesc(d.value)} /></Field>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!lineId || !amount || desc.length < 3 || m.isPending} onClick={() => m.mutate(undefined)}>Record</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}
function GrantDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const branch = useHoBranch();
  const [amount, setAmount] = React.useState<number | null>(null);
  const [ref, setRef] = React.useState('');
  const m = useM((a) => a.grants.receiveGrant({ projectId, amount: amount!, date: new Date().toISOString().slice(0, 10), branchId: branch, txnRef: ref || null }), { success: 'Grant receipt posted', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 420 }}><DialogBody><DialogTitle>Grant tranche received</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}><MoneyInput label="Amount" value={amount} onChange={setAmount} /><Field label="Bank reference"><Input value={ref} onChange={(_, d) => setRef(d.value)} /></Field></DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!amount || m.isPending} onClick={() => m.mutate(undefined)}>Post receipt</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}
function BeneficiaryDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [q, setQ] = React.useState('');
  const dq = useDebounced(q);
  const members = useQ(['member-search', dq], (a) => a.members.list({ q: dq || undefined, status: 'active', limit: 200 }));
  const [sel, setSel] = React.useState<string[]>([]);
  const [cat, setCat] = React.useState('Primary');
  const m = useM((a) => a.grants.addBeneficiaries({ projectId, memberIds: sel, category: cat }), { success: (n) => `${n} beneficiaries enrolled`, onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 520 }}><DialogBody><DialogTitle>Enroll beneficiaries</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="Find members"><Combobox multiselect selectedOptions={sel} onOptionSelect={(_, d) => setSel(d.selectedOptions)} value={q} onChange={(e) => setQ((e.target as HTMLInputElement).value)} placeholder="Type name or member no…">{(members.data ?? []).map((x) => <Option key={x.id} value={x.id} text={x.name}>{x.name} · {x.member_no} · {x.samity}</Option>)}</Combobox></Field>
        <Caption1>{sel.length} selected</Caption1>
        <Field label="Category"><Dropdown value={cat} onOptionSelect={(_, d) => setCat(d.optionValue!)}>{['Primary', 'Secondary', 'Extreme poor'].map((c) => <Option key={c}>{c}</Option>)}</Dropdown></Field>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={!sel.length || m.isPending} onClick={() => m.mutate(undefined)}>Enroll</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}
function ActivityDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [v, setV] = React.useState({ title: '', description: '', location: '', male: '0', female: '0', date: new Date().toISOString().slice(0, 10), photo: null as string | null });
  const m = useM((a) => a.grants.addActivity({ projectId, date: v.date, title: v.title, description: v.description, location: v.location, male: Number(v.male), female: Number(v.female), photo: v.photo }), { success: 'Activity logged', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 520 }}><DialogBody><DialogTitle>Log activity</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="Title" required><Input value={v.title} onChange={(_, d) => setV({ ...v, title: d.value })} /></Field>
        <Field label="Date"><Input type="date" value={v.date} onChange={(_, d) => setV({ ...v, date: d.value })} /></Field>
        <Field label="Location"><Input value={v.location} onChange={(_, d) => setV({ ...v, location: d.value })} /></Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}><Field label="Women"><Input type="number" value={v.female} onChange={(_, d) => setV({ ...v, female: d.value })} /></Field><Field label="Men"><Input type="number" value={v.male} onChange={(_, d) => setV({ ...v, male: d.value })} /></Field></div>
        <Field label="Notes"><Textarea value={v.description} onChange={(_, d) => setV({ ...v, description: d.value })} /></Field>
        <Button icon={<Camera20Regular />} onClick={async () => setV({ ...v, photo: await takePhoto() })}>{v.photo ? 'Photo attached ✓' : 'Add photo'}</Button>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={v.title.length < 3 || m.isPending} onClick={() => m.mutate(undefined)}>Save</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}
function IndicatorDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [v, setV] = React.useState({ name: '', unit: 'persons', target: '100', achieved: '0' });
  const m = useM((a) => a.grants.saveIndicator({ projectId, name: v.name, unit: v.unit, baseline: 0, target: Number(v.target), achieved: Number(v.achieved) }), { success: 'Indicator saved', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 440 }}><DialogBody><DialogTitle>Add indicator</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <Field label="Indicator" required><Input value={v.name} onChange={(_, d) => setV({ ...v, name: d.value })} /></Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}><Field label="Unit"><Input value={v.unit} onChange={(_, d) => setV({ ...v, unit: d.value })} /></Field><Field label="Target"><Input type="number" value={v.target} onChange={(_, d) => setV({ ...v, target: d.value })} /></Field><Field label="Achieved"><Input type="number" value={v.achieved} onChange={(_, d) => setV({ ...v, achieved: d.value })} /></Field></div>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" disabled={v.name.length < 3 || m.isPending} onClick={() => m.mutate(undefined)}>Save</Button></DialogActions>
    </DialogBody></DialogSurface></Dialog>
  );
}

export function DonorsPage() {
  const can = useCan();
  const q = useQ(['donors'], (a) => a.grants.donors());
  const [edit, setEdit] = React.useState<boolean>(false);
  const fmt = useGridFmt();
  const exporter = useExporter('Donors');
  type DR = NonNullable<typeof q.data>[number];
  const { control, handleSubmit, reset } = useForm({ defaultValues: { code: '', name: '', country: '', contact_person: '', email: '', phone: '', kind: '' } });
  const save = useM((a, v: Record<string, string>) => a.grants.saveDonor(v), { success: 'Donor saved (fund created)', onSuccess: () => { setEdit(false); reset(); } });
  return (
    <Page back title="Donors" subtitle="Donor master – each donor gets its own fund for fund-wise accounting" fill actions={can('grants', 'create') ? [{ key: 'new', label: 'New donor', icon: <Add20Regular />, primary: true, onClick: () => setEdit(true) }] : []}>
      <div style={{ flex: 1, minHeight: 360, display: 'flex' }}><DataGrid gridKey="donors" rows={q.data ?? []} columns={[{ key: 'code', label: 'Code', width: 90 }, { key: 'name', label: 'Donor', width: 260 }, { key: 'country', label: 'Country', width: 130 }, { key: 'kind', label: 'Type', width: 200 }, { key: 'contact_person', label: 'Contact', width: 160 }, { key: 'email', label: 'Email', width: 220 }, { key: 'projects', label: 'Projects', type: 'number' }, { key: 'committed', label: 'Committed', type: 'money', total: true }] as GridColumn<DR>[]} fmt={fmt} loading={q.isLoading} onExport={exporter} /></div>
      <Dialog open={edit} onOpenChange={(_, d) => !d.open && setEdit(false)}><DialogSurface style={{ maxWidth: 560 }}><form onSubmit={handleSubmit((v) => save.mutate(v))}><DialogBody><DialogTitle>New donor</DialogTitle>
        <DialogContent><FormGrid><TextF control={control} name="code" label="Code" required /><TextF control={control} name="name" label="Name" required /><TextF control={control} name="country" label="Country" /><TextF control={control} name="kind" label="Type" /><TextF control={control} name="contact_person" label="Contact person" /><TextF control={control} name="email" label="Email" /><TextF control={control} name="phone" label="Phone" /></FormGrid></DialogContent>
        <DialogActions><Button onClick={() => setEdit(false)}>Cancel</Button><Button appearance="primary" type="submit">Save</Button></DialogActions>
      </DialogBody></form></DialogSurface></Dialog>
    </Page>
  );
}
