import * as React from 'react';
import { useForm } from 'react-hook-form';
import { Button, Caption1, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Text, tokens, TabList, Tab, Badge } from '@fluentui/react-components';
import { Add20Regular, Edit20Regular } from '@fluentui/react-icons';
import { Card, Grid, StatusBadge } from '@microflow/ui';
import { Page } from '../components/common';
import { TextF, SelectF, NumberF, MoneyF, SwitchF, FormGrid } from '../components/fields';
import { useQ, useM, api } from '../state/hooks';
import { useCan } from '../state/store';
import { useFmt } from '../state/format';

type LP = Awaited<ReturnType<ReturnType<typeof api>['loans']['products']>>[number];
type SP = Awaited<ReturnType<ReturnType<typeof api>['savings']['products']>>[number];

export function ProductsPage() {
  const can = useCan();
  const f = useFmt();
  const [tab, setTab] = React.useState('loan');
  const loans = useQ(['loan-products'], (a) => a.loans.products());
  const savings = useQ(['savings-products'], (a) => a.savings.products());
  const [editL, setEditL] = React.useState<LP | 'new' | null>(null);
  const [editS, setEditS] = React.useState<SP | 'new' | null>(null);
  return (
    <Page title="Products" subtitle="Configurable loan and savings products" actions={can('loan_products', 'create') ? [{ key: 'new', label: tab === 'loan' ? 'New loan product' : 'New savings product', icon: <Add20Regular />, primary: true, onClick: () => (tab === 'loan' ? setEditL('new') : setEditS('new')) }] : []}>
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as string)}><Tab value="loan">Loan products</Tab><Tab value="savings">Savings products</Tab></TabList>
      <Grid min={300}>
        {tab === 'loan' && (loans.data ?? []).map((p) => (
          <Card key={p.id} title={<div><Text weight="semibold">{p.name}</Text><br /><Caption1>{p.code} · {p.name_bn}</Caption1></div>} actions={can('loan_products', 'edit') && <Button size="small" icon={<Edit20Regular />} onClick={() => setEditL(p)} aria-label="Edit" />}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><Badge appearance="tint">{p.frequency}</Badge><Badge appearance="tint" color="brand">{p.rate_bp / 100}% {p.interest_method}</Badge><StatusBadge status={p.is_active ? 'active' : 'inactive'} /></div>
            <Caption1 style={{ color: tokens.colorNeutralForeground2 }}>{f.money(p.min_amount)} – {f.money(p.max_amount)} · {p.installments} installments · grace {p.grace_periods} · max cycle {p.max_cycle}</Caption1>
            <Caption1>Fee {p.fee_bp / 100}% · insurance {p.insurance_bp / 100}% · compulsory savings {p.compulsory_savings_bp / 100}%</Caption1>
          </Card>
        ))}
        {tab === 'savings' && (savings.data ?? []).map((p) => (
          <Card key={p.id} title={<div><Text weight="semibold">{p.name}</Text><br /><Caption1>{p.code}</Caption1></div>} actions={can('loan_products', 'edit') && <Button size="small" icon={<Edit20Regular />} onClick={() => setEditS(p)} aria-label="Edit" />}>
            <div style={{ display: 'flex', gap: 6 }}><Badge appearance="tint">{p.kind}</Badge><Badge appearance="tint" color="brand">{p.rate_bp / 100}% p.a.</Badge><StatusBadge status={p.is_active ? 'active' : 'inactive'} /></div>
            <Caption1>Min deposit {f.money(p.min_deposit)} · min balance {f.money(p.min_balance)} · approval above {p.approval_above ? f.money(p.approval_above) : '—'}</Caption1>
          </Card>
        ))}
      </Grid>
      {editL && <LoanProductDialog p={editL === 'new' ? null : editL} onClose={() => setEditL(null)} />}
      {editS && <SavingsProductDialog p={editS === 'new' ? null : editS} onClose={() => setEditS(null)} />}
    </Page>
  );
}

