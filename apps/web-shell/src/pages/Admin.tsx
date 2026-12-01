import * as React from 'react';
import { useForm } from 'react-hook-form';
import { Button, Caption1, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Dropdown, Field, Input, Option, Text, tokens, Badge, Switch, Combobox, ProgressBar, MessageBar, MessageBarBody, Tree, TreeItem, TreeItemLayout } from '@fluentui/react-components';
import { Add20Regular, Edit20Regular, LockOpen20Regular, Delete20Regular, ShieldCheckmark20Regular, ArrowSync20Regular, CloudOff20Regular, CloudCheckmark20Regular, ArrowUpload20Regular, Organization20Regular, Building20Regular } from '@fluentui/react-icons';
import { DataGrid, Card, Grid, Kpi, StatusBadge, EmptyState, type GridColumn } from '@microflow/ui';
import { Page, Avatar, useGridFmt, useExporter } from '../components/common';
import { TextF, SelectF, FormGrid } from '../components/fields';
import { useQ, useM, api } from '../state/hooks';
import { useCan } from '../state/store';
import { useFmt } from '../state/format';
import { confirmDialog, notify } from '../components/feedback';
import { onEvent } from '../platform/client';
import { pickFile } from '../platform/native';
import { deliverFile } from '../platform/native';

type U = Awaited<ReturnType<ReturnType<typeof api>['users']['list']>>[number];

