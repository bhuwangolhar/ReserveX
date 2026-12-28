import { Button } from '@/components/ui/button';
import { formatPaise } from '@/lib/format';
import type { ActiveHold } from '../useHold';
import { Countdown } from './Countdown';

export function HoldPanel({
  active: { hold, deadline },
  onRelease,
  onCheckout,
  isReleasing,
}: {
  active: ActiveHold;
  onRelease: () => void;
  onCheckout: () => void;
  isReleasing: boolean;
}) {
  return (
    <section aria-label="Your seats" className="space-y-2">
      <p>
        Held for you: <Countdown deadline={deadline} />
      </p>
      <p className="text-sm">
        {hold.seats
          .map((seat) => `${seat.rowLabel}${String(seat.seatNumber)} (${seat.sectionName})`)
          .join(', ')}
      </p>
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold">Total {formatPaise(hold.totalPaise)}</p>
        <Button variant="outline" className="h-11" disabled={isReleasing} onClick={onRelease}>
          {isReleasing ? 'Releasing...' : 'Release seats'}
        </Button>
      </div>
      <Button className="h-11 w-full" disabled={isReleasing} onClick={onCheckout}>
        Proceed to payment
      </Button>
    </section>
  );
}
