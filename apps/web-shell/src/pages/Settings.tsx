import * as React from 'react';
import { Button, Caption1, Field, Input, Text, Textarea, tokens, TabList, Tab, Switch, Dropdown, Option, RadioGroup, Radio, MessageBar, MessageBarBody, Spinner, ProgressBar, Badge } from '@fluentui/react-components';
import { Save20Regular, ImageAdd20Regular, Database20Regular, ShieldCheckmark20Regular, ArrowDownload20Regular, ArrowUpload20Regular, ArrowReset20Regular, Delete20Regular, Add20Regular, Copy20Regular, ArrowSync20Regular, SlideText20Regular, Key20Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { Card, Grid, Kpi, Skeleton } from '@microflow/ui';
import { Page, Avatar, KV, useOrg } from '../components/common';
import { useQ, useM, useIsMobile } from '../state/hooks';
import { useApp, useCan } from '../state/store';
import { useFmt } from '../state/format';
import { ACCENTS, type ThemeMode } from '../theme/theme';
import { pickImageFile, pickFile, bytesToBase64, shareBackup } from '../platform/native';
import { platformKind, onEvent } from '../platform/client';
import { desktop } from '../platform/bridge';
import { confirmDialog, notify } from '../components/feedback';
import { APP_VERSION } from '../version';
import { PetraCredit } from '../components/Brand';

export function SettingsPage() {
  const can = useCan();
  const mobile = useIsMobile();
  const [tab, setTab] = React.useState('org');
  const { t } = useTranslation();
  const tabs = [['org', 'Organization & branding'], ['appearance', 'Appearance'], ['db', 'Database'], ['backup', 'Backup & Restore'], ['holidays', 'Holidays'], ['series', 'Number series'], ['sms', 'SMS templates'], ['updates', 'Updates'], ['demo', 'Demo tools'], ['about', 'About']].filter(([k]) => can('settings', 'view') || k === 'appearance' || k === 'about');
  return (
    <Page title="Settings">
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as string)} size="small" style={{ overflowX: 'auto' }} vertical={false}>
        {tabs.map(([k, l]) => <Tab key={k} value={k}>{t(l)}</Tab>)}
      </TabList>
      <div style={{ maxWidth: mobile ? undefined : 980 }}>
        {tab === 'org' && <OrgSettings />}
        {tab === 'appearance' && <Appearance />}
        {tab === 'db' && <DatabaseInfo />}
        {tab === 'backup' && <Backup />}
        {tab === 'holidays' && <Holidays />}
        {tab === 'series' && <Series />}
        {tab === 'sms' && <SmsTemplates />}
        {tab === 'updates' && <Updates />}
        {tab === 'demo' && <DemoTools />}
        {tab === 'about' && <About />}
      </div>
    </Page>
  );
}

