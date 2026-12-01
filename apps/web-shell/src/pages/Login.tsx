import * as React from 'react';
import { Button, Caption1, Field, Input, Subtitle1, Text, Title1, tokens, makeStyles, Divider, Spinner, Dropdown, Option } from '@fluentui/react-components';
import { Eye20Regular, EyeOff20Regular, ShieldCheckmark20Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { api, platformKind } from '../platform/client';
import { useApp } from '../state/store';
import { Avatar, useOrg, APP_NAME } from '../components/common';
import { notify } from '../components/feedback';

const useStyles = makeStyles({
  root: { minHeight: '100%', display: 'grid', gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 1fr)', '@media (max-width: 900px)': { gridTemplateColumns: '1fr' } },
  hero: { position: 'relative', overflow: 'hidden', padding: '48px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', color: '#fff', '@media (max-width: 900px)': { display: 'none' } },
  panel: { display: 'grid', placeItems: 'center', padding: '32px 20px', background: tokens.colorNeutralBackground1 },
  box: { width: 'min(520px, 100%)', display: 'grid', gap: '18px' },
  tiles: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(150px, 100%), 1fr))', gap: '10px' },
  tile: { display: 'grid', justifyItems: 'center', textAlign: 'center', gap: '6px', padding: '14px 8px', borderRadius: tokens.borderRadiusXLarge, border: `1px solid ${tokens.colorNeutralStroke2}`, background: tokens.colorNeutralBackground1, cursor: 'pointer', fontFamily: 'inherit', color: tokens.colorNeutralForeground1, transitionDuration: '150ms', transitionProperty: 'box-shadow, transform, border-color', minHeight: '128px', ':hover': { boxShadow: tokens.shadow8, transform: 'translateY(-2px)', borderTopColor: tokens.colorBrandStroke1, borderRightColor: tokens.colorBrandStroke1, borderBottomColor: tokens.colorBrandStroke1, borderLeftColor: tokens.colorBrandStroke1 } },
});