export function UsersPage() {
  const can = useCan();
  const f = useFmt();
  const q = useQ(['users'], (a) => a.users.list());
  const fmt = useGridFmt();
  const exporter = useExporter('Users');
  const [edit, setEdit] = React.useState<U | 'new' | null>(null);
  const unlock = useM((a, id: string) => a.users.unlock({ id }), { success: 'User unlocked' });
  const del = useM((a, id: string) => a.users.remove({ id }), { success: 'User deleted' });
  const cols: GridColumn<U>[] = [
    { key: 'full_name', label: 'Name', width: 220, render: (r) => <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Avatar name={r.full_name} photo={r.photo} size={24} />{r.full_name}</span> },
    { key: 'username', label: 'Username', width: 150 }, { key: 'post', label: 'Post', width: 180 }, { key: 'unit_name', label: 'Org unit', width: 170 },
    { key: 'roles', label: 'Roles', width: 260, accessor: (r) => r.roles.map((x) => x.name).join(', '), render: (r) => <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{r.roles.map((x) => <Badge key={x.id} appearance="tint" style={{ color: x.color ?? undefined }}>{x.name}</Badge>)}</span> },
    { key: 'last_login_at', label: 'Last sign-in', width: 160, accessor: (r) => (r.last_login_at ? f.time(r.last_login_at) : '—') },
    { key: 'is_active', label: 'Status', width: 140, render: (r) => (r.locked_until && r.locked_until > new Date().toISOString() ? <Button size="small" icon={<LockOpen20Regular />} onClick={(e) => { e.stopPropagation(); unlock.mutate(r.id); }}>Unlock</Button> : <StatusBadge status={r.is_active ? 'active' : 'inactive'} />) },
  ];
  return (
    <Page title="Users" subtitle="Accounts, roles and org assignment" fill actions={can('users', 'create') ? [{ key: 'new', label: 'New user', icon: <Add20Regular />, primary: true, onClick: () => setEdit('new') }] : []}>
      <div style={{ flex: 1, minHeight: 400, display: 'flex' }}><DataGrid gridKey="users" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onExport={exporter} onRowClick={(r) => can('users', 'edit') && setEdit(r)} /></div>
      {edit && <UserDialog user={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDelete={can('users', 'delete') && edit !== 'new' ? async () => { if ((await confirmDialog({ title: `Delete ${edit.full_name}?`, danger: true, confirm: 'Delete' })) !== false) { del.mutate(edit.id); setEdit(null); } } : undefined} />}
    </Page>
  );
}

function UserDialog({ user, onClose, onDelete }: { user: U | null; onClose: () => void; onDelete?: () => void }) {
  const roles = useQ(['roles'], (a) => a.roles.list());
  const units = useQ(['org-units'], (a) => a.org.units());
  const staff = useQ(['staff'], (a) => a.hr.staff({}));
  const { control, handleSubmit } = useForm({ defaultValues: { username: user?.username ?? '', full_name: user?.full_name ?? '', post: user?.post ?? '', org_unit_id: user?.org_unit_id ?? '', staff_id: user?.staff_id ?? '', email: user?.email ?? '', mobile: user?.mobile ?? '', password: '' } });
  const [roleIds, setRoleIds] = React.useState<string[]>(user?.roles.map((r) => r.id) ?? []);
  const [active, setActive] = React.useState(user ? !!user.is_active : true);
  const save = useM((a, v: Record<string, string>) => a.users.save({ ...v, id: user?.id, role_ids: roleIds, is_active: active, password: v.password || undefined, staff_id: v.staff_id || null, org_unit_id: v.org_unit_id || null }), { success: 'User saved', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 680 }}><form onSubmit={handleSubmit((v) => save.mutate(v))}><DialogBody><DialogTitle>{user ? 'Edit user' : 'New user'}</DialogTitle>
      <DialogContent style={{ display: 'grid', gap: 12 }}>
        <FormGrid>
          <TextF control={control} name="full_name" label="Full name" required /><TextF control={control} name="username" label="Username" required />
          <TextF control={control} name="post" label="Post / designation" />
          <SelectF control={control} name="org_unit_id" label="Org unit (scope anchor)" options={(units.data ?? []).map((u) => ({ value: u.id, label: u.name }))} />
          <SelectF control={control} name="staff_id" label="Linked staff" search options={(staff.data ?? []).map((s) => ({ value: s.id, label: `${s.name} · ${s.staff_no}` }))} />
          <TextF control={control} name="email" label="Email" /><TextF control={control} name="mobile" label="Mobile" />
          <TextF control={control} name="password" label={user ? 'Reset password (optional)' : 'Initial password'} type="password" required={!user} hint="Min 8 characters; user must change at next sign-in" />
        </FormGrid>
        <Field label="Roles" required hint="A user may hold several roles – permissions are combined">
          <Combobox multiselect selectedOptions={roleIds} onOptionSelect={(_, d) => setRoleIds(d.selectedOptions)} value={roles.data?.filter((r) => roleIds.includes(r.id)).map((r) => r.name).join(', ') ?? ''}>
            {(roles.data ?? []).map((r) => <Option key={r.id} value={r.id} text={r.name}>{r.name} · scope {r.scope}</Option>)}
          </Combobox>
        </Field>
        <Switch checked={active} onChange={(_, d) => setActive(d.checked)} label="Active" />
      </DialogContent>
      <DialogActions>{onDelete && <Button icon={<Delete20Regular />} onClick={onDelete} style={{ marginRight: 'auto' }}>Delete</Button>}<Button onClick={onClose}>Cancel</Button><Button appearance="primary" type="submit" disabled={!roleIds.length || save.isPending}>Save</Button></DialogActions>
    </DialogBody></form></DialogSurface></Dialog>
  );
}

