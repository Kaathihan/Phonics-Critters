/**
 * Phonics Critters! — Private Family Arcade & Telemetry Cloudflare Worker
 *
 * Bindings required:
 *   - env.PHONICS_DATA   (KV Namespace storing `asset:*`, `latest:*`, `log:*`)
 *   - env.FAMILY_CODE  (Secret string for family play access)
 *   - env.ADMIN_TOKEN  (Secret string for private /admin & /api/admin/logs access)
 */

// Content Security Policy: only this origin's scripts may run. Inline styles are
// allowed because index.html uses one style attribute; inline *scripts* are not.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const SEC_HEADERS = {
  'Content-Security-Policy': CSP,
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Robots-Tag': 'noindex, nofollow, noarchive'
};

// Session lifetimes and abuse limits
const FAMILY_SESSION_SECONDS = 60 * 60 * 24 * 30; // 30 days on a family device
const ADMIN_SESSION_SECONDS = 60 * 60 * 12;       // 12 hours for the parent dashboard
const AUTH_FAIL_LIMIT = 10;                       // wrong passcodes/tokens per IP...
const AUTH_FAIL_WINDOW = 60 * 15;                 // ...per 15 minutes
const LOG_WRITE_LIMIT = 60;                       // telemetry writes per IP per hour
const LOG_WRITE_WINDOW = 60 * 60;

const FAMILY_COOKIE = '__Host-phonics_auth';
const ADMIN_COOKIE = '__Host-phonics_admin';

const MAX_LOG_BYTES = 262144; // 256 KiB
const LOG_TTL_SECONDS = 60 * 60 * 24 * 90; // 90 days

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b))
  ]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

function base64Url(buf) {
  let bin = '';
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  return base64Url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
}

// Session token = "v1.<expiry unix seconds>.<HMAC(secret, purpose|expiry)>".
// The expiry is signed, so it can't be extended, and rotating the secret
// invalidates every outstanding session at once.
async function issueToken(secret, purpose, ttlSeconds) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  return `v1.${exp}.${await hmac(secret, `v1|${purpose}|${exp}`)}`;
}

async function verifyToken(token, secret, purpose) {
  if (typeof token !== 'string' || !secret) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || !/^\d{1,12}$/.test(parts[1])) return false;
  if (Number(parts[1]) < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmac(secret, `v1|${purpose}|${parts[1]}`);
  return timingSafeEqualStrings(parts[2], expected);
}

function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

// Fixed-window counter in KV. KV is eventually consistent, so this is a speed
// bump rather than an exact limit; Cloudflare's Rate Limiting binding or WAF
// rules are the stronger option for a busier deployment.
async function readCounter(env, scope, ip) {
  const raw = await env.PHONICS_DATA.get(`rl:${scope}:${ip}`, { type: 'json' });
  const now = Math.floor(Date.now() / 1000);
  if (!raw || typeof raw.resetAt !== 'number' || raw.resetAt <= now) return { count: 0, resetAt: 0 };
  return raw;
}

async function bumpCounter(env, scope, ip, windowSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const cur = await readCounter(env, scope, ip);
  const next = { count: cur.count + 1, resetAt: cur.resetAt || now + windowSeconds };
  await env.PHONICS_DATA.put(`rl:${scope}:${ip}`, JSON.stringify(next), {
    expirationTtl: Math.max(60, next.resetAt - now)
  });
  return next;
}

async function lockedOut(env, scope, ip, limit) {
  const cur = await readCounter(env, scope, ip);
  return cur.count >= limit ? Math.max(1, cur.resetAt - Math.floor(Date.now() / 1000)) : 0;
}

function tooManyResp(retryAfterSeconds) {
  return jsonResp({ error: 'Too many attempts. Try again later.' }, 429, {
    'Retry-After': String(retryAfterSeconds),
    'Cache-Control': 'no-store'
  });
}

