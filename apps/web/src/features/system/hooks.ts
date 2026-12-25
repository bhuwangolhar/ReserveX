import type { MetadataKey } from '@reservex/shared';
import { useQuery } from '@tanstack/react-query';
import { fetchMetadata } from './api';

export function useMetadata(key: MetadataKey) {
  return useQuery({
    queryKey: ['system', 'metadata', key],
    queryFn: ({ signal }) => fetchMetadata(key, signal),
  });
}
