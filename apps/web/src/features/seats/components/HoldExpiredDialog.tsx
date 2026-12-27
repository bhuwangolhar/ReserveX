import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function HoldExpiredDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Your hold expired</DialogTitle>
          <DialogDescription>
            The seats are back on sale. Choose them again if they are still free.
          </DialogDescription>
        </DialogHeader>
        <Button className="h-11" onClick={onClose}>
          Choose seats again
        </Button>
      </DialogContent>
    </Dialog>
  );
}
