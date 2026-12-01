import * as React from 'react';
import { Button, Input, Title3, Body1, Field, tokens } from '@fluentui/react-components';
import { LockClosed24Regular } from '@fluentui/react-icons';
import { useTranslation } from 'react-i18next';
import { useApp } from '../state/store';
import { api } from '../platform/client';
import { Avatar } from '../components/common';

/** Session lock (idle timeout or Ctrl+L). Unlock with PIN if set, otherwise with password. */
export function LockScreen() {
  const locked = useApp((s) => s.locked);
  const setLocked = useApp((s) => s.setLocked);
  const session = useApp((s) => s.session);
  const setSession = useApp((s) => s.setSession);
  const [val, setVal] = React.useState('');
  const [err, setErr] = React.useState('');
  const [hasPin, setHasPin] = React.useState(false);
  const { t } = useTranslation();
  React.useEffect(() => {
    if (locked) {
      setVal('');
      setErr('');
      void api().auth.hasPin().then(setHasPin);
    }
  }, [locked]);
  if (!locked || !session) return null;
  const unlock = async () => {
    try {
      if (hasPin) await api().auth.unlockWithPin({ pin: val });
      else await api().auth.login({ username: session.username, password: val });
      setLocked(false);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 2000, display: 'grid', placeItems: 'center', background: 'rgba(15,20,30,.55)', backdropFilter: 'blur(18px)' }}>
      <div className="mf-pop" style={{ background: tokens.colorNeutralBackground1, borderRadius: 16, padding: 28, width: 'min(360px, 90vw)', display: 'grid', gap: 14, justifyItems: 'center', boxShadow: tokens.shadow64 }}>
        <LockClosed24Regular />
        <Avatar name={session.fullName} photo={session.photo} size={64} />
        <Title3>{session.fullName}</Title3>
        <Body1 style={{ color: tokens.colorNeutralForeground3, textAlign: 'center' }}>{t('Session locked for your security')}</Body1>
        <Field validationMessage={err} validationState={err ? 'error' : 'none'} style={{ width: '100%' }}>
          <Input autoFocus type="password" inputMode={hasPin ? 'numeric' : 'text'} placeholder={hasPin ? t('Enter PIN') : t('Password')} value={val} onChange={(_, d) => setVal(d.value)} onKeyDown={(e) => e.key === 'Enter' && void unlock()} />
        </Field>
        <Button appearance="primary" style={{ width: '100%' }} onClick={unlock}>{t('Unlock')}</Button>
        <Button appearance="subtle" onClick={async () => { await api().auth.logout(); setLocked(false); setSession(null); }}>{t('Sign out')}</Button>
      </div>
    </div>
  );
}