function useSettingsForm(keys: string[]) {
  const settings = useApp((s) => s.settings);
  const [v, setV] = React.useState<Record<string, string>>({});
  React.useEffect(() => setV(Object.fromEntries(keys.map((k) => [k, settings[k] ?? '']))), [settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useM((a) => a.settings.set({ values: v }), { success: 'Settings saved – applied everywhere' });
  return { v, set: (k: string) => (_: unknown, d: { value: string }) => setV({ ...v, [k]: d.value }), setV, save };
}

function OrgSettings() {
  const can = useCan();
  const { v, set, setV, save } = useSettingsForm(['org.name', 'org.name_bn', 'org.short', 'org.logo', 'org.accent', 'org.address', 'org.phone', 'org.email', 'org.reg_no', 'org.mra_license', 'receipt.header', 'receipt.footer']);
  const dis = !can('settings', 'edit');
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Card title="White-label branding" actions={<Button appearance="primary" icon={<Save20Regular />} disabled={dis || save.isPending} onClick={() => save.mutate(undefined)}>Save & apply</Button>}>
        <Caption1>Change the NGO name, logo and accent colour – the splash, login, receipts, vouchers and reports update instantly.</Caption1>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ width: 88, height: 88, borderRadius: 16, border: `1px dashed ${tokens.colorNeutralStroke1}`, display: 'grid', placeItems: 'center', overflow: 'hidden', background: tokens.colorNeutralBackground3 }}>{v['org.logo'] ? <img src={v['org.logo']} alt="Logo" style={{ maxWidth: '100%', maxHeight: '100%' }} /> : <Text size={700} weight="bold" style={{ color: v['org.accent'] }}>{(v['org.short'] || 'M')[0]}</Text>}</div>
          <div style={{ display: 'grid', gap: 6 }}>
            <Button icon={<ImageAdd20Regular />} disabled={dis} onClick={async () => { const img = await pickImageFile(); if (img) { if (img.length > 700_000) notify('Logo is large – a small PNG (≤ 500 KB) is recommended', 'warning'); setV({ ...v, 'org.logo': img }); } }}>Upload logo</Button>
            {v['org.logo'] && <Button appearance="subtle" disabled={dis} onClick={() => setV({ ...v, 'org.logo': '' })}>Remove logo</Button>}
          </div>
          <Field label="Accent colour"><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{ACCENTS.map((a) => <button key={a.value} disabled={dis} title={a.name} onClick={() => setV({ ...v, 'org.accent': a.value })} style={{ width: 32, height: 32, borderRadius: 16, background: a.value, border: v['org.accent'] === a.value ? `3px solid ${tokens.colorNeutralForeground1}` : '2px solid transparent', cursor: 'pointer' }} />)}<input type="color" aria-label="Custom colour" value={v['org.accent'] || '#075B62'} onChange={(e) => setV({ ...v, 'org.accent': e.target.value })} disabled={dis} style={{ width: 40, height: 32, border: 'none', background: 'none' }} /></div></Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
          <Field label="Organization name"><Input value={v['org.name']} onChange={set('org.name')} disabled={dis} /></Field>
          <Field label="সংগঠনের নাম (বাংলা)"><Input value={v['org.name_bn']} onChange={set('org.name_bn')} disabled={dis} /></Field>
          <Field label="Short name"><Input value={v['org.short']} onChange={set('org.short')} disabled={dis} maxLength={10} /></Field>
          <Field label="Phone"><Input value={v['org.phone']} onChange={set('org.phone')} disabled={dis} /></Field>
          <Field label="Email"><Input value={v['org.email']} onChange={set('org.email')} disabled={dis} /></Field>
          <Field label="NGO Affairs Bureau reg."><Input value={v['org.reg_no']} onChange={set('org.reg_no')} disabled={dis} /></Field>
          <Field label="MRA licence no"><Input value={v['org.mra_license']} onChange={set('org.mra_license')} disabled={dis} /></Field>
        </div>
        <Field label="Address"><Input value={v['org.address']} onChange={set('org.address')} disabled={dis} /></Field>
      </Card>
      <Card title="Receipt & letterhead">
        <Field label="Receipt header line"><Input value={v['receipt.header']} onChange={set('receipt.header')} disabled={dis} /></Field>
        <Field label="Receipt footer"><Textarea value={v['receipt.footer']} onChange={set('receipt.footer')} disabled={dis} /></Field>
      </Card>
    </div>
  );
}

