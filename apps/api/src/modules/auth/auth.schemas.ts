import { loginSchema, registerSchema } from '@reservex/shared';
import { validate } from '../../common/middleware/validate';

export const registerRequest = validate({ body: registerSchema });
export const loginRequest = validate({ body: loginSchema });
