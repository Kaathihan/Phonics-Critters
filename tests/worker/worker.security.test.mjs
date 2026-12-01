// Security tests for cloudflare/worker.js, run on the real workerd runtime via Miniflare.
//   cd tests/worker && npm ci && npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';

const workerPath = fileURLToPath(new URL('../../cloudflare/worker.js', import.meta.url));
const script = readFileSync(workerPath, 'utf8');
const KV = script.match(/env\.([A-Z_]+_DATA)\b/)[1];       // HOPPY_DATA / PHONICS_DATA
const FAMILY_CODE = 'correct-horse-battery';
const ADMIN_TOKEN = 'admin-token-0123456789abcdef0123';
const BASE = 'https://family.example.com';

let mf;
let ipCounter = 0;
const freshIp = () => `203.0.113.${++ipCounter}`;           // TEST-NET-3, one per test

async function req(path, { ip = freshIp(), ...init } = {}) {
  const headers = new Headers(init.headers || {});
  headers.set('CF-Connecting-IP', ip);
  return mf.dispatchFetch(BASE + path, { redirect: 'manual', ...init, headers });
}
const cookieOf = (res, prefix) =>
  (res.headers.getSetCookie?.() || [res.headers.get('set-cookie') || ''])
    .find((c) => c.includes(prefix)) || '';
const pair = (setCookie) => setCookie.split(';')[0];

async function familyLogin(ip) {
  const res = await req('/auth/login', {
    ip, method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: FAMILY_CODE }).toString(),
  });
  return { res, cookie: cookieOf(res, '_auth=') };
}
async function adminLogin(ip) {
  const res = await req('/admin/login', {
    ip, method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: ADMIN_TOKEN }).toString(),
  });
  return { res, cookie: cookieOf(res, '_admin=') };
}

before(async () => {
  mf = new Miniflare({ modules: true, script, kvNamespaces: [KV], bindings: { FAMILY_CODE, ADMIN_TOKEN } });
});
after(async () => { await mf.dispose(); });

test('every response carries the hardening headers', async () => {
  const res = await req('/');
  const csp = res.headers.get('content-security-policy') || '';
  for (const d of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'none'"]) {
    assert.ok(csp.includes(d), `CSP missing ${d}: ${csp}`);
  }
  assert.match(res.headers.get('strict-transport-security') || '', /max-age=\d{7,}/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.ok(res.headers.get('permissions-policy'));
});

test('family session cookie is __Host-, HttpOnly, Secure, SameSite and signed with an expiry', async () => {
  const { res, cookie } = await familyLogin();
  assert.equal(res.status, 302);
  assert.match(cookie, /^__Host-/);
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(cookie.includes(flag), `missing ${flag}`);
  assert.match(pair(cookie).split('=')[1], /^v1\.\d+\.[A-Za-z0-9_-]{43}$/, 'value should be v1.<expiry>.<hmac>');
});

test('a valid cookie grants access; tampered or extended cookies do not', async () => {
  const { cookie } = await familyLogin();
  const good = pair(cookie);
  assert.equal((await req('/api/log', { method: 'GET', headers: { cookie: good } })).status, 405, 'authorized, wrong method');
  const [name, value] = good.split('=');
  const [v, exp, mac] = value.split('.');
  const extended = `${name}=${v}.${Number(exp) + 999999}.${mac}`;
  const flipped = `${name}=${v}.${exp}.${mac.slice(0, -1)}${mac.endsWith('A') ? 'B' : 'A'}`;
  for (const c of [extended, flipped, `${name}=forged`]) {
    assert.equal((await req('/api/log', { method: 'GET', headers: { cookie: c } })).status, 401, c);
  }
});

test('admin token in the URL is ignored (it would leak into history and logs)', async () => {
  const res = await req(`/admin?token=${ADMIN_TOKEN}`);
  assert.equal(cookieOf(res, '_admin='), '');
  assert.notEqual(res.status, 302);
  const body = await res.text();
  assert.ok(!body.includes('Private Family Play Logs'), 'dashboard must not render');
});

test('admin login form issues a short-lived admin cookie; dashboard is no-store', async () => {
  const { res, cookie } = await adminLogin();
  assert.equal(res.status, 302);
  assert.match(cookie, /^__Host-.*HttpOnly.*Secure/s);
  const maxAge = Number((cookie.match(/Max-Age=(\d+)/) || [])[1]);
  assert.ok(maxAge > 0 && maxAge <= 12 * 3600, `admin session should be <= 12h, got ${maxAge}`);
  const dash = await req('/admin', { headers: { cookie: pair(cookie) } });
  assert.equal(dash.status, 200);
  assert.match(dash.headers.get('cache-control') || '', /no-store/);
});

test('bearer token still works for scripts', async () => {
  const res = await req('/api/admin/logs', { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } });
  assert.equal(res.status, 200);
});