function Appearance() {
  const { t } = useTranslation();
  const s = useApp();
  return (
    <Card title={t('Appearance')}>
      <Field label={t('Theme')}><RadioGroup layout="horizontal" value={s.theme} onChange={(_, d) => s.setPref('theme', d.value as ThemeMode)}><Radio value="light" label={t('Light')} /><Radio value="dark" label={t('Dark')} /><Radio value="contrast" label={t('High contrast')} /><Radio value="system" label="System" /></RadioGroup></Field>
      <Field label={t('Accent color')} hint="Personal override of the organization colour"><div style={{ display: 'flex', gap: 8 }}><button onClick={() => s.setPref('accentOverride', null)} style={{ padding: '4px 10px', borderRadius: 16, border: `1px solid ${tokens.colorNeutralStroke1}`, background: !s.accentOverride ? tokens.colorBrandBackground2 : 'transparent', cursor: 'pointer', color: tokens.colorNeutralForeground1 }}>Organization</button>{ACCENTS.map((a) => <button key={a.value} title={a.name} onClick={() => s.setPref('accentOverride', a.value)} style={{ width: 28, height: 28, borderRadius: 14, background: a.value, border: s.accentOverride === a.value ? `3px solid ${tokens.colorNeutralForeground1}` : '2px solid transparent', cursor: 'pointer' }} />)}</div></Field>
      <Field label={t('Density')}><RadioGroup layout="horizontal" value={s.density} onChange={(_, d) => s.setPref('density', d.value as 'compact')}><Radio value="comfortable" label={t('Comfortable')} /><Radio value="compact" label={t('Compact')} /></RadioGroup></Field>
      <Field label={t('Language')}><RadioGroup layout="horizontal" value={s.lang} onChange={(_, d) => s.setPref('lang', d.value as 'en')}><Radio value="en" label="English" /><Radio value="bn" label="বাংলা" /></RadioGroup></Field>
      <Switch checked={s.banglaDigits} onChange={(_, d) => s.setPref('banglaDigits', d.checked)} label={t('Bangla digits') + ' (০১২৩)'} />
    </Card>
  );
}

function DatabaseInfo() {
  const f = useFmt();
  const q = useQ(['db-info'], (a) => a.system.dbInfo());
  const chk = useM((a) => a.system.integrityCheck(), { onSuccess: (r) => notify(r.ok ? 'Database integrity OK · ledger balanced' : `Problems: ${r.sqlite.join(', ')}${r.ledgerBalanced ? '' : ' · ledger NOT balanced'}`, r.ok ? 'success' : 'error') });
  if (!q.data) return <Skeleton h={200} />;
  const d = q.data;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Card title="Current database" actions={<Button icon={<ShieldCheckmark20Regular />} onClick={() => chk.mutate(undefined)} disabled={chk.isPending}>{chk.isPending ? <Spinner size="tiny" /> : 'Run integrity check'}</Button>}>
        <KV cols={3} items={[['Engine', `${d.engine.toUpperCase()} ${d.version ?? ''}`], ['Driver', d.driver], ['Location', <code key="l" style={{ fontSize: 12 }}>{d.location}</code>], ['Size', `${(d.sizeBytes / 1024 / 1024).toFixed(2)} MB`], ['Schema version', d.schemaVersion], ['Pages', d.pageCount]]} />
      </Card>
      <Grid min={150}>{Object.entries(d.counts).map(([k, n]) => <Kpi key={k} label={k.replace(/_/g, ' ')} value={f.num(n)} icon={<Database20Regular />} />)}</Grid>
      <Card title="Database engines">
        <Caption1>MicroFlow talks to the database only through a DatabaseAdapter interface and a Kysely dialect. SQLite is used on every device today; PostgreSQL, MySQL or SQL Server adapters can be added for a central server without changing business logic. Every table already carries id (UUID v7), created/updated stamps, soft-delete, version and device id for sync.</Caption1>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><Badge appearance="filled" color="success">SQLite · active</Badge><Badge appearance="outline">PostgreSQL · adapter-ready</Badge><Badge appearance="outline">MySQL · adapter-ready</Badge><Badge appearance="outline">SQL Server · adapter-ready</Badge></div>
      </Card>
    </div>
  );
}

