import http from 'k6/http';
import { Counter } from 'k6/metrics';

export const BASE_URL = __ENV.BASE_URL;
/** Written by apps/api/src/load/prepare.ts. */
export const data = JSON.parse(open(__ENV.DATA_FILE));
export const DURATION = __ENV.DURATION || '2m';

/** Refusals that are part of the design: the seat went to somebody else. */
export const conflicts = new Counter('conflicts');

// Anything else counts in http_req_failed.
http.setResponseCallback(http.expectedStatuses(200, 201, 204, 304, 409));

export const summaryTrendStats = ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'];

/** A threshold that always passes is how k6 is asked to report one request name on its own. */
export const perName = (names) =>
  Object.fromEntries(names.map((name) => [`http_req_duration{name:${name}}`, ['max>=0']]));

export const pick = (items) => items[Math.floor(Math.random() * items.length)];

export function sample(items, count) {
  const chosen = new Set();
  while (chosen.size < count) chosen.add(pick(items));
  return [...chosen];
}

export const userToken = () => data.tokens[(__VU - 1) % data.tokens.length];

export function send(method, path, { token, body, name, headers = {} }) {
  return http.request(
    method,
    `${BASE_URL}/api/v1${path}`,
    body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body),
    {
      tags: { name },
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...headers,
      },
    },
  );
}

/** Unique per request, and in the format the API accepts. */
export const idempotencyKey = (step) => `load-${__VU}-${__ITER}-${step}-${Date.now()}`;

export function handleSummary(summary) {
  return { [__ENV.SUMMARY_FILE]: JSON.stringify(summary) };
}
