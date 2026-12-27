import { describe, expect, it } from 'vitest';
import { nextSeat } from './navigation';

// Two seats in front, four behind, with an aisle row between.
const seats = [
  { id: 'a1', x: 1, y: 0 },
  { id: 'a2', x: 2, y: 0 },
  { id: 'b1', x: 0, y: 2 },
  { id: 'b2', x: 1, y: 2 },
  { id: 'b3', x: 2, y: 2 },
  { id: 'b4', x: 3, y: 2 },
];

describe('nextSeat', () => {
  it.each([
    ['a1', 'ArrowRight', 'a2'],
    ['a2', 'ArrowLeft', 'a1'],
    ['a1', 'ArrowLeft', undefined],
    ['a1', 'ArrowDown', 'b2'],
    ['b4', 'ArrowUp', 'a2'],
    ['b2', 'Home', 'b1'],
    ['b2', 'End', 'b4'],
    ['b2', 'ArrowDown', undefined],
    ['a1', 'x', undefined],
  ])('from %s, %s goes to %s', (from, key, expected) => {
    expect(nextSeat(seats, from, key)).toBe(expected);
  });
});