function Backup() {
  const f = useFmt();
  const can = useCan();
  const list = useQ(['backups'], (a) => a.system.listBackups());
  const { v, set, save } = useSettingsForm(['backup.schedule', 'backup.encrypt']);
  const [pw, setPw] = React.useState('');
  const backup = useM((a) => a.system.backup({ password: pw || null }), { success: (r) => `Backup saved: ${r.name}` });
  const restore = useM((a, x: { location?: string; base64?: string; password?: string | null }) => a.system.restore(x), { success: 'Restore complete – please sign in again' });
  const doRestore = async (x: { location?: string; base64?: string }, encrypted: boolean) => {
    if ((await confirmDialog({ title: 'Restore this backup?', body: 'The current data is replaced after the backup passes an integrity check. A safety copy is kept in memory and rolled back on failure.', danger: true, confirm: 'Restore' })) === false) return;
    const password = encrypted ? await confirmDialog({ title: 'Backup password', input: 'Password' }) : null;
    if (encrypted && !password) return;
    restore.mutate({ ...x, password: password || null });
  };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Card title="Create backup">
        <Field label="Encryption password (optional)" hint="AES-256-GCM. Keep the password safe – it cannot be recovered."><Input type="password" value={pw} onChange={(_, d) => setPw(d.value)} /></Field>
        <div style={{ display: 'flex', gap: 8 }}><Button appearance="primary" icon={<ArrowDownload20Regular />} disabled={!can('backup', 'create') || backup.isPending} onClick={() => backup.mutate(undefined)}>Back up now</Button></div>
        <Field label="Scheduled backup"><Dropdown value={v['backup.schedule'] || 'daily'} onOptionSelect={(_, d) => set('backup.schedule')(null, { value: d.optionValue! })}><Option value="off">Off</Option><Option value="daily">Daily (on first start each day)</Option><Option value="weekly">Weekly</Option></Dropdown></Field>
        <Button size="small" onClick={() => save.mutate(undefined)} style={{ justifySelf: 'start' }}>Save schedule</Button>
      </Card>
      <Card title="Restore" actions={can('backup', 'approve') && <Button icon={<ArrowUpload20Regular />} onClick={async () => { const file = await pickFile('.mfdb,.mfenc,.db,.sqlite'); if (!file) return; const bytes = new Uint8Array(await file.arrayBuffer()); void doRestore({ base64: bytesToBase64(bytes) }, file.name.endsWith('.mfenc')); }}>Restore from file…</Button>}>
        {(list.data ?? []).length === 0 ? <Caption1>No backups yet on this device.</Caption1> : list.data!.map((b) => (
          <div key={b.location} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, flexWrap: 'wrap' }}>
            <Text style={{ flex: 1, minWidth: 200 }}>{b.name}<br /><Caption1>{b.size ? `${(b.size / 1024 / 1024).toFixed(2)} MB` : ''} {b.at ? f.time(b.at) : ''}</Caption1></Text>
            {platformKind === 'mobile' && <Button size="small" onClick={() => void shareBackup(b.location)}>Share</Button>}
            {can('backup', 'approve') && <Button size="small" onClick={() => void doRestore({ location: b.location }, b.name.endsWith('.mfenc'))}>Restore</Button>}
          </div>
        ))}
        {platformKind === 'mobile' && <Caption1>Android backups are stored in Documents/backups and can be shared to Drive, email or another phone.</Caption1>}
      </Card>
    </div>
  );
}

