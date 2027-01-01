import type * as React from 'react';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';

export const controlClass =
  'w-full rounded-lg border border-input bg-background px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm';

type SelectFieldProps = React.ComponentProps<'select'> & {
  name: string;
  label: string;
  error?: string | undefined;
};

export function SelectField({ label, error, children, ...props }: SelectFieldProps) {
  const id = `field-${props.name}`;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <select
        id={id}
        className={`h-11 ${controlClass}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...props}
      >
        {children}
      </select>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}
