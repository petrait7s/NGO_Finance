import * as React from 'react';
import { Button, Caption1, Field, Input, Subtitle1, Text, Title2, tokens, Radio, RadioGroup, Dropdown, Option, Spinner } from '@fluentui/react-components';
import { CheckmarkCircle20Filled } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { districtNames, upazilasOf, SETUP_TEMPLATES } from '@microflow/core';
import { api } from '../platform/client';
import { ACCENTS } from '../theme/theme';
import { Card } from '@microflow/ui';
import { PetraCredit, WindowStrip } from '../components/Brand';

/** First-run setup wizard: organization → structure template → first branch → administrator. */
export function SetupWizard({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const [step, setStep] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [f, setF] = React.useState({ template: 'medium' as 'small' | 'medium' | 'large', orgName: '', orgNameBn: '', shortName: '', address: '', phone: '', accent: '#075B62', branchName: '', branchCode: '', district: 'Tangail', upazila: '', adminName: '', adminUsername: 'admin', adminPassword: '', confirm: '' });
  const set = (k: keyof typeof f) => (_: unknown, d: { value: string }) => setF({ ...f, [k]: d.value });
  const steps = ['Organization', 'Structure', 'First branch', 'Administrator'];
  const valid = [f.orgName.length >= 3 && f.shortName.length >= 2, true, f.branchName.length >= 2 && /^[A-Z]{2,5}$/.test(f.branchCode) && !!f.upazila, f.adminName.length >= 3 && /^[a-z0-9._]{3,30}$/.test(f.adminUsername) && f.adminPassword.length >= 8 && f.adminPassword === f.confirm];
  const finish = async () => {
    setBusy(true);
    setErr('');
    try {
      await api().system.runSetup(f);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mf-splash" style={{ overflow: 'auto', placeItems: 'start center', padding: '44px 12px 32px' }}>
      <WindowStrip />
      <div className="mf-pop" style={{ width: 'min(760px, 100%)', display: 'grid', gap: 16 }}>
        <div><Title2>{t('Setup wizard')}</Title2><br /><Caption1>Configure MicroFlow for your organization. Everything can be changed later in Settings.</Caption1></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {steps.map((s, i) => (
            <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 20, background: i === step ? tokens.colorBrandBackground : i < step ? tokens.colorPaletteGreenBackground1 : tokens.colorNeutralBackground1, color: i === step ? '#fff' : undefined, fontSize: 13 }}>
              {i < step ? <CheckmarkCircle20Filled style={{ color: tokens.colorPaletteGreenForeground1 }} /> : <b>{i + 1}</b>} {s}
            </div>
          ))}
        </div>
        <Card>
          {step === 0 && (
            <div style={{ display: 'grid', gap: 12 }}>
              <Subtitle1>{t('Organization name')}</Subtitle1>
              <Field label="Name (English)" required><Input value={f.orgName} onChange={set('orgName')} placeholder="e.g. Shapla Development Society" /></Field>
              <Field label="নাম (বাংলা)"><Input value={f.orgNameBn} onChange={set('orgNameBn')} /></Field>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label="Short name" required hint="Used on receipts and IDs"><Input value={f.shortName} onChange={set('shortName')} maxLength={10} /></Field>
                <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
              </div>
              <Field label="Address"><Input value={f.address} onChange={set('address')} /></Field>
              <Field label={t('Accent color')}>
                <div style={{ display: 'flex', gap: 8 }}>{ACCENTS.map((a) => <button key={a.value} aria-label={a.name} onClick={() => setF({ ...f, accent: a.value })} style={{ width: 32, height: 32, borderRadius: 16, border: f.accent === a.value ? '3px solid #000' : '2px solid #fff', background: a.value, cursor: 'pointer', boxShadow: '0 1px 3px rgba(0,0,0,.3)' }} />)}</div>
              </Field>
            </div>
          )}
          {step === 1 && (
            <div style={{ display: 'grid', gap: 12 }}>
              <Subtitle1>{t('Choose a template')}</Subtitle1>
              <RadioGroup value={f.template} onChange={(_, d) => setF({ ...f, template: d.value as 'small' })}>
                {Object.entries(SETUP_TEMPLATES).map(([k, tp]) => (
                  <div key={k} style={{ border: `1px solid ${f.template === k ? tokens.colorBrandStroke1 : tokens.colorNeutralStroke2}`, borderRadius: 10, padding: 12, marginBottom: 8 }}>
                    <Radio value={k} label={<><Text weight="semibold">{tp.name}</Text> – {tp.description}</>} />
                    <div style={{ marginLeft: 32, marginTop: 4 }}><Caption1>Levels: {tp.levels.join(' → ')}</Caption1><br /><Caption1>Roles: {tp.roles.map((r) => r.name).join(', ')}</Caption1></div>
                  </div>
                ))}
              </RadioGroup>
            </div>
          )}
          {step === 2 && (
            <div style={{ display: 'grid', gap: 12 }}>
              <Subtitle1>First branch</Subtitle1>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
                <Field label="Branch name" required><Input value={f.branchName} onChange={set('branchName')} placeholder="e.g. Mirzapur Branch" /></Field>
                <Field label="Code" required hint="2–5 capital letters"><Input value={f.branchCode} onChange={(_, d) => setF({ ...f, branchCode: d.value.toUpperCase() })} maxLength={5} /></Field>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label={t('District')} required><Dropdown value={f.district} onOptionSelect={(_, d) => setF({ ...f, district: d.optionValue!, upazila: '' })}>{districtNames().map((d) => <Option key={d}>{d}</Option>)}</Dropdown></Field>
                <Field label={t('Upazila')} required>
                  {upazilasOf(f.district).length ? <Dropdown value={f.upazila} onOptionSelect={(_, d) => setF({ ...f, upazila: d.optionValue! })}>{upazilasOf(f.district).map((u) => <Option key={u}>{u}</Option>)}</Dropdown> : <Input value={f.upazila} onChange={set('upazila')} />}
                </Field>
              </div>
            </div>
          )}
          {step === 3 && (
            <div style={{ display: 'grid', gap: 12 }}>
              <Subtitle1>{t('Administrator account')}</Subtitle1>
              <Field label="Full name" required><Input value={f.adminName} onChange={set('adminName')} /></Field>
              <Field label={t('Username')} required><Input value={f.adminUsername} onChange={(_, d) => setF({ ...f, adminUsername: d.value.toLowerCase() })} /></Field>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Field label={t('Password')} required hint="At least 8 characters"><Input type="password" value={f.adminPassword} onChange={set('adminPassword')} /></Field>
                <Field label="Confirm" required validationMessage={f.confirm && f.confirm !== f.adminPassword ? 'Passwords do not match' : undefined}><Input type="password" value={f.confirm} onChange={set('confirm')} /></Field>
              </div>
              {err && <Text style={{ color: tokens.colorPaletteRedForeground1 }}>{err}</Text>}
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16 }}>
            <Button disabled={step === 0 || busy} onClick={() => setStep(step - 1)}>{t('Back')}</Button>
            {step < 3 ? <Button appearance="primary" disabled={!valid[step]} onClick={() => setStep(step + 1)}>{t('Next')}</Button> : <Button appearance="primary" disabled={!valid[3] || busy} onClick={finish}>{busy ? <Spinner size="tiny" /> : t('Finish')}</Button>}
          </div>
        </Card>
        <Caption1 style={{ textAlign: 'center' }}>Prefer the fully populated demonstration? Complete setup, then choose Settings → Demo tools → Reset demo data.</Caption1>
        <div style={{ textAlign: 'center' }}><PetraCredit /></div>
      </div>
    </div>
  );
}
