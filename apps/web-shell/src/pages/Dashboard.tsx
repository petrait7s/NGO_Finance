import { Button, Caption1, Text, tokens, Badge } from '@fluentui/react-components';
import { People24Regular, Money24Regular, Warning24Regular, Savings24Regular, ArrowTrendingLines24Regular, Wallet24Regular, PersonAdd24Regular, DocumentAdd24Regular, CheckmarkCircle24Regular, Clock24Regular, ShieldCheckmark24Regular, ReceiptMoney24Regular } from '@fluentui/react-icons';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, Chart, Grid, Kpi, Progress, Skeleton, EmptyState } from '@microflow/ui';
import { useQ } from '../state/hooks';
import { useApp, useCan } from '../state/store';
import { useFmt } from '../state/format';
import { Page, Avatar, Money } from '../components/common';

const BUCKET_LABEL: Record<string, string> = { current: 'Current', par1_30: '1–30 days', par31_60: '31–60', par61_90: '61–90', par90: '> 90 days' };

export function DashboardPage() {
  const session = useApp((s) => s.session)!;
  const can = useCan();
  const kind = session.scope === 'samity' && can('collection', 'create') ? 'field' : can('accounts', 'create') && !can('loans', 'approve') ? 'accountant' : !can('members', 'create') && !can('accounts', 'create') ? 'auditor' : 'owner';
  const { t } = useTranslation();
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <Page title={<div><Text size={600} weight="semibold" as="h1" style={{ display: 'block' }}>{greet}, {session.fullName.replace(/^(Md\.|Dr\.)\s*/, '').split(' ')[0]}</Text></div>} subtitle={`${session.roles.map((r) => r.name).join(', ')} · ${session.orgUnitName ?? ''} · ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`}>
      {kind === 'field' ? <FieldDashboard /> : kind === 'accountant' ? <AccountantDashboard /> : <OwnerDashboard auditor={kind === 'auditor'} />}
      <Caption1 style={{ color: tokens.colorNeutralForeground4 }}>{t('All figures are calculated live from the general ledger and loan portfolio.')}</Caption1>
    </Page>
  );
}

