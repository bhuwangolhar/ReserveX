import { venueLayoutSchema, type VenueLayoutInput } from '@reservex/shared';
import { describe, expect, it } from 'vitest';
import { generateSeats, rowLabel } from './layout-generator';

const generate = (layout: VenueLayoutInput) => generateSeats(venueLayoutSchema.parse(layout));

describe('rowLabel', () => {
  it.each([
    [0, 'A'],
    [25, 'Z'],
    [26, 'AA'],
    [27, 'AB'],
    [52, 'BA'],
    [702, 'AAA'],
  ])('labels row %i as %s', (index, label) => {
    expect(rowLabel(index)).toBe(label);
  });
});

describe('generateSeats', () => {
  const seats = generate({
    sections: [
      { name: 'Front', rows: 2, seatsPerRow: 4, aislesAfter: [2] },
      { name: 'Back', rows: 1, seatsPerRow: 3 },
    ],
  });

  it('creates rows x seatsPerRow seats for every section', () => {
    expect(seats).toHaveLength(2 * 4 + 1 * 3);
    expect(seats.filter((seat) => seat.sectionPosition === 1)).toHaveLength(3);
  });

  it('continues row labels across sections', () => {
    expect([...new Set(seats.map((seat) => seat.rowLabel))]).toEqual(['A', 'B', 'C']);
  });

  it('leaves a column for an aisle', () => {
    expect(seats.slice(0, 4).map((seat) => seat.x)).toEqual([0, 1, 3, 4]);
  });

  it('leaves a row between sections', () => {
    expect([...new Set(seats.map((seat) => seat.y))]).toEqual([0, 1, 3]);
  });

  it('never puts two seats in one place', () => {
    expect(new Set(seats.map((seat) => `${seat.x}:${seat.y}`)).size).toBe(seats.length);
  });
});

describe('venueLayoutSchema', () => {
  const section = { name: 'A', rows: 1, seatsPerRow: 10 };
  const rejects = (sections: unknown[]) =>
    expect(venueLayoutSchema.safeParse({ sections }).success).toBe(false);

  it('rejects an empty layout and non-positive sizes', () => {
    rejects([]);
    rejects([{ ...section, rows: 0 }]);
    rejects([{ ...section, seatsPerRow: 1.5 }]);
  });

  it('rejects section names that differ only in case', () => {
    rejects([section, { ...section, name: 'a' }]);
  });

  it('rejects a venue above the seat limit', () => {
    rejects([{ name: 'Huge', rows: 100, seatsPerRow: 51 }]);
  });

  it('rejects aisles outside the row or repeated', () => {
    rejects([{ ...section, aislesAfter: [10] }]);
    rejects([{ ...section, aislesAfter: [3, 3] }]);
  });

  it('rejects unknown keys so a typo is not silently ignored', () => {
    rejects([{ ...section, aisleAfter: [3] }]);
  });
});
