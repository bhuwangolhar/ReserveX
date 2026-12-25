import { healthResponseSchema } from '@reservex/shared';
import { api } from '@/lib/api';

export function fetchHealth(signal: AbortSignal) {
  return api.request('/health', { schema: healthResponseSchema, signal });
}
