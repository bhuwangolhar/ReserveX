import { z } from 'zod';
import { USER_ROLES } from './domain';

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(254));
// The upper bound stops a huge password from being used to burn CPU in argon2.
const password = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(128, 'Use at most 128 characters');

// Strict: a request that sends "role" is rejected, so nobody can register as an admin.
export const registerSchema = z
  .strictObject({
    email,
    password,
    fullName: z.string().trim().min(1, 'Enter your name').max(100),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9]{10,15}$/, 'Use 10 to 15 digits, optionally starting with +')
      .optional(),
  })
  .meta({ id: 'RegisterRequest' });

export const loginSchema = z
  .strictObject({ email, password: z.string().min(1, 'Enter your password').max(128) })
  .meta({ id: 'LoginRequest' });

export const userSchema = z
  .object({
    id: z.uuid(),
    email: z.string(),
    fullName: z.string(),
    phone: z.string().nullable(),
    role: z.enum(USER_ROLES),
  })
  .meta({ id: 'User' });

export const authResponseSchema = z
  .object({ accessToken: z.string(), expiresIn: z.int(), user: userSchema })
  .meta({ id: 'AuthResponse' });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type User = z.infer<typeof userSchema>;
export type AuthResponse = z.infer<typeof authResponseSchema>;
