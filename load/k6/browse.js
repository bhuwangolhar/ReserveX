// Scenario A: visitors reading the event list, an event and a seat map.
import { check, sleep } from 'k6';
import { DURATION, data, perName, pick, send, summaryTrendStats } from './lib.js';

export { handleSummary } from './lib.js';

export const options = {
  scenarios: {
    browse: { executor: 'constant-vus', vus: Number(__ENV.VUS || 300), duration: DURATION },
  },
  summaryTrendStats,
  thresholds: perName(['events', 'event', 'seats']),
};

// Per virtual user, like a browser's cache.
const etags = {};

export default function () {
  check(send('GET', '/events', { name: 'events' }), { 'list 200': (res) => res.status === 200 });
  check(send('GET', `/events/${pick(data.eventIds)}`, { name: 'event' }), {
    'event 200': (res) => res.status === 200,
  });

  const showId = pick(data.showIds);
  const res = send('GET', `/shows/${showId}/seats`, {
    name: 'seats',
    headers: etags[showId] ? { 'If-None-Match': etags[showId] } : {},
  });
  check(res, { 'seats 200 or 304': (r) => r.status === 200 || r.status === 304 });
  if (res.headers.Etag) etags[showId] = res.headers.Etag;

  sleep(1);
}
