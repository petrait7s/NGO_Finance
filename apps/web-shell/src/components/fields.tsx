import * as React from 'react';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import { Field, Input, Dropdown, Option, Textarea, Switch, Combobox } from '@fluentui/react-components';
import { useTranslation } from 'react-i18next';
import { fromTaka, toLatinDigits } from '@microflow/core';

interface Base<T extends FieldValues> { control: Control<T>; name: Path<T>; label: string; required?: boolean; hint?: string; disabled?: boolean }

export function TextF<T extends FieldValues>({ control, name, label, required, hint, disabled, type, placeholder, multiline }: Base<T> & { type?: string; placeholder?: string; multiline?: boolean }) {
  const { t } = useTranslation();
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <Field label={t(label)} required={required} hint={hint} validationMessage={fieldState.error?.message} validationState={fieldState.error ? 'error' : 'none'}>
        {multiline ? <Textarea {...field} value={field.value ?? ''} disabled={disabled} placeholder={placeholder} resize="vertical" />
          : <Input {...field} value={field.value ?? ''} type={type as 'text'} disabled={disabled} placeholder={placeholder} />}
      </Field>
    )} />
  );
}

/** Money input in taka; stores integer paisa in the form state. */
export function MoneyF<T extends FieldValues>({ control, name, label, required, hint, disabled }: Base<T>) {
  const { t } = useTranslation();
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => <MoneyInput label={t(label)} required={required} hint={hint} disabled={disabled} value={field.value as number | null} onChange={field.onChange} error={fieldState.error?.message} />} />
  );
}
export function MoneyInput({ label, value, onChange, required, hint, disabled, error, autoFocus, size }: { label?: string; value: number | null | undefined; onChange: (p: number | null) => void; required?: boolean; hint?: string; disabled?: boolean; error?: string; autoFocus?: boolean; size?: 'large' | 'medium' }) {
  const [text, setText] = React.useState(value ? String(value / 100) : '');
  React.useEffect(() => {
    const cur = (() => { try { return fromTaka(text); } catch { return NaN; } })();
    if (value !== cur) setText(value ? String(value / 100) : value === 0 && text !== '' ? '0' : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const [bad, setBad] = React.useState(false);
  const input = (
    <Input size={size} inputMode="decimal" contentBefore={<span style={{ opacity: 0.6 }}>৳</span>} value={text} disabled={disabled} autoFocus={autoFocus} style={{ fontVariantNumeric: 'tabular-nums' }}
      onChange={(_, d) => {
        setText(d.value);
        try {
          const p = d.value.trim() === '' ? null : fromTaka(toLatinDigits(d.value));
          setBad(false);
          onChange(p);
        } catch {
          setBad(true);
        }
      }} />
  );
  if (!label) return input;
  return <Field label={label} required={required} hint={hint} validationMessage={bad ? 'Enter a valid amount' : error} validationState={bad || error ? 'error' : 'none'}>{input}</Field>;
}

export function NumberF<T extends FieldValues>({ control, name, label, required, hint, disabled, min, max }: Base<T> & { min?: number; max?: number }) {
  const { t } = useTranslation();
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <Field label={t(label)} required={required} hint={hint} validationMessage={fieldState.error?.message} validationState={fieldState.error ? 'error' : 'none'}>
        <Input type="number" min={min} max={max} disabled={disabled} value={field.value === null || field.value === undefined ? '' : String(field.value)} onChange={(_, d) => field.onChange(d.value === '' ? null : Number(d.value))} />
      </Field>
    )} />
  );
}

export function SelectF<T extends FieldValues>({ control, name, label, required, hint, disabled, options, search }: Base<T> & { options: { value: string; label: string }[]; search?: boolean }) {
  const { t } = useTranslation();
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => {
      const cur = options.find((o) => o.value === String(field.value ?? ''));
      const props = { disabled, value: cur?.label ?? '', selectedOptions: field.value !== undefined && field.value !== null ? [String(field.value)] : [], onOptionSelect: (_: unknown, d: { optionValue?: string }) => field.onChange(d.optionValue) };
      return (
        <Field label={t(label)} required={required} hint={hint} validationMessage={fieldState.error?.message} validationState={fieldState.error ? 'error' : 'none'}>
          {search ? <SearchSelect options={options} {...props} /> : (
            <Dropdown {...props} placeholder="—">
              {options.map((o) => <Option key={o.value} value={o.value}>{o.label}</Option>)}
            </Dropdown>
          )}
        </Field>
      );
    }} />
  );
}

function SearchSelect({ options, value, onOptionSelect, disabled, selectedOptions }: { options: { value: string; label: string }[]; value: string; disabled?: boolean; selectedOptions: string[]; onOptionSelect: (e: unknown, d: { optionValue?: string }) => void }) {
  const [q, setQ] = React.useState('');
  const list = q ? options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())).slice(0, 200) : options.slice(0, 200);
  return (
    <Combobox disabled={disabled} value={q || value} selectedOptions={selectedOptions} onChange={(e) => setQ((e.target as HTMLInputElement).value)} onOptionSelect={(e, d) => { setQ(''); onOptionSelect(e, d); }} placeholder="Type to search…">
      {list.map((o) => <Option key={o.value} value={o.value}>{o.label}</Option>)}
    </Combobox>
  );
}

export function SwitchF<T extends FieldValues>({ control, name, label }: Base<T>) {
  const { t } = useTranslation();
  return <Controller control={control} name={name} render={({ field }) => <Switch label={t(label)} checked={!!field.value} onChange={(_, d) => field.onChange(d.checked)} />} />;
}

export const FormGrid = ({ children, cols = 2 }: { children: React.ReactNode; cols?: number }) => (
  <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(min(${cols >= 3 ? 200 : 260}px, 100%), 1fr))`, gap: '12px 16px' }}>{children}</div>
);
