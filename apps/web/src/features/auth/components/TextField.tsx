import type * as React from 'react';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

type TextFieldProps = React.ComponentProps<'input'> & {
  name: string;
  label: string;
  error?: string | undefined;
};

export function TextField({ label, error, ...props }: TextFieldProps) {
  const id = `field-${props.name}`;
  const errorId = `${id}-error`;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        className="h-11"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...props}
      />
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </Field>
  );
}
