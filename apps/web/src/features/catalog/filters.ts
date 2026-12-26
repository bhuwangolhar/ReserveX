import { eventListQuerySchema } from '@reservex/shared';
import { z } from 'zod';

export const FILTER_NAMES = ['search', 'city', 'category', 'date'] as const;

export type EventFilters = Partial<Record<(typeof FILTER_NAMES)[number], string>>;

const { search, city, category } = eventListQuerySchema.shape;
const validators = { search, city, category, date: z.iso.date() };

/** Reads filters from the address bar and drops values the API would reject. */
export function parseFilters(params: URLSearchParams): EventFilters {
  const filters: EventFilters = {};
  for (const name of FILTER_NAMES) {
    const value = params.get(name)?.trim();
    if (value && validators[name].safeParse(value).success) filters[name] = value;
  }
  return filters;
}

export function toApiQuery({ date, ...filters }: EventFilters, cursor: string | null): string {
  const params = new URLSearchParams(filters);
  // Midnight in India on the chosen day.
  if (date) params.set('from', `${date}T00:00:00+05:30`);
  if (cursor) params.set('cursor', cursor);
  const query = params.toString();
  return query ? `?${query}` : '';
}
