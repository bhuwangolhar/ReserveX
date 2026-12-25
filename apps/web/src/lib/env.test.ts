import { describe, expect, it } from 'vitest';
import { parseWebEnv } from './env';

describe('parseWebEnv', () => {
  it('defaults the API base to /api when omitted or empty', () => {
    expect(parseWebEnv({}).VITE_API_BASE_URL).toBe('/api');
    expect(parseWebEnv({ VITE_API_BASE_URL: '' }).VITE_API_BASE_URL).toBe('/api');
    expect(parseWebEnv({ VITE_API_BASE_URL: '   ' }).VITE_API_BASE_URL).toBe('/api');
  });

  it('normalizes same-origin paths and appends /api to bare http(s) origins', () => {
    expect(parseWebEnv({ VITE_API_BASE_URL: '/api/' }).VITE_API_BASE_URL).toBe('/api');
    expect(
      parseWebEnv({ VITE_API_BASE_URL: 'https://api-reservex.bhuvangolhar.space' })
        .VITE_API_BASE_URL,
    ).toBe('https://api-reservex.bhuvangolhar.space/api');
    expect(
      parseWebEnv({ VITE_API_BASE_URL: 'https://api-reservex.bhuvangolhar.space/' })
        .VITE_API_BASE_URL,
    ).toBe('https://api-reservex.bhuvangolhar.space/api');
    expect(
      parseWebEnv({ VITE_API_BASE_URL: 'https://api-reservex.bhuvangolhar.space/api/' })
        .VITE_API_BASE_URL,
    ).toBe('https://api-reservex.bhuvangolhar.space/api');
  });

  it.each(['//api.example.com', 'ftp://api.example.com', 'not-a-url'])(
    'rejects invalid base %s',
    (value) => {
      expect(() => parseWebEnv({ VITE_API_BASE_URL: value })).toThrow();
    },
  );
});