function Holidays() {
  const f = useFmt();
  const can = useCan();
  const q = useQ(['holidays'], (a) => a.settings.holidays());
  const [v, setV] = React.useState({ date: '', name: '', name_bn: '' });
  const add = useM((a) => a.settings.saveHoliday(v), { success: 'Holiday added – future schedules skip it', onSuccess: () => setV({ date: '', name: '', name_bn: '' }) });
  const del = useM((a, id: string) => a.settings.deleteHoliday({ id }), { success: 'Holiday removed' });
  return (
    <Card title="Holidays" actions={<Caption1>Fridays are always weekly holidays</Caption1>}>
      {can('settings', 'edit') && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}><Field label="Date"><Input type="date" value={v.date} onChange={(_, d) => setV({ ...v, date: d.value })} /></Field><Field label="Name"><Input value={v.name} onChange={(_, d) => setV({ ...v, name: d.value })} /></Field><Field label="বাংলা"><Input value={v.name_bn} onChange={(_, d) => setV({ ...v, name_bn: d.value })} /></Field><Button icon={<Add20Regular />} disabled={!v.date || v.name.length < 2} onClick={() => add.mutate(undefined)}>Add</Button></div>}
      {(q.data ?? []).filter((h) => h.date >= new Date().toISOString().slice(0, 4)).map((h) => (
        <div key={h.id} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, alignItems: 'center' }}><Text style={{ width: 130 }}>{f.date(h.date)}</Text><Text style={{ flex: 1 }}>{h.name} <Caption1>{h.name_bn}</Caption1></Text>{can('settings', 'edit') && <Button size="small" appearance="subtle" icon={<Delete20Regular />} onClick={() => del.mutate(h.id)} aria-label="Remove" />}</div>
      ))}
    </Card>
  );
}

