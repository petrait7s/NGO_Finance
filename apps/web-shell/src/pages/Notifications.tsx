import { useNavigate } from 'react-router-dom';
import { Caption1, Text, tokens } from '@fluentui/react-components';
import { Alert24Regular, CheckmarkCircle20Regular, Warning20Regular, Info20Regular, ErrorCircle20Regular } from '@fluentui/react-icons';
import { Card, EmptyState, Skeleton } from '@microflow/ui';
import { Page } from '../components/common';
import { useQ, useM } from '../state/hooks';
import { useFmt } from '../state/format';

const ICON = { success: <CheckmarkCircle20Regular style={{ color: tokens.colorPaletteGreenForeground1 }} />, warning: <Warning20Regular style={{ color: tokens.colorPaletteDarkOrangeForeground1 }} />, error: <ErrorCircle20Regular style={{ color: tokens.colorPaletteRedForeground1 }} />, info: <Info20Regular style={{ color: tokens.colorBrandForeground1 }} /> };

export function NotificationsPage() {
  const nav = useNavigate();
  const f = useFmt();
  const q = useQ(['notifications'], (a) => a.notifications.list());
  const mark = useM((a, ids?: string[]) => a.notifications.markRead({ ids }), {});
  return (
    <Page title="Notifications" subtitle="Due reminders, approvals pending and overdue alerts" actions={[{ key: 'all', label: 'Mark all read', onClick: () => mark.mutate(undefined) }]}>
      {q.isLoading ? <Skeleton h={200} /> : q.data!.length === 0 ? <Card><EmptyState icon={<Alert24Regular />} title="You're all caught up" /></Card> : (
        <Card padding={0}>
          {q.data!.map((n) => (
            <div key={n.id} onClick={() => { mark.mutate([n.id]); if (n.link) nav(n.link); }} style={{ display: 'flex', gap: 12, padding: '12px 16px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: n.link ? 'pointer' : 'default', background: n.read_at ? undefined : tokens.colorBrandBackground2 }}>
              {ICON[n.severity as keyof typeof ICON] ?? ICON.info}
              <div style={{ flex: 1 }}><Text weight={n.read_at ? 'regular' : 'semibold'} block>{n.title}</Text>{n.body && <Caption1>{n.body}</Caption1>}</div>
              <Caption1 style={{ whiteSpace: 'nowrap' }}>{f.time(n.at)}</Caption1>
            </div>
          ))}
        </Card>
      )}
    </Page>
  );
}