function OwnerDashboard({ auditor }: { auditor?: boolean }) {
  const f = useFmt();
  const nav = useNavigate();
  const { t } = useTranslation();
  const session = useApp((s) => s.session)!;
  const k = useQ(['dash-summary'], (a) => a.dashboard.summary());
  const tr = useQ(['dash-trends'], (a) => a.dashboard.trends({}));
  const par = useQ(['dash-par'], (a) => a.dashboard.parBuckets());
  const prod = useQ(['dash-prod'], (a) => a.dashboard.byProduct());
  const rank = useQ(['dash-rank'], (a) => a.dashboard.branchRanking(), { enabled: session.scope !== 'branch' && session.scope !== 'samity' });
  const fund = useQ(['dash-fund'], (a) => a.dashboard.fundPosition());
  const months = (tr.data ?? []).map((x) => f.month(x.month).split(' ')[0]);
  const kd = k.data;
  return (
    <>
      <Grid min={200}>
        <Kpi label={t('Portfolio outstanding')} value={f.money(kd?.outstanding, { compact: true })} sub={`${f.num(kd?.borrowers ?? 0)} ${t('Borrowers')}`} icon={<Money24Regular />} loading={k.isLoading} onClick={() => nav('/reports/portfolio_by_branch')} />
        <Kpi label="PAR ≥ 30 days" value={f.pct(kd?.par30 ?? 0)} sub={`PAR1 ${f.pct(kd?.par1 ?? 0)} · ${t('Overdue')} ${f.money(kd?.overdue, { compact: true })}`} tone={(kd?.par30 ?? 0) > 0.05 ? 'bad' : 'good'} icon={<Warning24Regular />} loading={k.isLoading} onClick={() => nav('/reports/par_report')} />
        <Kpi label={t('Collection rate')} value={f.pct(kd?.collectionRate ?? 0)} sub={`${f.money(kd?.collectedMonth, { compact: true })} in last 30 days`} tone={(kd?.collectionRate ?? 1) >= 0.95 ? 'good' : 'warn'} icon={<ArrowTrendingLines24Regular />} loading={k.isLoading} onClick={() => nav('/reports/collection_efficiency')} />
        <Kpi label={t('Savings balance')} value={f.money(kd?.savings, { compact: true })} sub="Compulsory + voluntary" icon={<Savings24Regular />} loading={k.isLoading} onClick={() => nav('/reports/savings_by_branch')} />
        <Kpi label={t('Active members')} value={f.num(kd?.members ?? 0)} sub={`${f.pct(kd?.femaleRatio ?? 0, 0)} women`} icon={<People24Regular />} loading={k.isLoading} onClick={() => nav('/members')} />
        <Kpi label={t('Disbursed (30 days)')} value={f.money(kd?.disbursedMonth, { compact: true })} sub={`${f.num(kd?.disbursedCount ?? 0)} loans · ${kd?.pendingApprovals ?? 0} in pipeline`} icon={<Wallet24Regular />} loading={k.isLoading} onClick={() => nav(auditor ? '/reports/disbursement_register' : '/approvals')} />
      </Grid>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 12 }}>
        <Card title={t('PAR trend')} actions={<Button size="small" appearance="subtle" onClick={() => nav('/reports/par_report')}>Details</Button>}>
          {tr.isLoading ? <Skeleton h={240} /> : (
            <Chart height={240} option={{ tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${(v * 100).toFixed(2)}%` }, xAxis: { type: 'category', data: months }, yAxis: { type: 'value', axisLabel: { formatter: (v: number) => `${(v * 100).toFixed(0)}%` } }, series: [{ name: 'PAR ≥30', type: 'line', smooth: true, areaStyle: { opacity: 0.12 }, data: tr.data!.map((x) => x.par30), symbolSize: 7 }] }} />
          )}
        </Card>
        <Card title={t('Collection vs due')} actions={<Button size="small" appearance="subtle" onClick={() => nav('/reports/collection_daily')}>Details</Button>}>
          {tr.isLoading ? <Skeleton h={240} /> : (
            <Chart height={240} onClick={() => nav('/reports/collection_efficiency')} option={{ tooltip: { trigger: 'axis', valueFormatter: (v: number) => f.money(v) }, xAxis: { type: 'category', data: months }, yAxis: { type: 'value', axisLabel: { formatter: (v: number) => f.money(v, { compact: true, symbol: false }) } }, series: [{ name: 'Due', type: 'bar', data: tr.data!.map((x) => x.due), itemStyle: { opacity: 0.35 }, barGap: '-100%' }, { name: 'Collected', type: 'bar', data: tr.data!.map((x) => x.collected), barWidth: '45%' }] }} />
          )}
        </Card>
        <Card title={t('Portfolio at risk')} actions={<Caption1>by ageing bucket</Caption1>}>
          {par.isLoading ? <Skeleton h={240} /> : (
            <Chart height={240} onClick={(p) => nav(`/loans?par=${par.data![p.dataIndex].bucket}`)} option={{ tooltip: { trigger: 'item', valueFormatter: (v: number) => f.money(v) }, legend: { orient: 'vertical', right: 0, top: 'middle' }, series: [{ type: 'pie', radius: ['50%', '78%'], center: ['35%', '50%'], itemStyle: { borderRadius: 4, borderColor: 'transparent', borderWidth: 2 }, label: { show: false }, data: par.data!.map((b) => ({ name: BUCKET_LABEL[b.bucket], value: b.amount })), color: ['#0F7B6C', '#C19C00', '#CA5010', '#C50F1F', '#750B1C'] }] }} />
          )}
        </Card>
        <Card title={t('Portfolio by product')}>
          {prod.isLoading ? <Skeleton h={240} /> : (
            <Chart height={240} onClick={() => nav('/reports/portfolio_by_product')} option={{ tooltip: { trigger: 'axis', valueFormatter: (v: number) => f.money(v) }, grid: { left: 8, right: 16, top: 8, bottom: 8, containLabel: true }, yAxis: { type: 'category', data: prod.data!.map((p) => p.name.replace(/\s*\(.*\)/, '')), inverse: true }, xAxis: { type: 'value', axisLabel: { formatter: (v: number) => f.money(v, { compact: true, symbol: false }) } }, series: [{ type: 'bar', data: prod.data!.map((p) => p.outstanding), barWidth: '55%', itemStyle: { borderRadius: [0, 4, 4, 0] } }] }} />
          )}
        </Card>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 12 }}>
        {rank.data && rank.data.length > 1 && (
          <Card title={t('Branch ranking')} actions={<Button size="small" appearance="subtle" onClick={() => nav('/reports/branch_performance')}>Full ranking</Button>}>
            <div style={{ display: 'grid', gap: 2 }}>
              {rank.data.slice(0, 8).map((b, i) => (
                <div key={b.id} style={{ display: 'grid', gridTemplateColumns: '24px 1fr 110px 70px 70px', gap: 8, alignItems: 'center', padding: '6px 4px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: 'pointer' }} onClick={() => nav(`/reports/portfolio_by_samity?branchId=${b.id}`)}>
                  <Badge appearance={i < 3 ? 'filled' : 'tint'} shape="circular" size="small">{i + 1}</Badge>
                  <Text truncate wrap={false}>{b.name.replace(' Branch', '')}</Text>
                  <Text align="end" style={{ fontVariantNumeric: 'tabular-nums' }}>{f.money(b.outstanding, { compact: true })}</Text>
                  <Caption1 style={{ textAlign: 'right', color: b.par30 > 0.05 ? tokens.colorPaletteRedForeground1 : tokens.colorNeutralForeground3 }}>{f.pct(b.par30)}</Caption1>
                  <div><Progress value={b.collectionRate} tone={b.collectionRate >= 0.95 ? 'good' : 'warn'} /></div>
                </div>
              ))}
              <Caption1 style={{ color: tokens.colorNeutralForeground3, marginTop: 4 }}>Outstanding · PAR30 · recovery this month</Caption1>
            </div>
          </Card>
        )}
        <Card title={t('Fund position')} actions={<Button size="small" appearance="subtle" onClick={() => nav('/reports/fund_statement')}>Fund statement</Button>}>
          {fund.isLoading ? <Skeleton h={160} /> : (
            <div style={{ display: 'grid', gap: 12 }}>
              <Grid min={140} gap={8}>
                {fund.data!.liquidity.map((l) => (
                  <div key={l.key} style={{ padding: 12, borderRadius: 8, background: tokens.colorNeutralBackground3, cursor: 'pointer' }} onClick={() => nav(`/reports/${l.key === 'cash' ? 'cash_book' : l.key === 'bank' ? 'bank_book' : 'wallet_book'}`)}>
                    <Caption1 style={{ color: tokens.colorNeutralForeground3 }}>{l.name.replace(/\s*\(.*\)/, '')}</Caption1>
                    <Text block weight="semibold" size={500} style={{ fontVariantNumeric: 'tabular-nums' }}>{f.money(l.balance, { compact: true })}</Text>
                  </div>
                ))}
              </Grid>
              {fund.data!.funds.map((fd) => (
                <div key={fd.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                  <span>{fd.name}</span><span style={{ fontVariantNumeric: 'tabular-nums', color: tokens.colorNeutralForeground3 }}>In {f.money(fd.income, { compact: true })} · Out {f.money(fd.expense, { compact: true })}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function FieldDashboard() {
  const f = useFmt();
  const nav = useNavigate();
  const { t } = useTranslation();
  const d = useQ(['dash-field'], (a) => a.dashboard.fieldOfficer());
  const k = useQ(['dash-summary'], (a) => a.dashboard.summary());
  const x = d.data;
  const pct = x && x.target ? Math.min(1, x.collected / x.target) : 0;
  return (
    <>
      <Card style={{ background: `linear-gradient(135deg, ${tokens.colorBrandBackground}, ${tokens.colorBrandBackgroundPressed})`, color: '#fff', border: 'none' }}>
        <Caption1 style={{ color: 'rgba(255,255,255,.8)' }}>{t("Today's target")}</Caption1>
        {d.isLoading ? <Skeleton h={34} w="50%" /> : (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <Text size={800} weight="bold" style={{ color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{f.money(x!.collected)}</Text>
              <Text style={{ color: 'rgba(255,255,255,.85)' }}>of {f.money(x!.target)} · {x!.receipts} receipts</Text>
            </div>
            <div style={{ height: 8, borderRadius: 4, background: 'rgba(255,255,255,.25)', overflow: 'hidden' }}><div style={{ width: `${pct * 100}%`, height: '100%', background: '#fff', transition: 'width .3s' }} /></div>
            <Caption1 style={{ color: 'rgba(255,255,255,.85)' }}>Savings collected today {f.money(x!.savingsCollected)}</Caption1>
          </>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          <Button appearance="primary" size="large" icon={<Wallet24Regular />} style={{ background: '#fff', color: tokens.colorBrandForeground1 }} onClick={() => nav('/collection')}>{t('Collection Sheet')}</Button>
          <Button size="large" icon={<PersonAdd24Regular />} onClick={() => nav('/members/new')}>{t('New member')}</Button>
          <Button size="large" icon={<DocumentAdd24Regular />} onClick={() => nav('/loans/new')}>{t('New loan')}</Button>
        </div>
      </Card>
      <Grid min={160}>
        <Kpi label={t('Portfolio outstanding')} value={f.money(k.data?.outstanding, { compact: true })} sub={`${k.data?.borrowers ?? 0} ${t('Borrowers')}`} loading={k.isLoading} icon={<Money24Regular />} onClick={() => nav('/loans')} />
        <Kpi label="PAR ≥ 30" value={f.pct(k.data?.par30 ?? 0)} tone={(k.data?.par30 ?? 0) > 0.05 ? 'bad' : 'good'} loading={k.isLoading} icon={<Warning24Regular />} onClick={() => nav('/loans?overdue=1')} />
        <Kpi label={t('Active members')} value={f.num(k.data?.members ?? 0)} loading={k.isLoading} icon={<People24Regular />} onClick={() => nav('/members')} />
        <Kpi label={t('Savings balance')} value={f.money(k.data?.savings, { compact: true })} loading={k.isLoading} icon={<Savings24Regular />} onClick={() => nav('/savings')} />
      </Grid>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(380px, 100%), 1fr))', gap: 12 }}>
        <Card title={t("Today's route")}>
          {d.isLoading ? <Skeleton h={120} /> : x!.route.length === 0 ? <EmptyState icon={<Clock24Regular />} title="No samity meeting today" body="Open the collection sheet to collect for any samity." /> : x!.route.map((r, i) => (
            <div key={r.id} onClick={() => nav(`/collection/${r.id}`)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 4px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: 'pointer', minHeight: 48 }}>
              <div style={{ width: 28, height: 28, borderRadius: 14, background: tokens.colorBrandBackground2, color: tokens.colorBrandForeground1, display: 'grid', placeItems: 'center', fontWeight: 600 }}>{i + 1}</div>
              <div style={{ flex: 1, minWidth: 0 }}><Text block weight="semibold">{r.name}</Text><Caption1>{r.village} · {r.meeting_time} · {r.members} members</Caption1></div>
              <Button appearance="primary" size="small">{t('Collect')}</Button>
            </div>
          ))}
        </Card>
        <Card title={t('Overdue list')} actions={<Button size="small" appearance="subtle" onClick={() => nav('/reports/overdue_list')}>All</Button>}>
          {d.isLoading ? <Skeleton h={120} /> : x!.overdueList.length === 0 ? <EmptyState icon={<CheckmarkCircle24Regular />} title="No overdue loans" body="Excellent portfolio quality." /> : x!.overdueList.slice(0, 8).map((o) => (
            <div key={o.id} onClick={() => nav(`/loans/${o.id}`)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 4px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: 'pointer' }}>
              <Avatar name={o.member} size={32} />
              <div style={{ flex: 1, minWidth: 0 }}><Text block truncate wrap={false}>{o.member}</Text><Caption1>{o.samity} · {o.days} days</Caption1></div>
              <Money v={o.overdue} tone="bad" strong />
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}

function AccountantDashboard() {
  const f = useFmt();
  const nav = useNavigate();
  const { t } = useTranslation();
  const a = useQ(['dash-acc'], (x) => x.dashboard.accountant());
  const fund = useQ(['dash-fund'], (x) => x.dashboard.fundPosition());
  const tr = useQ(['dash-trends'], (x) => x.dashboard.trends({}));
  return (
    <>
      <Grid min={190}>
        {(fund.data?.liquidity ?? [null, null, null]).map((l, i) => <Kpi key={i} label={l?.name.replace(/\s*\(.*\)/, '') ?? '…'} value={f.money(l?.balance ?? 0)} loading={fund.isLoading} icon={<Wallet24Regular />} onClick={() => nav('/accounts/ledger')} />)}
        <Kpi label="Income this month" value={f.money(a.data?.incomeMonth, { compact: true })} tone="good" loading={a.isLoading} icon={<ArrowTrendingLines24Regular />} onClick={() => nav('/reports/income_expenditure')} />
        <Kpi label="Expenditure this month" value={f.money(a.data?.expenseMonth, { compact: true })} loading={a.isLoading} icon={<ReceiptMoney24Regular />} onClick={() => nav('/reports/expense_analysis')} />
        <Kpi label="Unreconciled bank lines" value={f.num(a.data?.unreconciled ?? 0)} tone={(a.data?.unreconciled ?? 0) > 0 ? 'warn' : 'good'} loading={a.isLoading} icon={<ShieldCheckmark24Regular />} onClick={() => nav('/accounts/reconciliation')} />
      </Grid>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 12 }}>
        <Card title="Recent vouchers" actions={<Button size="small" appearance="primary" onClick={() => nav('/accounts/vouchers/new')}>{t('Post voucher')}</Button>}>
          {a.isLoading ? <Skeleton h={200} /> : a.data!.recent.map((v) => (
            <div key={v.id} onClick={() => nav(`/accounts/vouchers/${v.id}`)} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '7px 4px', borderBottom: `1px solid ${tokens.colorNeutralStroke3}`, cursor: 'pointer' }}>
              <Badge appearance="tint" shape="rounded">{v.type}</Badge>
              <div style={{ flex: 1, minWidth: 0 }}><Text block truncate wrap={false}>{v.narration}</Text><Caption1>{v.voucher_no} · {f.date(v.voucher_date)}</Caption1></div>
              <Money v={v.total} strong />
            </div>
          ))}
        </Card>
        <Card title="Savings & portfolio trend">
          {tr.isLoading ? <Skeleton h={240} /> : <Chart height={260} option={{ tooltip: { trigger: 'axis', valueFormatter: (v: number) => f.money(v) }, xAxis: { type: 'category', data: tr.data!.map((x) => f.month(x.month).split(' ')[0]) }, yAxis: { type: 'value', axisLabel: { formatter: (v: number) => f.money(v, { compact: true, symbol: false }) } }, series: [{ name: 'Outstanding', type: 'line', smooth: true, data: tr.data!.map((x) => x.outstanding) }, { name: 'Savings', type: 'line', smooth: true, data: tr.data!.map((x) => x.savings) }, { name: 'Disbursed', type: 'bar', data: tr.data!.map((x) => x.disbursed), itemStyle: { opacity: 0.5 } }] }} />}
        </Card>
      </div>
    </>
  );
}
