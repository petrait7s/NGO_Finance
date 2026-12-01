import * as React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Text, Caption1, tokens } from '@fluentui/react-components';
import { Add20Regular, Edit20Regular, Wallet20Regular, PersonAdd20Regular, Delete20Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { DataGrid, Card, Grid, Kpi, Skeleton, type GridColumn } from '@microflow/ui';
import { districtNames, upazilasOf } from '@microflow/core';
import { Page, Avatar, Money, KV, useGridFmt, useExporter } from '../components/common';
import { TextF, SelectF, FormGrid } from '../components/fields';
import { useQ, useM, api } from '../state/hooks';
import { useCan } from '../state/store';
import { useFmt } from '../state/format';
import { confirmDialog } from '../components/feedback';

type SRow = Awaited<ReturnType<ReturnType<typeof api>['samity']['list']>>[number];

export function SamityPage() {
  const nav = useNavigate();
  const can = useCan();
  const f = useFmt();
  const { t } = useTranslation();
  const q = useQ(['samity-list'], (a) => a.samity.list({}));
  const fmt = useGridFmt();
  const exporter = useExporter('Samity list');
  const [edit, setEdit] = React.useState<SRow | 'new' | null>(null);
  const cols: GridColumn<SRow>[] = [
    { key: 'code', label: 'Code', width: 120, pin: true }, { key: 'name', label: t('Name'), width: 210 }, { key: 'branch', label: t('Branch'), width: 160 },
    { key: 'village', label: t('Village'), width: 150 }, { key: 'meeting_day', label: t('Meeting day'), width: 110, accessor: (r) => f.day(r.meeting_day) }, { key: 'meeting_time', label: 'Time', width: 80 },
    { key: 'officer', label: t('Field officer'), width: 170 }, { key: 'member_count', label: t('Members'), type: 'number', total: true }, { key: 'outstanding', label: t('Outstanding'), type: 'money', total: true }, { key: 'overdue', label: t('Overdue'), type: 'money', total: true },
  ];
  return (
    <Page title="Samity" subtitle="Groups / centers, meeting schedule and portfolio" fill actions={can('samity', 'create') ? [{ key: 'new', label: 'New samity', icon: <Add20Regular />, primary: true, onClick: () => setEdit('new') }] : []}>
      <div style={{ flex: 1, minHeight: 420, display: 'flex' }}>
        <DataGrid gridKey="samity" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onRowClick={(r) => nav(`/samity/${r.id}`)} onExport={exporter}
          mobileCard={(r) => <Card padding={12}><Text weight="semibold">{r.name}</Text><Caption1>{r.code} · {f.day(r.meeting_day)} {r.meeting_time} · {r.member_count} members</Caption1><div style={{ display: 'flex', justifyContent: 'space-between' }}><Caption1>{r.village}</Caption1><Money v={r.outstanding} strong /></div></Card>} />
      </div>
      {edit && <SamityDialog row={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

export function SamityDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const can = useCan();
  const f = useFmt();
  const list = useQ(['samity-list'], (a) => a.samity.list({}));
  const members = useQ(['members', id], (a) => a.members.list({ samityId: id }));
  const [edit, setEdit] = React.useState(false);
  const del = useM((a) => a.samity.remove({ id: id! }), { success: 'Samity closed', onSuccess: () => nav('/samity') });
  const fmt = useGridFmt();
  const s = list.data?.find((x) => x.id === id);
  if (!s) return <Page title="…"><Skeleton h={200} /></Page>;
  type M = NonNullable<typeof members.data>[number];
  const cols: GridColumn<M>[] = [
    { key: 'member_no', label: 'Member no', width: 120 }, { key: 'name', label: 'Name', width: 220, render: (r) => <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Avatar name={r.name} size={24} />{r.name}{r.id === s.leader_member_id && <Caption1 style={{ color: tokens.colorBrandForeground1 }}>· Leader</Caption1>}</span> },
    { key: 'mobile', label: 'Mobile', width: 140 }, { key: 'occupation', label: 'Occupation', width: 160 }, { key: 'loan_outstanding', label: 'Loan outstanding', type: 'money', total: true }, { key: 'savings_balance', label: 'Savings', type: 'money', total: true },
  ];
  return (
    <Page back title={s.name} subtitle={`${s.code} · ${s.branch}`} actions={[
      ...(can('collection', 'view') ? [{ key: 'col', label: 'Collection sheet', icon: <Wallet20Regular />, primary: true, onClick: () => nav(`/collection/${s.id}`) }] : []),
      ...(can('members', 'create') ? [{ key: 'm', label: 'New member', icon: <PersonAdd20Regular />, onClick: () => nav(`/members/new?samity=${s.id}`) }] : []),
      ...(can('samity', 'edit') ? [{ key: 'e', label: 'Edit', icon: <Edit20Regular />, onClick: () => setEdit(true) }] : []),
      ...(can('samity', 'delete') ? [{ key: 'd', label: 'Close samity', icon: <Delete20Regular />, danger: true, onClick: async () => { if ((await confirmDialog({ title: `Close ${s.name}?`, body: 'Only possible when no active members remain.', danger: true, confirm: 'Close samity' })) !== false) del.mutate(undefined); } }] : []),
    ]}>
      <Grid min={180}>
        <Kpi label="Members" value={f.num(s.member_count)} />
        <Kpi label="Outstanding" value={f.money(s.outstanding)} />
        <Kpi label="Overdue" value={f.money(s.overdue)} tone={(s.overdue ?? 0) > 0 ? 'bad' : 'good'} />
        <Kpi label="Meeting" value={`${f.day(s.meeting_day)}`} sub={`${s.meeting_time ?? ''} · ${s.meeting_place ?? ''}`} />
      </Grid>
      <Card title="Details"><KV cols={3} items={[['Village', s.village], ['Union', s.union_name], ['Upazila', s.upazila], ['District', s.district], ['Field officer', s.officer], ['Group leader', s.leader], ['Formed on', f.date(s.formed_on)], ['Type', s.kind]]} /></Card>
      <div style={{ height: 'max(420px, calc(100vh - 240px))', display: 'flex' }}><DataGrid gridKey="samity-members" rows={members.data ?? []} columns={cols} fmt={fmt} loading={members.isLoading} onRowClick={(r) => nav(`/members/${r.id}`)} /></div>
      {edit && <SamityDialog row={s} onClose={() => setEdit(false)} />}
    </Page>
  );
}

function SamityDialog({ row, onClose }: { row: SRow | null; onClose: () => void }) {
  const branches = useQ(['branches'], (a) => a.org.branches());
  const { control, handleSubmit, watch } = useForm({ defaultValues: { branch_id: row?.branch_id ?? '', name: row?.name ?? '', name_bn: row?.name_bn ?? '', village: row?.village ?? '', union_name: row?.union_name ?? '', upazila: row?.upazila ?? '', district: row?.district ?? '', meeting_day: String(row?.meeting_day ?? 6), meeting_place: row?.meeting_place ?? '', meeting_time: row?.meeting_time ?? '10:00', field_officer_id: row?.field_officer_id ?? '', kind: row?.kind ?? 'female' } });
  const branchId = watch('branch_id');
  const district = watch('district');
  const officers = useQ(['officers', branchId], (a) => a.samity.officers({ branchId: branchId || undefined }));
  const save = useM((a, v: Record<string, unknown>) => a.samity.save({ ...v, id: row?.id, meeting_day: Number(v.meeting_day), route_order: row?.route_order ?? 0 }), { success: 'Samity saved', onSuccess: onClose });
  const days = [6, 0, 1, 2, 3, 4].map((d) => ({ value: String(d), label: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', '', 'Saturday'][d] }));
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}>
      <DialogSurface style={{ maxWidth: 720 }}>
        <form onSubmit={handleSubmit((v) => save.mutate(v))}>
          <DialogBody>
            <DialogTitle>{row ? 'Edit samity' : 'New samity'}</DialogTitle>
            <DialogContent>
              <FormGrid>
                <SelectF control={control} name="branch_id" label="Branch" required options={(branches.data ?? []).map((b) => ({ value: b.id, label: b.name }))} />
                <TextF control={control} name="name" label="Samity name" required />
                <TextF control={control} name="name_bn" label="নাম (বাংলা)" />
                <SelectF control={control} name="kind" label="Type" options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'mixed', label: 'Mixed' }]} />
                <SelectF control={control} name="district" label="District" search options={districtNames().map((d) => ({ value: d, label: d }))} />
                {upazilasOf(district).length ? <SelectF control={control} name="upazila" label="Upazila" options={upazilasOf(district).map((d) => ({ value: d, label: d }))} /> : <TextF control={control} name="upazila" label="Upazila" />}
                <TextF control={control} name="union_name" label="Union" />
                <TextF control={control} name="village" label="Village" required />
                <SelectF control={control} name="meeting_day" label="Meeting day" required options={days} hint="Friday is the weekly holiday" />
                <TextF control={control} name="meeting_time" label="Meeting time" type="time" />
                <TextF control={control} name="meeting_place" label="Meeting place" />
                <SelectF control={control} name="field_officer_id" label="Field officer" options={(officers.data ?? []).map((o) => ({ value: o.id, label: `${o.name} · ${o.designation}` }))} />
              </FormGrid>
            </DialogContent>
            <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" type="submit" disabled={save.isPending}>Save</Button></DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}
