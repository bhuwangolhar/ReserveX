// Scenario B: one show on sale and everybody wants the same 200 seats.
import { check, sleep } from 'k6';
import {
  DURATION,
  conflicts,
  data,
  idempotencyKey,
  perName,
  sample,
  send,
  summaryTrendStats,
  userToken,
} from './lib.js';

export { handleSummary } from './lib.js';

export const options = {
  scenarios: {
    hot: { executor: 'constant-vus', vus: Number(__ENV.VUS || 500), duration: DURATION },
  },
  summaryTrendStats,
  thresholds: perName(['hold', 'release']),
};

export default function () {
  const token = userToken();
  const res = send('POST', `/shows/${data.hot.showId}/holds`, {
    token,
    name: 'hold',
    body: { seatIds: sample(data.hot.seatIds, 1 + Math.floor(Math.random() * 4)) },
    headers: { 'Idempotency-Key': idempotencyKey('hold') },
  });
  check(res, { 'held or taken': (r) => r.status === 201 || r.status === 409 });

  if (res.status !== 201) {
    conflicts.add(1);
    sleep(0.5 + Math.random());
    return;
  }
  // Holds it for a moment, then gives the seats back, so that the fight goes on.
  sleep(1 + Math.random() * 4);
  send('DELETE', `/holds/${res.json('id')}`, { token, name: 'release' });
}