function parseCookies(header) {
  const out = Object.create(null);
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function escapeHtml(str) {
  return String(str === undefined || str === null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function withSecHeaders(headersInit) {
  const h = new Headers(headersInit || {});
  for (const [k, v] of Object.entries(SEC_HEADERS)) {
    if (!h.has(k)) h.set(k, v);
  }
  return h;
}

function jsonResp(obj, status = 200, extraHeaders = {}) {
  const headers = withSecHeaders({ 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
  return new Response(JSON.stringify(obj), { status, headers });
}

function htmlResp(html, status = 200, extraHeaders = {}) {
  const headers = withSecHeaders({ 'Content-Type': 'text/html; charset=utf-8', ...extraHeaders });
  return new Response(html, { status, headers });
}

// __Host- prefix: browsers only accept the cookie if it is Secure, has Path=/
// and no Domain, so a sibling subdomain can't plant or overwrite it.
function makeCookie(name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`;
}

function clearCookie(name) {
  return `${name}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

// Returns 'ok', 'none' (no credentials presented) or 'bad' (wrong credentials).
async function familyAuth(request, env) {
  if (!env.FAMILY_CODE) return 'none';
  const cookies = parseCookies(request.headers.get('Cookie'));
  if (cookies[FAMILY_COOKIE] && (await verifyToken(cookies[FAMILY_COOKIE], env.FAMILY_CODE, 'family'))) return 'ok';
  const headerCode = request.headers.get('X-Family-Code');
  if (headerCode) return (await timingSafeEqualStrings(headerCode.trim(), env.FAMILY_CODE)) ? 'ok' : 'bad';
  return cookies[FAMILY_COOKIE] ? 'bad' : 'none';
}

async function adminAuth(request, env) {
  if (!env.ADMIN_TOKEN) return 'none';
  const cookies = parseCookies(request.headers.get('Cookie'));
  if (cookies[ADMIN_COOKIE] && (await verifyToken(cookies[ADMIN_COOKIE], env.ADMIN_TOKEN, 'admin'))) return 'ok';
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) return (await timingSafeEqualStrings(auth.slice(7).trim(), env.ADMIN_TOKEN)) ? 'ok' : 'bad';
  return cookies[ADMIN_COOKIE] ? 'bad' : 'none';
}

function renderPasscodePage(errorMessage = '', kidParam = '') {
  const errHtml = errorMessage
    ? `<p class="err" role="alert">${escapeHtml(errorMessage)}</p>`
    : '';
  const kidHidden = kidParam
    ? `<input type="hidden" name="kid" value="${escapeHtml(kidParam)}">`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow, noarchive">
  <title>Phonics Critters! — Family Gate</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: 'SF Pro Rounded', 'Nunito', sans-serif; background: linear-gradient(180deg, #B5E8FF 0%, #FFFDF7 100%); color: #2B2D42; }
    .card { width: min(400px, 90vw); padding: 28px; border-radius: 24px; border: 3px solid #3D314A; background: #FFFDF7; box-shadow: 0 12px 32px rgba(43,45,66,0.14); text-align: center; }
    .emblem { font-size: 48px; margin-bottom: 6px; }
    h1 { margin: 0 0 8px; font-size: 26px; }
    p { margin: 0 0 18px; color: #5C6274; font-size: 15px; }
    form { display: flex; flex-direction: column; gap: 12px; }
    input[type="password"] { padding: 12px 14px; border-radius: 14px; border: 3px solid #3D314A; font-size: 18px; text-align: center; font-weight: 800; }
    button { padding: 12px 18px; border-radius: 16px; border: 3px solid #3D314A; background: linear-gradient(180deg, #69DB7C 0%, #37B24D 100%); color: #fff; font-size: 18px; font-weight: 900; cursor: pointer; box-shadow: 0 4px 0 #3D314A; }
    .err { color: #E03131; font-weight: 800; margin-top: 12px; margin-bottom: 0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="emblem">🐾</div>
    <h1>Phonics Critters!</h1>
    <p>Enter your family passcode to play.</p>
    <form method="POST" action="/auth/login">
      ${kidHidden}
      <input type="password" name="code" placeholder="Family Passcode" autocomplete="off" required autofocus>
      <button type="submit">Unlock &amp; Play ▶️</button>
    </form>
    ${errHtml}
  </div>
</body>
</html>`;
}

function resolveAssetKey(pathname) {
  if (pathname === '/' || pathname === '/index.html') return 'asset:index.html';
  if (pathname === '/css/styles.css') return 'asset:css/styles.css';
  if (/^\/js\/core\/[a-z0-9_]+\.js$/i.test(pathname)) return `asset:${pathname.slice(1)}`;
  if (/^\/js\/games\/[a-z0-9_]+\.js$/i.test(pathname)) return `asset:${pathname.slice(1)}`;
  if (/^\/js\/[a-z0-9_]+\.js$/i.test(pathname)) return `asset:${pathname.slice(1)}`;
  if (/^\/audio\/voice\/[a-z0-9_]+\.m4a$/i.test(pathname)) return `asset:${pathname.slice(1)}`;
  return null;
}

function guessContentType(assetKey) {
  if (assetKey.endsWith('.html')) return 'text/html; charset=utf-8';
  if (assetKey.endsWith('.css')) return 'text/css; charset=utf-8';
  if (assetKey.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (assetKey.endsWith('.m4a')) return 'audio/mp4';
  return 'application/octet-stream';
}

async function serveAsset(request, env, assetKey) {
  const { value, metadata } = await env.PHONICS_DATA.getWithMetadata(assetKey, { type: 'arrayBuffer' });
  if (!value) {
    return new Response('Not Found', { status: 404, headers: withSecHeaders() });
  }
  const contentType = (metadata && metadata.contentType) || guessContentType(assetKey);
  const totalLen = value.byteLength;
  const rangeHeader = request.headers.get('Range');

  if (rangeHeader && rangeHeader.startsWith('bytes=')) {
    const [rawStart, rawEnd] = rangeHeader.slice(6).split('-');
    const start = rawStart ? parseInt(rawStart, 10) : 0;
    const end = rawEnd ? Math.min(totalLen - 1, parseInt(rawEnd, 10)) : totalLen - 1;
    if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < totalLen) {
      const slice = value.slice(start, end + 1);
      const headers = withSecHeaders({
        'Content-Type': contentType,
        'Content-Length': String(slice.byteLength),
        'Content-Range': `bytes ${start}-${end}/${totalLen}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=300'
      });
      return new Response(slice, { status: 206, headers });
    }
  }

  const headers = withSecHeaders({
    'Content-Type': contentType,
    'Content-Length': String(totalLen),
    'Accept-Ranges': 'bytes',
    'Cache-Control': assetKey === 'asset:index.html' ? 'private, no-cache' : 'private, max-age=300'
  });
  return new Response(value, { status: 200, headers });
}

function sanitizePlayerKey(name) {
  const cleaned = String(name || 'sprout')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return cleaned || 'sprout';
}

async function handlePostLog(request, env) {
  const lenHeader = Number(request.headers.get('Content-Length') || 0);
  if (lenHeader > MAX_LOG_BYTES) {
    return jsonResp({ error: 'Payload too large' }, 413);
  }
  let rawText;
  try {
    rawText = await request.text();
  } catch (_) {
    return jsonResp({ error: 'Failed to read body' }, 400);
  }
  if (rawText.length > MAX_LOG_BYTES) {
    return jsonResp({ error: 'Payload too large' }, 413);
  }
  let payload;
  try {
    payload = JSON.parse(rawText);
  } catch (_) {
    return jsonResp({ error: 'Invalid JSON' }, 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return jsonResp({ error: 'Report must be a JSON object' }, 400);
  }

  const playerName = payload.player && typeof payload.player.name === 'string' ? payload.player.name.slice(0, 24) : 'Sprout';
  const playerKey = sanitizePlayerKey(playerName);
  const nowIso = new Date().toISOString();
  const record = {
    receivedAt: nowIso,
    playerKey,
    report: payload
  };

  const logKey = `log:${playerKey}:${Date.now()}:${crypto.randomUUID()}`;
  await Promise.all([
    env.PHONICS_DATA.put(`latest:${playerKey}`, JSON.stringify(record)),
    env.PHONICS_DATA.put(logKey, JSON.stringify(record), { expirationTtl: LOG_TTL_SECONDS })
  ]);

  const attempts = payload.skillSummary && typeof payload.skillSummary.totalEvents === 'number'
    ? payload.skillSummary.totalEvents
    : 0;
  console.log(JSON.stringify({ event: 'telemetry_saved', playerKey, attempts, receivedAt: nowIso }));
  return jsonResp({ ok: true, playerKey, receivedAt: nowIso });
}

function weekStartIso(isoStr) {
  const d = new Date(isoStr || Date.now());
  if (Number.isNaN(d.getTime())) return 'unknown';
  const day = d.getUTCDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

async function loadAdminNotes(env) {
  const list = await env.PHONICS_DATA.list({ prefix: 'note:' });
  const keys = (list.keys || []).slice().sort((a, b) => (a.name < b.name ? 1 : -1)).slice(0, 50);
  const items = await Promise.all(keys.map(async (k) => (await env.PHONICS_DATA.get(k.name, { type: 'json' })) || null));
  return items.filter(Boolean);
}

async function loadAdminData(env) {
  const [latestList, logList, notes] = await Promise.all([
    env.PHONICS_DATA.list({ prefix: 'latest:' }),
    env.PHONICS_DATA.list({ prefix: 'log:' }),
    loadAdminNotes(env)
  ]);

  const profiles = await Promise.all(
    (latestList.keys || []).map(async (k) => {
      const val = await env.PHONICS_DATA.get(k.name, { type: 'json' });
      return val || null;
    })
  );

  // Newest log keys first (limited to 60 snapshots for weekly rollups)
  const sortedLogKeys = (logList.keys || []).slice().sort((a, b) => (a.name < b.name ? 1 : -1)).slice(0, 60);
  const snapshotVals = await Promise.all(
    sortedLogKeys.map(async (k) => {
      const val = await env.PHONICS_DATA.get(k.name, { type: 'json' });
      return val ? { key: k.name, val } : null;
    })
  );

  const recentSnapshots = [];
  const weekBuckets = Object.create(null);
  for (const item of snapshotVals) {
    if (!item) continue;
    const val = item.val;
    const sum = val.report?.skillSummary || {};
    const totalEvents = typeof sum.totalEvents === 'number' ? sum.totalEvents : 0;
    const acc = typeof sum.overallAccuracyPct === 'number' ? sum.overallAccuracyPct : null;
    if (recentSnapshots.length < 30) {
      recentSnapshots.push({ key: item.key, receivedAt: val.receivedAt, playerKey: val.playerKey, totalEvents });
    }
    const wk = weekStartIso(val.receivedAt);
    if (!weekBuckets[wk]) {
      weekBuckets[wk] = { weekStart: wk, sessions: 0, totalEvents: 0, accSum: 0, accCount: 0, players: {} };
    }
    const b = weekBuckets[wk];
    b.sessions += 1;
    b.totalEvents += totalEvents;
    if (acc !== null) { b.accSum += acc; b.accCount += 1; }
    b.players[val.playerKey || 'sprout'] = true;
  }

  const weeklyRollups = Object.values(weekBuckets)
    .sort((a, b) => (a.weekStart < b.weekStart ? 1 : -1))
    .slice(0, 8)
    .map((b) => ({
      weekStart: b.weekStart,
      sessions: b.sessions,
      players: Object.keys(b.players),
      totalEvents: b.totalEvents,
      avgAccuracyPct: b.accCount > 0 ? Math.round(b.accSum / b.accCount) : null
    }));

  return {
    profiles: profiles.filter(Boolean),
    recentSnapshots,
    weeklyRollups,
    notes
  };
}

function renderAdminDashboardHtml(data) {
  const cardsHtml = data.profiles.length === 0
    ? '<div class="empty">No play sessions synced yet. Once someone plays online, their progress appears here automatically!</div>'
    : data.profiles.map((entry) => {
        const rep = entry.report || {};
        const p = rep.player || {};
        const sum = rep.skillSummary || {};
        const skills = Array.isArray(sum.skills) ? sum.skills.filter((s) => s.attempts > 0) : [];
        const needs = Array.isArray(sum.needsPractice) ? sum.needsPractice : [];
        const events = Array.isArray(rep.telemetryLog) ? rep.telemetryLog.slice(-15).reverse() : [];

        const skillRows = skills.length === 0
          ? '<tr><td colspan="4">No answered prompts recorded yet.</td></tr>'
          : skills.map((s) => `<tr><td>${escapeHtml(s.label)}</td><td>${escapeHtml(s.correct)}/${escapeHtml(s.attempts)} (${escapeHtml(s.accuracyPct)}%)</td><td>${escapeHtml(((Number(s.avgResponseMs) || 0) / 1000).toFixed(1))}s</td><td>${escapeHtml(s.tapCountRatePct)}%</td></tr>`).join('');

        const needsRows = needs.length === 0
          ? '<li>No missed facts yet!</li>'
          : needs.map((n) => `<li><strong>${escapeHtml(n.prompt)}</strong> (missed ${escapeHtml(n.misses)}×)</li>`).join('');

        const evRows = events.length === 0
          ? '<li>No prompt events yet.</li>'
          : events.map((ev) => `<li>${ev.correct ? '✅' : '🔁'} <strong>[${escapeHtml(ev.game)}]</strong> ${escapeHtml(ev.prompt)} → ${escapeHtml(ev.chosen)} ${ev.usedTapToCount ? `(👆 ${escapeHtml(ev.tapsCounted)} taps)` : ''}</li>`).join('');

        const struggleSkills = skills.filter((s) => s.accuracyPct < 80).sort((a, b) => a.accuracyPct - b.accuracyPct);
        const struggleBanner = struggleSkills.length === 0
          ? ''
          : `<p class="struggle-note"><strong>Focus areas:</strong> ${struggleSkills.map((s) => `${escapeHtml(s.label)} (${escapeHtml(s.accuracyPct)}%)`).join(', ')}</p>`;

        return `
        <section class="profile-card">
          <div class="profile-head">
            <div>
              <h2>🐾 ${escapeHtml(p.name || entry.playerKey)}</h2>
              <span class="sub">Last synced: ${escapeHtml(entry.receivedAt || '')}</span>
            </div>
            <div class="badges">
              <span class="pill">Level ${escapeHtml(p.currentLevel)}</span>
              <span class="pill">👑 ${escapeHtml(p.bestDistance || 0)} hops</span>
              <span class="pill">🪙 ${escapeHtml(p.coins || 0)}</span>
              <span class="pill">🐾 ${escapeHtml((p.unlockedCritters || []).length)}/12</span>
              <span class="pill">${sum.overallAccuracyPct !== null && sum.overallAccuracyPct !== undefined ? `${escapeHtml(sum.overallAccuracyPct)}% accuracy` : 'No accuracy yet'}</span>
            </div>
          </div>
          ${struggleBanner}
          <h3>Skill Breakdown</h3>
          <table>
            <thead><tr><th>Skill</th><th>Score</th><th>Avg Time</th><th>Tap-to-Count</th></tr></thead>
            <tbody>${skillRows}</tbody>
          </table>
          <div class="two-col">
            <div><h3>Needs Extra Practice</h3><ul>${needsRows}</ul></div>
            <div class="no-print"><h3>Recent Prompt History</h3><ul>${evRows}</ul></div>
          </div>
        </section>`;
      }).join('');

  const rollups = Array.isArray(data.weeklyRollups) ? data.weeklyRollups : [];
  const rollupRows = rollups.length === 0
    ? '<tr><td colspan="4">No weekly rollups yet.</td></tr>'
    : rollups.map((w) => `<tr><td>Week of ${escapeHtml(w.weekStart)}</td><td>${escapeHtml(w.sessions)}</td><td>${escapeHtml(w.totalEvents)}</td><td>${w.avgAccuracyPct !== null ? `${escapeHtml(w.avgAccuracyPct)}%` : '—'}</td></tr>`).join('');

  const notes = Array.isArray(data.notes) ? data.notes : [];
  const noteRows = notes.length === 0
    ? '<li>No grown-up observation notes yet.</li>'
    : notes.map((n) => `<li><strong>[${escapeHtml(String(n.createdAt || '').slice(0, 10))}] ${escapeHtml(n.kid || 'General')}:</strong> ${escapeHtml(n.note)} <em>(${escapeHtml(n.author || 'Family')})</em></li>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow, noarchive">
  <title>Phonics Critters — Private Parent Analytics</title>
  <style>
    body { margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #F4F8FB; color: #2B2D42; }
    .wrap { max-width: 980px; margin: 0 auto; }
    header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
    h1 { margin: 0; font-size: 24px; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; }
    .btn { padding: 9px 15px; border-radius: 10px; border: 2px solid #3D314A; background: #FFFDF7; font-weight: 700; text-decoration: none; color: #2B2D42; cursor: pointer; }
    .profile-card { background: #FFFFFF; border: 2px solid #D0D7DE; border-radius: 18px; padding: 20px; margin-bottom: 20px; box-shadow: 0 4px 14px rgba(0,0,0,0.05); }
    .profile-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: center; border-bottom: 1px solid #EAECEF; padding-bottom: 12px; margin-bottom: 14px; }
    .profile-head h2 { margin: 0 0 4px; }
    .sub { color: #5C6274; font-size: 13px; }
    .badges { display: flex; flex-wrap: wrap; gap: 8px; }
    .pill { padding: 4px 10px; border-radius: 999px; background: #FFF3BF; border: 1.5px solid #3D314A; font-weight: 700; font-size: 13px; }
    .struggle-note { background: #FFF5F5; border-left: 4px solid #FA5252; padding: 8px 12px; border-radius: 8px; margin: 0 0 12px; font-size: 14px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 14px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #EAECEF; }
    th { background: #F8F9FA; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    ul { margin: 0; padding-left: 18px; font-size: 14px; line-height: 1.6; }
    .empty { background: #FFFFFF; border: 2px dashed #ADB5BD; border-radius: 16px; padding: 28px; text-align: center; color: #5C6274; }
    .note-form { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .note-form input, .note-form textarea { padding: 8px 10px; border-radius: 8px; border: 1.5px solid #CED4DA; font-family: inherit; font-size: 14px; }
    .note-form textarea { flex: 1 1 280px; min-height: 40px; }
    @media (max-width: 720px) { .two-col { grid-template-columns: 1fr; } }
    @media print { body { background: #fff; padding: 0; } .actions, .no-print, .note-form { display: none !important; } .profile-card { box-shadow: none; break-inside: avoid; } }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>🔒 Phonics Critters — Private Family Play Logs</h1>
      <div class="actions">
        <a class="btn" href="/admin">↻ Refresh</a>
        <a class="btn" href="/admin/print">🖨️ Print Summary</a>
        <a class="btn" href="/api/admin/logs" download="phonics-critters-logs.json">⬇ Download JSON</a>
      </div>
    </header>
    ${cardsHtml}
    <section class="profile-card">
      <h2>📅 Weekly Rollups</h2>
      <table>
        <thead><tr><th>Week</th><th>Synced Sessions</th><th>Prompts Logged</th><th>Avg Accuracy</th></tr></thead>
        <tbody>${rollupRows}</tbody>
      </table>
    </section>
    <section class="profile-card">
      <h2>📝 Grown-Up Observations &amp; Notes</h2>
      <ul>${noteRows}</ul>
      <form class="note-form no-print" method="POST" action="/api/admin/notes">
        <input type="text" name="kid" placeholder="Player (optional)" maxlength="24">
        <input type="text" name="author" placeholder="Your name (optional)" maxlength="24">
        <textarea name="note" placeholder="Add an observation (e.g., hesitated on 7 - 3, loved the bear story)..." maxlength="2000" required></textarea>
        <button class="btn" type="submit">Save Note</button>
      </form>
    </section>
  </div>
</body>
</html>`;
}

function renderAdminPrintHtml(data) {
  const html = renderAdminDashboardHtml(data);
  return html
    .replace('Private Family Play Logs', 'Printable Progress Summary')
    .replace('<div class="actions">', '<div class="actions"><span class="sub">Use Cmd+P / Share → Print to save as PDF.</span> <a class="btn" href="/admin">← Back</a><!--')
    .replace('</header>', '--></header>');
}

function renderAdminLoginPage(errorMessage = '') {
  const errHtml = errorMessage ? `<p class="err" role="alert">${escapeHtml(errorMessage)}</p>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow, noarchive">
  <title>Phonics Critters Parent Dashboard Sign-in</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #F4F8FB; color: #2B2D42; }
    .card { width: min(380px, 90vw); padding: 26px; border-radius: 18px; border: 2px solid #D0D7DE; background: #fff; }
    h1 { margin: 0 0 14px; font-size: 20px; }
    form { display: flex; flex-direction: column; gap: 12px; }
    input { padding: 11px 12px; border-radius: 10px; border: 2px solid #3D314A; font-size: 16px; }
    button { padding: 11px; border-radius: 10px; border: 2px solid #3D314A; background: #2B2D42; color: #fff; font-weight: 700; cursor: pointer; }
    .err { color: #C92A2A; font-weight: 700; margin: 12px 0 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🔒 Parent dashboard</h1>
    <form method="POST" action="/admin/login">
      <input type="password" name="token" placeholder="Admin token" autocomplete="current-password" required autofocus>
      <button type="submit">Sign in</button>
    </form>
    ${errHtml}
  </div>
</body>
</html>`;
}

async function readForm(request) {
  const ct = request.headers.get('Content-Type') || '';
  try {
    if (ct.includes('application/json')) {
      const body = await request.json();
      return body && typeof body === 'object' ? body : {};
    }
    return Object.fromEntries(await request.formData());
  } catch (_) {
    return {};
  }
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const ip = clientIp(request);

    if (pathname === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /\n', {
        status: 200,
        headers: withSecHeaders({ 'Content-Type': 'text/plain; charset=utf-8' })
      });
    }

    // 1. Parent/admin area. Credentials only travel in a POST body, an
    //    Authorization header or a signed HttpOnly cookie, never in the URL.
    if (pathname === '/admin/login') {
      if (request.method !== 'POST') return htmlResp(renderAdminLoginPage(), 200, NO_STORE);
      const wait = await lockedOut(env, 'admin', ip, AUTH_FAIL_LIMIT);
      if (wait) return tooManyResp(wait);
      const form = await readForm(request);
      const submitted = typeof form.token === 'string' ? form.token.trim() : '';
      if (env.ADMIN_TOKEN && submitted && (await timingSafeEqualStrings(submitted, env.ADMIN_TOKEN))) {
        const token = await issueToken(env.ADMIN_TOKEN, 'admin', ADMIN_SESSION_SECONDS);
        return new Response(null, {
          status: 302,
          headers: withSecHeaders({ Location: '/admin', 'Set-Cookie': makeCookie(ADMIN_COOKIE, token, ADMIN_SESSION_SECONDS), ...NO_STORE })
        });
      }
      await bumpCounter(env, 'admin', ip, AUTH_FAIL_WINDOW);
      return htmlResp(renderAdminLoginPage('That token is not right.'), 401, NO_STORE);
    }

    if (pathname === '/admin/logout' && request.method === 'POST') {
      return new Response(null, { status: 302, headers: withSecHeaders({ Location: '/admin/login', 'Set-Cookie': clearCookie(ADMIN_COOKIE), ...NO_STORE }) });
    }

    if (pathname === '/admin' || pathname === '/admin/print' || pathname === '/api/admin/logs' || pathname === '/api/admin/notes' || pathname === '/api/admin/asset') {
      const wait = await lockedOut(env, 'admin', ip, AUTH_FAIL_LIMIT);
      if (wait) return tooManyResp(wait);
      const status = await adminAuth(request, env);
      if (status !== 'ok') {
        if (status === 'bad') await bumpCounter(env, 'admin', ip, AUTH_FAIL_WINDOW);
        if (pathname === '/admin' || pathname === '/admin/print') return htmlResp(renderAdminLoginPage(), 401, NO_STORE);
        return jsonResp({ error: 'Unauthorized' }, 401, NO_STORE);
      }

      if (pathname === '/api/admin/notes') {
        if (request.method === 'GET') {
          return jsonResp({ notes: await loadAdminNotes(env) }, 200, NO_STORE);
        }
        if (request.method === 'POST') {
          const form = await readForm(request);
          const noteText = typeof form.note === 'string' ? form.note.trim().slice(0, 2000) : '';
          if (!noteText) return jsonResp({ error: 'Note text is required' }, 400, NO_STORE);
          const item = {
            id: `note:${Date.now()}:${crypto.randomUUID()}`,
            createdAt: new Date().toISOString(),
            kid: typeof form.kid === 'string' ? form.kid.trim().slice(0, 24) : '',
            author: typeof form.author === 'string' ? form.author.trim().slice(0, 24) : 'Family',
            note: noteText
          };
          await env.PHONICS_DATA.put(item.id, JSON.stringify(item), { expirationTtl: LOG_TTL_SECONDS });
          const isJson = (request.headers.get('Content-Type') || '').includes('application/json');
          if (isJson) return jsonResp({ ok: true, note: item }, 200, NO_STORE);
          return new Response(null, { status: 302, headers: withSecHeaders({ Location: '/admin', ...NO_STORE }) });
        }
        return jsonResp({ error: 'Method not allowed' }, 405, NO_STORE);
      }

      if (pathname === '/api/admin/asset') {
        if (request.method !== 'PUT') return jsonResp({ error: 'Method not allowed' }, 405);
        const key = (request.headers.get('X-Asset-Key') || '').trim();
        if (!key.startsWith('asset:') || resolveAssetKey('/' + key.slice(6)) !== key) {
          return jsonResp({ error: 'Invalid asset key' }, 400);
        }
        const lenHeader = Number(request.headers.get('Content-Length') || 0);
        if (lenHeader > 1048576) return jsonResp({ error: 'Asset too large' }, 413);
        const buf = await request.arrayBuffer();
        if (buf.byteLength > 1048576) return jsonResp({ error: 'Asset too large' }, 413);
        // Never trust the client's Content-Type: a .js key served as text/html would be an XSS vector
        const contentType = guessContentType(key);
        await env.PHONICS_DATA.put(key, buf, { metadata: { contentType } });
        console.log(JSON.stringify({ event: 'asset_uploaded', key, bytes: buf.byteLength }));
        return jsonResp({ ok: true, key, bytes: buf.byteLength });
      }

      if (pathname === '/api/admin/logs') {
        if (request.method !== 'GET') return jsonResp({ error: 'Method not allowed' }, 405);
        return jsonResp(await loadAdminData(env), 200, NO_STORE);
      }

      if (pathname === '/admin/print') {
        return htmlResp(renderAdminPrintHtml(await loadAdminData(env)), 200, NO_STORE);
      }

      return htmlResp(renderAdminDashboardHtml(await loadAdminData(env)), 200, NO_STORE);
    }

    // 2. Family passcode sign-in and sign-out
    if (pathname === '/auth/login' && request.method === 'POST') {
      const wait = await lockedOut(env, 'family', ip, AUTH_FAIL_LIMIT);
      if (wait) return tooManyResp(wait);
      const form = await readForm(request);
      const submittedCode = typeof form.code === 'string' ? form.code.trim() : '';
      const kid = typeof form.kid === 'string' ? form.kid.trim().slice(0, 20) : '';
      const isJson = (request.headers.get('Content-Type') || '').includes('application/json');

      if (env.FAMILY_CODE && submittedCode && (await timingSafeEqualStrings(submittedCode, env.FAMILY_CODE))) {
        const token = await issueToken(env.FAMILY_CODE, 'family', FAMILY_SESSION_SECONDS);
        const cookie = makeCookie(FAMILY_COOKIE, token, FAMILY_SESSION_SECONDS);
        const dest = kid ? `/?kid=${encodeURIComponent(kid)}` : '/';
        if (isJson) return jsonResp({ ok: true, redirect: dest }, 200, { 'Set-Cookie': cookie, ...NO_STORE });
        return new Response(null, { status: 302, headers: withSecHeaders({ Location: dest, 'Set-Cookie': cookie, ...NO_STORE }) });
      }

      await bumpCounter(env, 'family', ip, AUTH_FAIL_WINDOW);
      if (isJson) return jsonResp({ ok: false, error: 'Incorrect family passcode' }, 401, NO_STORE);
      return htmlResp(renderPasscodePage('Oops, wrong passcode! Please try again.', kid), 401, NO_STORE);
    }

    if (pathname === '/auth/logout' && request.method === 'POST') {
      return new Response(null, { status: 302, headers: withSecHeaders({ Location: '/', 'Set-Cookie': clearCookie(FAMILY_COOKIE), ...NO_STORE }) });
    }

    // One-tap family link: /?code=<FAMILY_CODE>&kid=<Name>. Convenient, but the
    // code ends up in browser history, so it can be switched off with
    // DISABLE_MAGIC_LINK="true". The redirect strips it from the address bar.
    const codeParam = url.searchParams.get('code');
    if (pathname === '/' && codeParam && env.DISABLE_MAGIC_LINK !== 'true') {
      const wait = await lockedOut(env, 'family', ip, AUTH_FAIL_LIMIT);
      if (wait) return tooManyResp(wait);
      if (env.FAMILY_CODE && (await timingSafeEqualStrings(codeParam.trim(), env.FAMILY_CODE))) {
        const token = await issueToken(env.FAMILY_CODE, 'family', FAMILY_SESSION_SECONDS);
        const kid = (url.searchParams.get('kid') || '').trim().slice(0, 20);
        const dest = kid ? `/?kid=${encodeURIComponent(kid)}` : '/';
        return new Response(null, {
          status: 302,
          headers: withSecHeaders({ Location: dest, 'Set-Cookie': makeCookie(FAMILY_COOKIE, token, FAMILY_SESSION_SECONDS), ...NO_STORE })
        });
      }
      await bumpCounter(env, 'family', ip, AUTH_FAIL_WINDOW);
    }

    // 3. Everything else needs a family session
    const famWait = await lockedOut(env, 'family', ip, AUTH_FAIL_LIMIT);
    if (famWait) return tooManyResp(famWait);
    const fam = await familyAuth(request, env);
    if (fam !== 'ok') {
      if (fam === 'bad') await bumpCounter(env, 'family', ip, AUTH_FAIL_WINDOW);
      if (pathname === '/' || pathname === '/index.html') {
        const kid = (url.searchParams.get('kid') || '').trim().slice(0, 20);
        return htmlResp(renderPasscodePage('', kid), 200, NO_STORE);
      }
      return jsonResp({ error: 'Unauthorized' }, 401);
    }

    // 4. Private telemetry sync, rate limited to protect the KV write quota
    if (pathname === '/api/log') {
      if (request.method !== 'POST') return jsonResp({ error: 'Method not allowed' }, 405);
      const used = await bumpCounter(env, 'log', ip, LOG_WRITE_WINDOW);
      if (used.count > LOG_WRITE_LIMIT) return tooManyResp(Math.max(1, used.resetAt - Math.floor(Date.now() / 1000)));
      return handlePostLog(request, env);
    }

    // 5. Static game files & voice audio
    const assetKey = resolveAssetKey(pathname);
    if (assetKey && (request.method === 'GET' || request.method === 'HEAD')) {
      return serveAsset(request, env, assetKey);
    }

    return new Response('Not Found', { status: 404, headers: withSecHeaders() });
  }
};
