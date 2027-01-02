import type { OrganizerEvent, VenueList } from '@reservex/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { Button } from '@/components/ui/button';
import { FieldError, FieldGroup } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toast';
import { TextField } from '@/features/auth/components/TextField';
import { createShow } from '../api';
import { SelectField } from '../components/SelectField';
import { useOwnerKey, useOwnEvent, useVenues } from '../hooks';
import { showResolver, toShowInput, type ShowForm } from '../showForm';
import { usePageTitle } from '@/lib/usePageTitle';

function Form({ event, venues }: { event: OrganizerEvent; venues: VenueList['items'] }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const owner = useOwnerKey();
  const {
    register,
    handleSubmit,
    setError,
    clearErrors,
    control,
    formState: { errors },
  } = useForm<ShowForm>({
    resolver: showResolver(venues),
    defaultValues: {
      venueId: venues[0]!.id,
      startsAt: '',
      endsAt: '',
      salesOpenAt: '',
      prices: {},
    },
  });
  const venueId = useWatch({ control, name: 'venueId' });
  const venue = venues.find((item) => item.id === venueId) ?? venues[0]!;
  const create = useMutation({
    mutationFn: (values: ShowForm) => createShow(event.id, toShowInput(values, venues)),
    onSuccess: async ({ seatCount }) => {
      toast.add({ title: `Show added with ${String(seatCount)} seats`, type: 'success' });
      await queryClient.invalidateQueries({ queryKey: owner });
      await navigate(`/organizer/events/${event.id}`, { replace: true });
    },
    onError: (error) => {
      // The server's rules: times in order, a future start, a free venue city.
      setError('root', { message: error.message });
    },
  });

  return (
    <form
      noValidate
      onSubmit={(submit) => {
        clearErrors('root');
        void handleSubmit((values) => {
          create.mutate(values);
        })(submit);
      }}
    >
      <FieldGroup>
        {errors.root && <FieldError>{errors.root.message}</FieldError>}
        <SelectField label="Venue" error={errors.venueId?.message} {...register('venueId')}>
          {venues.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Starts (IST)"
          type="datetime-local"
          error={errors.startsAt?.message}
          {...register('startsAt')}
        />
        <TextField
          label="Ends (IST)"
          type="datetime-local"
          error={errors.endsAt?.message}
          {...register('endsAt')}
        />
        <TextField
          label="Sales open (IST, blank for now)"
          type="datetime-local"
          error={errors.salesOpenAt?.message}
          {...register('salesOpenAt')}
        />
        <fieldset className="space-y-3">
          <legend className="font-semibold">Price per section (₹)</legend>
          {venue.sections.map((section) => (
            <TextField
              key={section.id}
              label={`${section.name} (${String(section.rows)} rows of ${String(section.seatsPerRow)})`}
              type="number"
              inputMode="decimal"
              min={1}
              error={errors.prices?.[section.id]?.message}
              {...register(`prices.${section.id}`)}
            />
          ))}
        </fieldset>
        <Button type="submit" className="h-11" disabled={create.isPending}>
          {create.isPending ? 'Adding...' : 'Add show'}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function NewShowPage() {
  usePageTitle('Add show');
  const { id = '' } = useParams();
  const event = useOwnEvent(id);
  const venues = useVenues();
  const city = event.data?.city.toLowerCase();
  const inCity = venues.data?.items.filter((venue) => venue.city.toLowerCase() === city);
  const error = event.error ?? venues.error;

  return (
    <section className="mx-auto max-w-md space-y-5">
      <Link to={`/organizer/events/${id}`} className="inline-flex min-h-11 items-center underline">
        Back to event
      </Link>
      <h1 className="text-2xl font-semibold">Add show</h1>
      {error ? (
        <ErrorState
          message={error.message}
          onRetry={() => void Promise.all([event.refetch(), venues.refetch()])}
        />
      ) : !event.data || !inCity ? (
        <div role="status" aria-label="Loading venues">
          <Skeleton className="h-64 w-full" />
        </div>
      ) : inCity.length === 0 ? (
        <p>There is no venue in {event.data.city}.</p>
      ) : (
        <Form event={event.data} venues={inCity} />
      )}
    </section>
  );
}