function LoanProductDialog({ p, onClose }: { p: LP | null; onClose: () => void }) {
  const { control, handleSubmit } = useForm({ defaultValues: { code: p?.code ?? '', name: p?.name ?? '', name_bn: p?.name_bn ?? '', frequency: p?.frequency ?? 'weekly', interest_method: p?.interest_method ?? 'declining', rate: (p?.rate_bp ?? 2400) / 100, insurance: (p?.insurance_bp ?? 100) / 100, fee: (p?.fee_bp ?? 100) / 100, grace_periods: p?.grace_periods ?? 0, max_cycle: p?.max_cycle ?? 10, min_amount: p?.min_amount ?? 500000, max_amount: p?.max_amount ?? 5000000, installments: p?.installments ?? 46, cs: (p?.compulsory_savings_bp ?? 500) / 100, is_active: p ? !!p.is_active : true, description: p?.description ?? '' } });
  const save = useM((a, v: Record<string, unknown>) => a.loans.saveProduct({ id: p?.id, code: v.code, name: v.name, name_bn: v.name_bn, frequency: v.frequency, interest_method: v.interest_method, rate_bp: Math.round(Number(v.rate) * 100), insurance_bp: Math.round(Number(v.insurance) * 100), fee_bp: Math.round(Number(v.fee) * 100), grace_periods: v.grace_periods, max_cycle: v.max_cycle, min_amount: v.min_amount, max_amount: v.max_amount, installments: v.installments, compulsory_savings_bp: Math.round(Number(v.cs) * 100), is_active: v.is_active, description: v.description, cycle_step_amount: 0 }), { success: 'Product saved', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 760 }}><form onSubmit={handleSubmit((v) => save.mutate(v))}><DialogBody><DialogTitle>{p ? 'Edit loan product' : 'New loan product'}</DialogTitle>
      <DialogContent>
        <FormGrid cols={3}>
          <TextF control={control} name="code" label="Code" required /><TextF control={control} name="name" label="Name" required /><TextF control={control} name="name_bn" label="নাম (বাংলা)" />
          <SelectF control={control} name="frequency" label="Frequency" options={[{ value: 'weekly', label: 'Weekly' }, { value: 'biweekly', label: 'Bi-weekly' }, { value: 'monthly', label: 'Monthly' }]} />
          <SelectF control={control} name="interest_method" label="Interest method" options={[{ value: 'declining', label: 'Declining balance' }, { value: 'flat', label: 'Flat' }]} />
          <NumberF control={control} name="rate" label="Service charge % p.a." min={0} max={50} />
          <NumberF control={control} name="installments" label="Installments" min={1} /><NumberF control={control} name="grace_periods" label="Grace periods" min={0} /><NumberF control={control} name="max_cycle" label="Max cycles" min={1} />
          <MoneyF control={control} name="min_amount" label="Minimum amount" /><MoneyF control={control} name="max_amount" label="Maximum amount" />
          <NumberF control={control} name="fee" label="Processing fee %" /><NumberF control={control} name="insurance" label="Insurance %" /><NumberF control={control} name="cs" label="Compulsory savings %" />
          <TextF control={control} name="description" label="Description" /><SwitchF control={control} name="is_active" label="Active" />
        </FormGrid>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" type="submit" disabled={save.isPending}>Save</Button></DialogActions>
    </DialogBody></form></DialogSurface></Dialog>
  );
}

function SavingsProductDialog({ p, onClose }: { p: SP | null; onClose: () => void }) {
  const { control, handleSubmit } = useForm({ defaultValues: { code: p?.code ?? '', name: p?.name ?? '', name_bn: p?.name_bn ?? '', kind: p?.kind ?? 'voluntary', rate: (p?.rate_bp ?? 500) / 100, min_balance: p?.min_balance ?? 0, withdraw_limit: p?.withdraw_limit ?? 0, approval_above: p?.approval_above ?? 0, min_deposit: p?.min_deposit ?? 0, is_active: p ? !!p.is_active : true } });
  const save = useM((a, v: Record<string, unknown>) => a.savings.saveProduct({ ...v, id: p?.id, rate_bp: Math.round(Number(v.rate) * 100), rate: undefined }), { success: 'Product saved', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(_, d) => !d.open && onClose()}><DialogSurface style={{ maxWidth: 640 }}><form onSubmit={handleSubmit((v) => save.mutate(v))}><DialogBody><DialogTitle>{p ? 'Edit savings product' : 'New savings product'}</DialogTitle>
      <DialogContent>
        <FormGrid>
          <TextF control={control} name="code" label="Code" required /><TextF control={control} name="name" label="Name" required /><TextF control={control} name="name_bn" label="নাম (বাংলা)" />
          <SelectF control={control} name="kind" label="Type" options={[{ value: 'compulsory', label: 'Compulsory' }, { value: 'voluntary', label: 'Voluntary' }, { value: 'term', label: 'Term / DPS' }]} />
          <NumberF control={control} name="rate" label="Interest % p.a." /><MoneyF control={control} name="min_deposit" label="Minimum deposit" /><MoneyF control={control} name="min_balance" label="Minimum balance" />
          <MoneyF control={control} name="withdraw_limit" label="Per-withdrawal limit (0 = none)" /><MoneyF control={control} name="approval_above" label="Approval needed above" /><SwitchF control={control} name="is_active" label="Active" />
        </FormGrid>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Cancel</Button><Button appearance="primary" type="submit" disabled={save.isPending}>Save</Button></DialogActions>
    </DialogBody></form></DialogSurface></Dialog>
  );
}
