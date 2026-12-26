import { Router, type RequestHandler } from 'express';
import type { AuthController } from './auth.controller';
import { requireCsrfHeader } from './auth.guards';
import { loginRequest, registerRequest } from './auth.schemas';

export interface AuthRouteGuards {
  credentialLimiter: RequestHandler;
  sessionLimiter: RequestHandler;
  requireAuth: RequestHandler;
}

export function createAuthRouter(
  controller: AuthController,
  { credentialLimiter, sessionLimiter, requireAuth }: AuthRouteGuards,
): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.post('/register', credentialLimiter, registerRequest, controller.register);
  router.post('/login', credentialLimiter, loginRequest, controller.login);
  router.post('/refresh', sessionLimiter, requireCsrfHeader, controller.refresh);
  router.post('/logout', sessionLimiter, requireCsrfHeader, controller.logout);
  router.get('/me', requireAuth, controller.me);
  return router;
}
