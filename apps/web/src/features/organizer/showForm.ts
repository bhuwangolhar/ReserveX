import { createShowSchema, type CreateShowInput, type VenueList } from '@reservex/shared';
import type { FieldErrors, Resolver } from 'react-hook-form';
import { istToIso } from './time';

export interface ShowForm {
  venueId: string;
  startsAt: string;
  endsAt: string;
  salesOpenAt: string;
  /** Rupees as typed, by section id. */
  prices: Record<string, string>;
}

const MESSAGES: Record<string, string> = {
  venueId: 'Choose a venue',
  startsAt: 'Enter the start',
  endsAt: 'Enter the end',
  salesOpenAt: 'Enter a valid time',
};

function toInput(form: ShowForm, sectionIds: string[]) {
  return {
    venueId: form.venueId,
    startsAt: istToIso(form.startsAt),
    endsAt: istToIso(form.endsAt),
    ...(form.salesOpenAt && { salesOpenAt: istToIso(form.salesOpenAt) }),
    prices: sectionIds.map((sectionId) => ({
      sectionId,
      pricePaise: Math.round(Number(form.prices?.[sectionId]) * 100),
    })),
  };
}

/** Checks the typed values as the request they will become, with the API's own schema. */
export function showResolver(venues: VenueList['items']): Resolver<ShowForm, unknown, ShowForm> {
  return (values) => {
    const venue = venues.find((item) => item.id === values.venueId);
    const sectionIds = venue?.sections.map((section) => section.id) ?? [];
    const result = createShowSchema.safeParse(toInput(values, sectionIds));
    if (result.success) return { values, errors: {} };

    const errors: Record<string, unknown> = {};
    const prices: Record<string, unknown> = {};
    for (const { path } of result.error.issues) {
      const [field, index] = path;
      if (field === 'prices' && typeof index === 'number') {
        prices[sectionIds[index]!] = { type: 'invalid', message: 'Enter ₹1 to ₹1,00,000' };
        errors['prices'] = prices;
      } else if (field !== 'prices') {
        const name = String(field);
        errors[name] = { type: 'invalid', message: MESSAGES[name] };
      }
    }
    return { values: {}, errors: errors as FieldErrors<ShowForm> };
  };
}

export function toShowInput(form: ShowForm, venues: VenueList['items']): CreateShowInput {
  const venue = venues.find((item) => item.id === form.venueId)!;
  return createShowSchema.parse(
    toInput(
      form,
      venue.sections.map((section) => section.id),
    ),
  );
}
