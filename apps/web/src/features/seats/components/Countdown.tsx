import { useEffect, useState } from 'react';

const secondsLeft = (deadline: number) => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));

/** Redraws itself only. Screen readers hear the last minute, not every second. */
export function Countdown({ deadline }: { deadline: number }) {
  const [seconds, setSeconds] = useState(() => secondsLeft(deadline));

  useEffect(() => {
    const tick = () => {
      setSeconds(secondsLeft(deadline));
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => {
      clearInterval(timer);
    };
  }, [deadline]);

  return (
    <>
      <span role="timer" aria-label="Time left" className="font-semibold tabular-nums">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </span>
      <span role="status" className="sr-only">
        {seconds <= 60 ? 'Less than a minute left on your seats' : ''}
      </span>
    </>
  );
}