test('passcode guessing is rate limited per IP', async () => {
  const ip = freshIp();
  let last;
  for (let i = 0; i < 11; i++) {
    last = await req('/auth/login', {
      ip, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: `wrong-${i}` }).toString(),
    });
  }
  assert.equal(last.status, 429);
  assert.ok(Number(last.headers.get('retry-after')) > 0);
  const blockedEvenIfRight = await familyLogin(ip);
  assert.equal(blockedEvenIfRight.res.status, 429, 'correct code is also refused while locked out');
  assert.equal((await familyLogin(freshIp())).res.status, 302, 'other IPs are unaffected');
});

test('admin token guessing is rate limited too', async () => {
  const ip = freshIp();
  let last;
  for (let i = 0; i < 11; i++) {
    last = await req('/api/admin/logs', { ip, headers: { Authorization: `Bearer nope-${i}` } });
  }
  assert.equal(last.status, 429);
});

test('telemetry cannot inject HTML into the admin dashboard (stored XSS)', async () => {
  const ip = freshIp();
  const { cookie } = await familyLogin(ip);
  const evil = '<img src=x onerror=alert(1)>';
  const report = {
    player: { name: 'Kid', currentLevel: evil, bestDistance: evil, coins: evil },
    skillSummary: {
      skills: [{ label: evil, correct: evil, attempts: 1, accuracyPct: evil, avgResponseMs: 1000, tapCountRatePct: evil }],
      needsPractice: [{ prompt: evil, misses: evil }],
      overallAccuracyPct: evil,
    },
    telemetryLog: [{ game: evil, prompt: evil, chosen: evil, usedTapToCount: true, tapsCounted: evil }],
  };
  const post = await req('/api/log', { ip, method: 'POST', headers: { cookie: pair(cookie), 'Content-Type': 'application/json' }, body: JSON.stringify(report) });
  assert.equal(post.status, 200);
  const { cookie: admin } = await adminLogin();
  const html = await (await req('/admin', { headers: { cookie: pair(admin) } })).text();
  assert.ok(!html.includes('<img src=x'), 'raw HTML from telemetry reached the dashboard');
  assert.ok(html.includes('&lt;img src=x'), 'escaped text should still be visible');
});

test('telemetry writes are rate limited (protects the KV write quota)', async () => {
  const ip = freshIp();
  const { cookie } = await familyLogin(ip);
  let status = 200;
  for (let i = 0; i < 70 && status === 200; i++) {
    status = (await req('/api/log', { ip, method: 'POST', headers: { cookie: pair(cookie), 'Content-Type': 'application/json' }, body: '{"player":{"name":"k"}}' })).status;
  }
  assert.equal(status, 429);
});

test('asset uploads take their content type from the file extension, not the client', async () => {
  const put = await req('/api/admin/asset', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, 'X-Asset-Key': 'asset:css/styles.css', 'Content-Type': 'text/html' },
    body: 'body{}',
  });
  assert.equal(put.status, 200);
  const { cookie } = await familyLogin();
  const css = await req('/css/styles.css', { headers: { cookie: pair(cookie) } });
  assert.match(css.headers.get('content-type') || '', /^text\/css/);
});

test('logout clears the session cookie', async () => {
  const res = await req('/auth/logout', { method: 'POST' });
  assert.equal(res.status, 302);
  assert.match(cookieOf(res, '_auth='), /Max-Age=0/);
});
