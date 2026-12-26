import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';
import {
  authResponseSchema,
  errorResponseSchema,
  loginSchema,
  registerSchema,
  userSchema,
} from '@reservex/shared';
import { jsonContent } from '../../common/openapi/json-content';

const error = (description: string) => ({ description, ...jsonContent(errorResponseSchema) });
const session = { description: 'Signed in; sets the refresh cookie' };

export function registerAuthPaths(registry: OpenAPIRegistry): void {
  const bearer = registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  const post = (path: string, config: Omit<RouteConfig, 'method' | 'path' | 'tags'>) =>
    registry.registerPath({
      method: 'post',
      path: `/api/v1/auth/${path}`,
      tags: ['Auth'],
      ...config,
    });
  const csrf = [
    {
      name: 'X-Requested-With',
      in: 'header' as const,
      required: true,
      schema: { type: 'string' as const },
    },
  ];

  post('register', {
    summary: 'Create a customer account',
    request: { body: jsonContent(registerSchema) },
    responses: {
      201: { ...session, ...jsonContent(authResponseSchema) },
      400: error('Invalid request'),
      409: error('Email already registered'),
      429: error('Too many attempts'),
    },
  });
  post('login', {
    summary: 'Sign in',
    request: { body: jsonContent(loginSchema) },
    responses: {
      200: { ...session, ...jsonContent(authResponseSchema) },
      400: error('Invalid request'),
      401: error('Wrong email or password'),
      429: error('Too many attempts'),
    },
  });
  post('refresh', {
    summary: 'Exchange the refresh cookie for new tokens',
    parameters: csrf,
    responses: {
      200: { ...session, ...jsonContent(authResponseSchema) },
      401: error('No live session'),
      403: error('Missing X-Requested-With'),
    },
  });
  post('logout', {
    summary: 'End this sign-in',
    parameters: csrf,
    responses: { 204: { description: 'Signed out' }, 403: error('Missing X-Requested-With') },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/auth/me',
    tags: ['Auth'],
    summary: 'The signed-in user',
    security: [{ [bearer.name]: [] }],
    responses: {
      200: { description: 'Current user', ...jsonContent(userSchema) },
      401: error('Not signed in'),
    },
  });
}
