import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { z } from 'zod';
import { ApiError } from '@/lib/api-client';

const issuesSchema = z.array(z.object({ path: z.string(), message: z.string() }));

/** Puts a server error next to the field it belongs to, or above the form. */
export function showServerError<T extends FieldValues>(
  error: unknown,
  fields: FieldPath<T>[],
  setError: UseFormSetError<T>,
) {
  if (error instanceof ApiError) {
    const emailField = fields.find((field) => field === 'email');
    if (error.code === 'EMAIL_TAKEN' && emailField) {
      setError(emailField, { message: error.message }, { shouldFocus: true });
      return;
    }
    const issues = issuesSchema.safeParse(error.details['issues']);
    const matched = (issues.data ?? []).flatMap((issue) => {
      const field = fields.find((name) => name === issue.path);
      return field ? [{ field, message: issue.message }] : [];
    });
    if (matched.length > 0) {
      matched.forEach(({ field, message }) => {
        setError(field, { message });
      });
      return;
    }
  }
  setError('root', {
    message: error instanceof ApiError ? error.message : 'Something went wrong. Please try again.',
  });
}
