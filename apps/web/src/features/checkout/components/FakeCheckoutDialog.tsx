import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatPaise } from '@/lib/format';

export function FakeCheckoutDialog({
  open,
  amountPaise,
  onAnswer,
}: {
  open: boolean;
  amountPaise: number;
  onAnswer: (paid: boolean) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onAnswer(false);
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Demo payment</DialogTitle>
          <DialogDescription>
            No money moves. This stands in for the payment window.
          </DialogDescription>
        </DialogHeader>
        <Button
          className="h-11"
          onClick={() => {
            onAnswer(true);
          }}
        >
          Pay {formatPaise(amountPaise)} (demo)
        </Button>
        <Button
          variant="outline"
          className="h-11"
          onClick={() => {
            onAnswer(false);
          }}
        >
          Close without paying
        </Button>
      </DialogContent>
    </Dialog>
  );
}
