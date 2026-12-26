import type { AuthResponse } from '@reservex/shared';
import type { Request, Response } from 'express';
import { UnauthorizedError } from '../../common/errors/app-error';
import { authUser } from './auth.guards';
import { loginRequest, registerRequest } from './auth.schemas';
import type { AuthService, Session } from './auth.service';
import type { RefreshCookie } from './refresh-cookie';

export function createAuthController(service: AuthService, cookie: RefreshCookie) {
  // The refresh token goes only into the cookie, never into the body.
  function send(res: Response, status: number, { refreshToken, ...body }: Session): void {
    cookie.set(res, refreshToken);
    res.status(status).json(body satisfies AuthResponse);
  }

  return {
    register: async (req: Request, res: Response): Promise<void> => {
      send(res, 201, await service.register(registerRequest.data(req).body));
    },

    login: async (req: Request, res: Response): Promise<void> => {
      send(res, 200, await service.login(loginRequest.data(req).body));
    },

    refresh: async (req: Request, res: Response): Promise<void> => {
      const token = cookie.read(req);
      if (!token) throw new UnauthorizedError('Session expired, sign in again');
      send(res, 200, await service.refresh(token));
    },

    logout: async (req: Request, res: Response): Promise<void> => {
      const token = cookie.read(req);
      if (token) await service.logout(token);
      cookie.clear(res);
      res.status(204).end();
    },

    me: async (req: Request, res: Response): Promise<void> => {
      res.status(200).json(await service.me(authUser(req).userId));
    },
  };
}

export type AuthController = ReturnType<typeof createAuthController>;
