import { TicketIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

export function Poster({ url, className }: { url: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  const box = cn('aspect-video w-full rounded-lg bg-muted', className);

  if (!url || failed) {
    return (
      <div aria-hidden="true" className={cn(box, 'flex items-center justify-center')}>
        <TicketIcon className="size-8 text-muted-foreground" />
      </div>
    );
  }
  // Decorative: the event title is always shown next to it.
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      className={cn(box, 'object-cover')}
      onError={() => {
        setFailed(true);
      }}
    />
  );
}
