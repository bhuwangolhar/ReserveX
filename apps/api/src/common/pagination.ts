import { z } from 'zod';
import { ValidationError } from './errors/app-error';

/** Keyset position: the sort time of the last row (microsecond precision) and its id. */
const cursorSchema = z.object({ t: z.iso.datetime(), id: z.uuid() });
export type Cursor = z.infer<typeof cursorSchema>;

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeCursor(value: string): Cursor {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8')));
  } catch {
    throw new ValidationError([{ location: 'query', path: 'cursor', message: 'Invalid cursor' }]);
  }
}

/** Fetch `limit + 1` rows: the extra one only says that another page exists. */
export function toPage<T extends { id: string; cursorTime: string }>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > limit && last ? encodeCursor({ t: last.cursorTime, id: last.id }) : null,
  };
}
