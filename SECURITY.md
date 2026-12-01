# Security Policy: Phonics Critters

## Reporting a vulnerability

Please **don't open a public issue** for security problems. Use GitHub's private reporting instead:
[**Report a vulnerability**](https://github.com/Kaathihan/Phonics-Critters/security/advisories/new).
I'll acknowledge within 5 business days and keep you updated until it's fixed. Credit is given unless you prefer otherwise.

## Supported versions

The latest commit on `main`. If you self-host the Cloudflare Worker, redeploy `cloudflare/worker.js` after updating.

## What needs protecting

The game itself runs entirely in the browser. The optional self-hosted Worker holds the sensitive part: **play telemetry about a young child** and the parent dashboard that shows it.

## Controls in the self-hosted Worker

| Threat | Control |
| --- | --- |
| Strangers reaching the game or data | Family passcode gate on every asset and API; `noindex` headers and a disallow-all `robots.txt` |
| Passcode or admin-token guessing | 10 failures per IP per 15 min, then `429` with `Retry-After` (KV counters) |
| Session theft or forgery | `__Host-` cookies (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`) holding HMAC-signed tokens with a signed expiry: 30 days for family, 12 hours for admin. Rotating a secret revokes every session. |
| Secrets leaking via URLs | Admin token only accepted in a POST form or `Authorization` header, never a query string. The one-tap family link can be disabled with `DISABLE_MAGIC_LINK="true"`. |
| Timing attacks on secrets | Constant-time comparison of SHA-256 digests |
| Stored XSS in the parent dashboard | Every value escaped (numbers included); strict CSP as a second layer |
| XSS / clickjacking in the game | CSP `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'none'`; HSTS; `X-Frame-Options: DENY`; COOP/CORP; Permissions-Policy blocks camera and location (`microphone=(self)` for the optional say-it-out-loud check) |
| Malicious asset uploads | Admin-only; key allowlist; content type derived from the file extension, never the client |
| KV quota exhaustion | Telemetry writes capped at 60 per IP per hour; 256 KiB body limit; logs expire after 90 days |

## Controls in the game client

- Imported backups and stored progress are rendered with `textContent`, never `innerHTML` (all `*.github.io` sites share one origin and one `localStorage`, so stored data is treated as untrusted).
- No third-party scripts, ads, analytics or accounts.

## Secrets

`FAMILY_CODE`, `ADMIN_TOKEN` and any `GEMINI_API_KEY` live in Worker secret bindings or `~/.phonics-critters.env` outside the repo. Never commit them, real names, or `*.workers.dev` URLs (see `GEMINI.md`).

## Tests

- `tests/worker/`: 12 security tests run on Cloudflare's `workerd` runtime via Miniflare (headers, cookie signing and tampering, URL tokens, rate limits, stored XSS, upload content types, logout)
- `tests/e2e/`: headless-browser end-to-end tests
- All of it runs in CI with CodeQL (JavaScript, Python and workflow files)

## Automated checks on this repository

- Secret scanning with push protection, plus private vulnerability reporting
- Dependabot alerts, malware alerts and security update PRs for GitHub Actions and the test tooling
