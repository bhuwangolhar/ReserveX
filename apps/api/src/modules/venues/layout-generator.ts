import type { VenueLayout } from '@reservex/shared';

export interface GeneratedSeat {
  /** Index of the section in the layout. */
  sectionPosition: number;
  rowLabel: string;
  seatNumber: number;
  /** Grid column. An aisle leaves one empty column. */
  x: number;
  /** Grid row. One empty row separates sections. */
  y: number;
}

/** 0 -> A, 25 -> Z, 26 -> AA, like spreadsheet columns. */
export function rowLabel(index: number): string {
  let label = '';
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) {
    label = String.fromCharCode(65 + (n % 26)) + label;
  }
  return label;
}

/** Row labels run on across sections, so (row, seat) is unique within the venue. */
export function generateSeats({ sections }: VenueLayout): GeneratedSeat[] {
  const seats: GeneratedSeat[] = [];
  let row = 0;

  sections.forEach((section, sectionPosition) => {
    for (let r = 0; r < section.rows; r += 1, row += 1) {
      for (let seatNumber = 1; seatNumber <= section.seatsPerRow; seatNumber += 1) {
        const aislesBefore = section.aislesAfter.filter((after) => after < seatNumber).length;
        seats.push({
          sectionPosition,
          rowLabel: rowLabel(row),
          seatNumber,
          x: seatNumber - 1 + aislesBefore,
          y: row + sectionPosition,
        });
      }
    }
  });

  return seats;
}