export function LoginPage() {
  const s = useStyles();
  const { t } = useTranslation();
  const org = useOrg();
  const setSession = useApp((x) => x.setSession);
  const lang = useApp((x) => x.lang);
  const setPref = useApp((x) => x.setPref);
  const demo = useQuery({ queryKey: ['demo-users-login'], queryFn: () => api().auth.demoUsers() });
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [err, setErr] = React.useState('');
  const go = async (fn: () => Promise<Awaited<ReturnType<ReturnType<typeof api>['auth']['login']>>>, key: string) => {
    setBusy(key);
    setErr('');
    try {
      const sess = await fn();
      setSession(sess);
      notify(`${t('Welcome back')}, ${sess.fullName}`, 'success');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className={s.root}>
      <div className={s.hero} style={{ background: `radial-gradient(900px 500px at 10% 0%, ${org.accent}ee, transparent 70%), linear-gradient(140deg, #0b2a4a, #13315f 50%, #1c1f4a)` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {org.logo ? <img src={org.logo} alt="" style={{ width: 44, height: 44, objectFit: 'contain', background: '#fff', borderRadius: 10, padding: 4 }} /> : <div style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(255,255,255,.18)', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 20 }}>{org.short.slice(0, 1)}</div>}
          <div><Text weight="semibold" size={500} style={{ color: '#fff' }}>{org.nameEn}</Text><br /><Caption1 style={{ color: 'rgba(255,255,255,.75)' }}>{org.nameBn}</Caption1></div>
        </div>
        <div className="mf-pop" style={{ maxWidth: 520 }}>
          <Title1 style={{ color: '#fff', fontSize: 40, lineHeight: 1.1 }}>Microfinance & NGO operations, beautifully simple.</Title1>
          <p style={{ color: 'rgba(255,255,255,.85)', fontSize: 16, lineHeight: 1.6 }}>Members, samity, loans, savings, field collection, double-entry accounts, grants, HR and MRA-ready reporting — one secure app for head office, branches and the field. Works offline.</p>
          <div style={{ display: 'flex', gap: 24, marginTop: 24, flexWrap: 'wrap' }}>
            {[['Offline-first', 'Collect without internet'], ['Role-based', 'Every grade sees its own app'], ['MRA-ready', '70+ standard reports']].map(([a, b]) => (
              <div key={a}><Text weight="semibold" style={{ color: '#fff' }}>{a}</Text><br /><Caption1 style={{ color: 'rgba(255,255,255,.7)' }}>{b}</Caption1></div>
            ))}
          </div>
        </div>
        <Caption1 style={{ color: 'rgba(255,255,255,.6)', display: 'flex', alignItems: 'center', gap: 6 }}><ShieldCheckmark20Regular /> Argon2-protected sign-in · Tamper-evident audit trail · {APP_NAME}</Caption1>
      </div>
      <div className={s.panel}>
        <div className={`${s.box} mf-pop`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <Subtitle1 as="h1" block>{t('Welcome back')}</Subtitle1>
              <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{org.name} · {platformKind === 'mobile' ? 'Android' : platformKind === 'desktop' ? 'Desktop' : 'Web preview'}</Caption1>
            </div>
            <Dropdown size="small" value={lang === 'bn' ? 'বাংলা' : 'English'} onOptionSelect={(_, d) => setPref('lang', d.optionValue as 'en' | 'bn')} style={{ minWidth: 110 }}>
              <Option value="en">English</Option><Option value="bn">বাংলা</Option>
            </Dropdown>
          </div>
          {demo.isLoading ? <Spinner /> : (demo.data?.length ?? 0) > 0 && (
            <>
              <Text weight="semibold">{t('Choose a demo role')}</Text>
              <div className={s.tiles}>
                {demo.data!.map((u) => (
                  <button key={u.id} className={s.tile} disabled={!!busy} onClick={() => void go(() => api().auth.loginDemo({ userId: u.id }), u.id)} style={{ borderTop: `3px solid ${u.color}` }}>
                    {busy === u.id ? <Spinner size="medium" /> : <Avatar name={u.full_name} photo={u.photo} size={48} />}
                    <Text weight="semibold" size={300} style={{ lineHeight: 1.2 }}>{lang === 'bn' ? u.role_bn || u.role : u.role}</Text>
                    <Caption1 style={{ color: tokens.colorNeutralForeground2 }}>{lang === 'bn' ? u.full_name_bn ?? u.full_name : u.full_name}</Caption1>
                    <Caption1 style={{ color: tokens.colorNeutralForeground3, fontSize: 10 }}>{u.unit}</Caption1>
                  </button>
                ))}
              </div>
              <Divider>{t('or sign in with username')}</Divider>
            </>
          )}
          <form style={{ display: 'grid', gap: 12 }} onSubmit={(e) => { e.preventDefault(); void go(() => api().auth.login({ username, password }), 'form'); }}>
            <Field label={t('Username')}><Input value={username} onChange={(_, d) => setUsername(d.value)} autoComplete="username" autoCapitalize="none" /></Field>
            <Field label={t('Password')} validationMessage={err} validationState={err ? 'error' : 'none'}>
              <Input type={show ? 'text' : 'password'} value={password} onChange={(_, d) => setPassword(d.value)} autoComplete="current-password" contentAfter={<Button size="small" appearance="transparent" icon={show ? <EyeOff20Regular /> : <Eye20Regular />} onClick={() => setShow(!show)} aria-label="Show password" />} />
            </Field>
            <Button appearance="primary" size="large" type="submit" disabled={!!busy || !username || !password}>{busy === 'form' ? <Spinner size="tiny" /> : t('Sign in')}</Button>
          </form>
          {(demo.data?.length ?? 0) > 0 && <Caption1 style={{ color: tokens.colorNeutralForeground3, textAlign: 'center' }}>Demo password for every account: <b>Demo@1234</b></Caption1>}
        </div>
      </div>
    </div>
  );
}
