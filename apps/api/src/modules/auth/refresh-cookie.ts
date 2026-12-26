import type { CookieOptions, Request, Response } from 'express';

export const REFRESH_COOKIE = 'reservex_rt';

export function createRefreshCookie({ secure, ttlDays }: { secure: boolean; ttlDays: number }) {
  // Scoped to the auth routes, so no other request carries the token.
  const options: CookieOptions = {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/api/v1/auth',
  };
  return {
    set(res: Response, token: string): void {
      res.cookie(REFRESH_COOKIE, token, { ...options, maxAge: ttlDays * 86_400_000 });
    },
    clear(res: Response): void {
      res.clearCookie(REFRESH_COOKIE, options);
    },
    read(req: Request): string | undefined {
      const value = (req.cookies as Record<string, unknown>)[REFRESH_COOKIE];
      return typeof value === 'string' && value ? value : undefined;
    },
  };
}

export type RefreshCookie = ReturnType<typeof createRefreshCookie>;
