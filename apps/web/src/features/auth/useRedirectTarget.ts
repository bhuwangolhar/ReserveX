import { useLocation } from 'react-router';
import { z } from 'zod';

// Only same-app paths, so the sign-in page can never send someone to another site.
const stateSchema = z.object({ from: z.string().regex(/^\/(?![/\\])/) });

export function useRedirectTarget(): { from: string } {
  const location = useLocation();
  const parsed = stateSchema.safeParse(location.state);
  return { from: parsed.success ? parsed.data.from : '/' };
}
