import { EVENT_CATEGORIES } from '@reservex/shared';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FILTER_NAMES, type EventFilters } from '../filters';

// Suggestions only: organizers can add events in other cities.
const CITY_SUGGESTIONS = ['Bengaluru', 'Hyderabad', 'Pune'];

export function EventFiltersForm({
  filters,
  onApply,
}: {
  filters: EventFilters;
  onApply: (next: URLSearchParams) => void;
}) {
  const form = useRef<HTMLFormElement>(null);

  // Keeps the inputs in step with the address bar (back button, "Clear filters").
  useEffect(() => {
    for (const name of FILTER_NAMES) {
      const input = form.current?.elements.namedItem(name);
      if (input instanceof HTMLInputElement || input instanceof HTMLSelectElement) {
        input.value = filters[name] ?? '';
      }
    }
  }, [filters]);

  return (
    <form
      ref={form}
      role="search"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] lg:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const next = new URLSearchParams();
        for (const name of FILTER_NAMES) {
          const value = data.get(name);
          if (typeof value === 'string' && value.trim()) next.set(name, value.trim());
        }
        onApply(next);
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="filter-search">Search</Label>
        <Input
          id="filter-search"
          name="search"
          type="search"
          maxLength={80}
          placeholder="Event title"
          className="h-11"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="filter-city">City</Label>
        <Input
          id="filter-city"
          name="city"
          list="city-suggestions"
          minLength={2}
          maxLength={60}
          className="h-11"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="filter-category">Category</Label>
        <select
          id="filter-category"
          name="category"
          className="h-11 w-full rounded-lg border border-input bg-background px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
        >
          <option value="">All categories</option>
          {EVENT_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {category.charAt(0).toUpperCase() + category.slice(1)}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="filter-date">From date</Label>
        <Input id="filter-date" name="date" type="date" className="h-11" />
      </div>
      <datalist id="city-suggestions">
        {CITY_SUGGESTIONS.map((city) => (
          <option key={city} value={city} />
        ))}
      </datalist>
      <Button type="submit" className="h-11">
        Search
      </Button>
    </form>
  );
}
