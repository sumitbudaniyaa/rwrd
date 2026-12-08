/**
 * TipTable k6 Load Test — Peak Service QR Ordering & Health Verification
 *
 * Models concurrent dining-service traffic alongside standalone admin health probes:
 *   1. Diner flow: QR resolution -> Menu catalog browse -> Idempotent order submit -> Tracker poll
 *   2. Operations probe: Health endpoint verification
 *
 * Run against local or staging environment:
 *   k6 run \
 *     -e BASE_URL=http://localhost:4000 \
 *     -e QR_TOKEN=your-table-token \
 *     -e RESTAURANT_ID=your-restaurant-uuid \
 *     -e MENU_ITEM_ID=your-menu-item-uuid \
 *     load-tests/ordering-and-branches.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const menuLatency = new Trend('menu_latency', true);
const orderLatency = new Trend('order_latency', true);
const sessionPollLatency = new Trend('session_poll_latency', true);
const errorRate = new Rate('ordering_flow_errors');

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
const QR_TOKEN = __ENV.QR_TOKEN || 'demo-table-token';
const RESTAURANT_ID = __ENV.RESTAURANT_ID || '11111111-1111-4111-8111-111111111111';
const MENU_ITEM_ID = __ENV.MENU_ITEM_ID || '';

export const options = {
  scenarios: {
    diner_peak_service: {
      executor: 'ramping-vus',
      exec: 'dinerServiceFlow',
      startVUs: 1,
      stages: [
        { duration: '20s', target: 25 },
        { duration: '40s', target: 100 },
        { duration: '20s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
    api_health_probe: {
      executor: 'constant-vus',
      exec: 'healthProbeFlow',
      vus: 5,
      duration: '1m20s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<250'],
    menu_latency: ['p(95)<200'],
    order_latency: ['p(95)<300'],
    session_poll_latency: ['p(95)<200'],
    ordering_flow_errors: ['rate<0.01'],
  },
};

export function dinerServiceFlow() {
  const jsonHeaders = { headers: { 'Content-Type': 'application/json' } };

  // 1. Resolve table QR
  const qrRes = http.get(`${BASE_URL}/api/v1/public/restaurants/token/${QR_TOKEN}`);
  const qrOk = check(qrRes, {
    'QR resolved with 200': (r) => r.status === 200,
  });

  // 2. Fetch active ordering menu catalog
  const menuRes = http.get(`${BASE_URL}/api/v1/public/restaurants/${RESTAURANT_ID}/menu`);
  menuLatency.add(menuRes.timings.duration);
  const menuOk = check(menuRes, {
    'menu catalog returns 200': (r) => r.status === 200,
  });

  // 3. Submit idempotent table order (when seeded item ID is provided)
  let orderOk = true;
  if (MENU_ITEM_ID) {
    const orderPayload = JSON.stringify({
      token: QR_TOKEN,
      idempotencyKey: `k6-order-vu${__VU}-iter${__ITER}-${Date.now()}`,
      orderType: 'dine_in',
      paymentMode: 'counter',
      guestName: `Guest ${__VU}`,
      items: [
        {
          menuItemId: MENU_ITEM_ID,
          quantity: 1,
          selectedModifiers: [],
        },
      ],
    });

    const orderRes = http.post(`${BASE_URL}/api/v1/public/orders`, orderPayload, jsonHeaders);
    orderLatency.add(orderRes.timings.duration);
    orderOk = check(orderRes, {
      'order created (201 or replay 200)': (r) => r.status === 201 || r.status === 200,
    });
  }

  // 4. Poll live diner table session order tracker
  const pollRes = http.get(`${BASE_URL}/api/v1/public/orders/session?token=${QR_TOKEN}`);
  sessionPollLatency.add(pollRes.timings.duration);
  const pollOk = check(pollRes, {
    'session poll returns 200': (r) => r.status === 200,
  });

  errorRate.add(qrOk && menuOk && orderOk && pollOk ? 0 : 1);
  sleep(1);
}

export function healthProbeFlow() {
  const healthRes = http.get(`${BASE_URL}/healthz`);
  check(healthRes, { 'healthz 200': (r) => r.status === 200 });
  errorRate.add(healthRes.status === 200 ? 0 : 1);
  sleep(1);
}