type Unit = Awaited<ReturnType<ReturnType<typeof api>['org']['units']>>[number];
export function OrgPage() {
  const can = useCan();
  const levels = useQ(['org-levels'], (a) => a.org.levels());
  const units = useQ(['org-units'], (a) => a.org.units());
  const [edit, setEdit] = React.useState<{ unit?: Unit; parent?: Unit } | null>(null);
  const [lvl, setLvl] = React.useState<{ id?: string; name: string; name_bn?: string | null; depth: number } | null>(null);
  const delUnit = useM((a, id: string) => a.org.deleteUnit({ id }), { success: 'Unit deleted' });
  const delLvl = useM((a, id: string) => a.org.deleteLevel({ id }), { success: 'Level deleted' });
  const saveLvl = useM((a, v: { id?: string; name: string; name_bn?: string | null; depth: number }) => a.org.saveLevel(v), { success: 'Level saved', onSuccess: () => setLvl(null) });
  const children = (pid: string | null): Unit[] => (units.data ?? []).filter((u) => u.parent_id === pid);
  const levelName = (id: string) => levels.data?.find((l) => l.id === id)?.name ?? '';
  const render = (u: Unit): React.ReactNode => (
    <TreeItem key={u.id} itemType={children(u.id).length ? 'branch' : 'leaf'} value={u.id}>
      <TreeItemLayout iconBefore={children(u.id).length ? <Organization20Regular /> : <Building20Regular />} aside={
        <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <Caption1>{levelName(u.level_id)} · {u.user_count} users{u.samity_count ? ` · ${u.samity_count} samities` : ''}</Caption1>
          {can('org', 'create') && <Button size="small" appearance="subtle" icon={<Add20Regular />} onClick={(e) => { e.stopPropagation(); setEdit({ parent: u }); }} aria-label="Add child" />}
          {can('org', 'edit') && <Button size="small" appearance="subtle" icon={<Edit20Regular />} onClick={(e) => { e.stopPropagation(); setEdit({ unit: u }); }} aria-label="Edit" />}
          {can('org', 'delete') && <Button size="small" appearance="subtle" icon={<Delete20Regular />} onClick={async (e) => { e.stopPropagation(); if ((await confirmDialog({ title: `Delete ${u.name}?`, danger: true })) !== false) delUnit.mutate(u.id); }} aria-label="Delete" />}
        </span>
      }>{u.code} · {u.name}</TreeItemLayout>
      {children(u.id).length > 0 && <Tree>{children(u.id).map(render)}</Tree>}
    </TreeItem>
  );
  return (
    <Page title="Organization" subtitle="Configurable hierarchy – add or rename levels, assign units">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 12, alignItems: 'start' }}>
        <Card title="Hierarchy levels" actions={can('org', 'create') && <Button size="small" icon={<Add20Regular />} onClick={() => setLvl({ name: '', depth: levels.data?.length ?? 0 })}>Add level</Button>}>
          {(levels.data ?? []).map((l, i) => (
            <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, paddingLeft: i * 14 }}>
              <Badge shape="circular">{i + 1}</Badge><Text style={{ flex: 1 }}>{l.name} {l.name_bn && <Caption1>· {l.name_bn}</Caption1>}</Text>
              {can('org', 'edit') && <Button size="small" appearance="subtle" icon={<Edit20Regular />} onClick={() => setLvl(l)} aria-label="Rename" />}
              {can('org', 'delete') && <Button size="small" appearance="subtle" icon={<Delete20Regular />} onClick={() => delLvl.mutate(l.id)} aria-label="Delete" />}
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', paddingLeft: (levels.data?.length ?? 0) * 14 }}><Badge shape="circular" appearance="outline">∞</Badge><Text>Samity / Group</Text><Caption1>(managed under Samity)</Caption1></div>
        </Card>
        <Card title="Units" actions={can('org', 'create') && <Button size="small" icon={<Add20Regular />} onClick={() => setEdit({})}>Add top unit</Button>}>
          {units.data && <Tree aria-label="Organization" defaultOpenItems={(units.data ?? []).filter((u) => !u.parent_id || children(u.id).some((c) => children(c.id).length)).map((u) => u.id)}>{children(null).map(render)}</Tree>}
        </Card>
      </div>
      {edit && <UnitDialog unit={edit.unit} parent={edit.parent} levels={levels.data ?? []} onClose={() => setEdit(null)} />}
      <Dialog open={!!lvl} onOpenChange={(_, d) => !d.open && setLvl(null)}><DialogSurface style={{ maxWidth: 400 }}><DialogBody><DialogTitle>{lvl?.id ? 'Rename level' : 'Add level'}</DialogTitle>
        <DialogContent style={{ display: 'grid', gap: 12 }}>
          <Field label="Name" required><Input value={lvl?.name ?? ''} onChange={(_, d) => setLvl({ ...lvl!, name: d.value })} /></Field>
          <Field label="নাম (বাংলা)"><Input value={lvl?.name_bn ?? ''} onChange={(_, d) => setLvl({ ...lvl!, name_bn: d.value })} /></Field>
          <Field label="Depth (0 = top)"><Input type="number" value={String(lvl?.depth ?? 0)} onChange={(_, d) => setLvl({ ...lvl!, depth: Number(d.value) })} /></Field>
        </DialogContent>
        <DialogActions><Button onClick={() => setLvl(null)}>Cancel</Button><Button appearance="primary" disabled={(lvl?.name.length ?? 0) < 2} onClick={() => saveLvl.mutate(lvl!)}>Save</Button></DialogActions>
      </DialogBody></DialogSurface></Dialog>
    </Page>
  );
}

