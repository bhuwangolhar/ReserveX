import { SEAT_AVAILABLE, type SeatMap } from '@reservex/shared';
import { memo } from 'react';
import { formatPaise } from '@/lib/format';
import { tierColor } from '../colors';

/** Pixels per grid unit. The map scrolls on a small screen instead of shrinking the seats. */
const CELL = 28;

/** Read-only until seat selection (Step 17). Memoised: an unchanged poll redraws nothing. */
export const SeatGrid = memo(function SeatGrid({ map }: { map: SeatMap }) {
  let columns = 1;
  let rows = 1;
  let available = 0;
  const rowLabels = new Map<number, string>();
  const sectionTops = new Map<number, number>();
  const sectionWidths = new Map<number, number>();
  for (const [, section, row, , x, y, state] of map.seats) {
    columns = Math.max(columns, x + 1);
    rows = Math.max(rows, y + 1);
    if (state === SEAT_AVAILABLE) available += 1;
    rowLabels.set(y, row);
    sectionTops.set(section, Math.min(y, sectionTops.get(section) ?? y));
    sectionWidths.set(section, Math.max(x + 1, sectionWidths.get(section) ?? 0));
  }
  // Narrower sections sit in the middle of the hall, facing the stage.
  const offset = (section: number) => (columns - (sectionWidths.get(section) ?? columns)) / 2;
  // Room for row labels on the left, and the stage and first section name above.
  const width = columns + 2;
  const height = rows + 3;

  return (
    <div
      // Focusable so that keyboard users can scroll it.
      tabIndex={0}
      role="region"
      aria-label="Seat map, scrollable"
      className="max-h-[70svh] overflow-auto rounded-xl border p-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <svg
        role="img"
        aria-label={`Seat map: ${String(available)} of ${String(map.seats.length)} seats available`}
        viewBox={`-1.5 -2.5 ${String(width)} ${String(height)}`}
        width={width * CELL}
        height={height * CELL}
        className="mx-auto block"
      >
        <rect x={0} y={-2.4} width={columns} height={0.8} rx={0.2} className="fill-muted" />
        {/* At the left, so a phone shows it without scrolling. */}
        <text x={0.3} y={-1.82} fontSize={0.5}>
          STAGE
        </text>
        {map.sections.map((section, index) => (
          <text
            key={section.id}
            x={0}
            y={(sectionTops.get(index) ?? 0) - 0.35}
            fontSize={0.5}
            className="fill-muted-foreground"
          >
            {section.name}
          </text>
        ))}
        {[...rowLabels].map(([y, label]) => (
          <text
            key={y}
            x={-0.4}
            y={y + 0.6}
            textAnchor="end"
            fontSize={0.45}
            className="fill-muted-foreground"
          >
            {label}
          </text>
        ))}
        {map.seats.map(([id, section, row, number, x, y, state]) => {
          const tier = map.sections[section]!;
          const free = state === SEAT_AVAILABLE;
          return (
            <rect
              key={id}
              x={x + offset(section) + 0.1}
              y={y + 0.1}
              width={0.8}
              height={0.8}
              rx={0.18}
              // Solid against hollow, so availability does not depend on colour alone.
              className={free ? tierColor(section).seat : 'fill-muted stroke-neutral-400'}
              strokeWidth={free ? 0 : 0.06}
            >
              <title>
                {`${row}${String(number)}, ${tier.name}, ${formatPaise(tier.pricePaise)}, ${free ? 'available' : 'taken'}`}
              </title>
            </rect>
          );
        })}
      </svg>
    </div>
  );
});
