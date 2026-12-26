import { z } from 'zod';

export const MAX_SEATS_PER_VENUE = 5000;

export const layoutSectionSchema = z.strictObject({
  name: z.string().trim().min(1).max(40),
  rows: z.int().min(1).max(100),
  seatsPerRow: z.int().min(1).max(100),
  /** A walkway follows each of these seat numbers. */
  aislesAfter: z.array(z.int().min(1)).max(10).default([]),
});

export const venueLayoutSchema = z
  .strictObject({ sections: z.array(layoutSectionSchema).min(1).max(20) })
  .superRefine(({ sections }, ctx) => {
    const names = new Set(sections.map((section) => section.name.toLowerCase()));
    if (names.size !== sections.length) {
      ctx.addIssue({ code: 'custom', path: ['sections'], message: 'Section names must be unique' });
    }

    const seats = sections.reduce((sum, section) => sum + section.rows * section.seatsPerRow, 0);
    if (seats > MAX_SEATS_PER_VENUE) {
      ctx.addIssue({
        code: 'custom',
        path: ['sections'],
        message: `A venue holds at most ${MAX_SEATS_PER_VENUE} seats`,
      });
    }

    sections.forEach((section, index) => {
      const aisles = new Set(section.aislesAfter);
      const inside = section.aislesAfter.every((after) => after < section.seatsPerRow);
      if (aisles.size !== section.aislesAfter.length || !inside) {
        ctx.addIssue({
          code: 'custom',
          path: ['sections', index, 'aislesAfter'],
          message: 'Aisles must be distinct and fall between two seats',
        });
      }
    });
  });

export type VenueLayoutInput = z.input<typeof venueLayoutSchema>;
export type VenueLayout = z.output<typeof venueLayoutSchema>;
