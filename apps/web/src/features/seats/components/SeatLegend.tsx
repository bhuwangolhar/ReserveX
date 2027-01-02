import { SEAT_AVAILABLE, type SeatMap } from '@reservex/shared';
import { formatPaise } from '@/lib/format';
import { tierColor } from '../colors';

export function SeatLegend({ map }: { map: SeatMap }) {
  const available = map.sections.map(() => 0);
  for (const [, section, , , , , state] of map.seats) {
    if (state === SEAT_AVAILABLE) available[section]! += 1;
  }

  return (
    <ul aria-label="Price tiers" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {map.sections.map((section, index) => (
        <li key={section.id} className="flex items-center gap-2">
          <span aria-hidden="true" className={`size-3 rounded-sm ${tierColor(index).swatch}`} />
          {section.name} · {formatPaise(section.pricePaise)} · {available[index]} available
        </li>
      ))}
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className="size-3 rounded-sm border border-neutral-500 bg-muted" />
        Taken
      </li>
      <li className="flex items-center gap-2">
        <span aria-hidden="true" className="size-3 rounded-sm bg-neutral-900" />
        Yours
      </li>
    </ul>
  );
}
