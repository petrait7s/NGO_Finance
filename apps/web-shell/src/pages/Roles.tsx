import * as React from 'react';
import { Button, Caption1, Checkbox, Dropdown, Field, Input, Option, Text, Textarea, tokens, Badge, Divider, MessageBar, MessageBarBody } from '@fluentui/react-components';
import { Add20Regular, Copy20Regular, Delete20Regular, Save20Regular, ShieldKeyhole20Regular, ArrowUp20Regular, ArrowDown20Regular } from '@fluentui/react-icons';
import { ACTIONS, MODULES, NAV_GROUPS, SCOPES, SENSITIVE_FIELDS, navFor, mobileNavFor, resolvePermissions, SUPER_ADMIN, type Scope } from '@microflow/core';
import { Card } from '@microflow/ui';
import { Page } from '../components/common';
import { MoneyInput } from '../components/fields';
import { useQ, useM, api } from '../state/hooks';
import { useApp, useCan } from '../state/store';
import { useFmt } from '../state/format';
import { confirmDialog } from '../components/feedback';
import { NAV_ICONS } from '../shell/icons';
import { ACCENTS } from '../theme/theme';

type Role = Awaited<ReturnType<ReturnType<typeof api>['roles']['list']>>[number];
interface Draft { id?: string; code: string; name: string; name_bn: string; description: string; scope: Scope; approval_limit: number; permissions: string[]; hidden_fields: string[]; color: string }

const SCOPE_LABEL: Record<Scope, string> = { samity: 'Own samities', branch: 'Own branch', area: 'Own area (subtree)', zone: 'Own zone (subtree)', all: 'All branches' };

