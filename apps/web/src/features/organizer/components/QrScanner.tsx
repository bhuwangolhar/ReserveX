import { useEffect, useRef, useState } from 'react';

const ELEMENT_ID = 'qr-scanner';

/** The camera preview. Calls `onScan` for every frame that holds a QR code. */
export function QrScanner({ onScan }: { onScan: (text: string) => void }) {
  const onScanRef = useRef(onScan);
  const [error, setError] = useState(false);

  useEffect(() => {
    onScanRef.current = onScan;
  });

  useEffect(() => {
    let isClosed = false;
    // Loaded on demand: only door staff pay for the decoder.
    const started = import('html5-qrcode')
      .then(async ({ Html5Qrcode, Html5QrcodeSupportedFormats }) => {
        if (isClosed) return null;
        const scanner = new Html5Qrcode(ELEMENT_ID, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10 },
          (text) => {
            onScanRef.current(text);
          },
          undefined,
        );
        return scanner;
      })
      .catch(() => {
        setError(true);
        return null;
      });

    return () => {
      isClosed = true;
      // Stop only after the start has finished, or the camera stays on.
      void started.then(async (scanner) => {
        await scanner?.stop();
        scanner?.clear();
      });
    };
  }, []);

  if (error) {
    return (
      <p role="alert" className="rounded-lg border p-4">
        The camera could not be opened. Allow camera access for this site, or enter the code below.
      </p>
    );
  }
  return <div id={ELEMENT_ID} className="overflow-hidden rounded-xl border" />;
}
