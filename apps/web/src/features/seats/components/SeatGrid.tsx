import { SEAT_AVAILABLE, type SeatMap } from '@reservex/shared';
import { memo, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatPaise } from '@/lib/format';
import { tierColor } from '../colors';
import { nextSeat } from '../navigation';

/**
 * Pixels per grid unit. A seat is 0.8 of it, which keeps it above the 24 px a finger needs
 * (WCAG 2.5.8). The map scrolls on a small screen instead of shrinking the seats.
 */
const CELL = 32;

interface SeatGridProps {
  map: SeatMap;
  /** Seats picked, or held by this visitor. */
  chosen: ReadonlySet<string>;
  /** Without it the map is read-only. */
  onToggle?: ((seatId: string) => void) | undefined;
}

/** Memoised: an unchanged poll redraws nothing. */
export const SeatGrid = memo(function SeatGrid({ map, chosen, onToggle }: SeatGridProps) {
  const [focusId, setFocusId] = useState<string>();
  const scroller = useRef<HTMLDivElement>(null);

  // A narrow screen starts facing the stage, not at the empty edge beside a narrow section.
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
  }, []);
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
  const positions = map.seats.map(([id, section, , , x, y]) => ({
    id,
    x: x + offset(section),
    y,
  }));
  // One tab stop for the whole map; the arrow keys move within it.
  const tabStop = focusId ?? map.seats[0]?.[0];

  function onKeyDown(event: KeyboardEvent<SVGGElement>, id: string) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onToggle?.(id);
      return;
    }
    const target = nextSeat(positions, id, event.key);
    if (!target) return;
    event.preventDefault();
    setFocusId(target);
    event.currentTarget.ownerSVGElement
      ?.querySelector<SVGGElement>(`[data-seat="${target}"]`)
      ?.focus();
  }

  return (
    <>
      <p className="text-sm text-muted-foreground sm:hidden">Swipe the map to see all seats.</p>
      <div
        ref={scroller}
        role="region"
        aria-label="Seat map, scrollable"
        className="max-h-[60svh] overflow-auto rounded-xl border p-3"
      >
        <svg
          role="group"
          aria-label={`Seat map: ${String(available)} of ${String(map.seats.length)} seats available`}
          viewBox={`-1.5 -2.5 ${String(width)} ${String(height)}`}
          width={width * CELL}
          height={height * CELL}
          className="mx-auto block select-none"
        >
          <rect x={0} y={-2.4} width={columns} height={0.8} rx={0.2} className="fill-muted" />
          {/* Labels sit in the middle, where a phone starts. */}
          <text x={columns / 2} y={-1.82} textAnchor="middle" fontSize={0.5}>
            STAGE
          </text>
          {map.sections.map((section, index) => (
            <text
              key={section.id}
              x={columns / 2}
              y={(sectionTops.get(index) ?? 0) - 0.35}
              textAnchor="middle"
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
            const isChosen = chosen.has(id);
            const free = state === SEAT_AVAILABLE;
            const status = isChosen ? 'selected' : free ? 'available' : 'taken';
            const label = `${row}${String(number)}, ${tier.name}, ${formatPaise(tier.pricePaise)}, ${status}`;
            const canToggle = Boolean(onToggle) && (free || isChosen);
            const left = x + offset(section) + 0.1;
            return (
              <g
                key={id}
                data-seat={id}
                role="button"
                tabIndex={id === tabStop ? 0 : -1}
                aria-label={label}
                aria-pressed={isChosen}
                aria-disabled={!canToggle}
                className={`group outline-none ${canToggle ? 'cursor-pointer' : ''}`}
                onClick={() => {
                  setFocusId(id);
                  if (canToggle) onToggle?.(id);
                }}
                onKeyDown={(event) => {
                  onKeyDown(event, id);
                }}
              >
                <title>{label}</title>
                <rect
                  x={left}
                  y={y + 0.1}
                  width={0.8}
                  height={0.8}
                  rx={0.18}
                  // Solid, hollow or ticked, so no state depends on colour alone.
                  className={`${
                    isChosen
                      ? 'fill-neutral-900'
                      : free
                        ? tierColor(section).seat
                        : 'fill-muted stroke-neutral-500'
                  } group-focus-visible:stroke-ring group-focus-visible:[stroke-width:0.16]`}
                  strokeWidth={free || isChosen ? 0 : 0.06}
                />
                {isChosen && (
                  <path
                    d={`M ${String(left + 0.2)} ${String(y + 0.52)} l 0.14 0.15 l 0.27 -0.3`}
                    fill="none"
                    stroke="white"
                    strokeWidth={0.1}
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
});
