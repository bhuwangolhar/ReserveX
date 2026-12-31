import { createEventSchema, EVENT_CATEGORIES, type CreateEventInput } from '@reservex/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { TextField } from '@/features/auth/components/TextField';
import { showServerError } from '@/features/auth/errors';
import { zodResolver } from '@/lib/zodResolver';
import { createEvent } from '../api';
import { controlClass, SelectField } from '../components/SelectField';
import { useOwnerKey, useVenues } from '../hooks';
import { usePageTitle } from '@/lib/usePageTitle';

const FIELDS = ['title', 'description', 'category', 'city', 'posterUrl'] as const;

function Form({ cities }: { cities: string[] }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const owner = useOwnerKey();
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<CreateEventInput>({ resolver: zodResolver(createEventSchema) });
  const create = useMutation({
    mutationFn: createEvent,
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: [...owner, 'events'] });
      await navigate(`/organizer/events/${id}`, { replace: true });
    },
    onError: (error) => {
      showServerError(error, [...FIELDS], setError);
    },
  });

  return (
    <>
      {errors.root && <FieldError>{errors.root.message}</FieldError>}
      <form
        noValidate
        onSubmit={(event) => {
          clearErrors('root');
          void handleSubmit((values) => {
            create.mutate(values);
          })(event);
        }}
      >
        <FieldGroup>
          <TextField label="Title" error={errors.title?.message} {...register('title')} />
          <Field data-invalid={errors.description ? true : undefined}>
            <FieldLabel htmlFor="field-description">Description</FieldLabel>
            <textarea
              id="field-description"
              rows={5}
              className={`py-2 ${controlClass}`}
              aria-invalid={errors.description ? true : undefined}
              {...register('description')}
            />
            {errors.description && <FieldError>{errors.description.message}</FieldError>}
          </Field>
          <SelectField label="Category" error={errors.category?.message} {...register('category')}>
            {EVENT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category.charAt(0).toUpperCase() + category.slice(1)}
              </option>
            ))}
          </SelectField>
          <SelectField label="City" error={errors.city?.message} {...register('city')}>
            {cities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Poster URL (optional, https)"
            type="url"
            error={errors.posterUrl?.message}
            {...register('posterUrl', {
              setValueAs: (value: string | undefined) => value?.trim() || undefined,
            })}
          />
          <Button type="submit" className="h-11" disabled={create.isPending}>
            {create.isPending ? 'Saving...' : 'Save draft'}
          </Button>
        </FieldGroup>
      </form>
    </>
  );
}

export function NewEventPage() {
  usePageTitle('New event');
  const venues = useVenues();
  // Only cities with a venue: elsewhere no show could be added.
  const cities = [...new Set(venues.data?.items.map((venue) => venue.city))].sort();

  return (
    <section className="mx-auto max-w-md space-y-5">
      <h1 className="text-2xl font-semibold">New event</h1>
      {venues.isError && !venues.data ? (
        <ErrorState message={venues.error.message} onRetry={() => void venues.refetch()} />
      ) : venues.data ? (
        <Form cities={cities} />
      ) : (
        <div role="status" aria-label="Loading venues">
          <Skeleton className="h-64 w-full" />
        </div>
      )}
    </section>
  );
}
