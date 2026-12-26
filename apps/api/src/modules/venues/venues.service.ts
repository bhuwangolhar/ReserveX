import { venueLayoutSchema, type VenueLayoutInput } from '@reservex/shared';
import type { Transaction } from '../../common/unit-of-work';
import { generateSeats } from './layout-generator';
import { createVenuesRepository, type NewVenue } from './venues.repository';

export interface BuiltVenue {
  id: string;
  /** In layout order. */
  sections: { id: string; name: string }[];
}

/** Creates the venue, its sections and its seats. Safe to repeat with the same id and layout. */
export async function buildVenue(
  tx: Transaction,
  venue: NewVenue,
  layoutInput: VenueLayoutInput,
): Promise<BuiltVenue> {
  const layout = venueLayoutSchema.parse(layoutInput);
  const repository = createVenuesRepository(tx);
  const { id: venueId } = await repository.upsertVenue(venue, layout);

  const sections: BuiltVenue['sections'] = [];
  for (const [position, { name, rows, seatsPerRow }] of layout.sections.entries()) {
    const { id } = await repository.ensureSection({
      venueId,
      name,
      rowCount: rows,
      seatsPerRow,
      position,
    });
    sections.push({ id, name });
  }

  await repository.addMissingSeats(
    generateSeats(layout).map(({ sectionPosition, ...seat }) => ({
      ...seat,
      venueId,
      sectionId: sections[sectionPosition]!.id,
    })),
  );

  return { id: venueId, sections };
}