function Series() {
  const can = useCan();
  const q = useQ(['number-series'], (a) => a.settings.numberSeries());
  const save = useM((a, x: { id: string; prefix: string; next_value: number; padding: number }) => a.settings.saveNumberSeries(x), { success: 'Number series updated' });
  const [edit, setEdit] = React.useState<Record<string, { prefix: string; next_value: number; padding: number }>>({});
  const rows = (q.data ?? []).filter((s) => !s.key.startsWith('receipt.') && !s.key.startsWith('voucher.')).concat((q.data ?? []).filter((s) => s.key.startsWith('voucher.')).slice(-8));
  return (
    <Card title="Number series" actions={<Caption1>Member, loan, savings, samity, voucher, staff and asset numbers</Caption1>}>
      {rows.map((s) => {
        const e = edit[s.id] ?? { prefix: s.prefix, next_value: s.next_value, padding: s.padding };
        return (
          <div key={s.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(140px,1fr) 120px 110px 80px auto', gap: 8, alignItems: 'center', padding: '4px 0' }}>
            <Text>{s.key}</Text>
            <Input size="small" value={e.prefix} onChange={(_, d) => setEdit({ ...edit, [s.id]: { ...e, prefix: d.value } })} disabled={!can('settings', 'edit')} />
            <Input size="small" type="number" value={String(e.next_value)} onChange={(_, d) => setEdit({ ...edit, [s.id]: { ...e, next_value: Number(d.value) } })} disabled={!can('settings', 'edit')} />
            <Caption1>{e.prefix}{String(e.next_value).padStart(e.padding, '0')}</Caption1>
            {edit[s.id] && <Button size="small" appearance="primary" onClick={() => save.mutate({ id: s.id, ...e })}>Save</Button>}
          </div>
        );
      })}
    </Card>
  );
}

function SmsTemplates() {
  const { v, set, save } = useSettingsForm(['sms.due_template', 'sms.receipt_template']);
  return (
    <Card title="SMS templates" actions={<Button appearance="primary" onClick={() => save.mutate(undefined)}>Save</Button>}>
      <Caption1>Placeholders: {'{name} {amount} {date} {receipt} {org} {loan_no}'}. Connect an SMS gateway later; templates are stored now.</Caption1>
      <Field label="Installment due reminder"><Textarea value={v['sms.due_template']} onChange={set('sms.due_template')} /></Field>
      <Field label="Collection receipt"><Textarea value={v['sms.receipt_template']} onChange={set('sms.receipt_template')} /></Field>
      <Caption1>Preview: {(v['sms.receipt_template'] ?? '').replace('{name}', 'রহিমা বেগম').replace('{amount}', '৫৬০').replace('{receipt}', 'R261201-MIRZ-0001').replace('{org}', useOrg().short)}</Caption1>
    </Card>
  );
}

function Updates() {
  const { v, set, save } = useSettingsForm(['update.channel', 'update.url', 'sync.server_url']);
  const [busy, setBusy] = React.useState(false);
  const check = async () => {
    setBusy(true);
    try {
      const d = desktop();
      if (d) {
        const r = await d.checkForUpdates();
        notify(r.available ? `Update ${r.version} available – it will download in the background` : r.message ?? 'You are on the latest version', r.available ? 'success' : 'info');
      } else notify(platformKind === 'mobile' ? 'Android: new APK versions are announced here when the update server lists one' : 'Web preview is always current', 'info');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Updates" actions={<Button icon={<ArrowSync20Regular />} onClick={check} disabled={busy}>Check for updates</Button>}>
      <Field label="Update channel"><Dropdown value={v['update.channel'] || 'stable'} onOptionSelect={(_, d) => set('update.channel')(null, { value: d.optionValue! })}><Option value="stable">Stable</Option><Option value="beta">Beta</Option></Dropdown></Field>
      <Field label="Update server URL (electron-updater generic provider)"><Input value={v['update.url']} onChange={set('update.url')} /></Field>
      <Field label="Sync server URL" hint="Leave empty to use the built-in simulated server"><Input value={v['sync.server_url']} onChange={set('sync.server_url')} placeholder="https://sync.example.org" /></Field>
      <Button appearance="primary" onClick={() => save.mutate(undefined)} style={{ justifySelf: 'start' }}>Save</Button>
    </Card>
  );
}

function DemoTools() {
  const can = useCan();
  const setTour = useApp((s) => s.setTour);
  const [prog, setProg] = React.useState<{ phase: string; pct: number } | null>(null);
  React.useEffect(() => onEvent('seed-progress', (p) => setProg(p as { phase: string; pct: number })), []);
  const reset = useM((a) => a.system.resetDemo(), { success: (r) => `Demo data reloaded: ${r.members} members, ${r.loans} loans` });
  const empty = useM((a) => a.system.emptyMode(), { success: 'Empty mode – the setup wizard will start' });
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Card title="Presentation">
        <Button icon={<SlideText20Regular />} onClick={() => setTour(true)} style={{ justifySelf: 'start' }}>Start Demo Tour</Button>
        <Caption1>Switch between demo roles from the profile menu (top-right) to show how screens change by grade.</Caption1>
      </Card>
      <Card title="Data">
        <MessageBar layout="multiline" intent="warning"><MessageBarBody>Both actions replace all data on this device.</MessageBarBody></MessageBar>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button appearance="primary" icon={<ArrowReset20Regular />} disabled={!can('settings', 'edit') || reset.isPending} onClick={async () => { if ((await confirmDialog({ title: 'Reset demo data?', body: 'Re-seeds the full deterministic demo dataset (~1,500 members, 900+ loans, 10 months of ledger).', danger: true, confirm: 'Reset' })) !== false) reset.mutate(undefined); }}>Reset demo data</Button>
          <Button icon={<Delete20Regular />} disabled={!can('settings', 'edit') || empty.isPending} onClick={async () => { if ((await confirmDialog({ title: 'Load empty mode?', body: 'Deletes everything and starts the first-run setup wizard.', danger: true, confirm: 'Wipe & start fresh' })) !== false) empty.mutate(undefined); }}>Load empty mode</Button>
        </div>
        {reset.isPending && prog && <><ProgressBar value={prog.pct / 100} thickness="large" /><Caption1>{prog.phase} · {prog.pct}%</Caption1></>}
      </Card>
    </div>
  );
}

function About() {
  const st = useQ(['system-status'], (a) => a.system.status());
  const org = useOrg();
  const diag = async () => {
    const d = desktop();
    const info = { app: 'MicroFlow', version: APP_VERSION, platform: platformKind, org: org.nameEn, status: st.data, ua: navigator.userAgent, screen: `${screen.width}x${screen.height}`, ...(d ? await d.diagnostics() : {}) };
    await navigator.clipboard?.writeText(JSON.stringify(info, null, 2));
    notify('Diagnostics copied to clipboard', 'success');
  };
  return (
    <Card title="About MicroFlow" actions={<Button icon={<Copy20Regular />} onClick={diag}>Copy diagnostics</Button>}>
      <KV cols={3} items={[['Version', APP_VERSION], ['Platform', platformKind], ['Device id', st.data?.deviceId], ['Organization', org.nameEn], ['Business date', st.data?.today], ['Build', import.meta.env.MODE]]} />
      <Caption1>MicroFlow is a complete operating platform for NGOs and microfinance institutions: offline-first, role-aware and aligned with MRA reporting.</Caption1>
      <PetraCredit />
    </Card>
  );
}

export function ProfilePage() {
  const s = useApp((x) => x.session)!;
  const f = useFmt();
  const [pw, setPw] = React.useState({ current: '', next: '', confirm: '' });
  const [pin, setPin] = React.useState('');
  const change = useM((a) => a.auth.changePassword({ current: pw.current, next: pw.next }), { success: 'Password changed', onSuccess: () => setPw({ current: '', next: '', confirm: '' }) });
  const setPinM = useM((a, p: string | null) => a.auth.setPin({ pin: p }), { success: 'PIN updated', onSuccess: () => setPin('') });
  return (
    <Page title="Profile">
      <Card>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <Avatar name={s.fullName} photo={s.photo} size={72} />
          <div><Text size={500} weight="semibold" block>{s.fullName}</Text><Caption1>{s.post} · {s.orgUnitName} · @{s.username}</Caption1><div style={{ display: 'flex', gap: 4, marginTop: 6 }}>{s.roles.map((r) => <Badge key={r.id} appearance="tint">{r.name}</Badge>)}</div></div>
        </div>
        <KV cols={3} items={[['Scope', s.scope], ['Approval limit', s.isSuperAdmin ? 'Unlimited' : f.money(s.approvalLimit)], ['Permissions', s.permissions.length], ['Signed in', f.time(s.startedAt)], ['Hidden fields', s.hiddenFields.join(', ') || 'None']]} />
      </Card>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 12 }}>
        <Card title="Change password">
          <Field label="Current password"><Input type="password" value={pw.current} onChange={(_, d) => setPw({ ...pw, current: d.value })} /></Field>
          <Field label="New password" hint="8+ characters with a letter and a digit"><Input type="password" value={pw.next} onChange={(_, d) => setPw({ ...pw, next: d.value })} /></Field>
          <Field label="Confirm" validationMessage={pw.confirm && pw.confirm !== pw.next ? 'Does not match' : undefined}><Input type="password" value={pw.confirm} onChange={(_, d) => setPw({ ...pw, confirm: d.value })} /></Field>
          <Button appearance="primary" icon={<Key20Regular />} disabled={!pw.current || pw.next.length < 8 || pw.next !== pw.confirm || change.isPending} onClick={() => change.mutate(undefined)} style={{ justifySelf: 'start' }}>Change password</Button>
        </Card>
        <Card title="Quick-unlock PIN">
          <Caption1>Use a 4–6 digit PIN to unlock the session after inactivity (Ctrl+L locks now).</Caption1>
          <Field label="New PIN"><Input type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(_, d) => setPin(d.value.replace(/\D/g, ''))} /></Field>
          <div style={{ display: 'flex', gap: 8 }}><Button appearance="primary" disabled={pin.length < 4} onClick={() => setPinM.mutate(pin)}>Set PIN</Button><Button onClick={() => setPinM.mutate(null)}>Remove PIN</Button></div>
        </Card>
      </div>
    </Page>
  );
}
