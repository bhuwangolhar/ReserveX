import { toString } from 'qrcode';
import { useEffect, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

/** Drawn in the browser: the token never goes to an image service. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const [src, setSrc] = useState<string>();

  useEffect(() => {
    let isCurrent = true;
    // Black on white with its quiet zone in every theme, or scanners fail.
    void toString(value, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' }).then((svg) => {
      if (isCurrent) setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    });
    return () => {
      isCurrent = false;
    };
  }, [value]);

  if (!src) return <Skeleton className="size-56" />;
  return <img src={src} alt={label} className="size-56 rounded-md" />;
}