function UnitDialog({ unit, parent, levels, onClose }: { unit?: Unit; parent?: Unit; levels: { id: string; name: string; depth: number }[]; onClose: () => void }) {
  const pLevel = levels.find((l) => l.id === parent?.level_id);
  const defLevel = unit?.level_id ?? levels.find((l) => l.depth === (pLevel ? pLevel.depth + 1 : 0))?.id ?? levels[0]?.id ?? '';
  const { control, handleSubmit } = useForm({ defaultValues: { code: unit?.code ?? '', name: unit?.name ?? '', name_bn: unit?.name_bn ?? '', level_id: defLevel, district: unit?.district ?? parent?.district ?? '', upazila: unit?.upazila ?? '', address: unit?.address ?? '', phone: unit?.phone ?? '' } });
  const save = useM((a, v: Record<string, string>) => a.org.saveUnit({ ...v, id: unit?.id, parent_id: unit ? unit.parent_id : parent?.id ?? null }), { success: 'Unit saved', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 560 }}><form onSubmit={handleSubmit((v) => save.mutate(v))}><DialogBody><DialogTitle>{unit ? 'Edit unit' : parent ? `New unit under ${parent.name}` : 'New unit'}</DialogTitle>
      <DialogContent><FormGrid>
        <SelectF control={control} name="level_id" label="Level" options={levels.map((l) => ({ value: l.id, label: l.name }))} />
        <TextF control={control} name="code" label="Code" required /><TextF control={control} name="name" label="Name" required /><TextF control={control} name="name_bn" label="নাম (বাংলা)" />
        <TextF control={control} name="district" label="District" /><TextF control={control} name="upazila" label="Upazila" /><TextF control={control} name="address" label="Address" /><TextF control={control} name="phone" label="Phone" />
      </FormGrid></DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" type="submit" disabled={save.isPending}>Save</Button></DialogActions>
    </DialogBody></form></DialogSurface></Dialog>
  );
}

