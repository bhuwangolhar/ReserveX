import { CANCELLATION_CUTOFF_HOURS, type MyBooking } from '@reservex/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { formatPaise } from '@/lib/format';
import { cancelBooking } from '../api';

export function CancelBooking({ booking }: { booking: MyBooking }) {
  const [isOpen, setIsOpen] = useState(false);
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => cancelBooking(booking.id),
    onSuccess: () => {
      toast.add({ title: 'Booking cancelled. Your refund has started.', type: 'success' });
    },
    onError: (error) => {
      toast.add({ title: error.message, type: 'error' });
    },
    // Also after a refusal: the window may have closed since the list was loaded.
    onSettled: async () => {
      setIsOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['bookings'] });
    },
  });

  return (
    <>
      <Button
        variant="outline"
        className="h-11"
        onClick={() => {
          setIsOpen(true);
        }}
      >
        Cancel booking
      </Button>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Cancel this booking?</DialogTitle>
            <DialogDescription>
              Your tickets stop working and {formatPaise(booking.totalPaise)} is refunded. This
              cannot be undone. Cancellation is open until {CANCELLATION_CUTOFF_HOURS} hours before
              the show.
            </DialogDescription>
          </DialogHeader>
          <Button
            variant="destructive"
            className="h-11"
            disabled={cancel.isPending}
            onClick={() => {
              cancel.mutate();
            }}
          >
            {cancel.isPending ? 'Cancelling...' : 'Yes, cancel and refund'}
          </Button>
          <Button
            variant="outline"
            className="h-11"
            disabled={cancel.isPending}
            onClick={() => {
              setIsOpen(false);
            }}
          >
            Keep my booking
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
