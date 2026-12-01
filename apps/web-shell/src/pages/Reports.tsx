import * as React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Caption1, Dropdown, Field, Input, Option, Text, tokens, Badge, Spinner, Menu, MenuTrigger, MenuPopover, MenuList, MenuItem, Combobox } from '@fluentui/react-components';
import { DocumentData24Regular, Play20Regular, ArrowDownload20Regular, Bookmark20Regular, Search20Regular, Print20Regular } from '@fluentui/react-icons';
import { DataGrid, Card, Grid, EmptyState, type GridColumn } from '@microflow/ui';
import { Page, useGridFmt, useExporter } from '../components/common';
import { useQ, useM, api } from '../state/hooks';
import { useApp } from '../state/store';
import { useFmt } from '../state/format';
import { notify } from '../components/feedback';

export function ReportsPage() {
  const nav = useNavigate();
  const lang = useApp((s) => s.lang);
  const cat = useQ(['report-catalog'], (a) => a.reports.catalog());
  const [q, setQ] = React.useState('');
  const groups = React.useMemo(() => {
    const m = new Map<string, NonNullable<typeof cat.data>>();
    for (const r of cat.data ?? []) {
      if (q && !`${r.title} ${r.title_bn} ${r.description}`.toLowerCase().includes(q.toLowerCase())) continue;
      m.set(r.group, [...(m.get(r.group) ?? []), r]);
    }
    return [...m];
  }, [cat, q]);
  return (
    <Page title="Report Center" subtitle={`${cat.data?.length ?? '…'} standard reports · MRA returns, portfolio, collection, financial and donor reports`}>
      <Input contentBefore={<Search20Regular />} placeholder="Find a report…" value={q} onChange={(_, d) => setQ(d.value)} style={{ maxWidth: 420 }} />
      {groups.map(([g, rs]) => (
        <div key={g} style={{ display: 'grid', gap: 8 }}>
          <Text weight="semibold" size={400}>{g} <Caption1>({rs.length})</Caption1></Text>
          <Grid min={260} gap={8}>
            {rs.map((r) => (
              <Card key={r.key} onClick={() => nav(`/reports/${r.key}`)} padding={14}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <DocumentData24Regular style={{ color: tokens.colorBrandForeground1, flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <Text weight="semibold" block>{lang === 'bn' ? r.title_bn : r.title}</Text>
                    <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{r.description}</Caption1>
                    {r.mra && <div><Badge size="small" appearance="tint" color="brand">MRA</Badge></div>}
                  </div>
                </div>
              </Card>
            ))}
          </Grid>
        </div>
      ))}
      {groups.length === 0 && !cat.isLoading && <EmptyState title="No report matches" />}
    </Page>
  );
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
export function ReportViewPage() {
  const { key } = useParams();
  const [sp] = useSearchParams();
  const f = useFmt();
  const lang = useApp((s) => s.lang);
  const cat = useQ(['report-catalog'], (a) => a.reports.catalog());
  const def = cat.data?.find((r) => r.key === key);
  const branches = useQ(['branches'], (a) => a.org.branches());
  const samities = useQ(['samity-options'], (a) => a.samity.options(), { enabled: !!def?.params.includes('samity') });
  const products = useQ(['loan-products'], (a) => a.loans.products(), { enabled: !!def?.params.includes('product') });
  const projects = useQ(['projects'], (a) => a.grants.projects(), { enabled: !!def?.params.includes('project') });
  const accounts = useQ(['posting-accounts'], (a) => a.accounts.postingAccounts(), { enabled: !!def?.params.includes('account') });
  const presets = useQ(['presets', key], (a) => a.reports.presets({ key: key! }));
  const today = iso(new Date());
  const [p, setP] = React.useState<Record<string, string>>({ date: today, from: iso(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), to: today, month: today.slice(0, 7), branchId: sp.get('branchId') ?? '', samityId: '', productId: '', projectId: '', accountId: '' });
  const [result, setResult] = React.useState<Awaited<ReturnType<ReturnType<typeof api>['reports']['run']>> | null>(null);
  const run = useM((a) => a.reports.run({ key: key!, params: p }), { onSuccess: setResult });
  const savePreset = useM((a, name: string) => a.reports.savePreset({ key: key!, name, params: p }), { success: 'Preset saved' });
  React.useEffect(() => {
    setResult(null);
    if (def && !def.params.some((x) => x === 'project' || x === 'account')) run.mutate(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, def?.key]);
  React.useEffect(() => {
    if (def?.params.includes('project') && !p.projectId && projects.data?.[0]) setP((x) => ({ ...x, projectId: projects.data![0].id }));
  }, [def, projects.data, p.projectId]);
  const fmt = useGridFmt();
  const exporter = useExporter(result?.title ?? def?.title ?? 'Report', result?.subtitle);
  const cols: GridColumn<Record<string, unknown>>[] = React.useMemo(() => (result?.columns ?? []).map((c) => ({ key: c.key, label: lang === 'bn' && c.label_bn ? c.label_bn : c.label, type: c.type === 'text' ? undefined : c.type, total: c.total, width: c.type === 'text' || !c.type ? (c.key === 'narration' || c.key === 'summary' ? 320 : 180) : undefined })), [result, lang]);
  const set = (k: string) => (_: unknown, d: { value?: string; optionValue?: string }) => setP({ ...p, [k]: d.optionValue ?? d.value ?? '' });
  if (!def) return <Page title="Report">{cat.isLoading ? <Spinner /> : <EmptyState title="Report not available for your role" />}</Page>;
  return (
    <Page back title={lang === 'bn' ? def.title_bn : def.title} subtitle={result ? `${result.subtitle ?? ''} · generated ${f.time(result.generatedAt)} by ${result.generatedBy}` : def.description} fill actions={[
      { key: 'run', label: 'Run report', icon: <Play20Regular />, primary: true, hotkey: 'F9', disabled: run.isPending, onClick: () => run.mutate(undefined) },
      ...(result ? [{ key: 'pdf', label: 'PDF', icon: <Print20Regular />, hotkey: 'Ctrl+P', onClick: () => void exporter('pdf', result.rows, cols) }, { key: 'xlsx', label: 'Excel', icon: <ArrowDownload20Regular />, onClick: () => void exporter('xlsx', result.rows, cols) }, { key: 'csv', label: 'CSV', onClick: () => void exporter('csv', result.rows, cols) }] : []),
    ]}>
      <Card padding={12}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
          {def.params.includes('date') && <Field label="As on"><Input type="date" value={p.date} onChange={set('date')} /></Field>}
          {def.params.includes('range') && <><Field label="From"><Input type="date" value={p.from} onChange={set('from')} /></Field><Field label="To"><Input type="date" value={p.to} onChange={set('to')} /></Field></>}
          {def.params.includes('month') && <Field label="Month"><Input type="month" value={p.month} onChange={set('month')} /></Field>}
          {def.params.includes('branch') && (branches.data?.length ?? 0) > 1 && <Field label="Branch"><Dropdown value={branches.data?.find((b) => b.id === p.branchId)?.name ?? 'All branches'} onOptionSelect={set('branchId')} style={{ minWidth: 180 }}><Option value="">All branches</Option>{branches.data!.map((b) => <Option key={b.id} value={b.id}>{b.name}</Option>)}</Dropdown></Field>}
          {def.params.includes('samity') && <Field label="Samity"><Dropdown value={samities.data?.find((b) => b.id === p.samityId)?.name ?? 'All samities'} onOptionSelect={set('samityId')} style={{ minWidth: 180 }}><Option value="">All samities</Option>{(samities.data ?? []).filter((s) => !p.branchId || s.branch_id === p.branchId).map((b) => <Option key={b.id} value={b.id}>{b.name}</Option>)}</Dropdown></Field>}
          {def.params.includes('product') && <Field label="Product"><Dropdown value={products.data?.find((b) => b.id === p.productId)?.name ?? 'All products'} onOptionSelect={set('productId')}><Option value="">All products</Option>{(products.data ?? []).map((b) => <Option key={b.id} value={b.id}>{b.name}</Option>)}</Dropdown></Field>}
          {def.params.includes('project') && <Field label="Project"><Dropdown value={projects.data?.find((b) => b.id === p.projectId)?.name ?? ''} onOptionSelect={set('projectId')} style={{ minWidth: 220 }}>{(projects.data ?? []).map((b) => <Option key={b.id} value={b.id}>{b.name}</Option>)}</Dropdown></Field>}
          {def.params.includes('account') && <Field label="Account"><Combobox value={accounts.data?.find((a) => a.id === p.accountId) ? `${accounts.data.find((a) => a.id === p.accountId)!.code} · ${accounts.data.find((a) => a.id === p.accountId)!.name}` : ''} onOptionSelect={set('accountId')} style={{ minWidth: 260 }}>{(accounts.data ?? []).map((a) => <Option key={a.id} value={a.id}>{`${a.code} · ${a.name}`}</Option>)}</Combobox></Field>}
          <Menu>
            <MenuTrigger disableButtonEnhancement><Button icon={<Bookmark20Regular />}>Presets</Button></MenuTrigger>
            <MenuPopover><MenuList>
              {(presets.data ?? []).map((x) => <MenuItem key={x.id} onClick={() => { setP({ ...p, ...JSON.parse(x.params) }); notify(`Preset “${x.name}” loaded – press Run`, 'info'); }}>{x.name}</MenuItem>)}
              <MenuItem onClick={() => { const n = window.prompt('Preset name'); if (n) savePreset.mutate(n); }}>Save current parameters…</MenuItem>
            </MenuList></MenuPopover>
          </Menu>
        </div>
      </Card>
      {result?.notes?.map((n) => <Caption1 key={n}>{n}</Caption1>)}
      <div style={{ flex: 1, minHeight: 400, display: 'flex' }}>
        {run.isPending && !result ? <Card style={{ flex: 1, display: 'grid', placeItems: 'center' }}><Spinner label="Generating…" /></Card> : result && result.key === key ? <DataGrid key={key} gridKey={`report-${key}`} rows={result.rows} columns={cols} fmt={fmt} onExport={exporter} rowClass={(r) => (r._bold ? 'mf-bold' : undefined)} /> : <Card style={{ flex: 1 }}><EmptyState icon={<Play20Regular />} title="Set parameters and run the report" /></Card>}
      </div>
    </Page>
  );
}
