import { MAX_SEATS_PER_HOLD, type SeatMap } from '@reservex/shared';
import { Button } from '@/components/ui/button';
import { formatPaise } from '@/lib/format';

export function SelectionBar({
  map,
  picked,
  onHold,
  onClear,
  disabled,
  isHolding,
}: {
  map: SeatMap;
  picked: ReadonlySet<string>;
  onHold: () => void;
  onClear: () => void;
  disabled: boolean;
  isHolding: boolean;
}) {
  const seats = map.seats.filter(([id]) => picked.has(id));
  // For show only: the server prices the hold.
  const total = seats.reduce((sum, [, section]) => sum + map.sections[section]!.pricePaise, 0);
  const count = seats.length;

  if (count === 0) {
    return <p className="text-sm">Choose up to {MAX_SEATS_PER_HOLD} seats.</p>;
  }
  return (
    <section aria-label="Your selection" className="space-y-2">
      <p className="text-sm">
        {seats.map(([, , row, number]) => `${row}${String(number)}`).join(', ')}
      </p>
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">{formatPaise(total)}</p>
        <div className="flex gap-2">
          <Button variant="ghost" className="h-11" disabled={isHolding} onClick={onClear}>
            Clear
          </Button>
          <Button className="h-11" disabled={disabled || isHolding} onClick={onHold}>
            {isHolding ? 'Holding...' : `Hold ${String(count)} ${count === 1 ? 'seat' : 'seats'}`}
          </Button>
        </div>
      </div>
    </section>
  );
}