export function AuditPage() {
  const f = useFmt();
  const [qtext, setQ] = React.useState('');
  const q = useQ(['audit', qtext], (a) => a.audit.list({ q: qtext || undefined }));
  const verify = useM((a) => a.audit.verifyChain(), { onSuccess: (r) => notify(r.ok ? `Audit chain intact – ${r.checked} entries verified` : `Tampering detected at entry #${r.brokenAt}`, r.ok ? 'success' : 'error') });
  const fmt = useGridFmt();
  const exporter = useExporter('Audit trail');
  const [sel, setSel] = React.useState<NonNullable<typeof q.data>[number] | null>(null);
  type AR = NonNullable<typeof q.data>[number];
  const cols: GridColumn<AR>[] = [{ key: 'seq', label: '#', type: 'number', width: 70 }, { key: 'at', label: 'Time', width: 170, accessor: (r) => f.time(r.at) }, { key: 'user_name', label: 'User', width: 170 }, { key: 'action', label: 'Action', width: 110 }, { key: 'entity', label: 'Entity', width: 130 }, { key: 'summary', label: 'Summary', width: 420 }, { key: 'hash', label: 'Hash', width: 130, accessor: (r) => r.hash.slice(0, 12) + '…' }];
  return (
    <Page title="Audit Log" subtitle="Who did what, when – old vs new values, tamper-evident SHA-256 hash chain" fill actions={[{ key: 'verify', label: 'Verify integrity', icon: <ShieldCheckmark20Regular />, primary: true, onClick: () => verify.mutate(undefined) }]}>
      <div style={{ flex: 1, minHeight: 400, display: 'flex' }}><DataGrid gridKey="audit" rows={q.data ?? []} columns={cols} fmt={fmt} loading={q.isLoading} onExport={exporter} onRowClick={setSel} toolbar={<Input size="small" placeholder="Server search (summary, user, id)…" value={qtext} onChange={(_, d) => setQ(d.value)} />} /></div>
      <Dialog open={!!sel} onOpenChange={(_, d) => !d.open && setSel(null)}><DialogSurface style={{ maxWidth: 760 }}><DialogBody><DialogTitle>Audit entry #{sel?.seq}</DialogTitle>
        <DialogContent style={{ display: 'grid', gap: 8 }}>
          <Text>{sel?.summary}</Text><Caption1>{sel && f.time(sel.at)} · {sel?.user_name} · {sel?.action} {sel?.entity} {sel?.entity_id}</Caption1>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div><Caption1>Old value</Caption1><pre style={{ fontSize: 11, background: tokens.colorNeutralBackground3, padding: 8, borderRadius: 6, overflow: 'auto', maxHeight: 300 }}>{sel?.old_value ? JSON.stringify(JSON.parse(sel.old_value), null, 2) : '—'}</pre></div>
            <div><Caption1>New value</Caption1><pre style={{ fontSize: 11, background: tokens.colorNeutralBackground3, padding: 8, borderRadius: 6, overflow: 'auto', maxHeight: 300 }}>{sel?.new_value ? JSON.stringify(JSON.parse(sel.new_value), null, 2) : '—'}</pre></div>
          </div>
          <Caption1 style={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>prev {sel?.prev_hash}<br />hash {sel?.hash}</Caption1>
        </DialogContent>
        <DialogActions><Button onClick={() => setSel(null)}>Close</Button></DialogActions>
      </DialogBody></DialogSurface></Dialog>
    </Page>
  );
}

export function SyncPage() {
  const f = useFmt();
  const can = useCan();
  const st = useQ(['sync-status'], (a) => a.sync.status(), { refetchInterval: 4000 });
  const [view, setView] = React.useState<'pending' | 'synced'>('pending');
  const box = useQ(['outbox', view], (a) => a.sync.outbox({ status: view }), { refetchInterval: 4000 });
  const [prog, setProg] = React.useState<{ done: number; total: number } | null>(null);
  React.useEffect(() => onEvent('sync-progress', (p) => setProg(p as { done: number; total: number })), []);
  const setOnline = useM((a, online: boolean) => a.sync.setOnline({ online }), { success: (o) => (o ? 'Online' : 'Offline – changes will queue locally') });
  const sync = useM((a) => a.sync.syncNow(), { success: (r) => `Synced ${r.pushed} changes in ${(r.ms / 1000).toFixed(1)}s`, onSuccess: () => setTimeout(() => setProg(null), 1500) });
  const fmt = useGridFmt();
  const s = st.data;
  type OR = NonNullable<typeof box.data>[number];
  const cols: GridColumn<OR>[] = [{ key: 'seq', label: '#', type: 'number', width: 80 }, { key: 'entity', label: 'Table', width: 160 }, { key: 'op', label: 'Op', width: 80 }, { key: 'entity_id', label: 'Record id', width: 300 }, { key: 'at', label: 'Changed', width: 180, accessor: (r) => f.time(r.at) }, { key: 'synced_at', label: 'Synced', width: 180, accessor: (r) => (r.synced_at ? f.time(r.synced_at) : '') }];
  return (
    <Page title="Sync Center" subtitle="Offline-first outbox · every change is queued locally and pushed when online">
      <Grid min={190}>
        <Card style={{ background: s?.online ? tokens.colorPaletteGreenBackground1 : tokens.colorPaletteDarkOrangeBackground1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{s?.online ? <CloudCheckmark20Regular /> : <CloudOff20Regular />}<Text weight="semibold" size={500}>{s?.online ? 'Online' : 'Offline'}</Text></div>
          <Switch checked={!!s?.online} onChange={(_, d) => setOnline.mutate(d.checked)} label="Network (simulator)" disabled={!can('sync', 'edit')} />
        </Card>
        <Kpi label="Pending changes" value={f.num(s?.pending ?? 0)} tone={(s?.pending ?? 0) > 0 ? 'warn' : 'good'} loading={!s} />
        <Kpi label="Synced (this device)" value={f.num(s?.synced ?? 0)} loading={!s} />
        <Kpi label="Last sync" value={s?.lastSyncAt ? f.time(s.lastSyncAt) : 'Never'} sub={s?.lastResult ? `${s.lastResult.pushed} changes · ${(s.lastResult.ms / 1000).toFixed(1)}s` : undefined} loading={!s} />
      </Grid>
      <Card title="Server" actions={<Button appearance="primary" icon={<ArrowSync20Regular />} disabled={!s?.online || sync.isPending || !s.pending} onClick={() => sync.mutate(undefined)}>Sync now</Button>}>
        <Text>{s?.server}</Text>
        <Caption1>Device {s?.deviceId} · server has received {f.num(s?.serverReceived ?? 0)} changes in total. Replace the simulator with a real server by setting <code>sync.server_url</code> (see docs/API-CONTRACT.md).</Caption1>
        {prog && <ProgressBar value={prog.total ? prog.done / prog.total : 1} thickness="large" />}
        {!s?.online && (s?.pending ?? 0) > 0 && <MessageBar layout="multiline" intent="warning"><MessageBarBody>{s?.pending} changes are waiting. Switch the network on and press Sync now.</MessageBarBody></MessageBar>}
        {s && s.byEntity.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{s.byEntity.map((b) => <Badge key={b.entity} appearance="tint">{b.entity}: {b.n}</Badge>)}</div>}
      </Card>
      <div style={{ display: 'flex', gap: 8 }}><Button appearance={view === 'pending' ? 'primary' : 'secondary'} onClick={() => setView('pending')}>Pending</Button><Button appearance={view === 'synced' ? 'primary' : 'secondary'} onClick={() => setView('synced')}>Recently synced</Button></div>
      <div style={{ height: 'max(420px, calc(100vh - 240px))', display: 'flex' }}><DataGrid gridKey="outbox" rows={box.data ?? []} columns={cols} fmt={fmt} loading={box.isLoading} emptyText={view === 'pending' ? 'Nothing waiting – all changes are synced' : 'No synced changes yet'} /></div>
    </Page>
  );
}

export function ImportPage() {
  const f = useFmt();
  const [kind, setKind] = React.useState<'members' | 'loans' | 'opening_balances'>('members');
  const [rows, setRows] = React.useState<Record<string, unknown>[]>([]);
  const [headers, setHeaders] = React.useState<string[]>([]);
  const [mapping, setMapping] = React.useState<Record<string, string>>({});
  const [fileName, setFileName] = React.useState('');
  const fields = useQ(['import-fields', kind], (a) => a.import.fields({ kind }));
  const preview = useM((a) => a.import.preview({ kind, rows, mapping }), {});
  const commit = useM((a) => a.import.commit({ kind, rows, mapping }), { success: (r) => `Imported ${r.imported} rows${r.failed.length ? `, ${r.failed.length} failed` : ''}` });
  React.useEffect(() => {
    if (!fields.data) return;
    const m: Record<string, string> = {};
    for (const fl of fields.data.fields) m[fl] = headers.find((h) => h.toLowerCase().replace(/[^a-z]/g, '') === fl.replace(/_/g, '')) ?? '';
    setMapping(m);
  }, [fields.data, headers]);
  const load = async () => {
    const file = await pickFile('.xlsx,.csv');
    if (!file) return;
    setFileName(file.name);
    let data: Record<string, unknown>[] = [];
    if (file.name.toLowerCase().endsWith('.csv')) {
      const lines = (await file.text()).replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean);
      const split = (l: string) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')).slice(0, -1);
      const hs = split(lines[0]);
      data = lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [hs[i], v])));
    } else {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.worksheets[0];
      const hs: string[] = [];
      ws.getRow(1).eachCell((c, i) => (hs[i] = String(c.value ?? '')));
      ws.eachRow((r, n) => {
        if (n === 1) return;
        const o: Record<string, unknown> = {};
        r.eachCell((c, i) => (o[hs[i]] = c.value instanceof Date ? c.value.toISOString().slice(0, 10) : typeof c.value === 'object' && c.value && 'result' in c.value ? (c.value as { result: unknown }).result : c.value));
        data.push(o);
      });
    }
    setRows(data);
    setHeaders([...new Set(data.flatMap((r) => Object.keys(r)))]);
    preview.reset();
  };
  const template = async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(kind);
    ws.addRow(fields.data?.fields ?? []);
    if (kind === 'members') ws.addRow(['MRZ-SM001', 'Asma Begum', 'আসমা বেগম', 'Karim Mia', 'F', '1988-05-12', '1987654321', '01712345678', 'Tangail', 'Mirzapur', 'Bahuria', 'Kanthalpara', 'Tailoring', '12000', 'Karim Mia', 'Husband']);
    const buf = await wb.xlsx.writeBuffer();
    await deliverFile(`microflow-import-${kind}.xlsx`, new Uint8Array(buf as ArrayBuffer), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };
  return (
    <Page title="Import Data" subtitle="Excel/CSV import wizard: upload → map columns → validate → import">
      <Card title="1 · Choose data and file">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <Field label="Data type"><Dropdown value={{ members: 'Members', loans: 'Opening loans', opening_balances: 'Opening balances' }[kind]} onOptionSelect={(_, d) => { setKind(d.optionValue as 'members'); preview.reset(); }}><Option value="members">Members</Option><Option value="loans">Opening loans</Option><Option value="opening_balances">Opening balances</Option></Dropdown></Field>
          <Button icon={<ArrowUpload20Regular />} appearance="primary" onClick={load}>Choose Excel / CSV</Button>
          <Button onClick={template}>Download template</Button>
          {fileName && <Caption1>{fileName} · {rows.length} rows</Caption1>}
        </div>
      </Card>
      {rows.length > 0 && fields.data && (
        <Card title="2 · Map columns" actions={<Button appearance="primary" onClick={() => preview.mutate(undefined)} disabled={preview.isPending}>Validate</Button>}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 8 }}>
            {fields.data.fields.map((fl) => (
              <Field key={fl} label={`${fl}${fields.data!.required.includes(fl) ? ' *' : ''}`}>
                <Dropdown value={mapping[fl] || '— not mapped —'} onOptionSelect={(_, d) => setMapping({ ...mapping, [fl]: d.optionValue ?? '' })}><Option value="">— not mapped —</Option>{headers.map((h) => <Option key={h} value={h}>{h}</Option>)}</Dropdown>
              </Field>
            ))}
          </div>
        </Card>
      )}
      {preview.data && (
        <Card title={`3 · Validation: ${preview.data.valid} of ${preview.data.total} rows valid`} actions={<Button appearance="primary" disabled={!preview.data.valid || commit.isPending} onClick={() => commit.mutate(undefined)}>Import {preview.data.valid} rows</Button>}>
          <div style={{ maxHeight: 360, overflow: 'auto' }}>
            {preview.data.rows.filter((r) => r.errors.length).slice(0, 200).map((r) => <div key={r.row} style={{ padding: '4px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}` }}><Text weight="semibold">Row {r.row}:</Text> <Caption1 style={{ color: tokens.colorPaletteRedForeground1 }}>{r.errors.join('; ')}</Caption1></div>)}
            {preview.data.rows.every((r) => !r.errors.length) && <EmptyState title="All rows are valid" />}
          </div>
          {commit.data && <MessageBar layout="multiline" intent={commit.data.failed.length ? 'warning' : 'success'}><MessageBarBody>Imported {f.num(commit.data.imported)}. {commit.data.failed.length ? `Failed: ${commit.data.failed.map((x) => `row ${x.row} (${x.error})`).join('; ')}` : ''}</MessageBarBody></MessageBar>}
        </Card>
      )}
    </Page>
  );
}
