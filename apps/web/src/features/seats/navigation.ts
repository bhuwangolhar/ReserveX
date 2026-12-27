export interface Position {
  id: string;
  /** Column on screen, after sections are centred. */
  x: number;
  y: number;
}

/** The seat an arrow, Home or End key moves to. Undefined when the key or move does not apply. */
export function nextSeat(seats: readonly Position[], fromId: string, key: string) {
  const from = seats.find((seat) => seat.id === fromId);
  if (!from) return undefined;
  const row = seats.filter((seat) => seat.y === from.y).sort((a, b) => a.x - b.x);
  const index = row.indexOf(from);

  if (key === 'ArrowLeft') return row[index - 1]?.id;
  if (key === 'ArrowRight') return row[index + 1]?.id;
  if (key === 'Home') return row[0]?.id;
  if (key === 'End') return row.at(-1)?.id;
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return undefined;

  const step = key === 'ArrowUp' ? -1 : 1;
  let best: Position | undefined;
  for (const seat of seats) {
    const rows = (seat.y - from.y) * step;
    if (rows <= 0) continue;
    const bestRows = best ? (best.y - from.y) * step : Infinity;
    const closer =
      rows < bestRows ||
      (rows === bestRows && Math.abs(seat.x - from.x) < Math.abs(best!.x - from.x));
    if (closer) best = seat;
  }
  return best?.id;
}
