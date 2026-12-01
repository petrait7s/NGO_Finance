import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Caption1, Text, tokens, TabList, Tab, Badge } from '@fluentui/react-components';
import { Checkmark20Regular, Dismiss20Regular, ChevronRight20Regular, TaskListSquareLtr24Regular, MoneyHand20Regular } from '@fluentui/react-icons';
import { Card, EmptyState, Skeleton } from '@microflow/ui';
import { Page, Money } from '../components/common';
import { useQ, useM } from '../state/hooks';
import { useFmt } from '../state/format';
import { confirmDialog } from '../components/feedback';

const KIND: Record<string, string> = { loan_verify: 'Verification', loan_approve: 'Loan approval', loan_disburse: 'Ready to disburse', savings_withdrawal: 'Savings withdrawal', day_close: 'Day close verification' };

/** Approval inbox: one-tap decisions on desktop and phone. */
export function ApprovalsPage() {
  const nav = useNavigate();
  const f = useFmt();
  const q = useQ(['inbox'], (a) => a.loans.inbox());
  const [filter, setFilter] = React.useState('mine');
  const approve = useM((a, id: string) => a.loans.approve({ id, comment: 'Approved from inbox' }), { success: (r) => (r === 'approved' ? 'Approved' : 'Recommended to next level') });
  const verify = useM((a, id: string) => a.loans.verify({ id }), { success: 'Verified' });
  const reject = useM((a, x: { id: string; reason: string }) => a.loans.reject(x), { success: 'Rejected' });
  const wd = useM((a, x: { txnId: string; approve: boolean }) => a.savings.decideWithdrawal(x), { success: 'Withdrawal decided' });
  const day = useM((a, x: { id: string; approve: boolean }) => a.collection.verifyDay(x), { success: 'Day close verified' });
  const items = (q.data ?? []).filter((i) => filter === 'all' || i.canAct);
  const act = async (i: (typeof items)[number], yes: boolean) => {
    if (i.kind === 'loan_verify') return yes ? verify.mutate(i.id) : rejectLoan(i.id);
    if (i.kind === 'loan_approve') return yes ? approve.mutate(i.id) : rejectLoan(i.id);
    if (i.kind === 'loan_disburse') return nav(`/loans/${i.id}`);
    if (i.kind === 'savings_withdrawal') return wd.mutate({ txnId: i.id, approve: yes });
    if (i.kind === 'day_close') return day.mutate({ id: i.id, approve: yes });
  };
  const rejectLoan = async (id: string) => {
    const r = await confirmDialog({ title: 'Reject application?', input: 'Reason', danger: true, confirm: 'Reject' });
    if (r) reject.mutate({ id, reason: r });
  };
  return (
    <Page title="Approval Inbox" subtitle={`${(q.data ?? []).filter((i) => i.canAct).length} items need your action`}>
      <TabList selectedValue={filter} onTabSelect={(_, d) => setFilter(d.value as string)} size="small"><Tab value="mine">Needs my action</Tab><Tab value="all">All in scope ({q.data?.length ?? 0})</Tab></TabList>
      {q.isLoading ? <Skeleton h={300} /> : items.length === 0 ? <Card><EmptyState icon={<TaskListSquareLtr24Regular />} title="Inbox zero" body="Nothing is waiting for your decision." /></Card> : (
        <div style={{ display: 'grid', gap: 8 }}>
          {items.map((i) => (
            <Card key={i.kind + i.id} padding={12}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 220, cursor: i.kind.startsWith('loan') ? 'pointer' : undefined }} onClick={() => i.kind.startsWith('loan') && nav(`/loans/${i.id}`)}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><Badge appearance="tint" color={i.kind === 'loan_approve' ? 'warning' : i.kind === 'loan_disburse' ? 'success' : 'informative'}>{KIND[i.kind]}</Badge>{i.steps && i.steps > 1 && i.kind === 'loan_approve' && <Caption1>step {i.step}/{i.steps}</Caption1>}</div>
                  <Text weight="semibold" block style={{ marginTop: 4 }}>{i.title}</Text>
                  <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{i.subtitle} · {i.branch} · {f.date(i.at)}</Caption1>
                </div>
                <Text size={500} weight="semibold"><Money v={i.amount} /></Text>
                {i.canAct ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    {i.kind === 'loan_disburse' ? <Button appearance="primary" icon={<MoneyHand20Regular />} onClick={() => act(i, true)}>Disburse</Button> : (
                      <>
                        <Button appearance="primary" size="large" icon={<Checkmark20Regular />} onClick={() => act(i, true)}>{i.kind === 'loan_verify' ? 'Verify' : i.kind === 'day_close' ? 'Verify' : 'Approve'}</Button>
                        <Button size="large" icon={<Dismiss20Regular />} onClick={() => act(i, false)} aria-label="Reject" />
                      </>
                    )}
                  </div>
                ) : <Button appearance="subtle" icon={<ChevronRight20Regular />} onClick={() => nav(`/loans/${i.id}`)}>View</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
    </Page>
  );
}