export function RolesPage() {
  const can = useCan();
  const f = useFmt();
  const lang = useApp((s) => s.lang);
  const roles = useQ(['roles'], (a) => a.roles.list());
  const [selId, setSelId] = React.useState<string | null>(null);
  const [d, setD] = React.useState<Draft | null>(null);
  const sel = roles.data?.find((r) => r.id === selId) ?? null;
  React.useEffect(() => {
    if (!selId && roles.data?.[0]) setSelId(roles.data[0].id);
  }, [roles.data, selId]);
  React.useEffect(() => {
    if (sel) setD({ id: sel.id, code: sel.code, name: sel.name, name_bn: sel.name_bn ?? '', description: sel.description ?? '', scope: sel.scope as Scope, approval_limit: sel.approval_limit, permissions: sel.permissions, hidden_fields: sel.hidden_fields, color: sel.color ?? '#0F6CBD' });
  }, [sel]);
  const save = useM((a, x: Draft) => a.roles.save(x), { success: 'Role saved – menus update immediately' });
  const dup = useM((a, id: string) => a.roles.duplicate({ id }), { success: 'Role duplicated', onSuccess: (id) => setSelId(id) });
  const del = useM((a, id: string) => a.roles.remove({ id }), { success: 'Role deleted', onSuccess: () => setSelId(null) });
  const isSuper = d?.code === SUPER_ADMIN;
  const editable = can('roles', d?.id ? 'edit' : 'create') && !isSuper;
  const preview = React.useMemo(() => (d ? resolvePermissions([{ code: d.code, permissions: d.permissions, hidden_fields: d.hidden_fields, scope: d.scope, approval_limit: d.approval_limit }]) : null), [d]);
  const toggle = (perm: string) => d && setD({ ...d, permissions: d.permissions.includes(perm) ? d.permissions.filter((p) => p !== perm) : [...d.permissions, perm] });
  const toggleRow = (mod: string, acts: readonly string[]) => {
    if (!d) return;
    const all = acts.every((a) => d.permissions.includes(`${mod}.${a}`));
    const rest = d.permissions.filter((p) => !p.startsWith(mod + '.'));
    setD({ ...d, permissions: all ? rest : [...rest, ...acts.map((a) => `${mod}.${a}`)] });
  };
  return (
    <Page title="Role Builder" subtitle="Roles are data – permissions × scope × approval limit. Nothing is hard-coded." actions={[
      ...(can('roles', 'create') ? [{ key: 'new', label: 'New role', icon: <Add20Regular />, onClick: () => { setSelId(null); setD({ code: 'new_role', name: 'New role', name_bn: '', description: '', scope: 'branch', approval_limit: 0, permissions: ['dashboard.view'], hidden_fields: [], color: '#5B5FC7' }); } }] : []),
      ...(d && editable ? [{ key: 'save', label: 'Save role', icon: <Save20Regular />, primary: true, hotkey: 'Ctrl+S', disabled: save.isPending, onClick: () => save.mutate(d) }] : []),
    ]}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) minmax(0, 1fr) minmax(220px, 280px)', gap: 12, alignItems: 'start' }} className="mf-roles">
        <Card padding={8}>
          {(roles.data ?? []).map((r) => (
            <button key={r.id} onClick={() => setSelId(r.id)} style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%', padding: '10px 8px', border: 'none', borderRadius: 6, background: r.id === selId ? tokens.colorSubtleBackgroundSelected : 'transparent', color: tokens.colorNeutralForeground1, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
              <span style={{ width: 10, height: 10, borderRadius: 5, background: r.color ?? '#999' }} />
              <span style={{ flex: 1 }}><Text weight={r.id === selId ? 'semibold' : 'regular'} block>{lang === 'bn' ? r.name_bn ?? r.name : r.name}</Text><Caption1>{r.user_count} users · {SCOPE_LABEL[r.scope as Scope]}</Caption1></span>
              {r.code === SUPER_ADMIN && <ShieldKeyhole20Regular />}
            </button>
          ))}
          <Divider style={{ margin: '8px 0' }} />
          <ApprovalChain roles={roles.data ?? []} />
        </Card>
        {d && (
          <div style={{ display: 'grid', gap: 12, minWidth: 0, overflow: 'hidden' }}>
            {isSuper && <MessageBar intent="info" layout="multiline"><MessageBarBody>Super Admin always holds every permission and cannot be restricted or deleted. Only its name, description and colour are editable.</MessageBarBody></MessageBar>}
            <Card title="Role" actions={d.id && <>{can('roles', 'create') && <Button size="small" icon={<Copy20Regular />} onClick={() => dup.mutate(d.id!)}>Duplicate</Button>}{can('roles', 'delete') && !isSuper && <Button size="small" icon={<Delete20Regular />} onClick={async () => { if ((await confirmDialog({ title: `Delete role ${d.name}?`, danger: true, confirm: 'Delete' })) !== false) del.mutate(d.id!); }}>Delete</Button>}</>}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
                <Field label="Name"><Input value={d.name} onChange={(_, x) => setD({ ...d, name: x.value })} disabled={!can('roles', 'edit')} /></Field>
                <Field label="নাম (বাংলা)"><Input value={d.name_bn} onChange={(_, x) => setD({ ...d, name_bn: x.value })} /></Field>
                <Field label="Code"><Input value={d.code} onChange={(_, x) => setD({ ...d, code: x.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} disabled={isSuper || !!d.id} /></Field>
                <Field label="Data scope"><Dropdown value={SCOPE_LABEL[d.scope]} disabled={!editable} onOptionSelect={(_, x) => setD({ ...d, scope: x.optionValue as Scope })}>{SCOPES.map((s) => <Option key={s} value={s}>{SCOPE_LABEL[s]}</Option>)}</Dropdown></Field>
                <MoneyInput label="Loan approval limit" value={d.approval_limit} onChange={(v) => setD({ ...d, approval_limit: v ?? 0 })} disabled={!editable} hint="Escalates above this amount" />
                <Field label="Colour"><div style={{ display: 'flex', gap: 6 }}>{[...ACCENTS.map((a) => a.value), '#64748B'].map((c) => <button key={c} onClick={() => setD({ ...d, color: c })} aria-label={c} style={{ width: 24, height: 24, borderRadius: 12, background: c, border: d.color === c ? '2px solid #000' : '2px solid transparent', cursor: 'pointer' }} />)}</div></Field>
              </div>
              <Field label="Description"><Textarea value={d.description} onChange={(_, x) => setD({ ...d, description: x.value })} /></Field>
            </Card>
            <Card title={`Permission matrix · ${isSuper ? 'all' : d.permissions.length} granted`} padding={0}>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr style={{ background: tokens.colorNeutralBackground2 }}><th style={{ textAlign: 'left', padding: '8px 12px', position: 'sticky', left: 0, background: tokens.colorNeutralBackground2 }}>Module</th>{ACTIONS.map((a) => <th key={a} style={{ padding: 8, textTransform: 'capitalize', fontWeight: 600 }}>{a}</th>)}</tr></thead>
                  <tbody>
                    {Object.keys(NAV_GROUPS).map((g) => {
                      const mods = MODULES.filter((m) => m.group === g);
                      if (!mods.length) return null;
                      return (
                        <React.Fragment key={g}>
                          <tr><td colSpan={8} style={{ padding: '10px 12px 4px', fontSize: 11, fontWeight: 600, color: tokens.colorNeutralForeground3, textTransform: 'uppercase', letterSpacing: '.05em' }}>{lang === 'bn' ? NAV_GROUPS[g].label_bn : NAV_GROUPS[g].label}</td></tr>
                          {mods.map((m) => (
                            <tr key={m.key} style={{ borderTop: `1px solid ${tokens.colorNeutralStroke3}` }}>
                              <td style={{ padding: '4px 12px', position: 'sticky', left: 0, background: tokens.colorNeutralBackground1 }}><button onClick={() => editable && toggleRow(m.key, m.actions)} style={{ border: 'none', background: 'none', padding: 0, cursor: editable ? 'pointer' : 'default', color: tokens.colorNeutralForeground1, fontFamily: 'inherit', textAlign: 'left' }} title="Toggle whole row">{lang === 'bn' ? m.label_bn : m.label}</button></td>
                              {ACTIONS.map((a) => <td key={a} style={{ textAlign: 'center' }}>{m.actions.includes(a) ? <Checkbox checked={isSuper || d.permissions.includes(`${m.key}.${a}`)} disabled={!editable} onChange={() => toggle(`${m.key}.${a}`)} aria-label={`${m.label} ${a}`} /> : <span style={{ color: tokens.colorNeutralForeground4 }}>—</span>}</td>)}
                            </tr>
                          ))}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card title="Field-level privacy" >
              <Caption1>Hidden fields are masked in screens, lists, reports and exports for users whose roles all hide them.</Caption1>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>{SENSITIVE_FIELDS.map((fl) => <Checkbox key={fl.key} label={`Hide ${lang === 'bn' ? fl.label_bn : fl.label}`} checked={d.hidden_fields.includes(fl.key)} disabled={!editable} onChange={(_, x) => setD({ ...d, hidden_fields: x.checked ? [...d.hidden_fields, fl.key] : d.hidden_fields.filter((h) => h !== fl.key) })} />)}</div>
            </Card>
          </div>
        )}
        {preview && (
          <Card title="Live menu preview">
            <Caption1>What a user with only this role will see</Caption1>
            {Object.keys(NAV_GROUPS).map((g) => {
              const items = navFor(preview).filter((n) => n.group === g);
              if (!items.length) return null;
              return (
                <div key={g}>
                  <Caption1 style={{ fontWeight: 600, color: tokens.colorNeutralForeground3, textTransform: 'uppercase', fontSize: 10 }}>{NAV_GROUPS[g].label}</Caption1>
                  {items.map((n) => { const I = NAV_ICONS[n.icon]; return <div key={n.key} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0', fontSize: 13 }}>{I && <I />}{lang === 'bn' ? n.label_bn : n.label}</div>; })}
                </div>
              );
            })}
            <Divider />
            <Caption1 style={{ fontWeight: 600 }}>Phone bottom bar</Caption1>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{mobileNavFor(preview).map((n) => <Badge key={n.key} appearance="tint">{n.label.replace(' Sheet', '')}</Badge>)}<Badge appearance="outline">More</Badge></div>
            <Caption1>Scope: {SCOPE_LABEL[preview.scope]} · approval limit {f.money(preview.approvalLimit === Number.MAX_SAFE_INTEGER ? 0 : preview.approvalLimit)}</Caption1>
          </Card>
        )}
      </div>
      <style>{`@media (max-width: 1500px) { .mf-roles { grid-template-columns: minmax(200px, 240px) minmax(0, 1fr) !important; } .mf-roles > :nth-child(3) { grid-column: 1 / -1; } } @media (max-width: 900px) { .mf-roles { grid-template-columns: 1fr !important; } }`}</style>
    </Page>
  );
}

function ApprovalChain({ roles }: { roles: Role[] }) {
  const can = useCan();
  const f = useFmt();
  const chain = useQ(['approval-chain'], (a) => a.roles.approvalChain({ entity: 'loan' }));
  const [steps, setSteps] = React.useState<{ role_id: string; max_amount: number }[] | null>(null);
  React.useEffect(() => {
    if (chain.data) setSteps(chain.data.map((c) => ({ role_id: c.role_id, max_amount: c.max_amount })));
  }, [chain.data]);
  const save = useM((a) => a.roles.saveApprovalChain({ entity: 'loan', steps: steps! }), { success: 'Approval chain saved' });
  if (!steps) return null;
  const move = (i: number, d: number) => {
    const s = [...steps];
    [s[i], s[i + d]] = [s[i + d], s[i]];
    setSteps(s);
  };
  return (
    <div style={{ display: 'grid', gap: 6, padding: 4 }}>
      <Text weight="semibold">Loan approval chain</Text>
      <Caption1>The first step whose limit covers the amount gives final approval; earlier steps recommend.</Caption1>
      {steps.map((s, i) => (
        <div key={i} style={{ display: 'grid', gap: 4, padding: 6, borderRadius: 6, background: tokens.colorNeutralBackground3 }}>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <Badge shape="circular" size="small">{i + 1}</Badge>
            <Dropdown size="small" value={roles.find((r) => r.id === s.role_id)?.name ?? ''} disabled={!can('roles', 'edit')} onOptionSelect={(_, d) => setSteps(steps.map((x, k) => (k === i ? { ...x, role_id: d.optionValue! } : x)))} style={{ minWidth: 0, flex: 1 }}>{roles.map((r) => <Option key={r.id} value={r.id}>{r.name}</Option>)}</Dropdown>
            {can('roles', 'edit') && <><Button size="small" appearance="subtle" icon={<ArrowUp20Regular />} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Up" /><Button size="small" appearance="subtle" icon={<ArrowDown20Regular />} disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="Down" /><Button size="small" appearance="subtle" icon={<Delete20Regular />} disabled={steps.length === 1} onClick={() => setSteps(steps.filter((_, k) => k !== i))} aria-label="Remove" /></>}
          </div>
          <MoneyInput value={s.max_amount} onChange={(v) => setSteps(steps.map((x, k) => (k === i ? { ...x, max_amount: v ?? 0 } : x)))} disabled={!can('roles', 'edit')} />
          <Caption1>up to {f.money(s.max_amount)}</Caption1>
        </div>
      ))}
      {can('roles', 'edit') && <div style={{ display: 'flex', gap: 6 }}><Button size="small" icon={<Add20Regular />} onClick={() => setSteps([...steps, { role_id: roles[0]?.id ?? '', max_amount: (steps[steps.length - 1]?.max_amount ?? 0) * 2 || 10000000 }])}>Step</Button><Button size="small" appearance="primary" onClick={() => save.mutate(undefined)}>Save chain</Button></div>}
    </div>
  );
}
