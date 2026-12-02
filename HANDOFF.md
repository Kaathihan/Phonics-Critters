# Phonics Critters! — Project Handoff

## 1. Goal
Build **Phonics Critters!**, a companion offline-first browser game for pre-readers learning letter sounds, phonics blending, and first 3-letter words, using the same toy-first, zero-homework design as Hoppy Critters!.

## 2. Design Rules
1. **Tap-first, mic-optional**: Never require speech-to-text accuracy to pass a round. Use tap-to-hear + tap-matching-letter/picture as the core loop, with optional Web Audio mic volume encouragement ("Say it out loud!").
2. **Zero reading required**: Every prompt is spoken aloud with clear visual icons.
3. **No school framing**: Frame rounds as helping cute critters, unlocking hats/styles, and hatching Mystery Eggs.

## 3. Current State (Tested vs. Untested)
- **Tested & Passing**:
  - `/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc tests/unit/test_phonics.js` → passes (`A–Z` 26 letters, 6 CVC words, 3 stages, mastery promotion after 8 strong answers, Prize Machine, cosmetic accessories, Mic helper).
  - `PYTHONDONTWRITEBYTECODE=1 python3 tests/e2e/run_e2e.py` → `5/5` Chrome CDP E2E checks pass with `0` console/network errors (3-round streak + Crown unlock, Mystery Egg hatch, Word Bubbles mode, Grown-Up Corner).
- **Implemented**:
  - `js/storage.js`: `phonics_critters_v1` storage, 8 critters, 5 unlockable hats/accessories, Prize Machine.
  - `js/curriculum.js`: Full A–Z letter sounds (Stage 0), tappable sound-it-out CVC blending (Stage 1: `CAT`, `HAT`, `BAT`, `DOG`, `LOG`, `SUN`, `BUG`, `PIG`), and rhyming word families (Stage 2) with 8-attempt mastery promotion.
  - `js/audio.js` & `js/voice.js`: Web Audio procedural SFX + seamless `AudioContext` / `decodeAudioData` `.m4a` playback (`42` offline clips in `audio/voice/`).
  - `js/mic.js` & `js/telemetry.js`: Optional Web Audio volume encouragement (`http://localhost` / `https://`) and `/api/log` remote sync hook.
  - `cloudflare/worker.js` & `scripts/deploy_assets.py`: Private passcode-gated Cloudflare Worker (`PHONICS_DATA`) ready for web testing.
  - `index.html`, `css/styles.css`, `js/app.js`: Animated Canvas critter + confetti, Story Match & Word Bubbles modes, tappable sound-it-out tiles, Mystery Egg hatching, hat switcher, Grown-Up Corner (`⚙️`).
- **Untested / Next**:
  - Deploy to a private `phonics-critters` Cloudflare Worker for web testing (awaiting user confirmation).
  - Upgrade the `42` macOS `Samantha` `.m4a` clips in `audio/voice/` to Gemini 3.8 Flash TTS (`Kore`) when API quota is available.

## 4. Next Tasks
1. Playtest locally (`python3 -m http.server 8090` in `/Users/kaathihan/Documents/PhonicsCritters` → `http://localhost:8090`) on MacBook/iPhone.
2. Upgrade `audio/voice/*.m4a` to Gemini 3.8 Flash TTS (`Kore`) once daily quota is available.
3. Add `cloudflare/worker.js` if you want to host a private family URL (ask user before deploying).

---

## Update 2026-11-30: portable tests, CI, public demo
- Unit tests no longer hardcode `/Users/kaathihan/...`; run from the repo root with `node tests/run-node.js tests/unit/<file>.js` (jsc still works).
- E2E harness resolves the project root from its own path and accepts `CHROME_BIN` (verified with headless Chromium on Linux).
- `.github/workflows/ci.yml` runs unit + E2E on every push (no public Pages demo for Phonics by choice).
- On `*.github.io` the app skips `/api/log` remote sync (no backend there); self-hosted Worker deployments are unchanged.

---

## Update 2026-12-01 (evening): Struggle Analytics, Notes, Rollups, Print View & Deploy Prep
- Fixed `hoppy-critters-logs.json` → `phonics-critters-logs.json` in `cloudflare/worker.js`.
- Upgraded `js/telemetry.js` & `js/app.js` to send `skillSummary` (per-mode breakdown + `needsPractice` for missed letter sounds & CVC words) to `/api/log`.
- Added `GET/POST /api/admin/notes`, **Weekly Rollups**, **Skill-Level Struggle Analytics**, and **Printable Progress Summary** (`GET /admin/print` + `@media print` CSS) to `cloudflare/worker.js`.
- Added `wrangler.example.jsonc` template (zero real IDs).
- **Not yet deployed**: ask user before deploying updated `cloudflare/worker.js` and `js/telemetry.js`/`js/app.js` to Cloudflare.

---

## Update 2026-12-01: security hardening (Worker v2)
- **Auth:** session cookies are now `__Host-phonics_auth` / `__Host-phonics_admin` holding `v1.<expiry>.<HMAC>` tokens (signed with `FAMILY_CODE` / `ADMIN_TOKEN`; rotating a secret logs everyone out). Family sessions last 30 days, admin 12 hours. **Old cookies stop working after redeploy: family members enter the passcode once.**
- **Admin login moved** from `/admin?token=` (removed: leaked into history/logs) to a POST form at `/admin/login`. `Authorization: Bearer` still works for `scripts/deploy_assets.py`.
- **Rate limits (KV counters):** 10 wrong passcodes/tokens per IP per 15 min → 429; `/api/log` capped at 60 writes per IP per hour.
- **Headers on every response:** CSP (`script-src 'self'`, `frame-ancestors 'none'`, …), HSTS, X-Frame-Options, Permissions-Policy, COOP/CORP.
- **Fixed stored XSS** in the `/admin` dashboard (unescaped numeric telemetry fields) and asset uploads now ignore the client `Content-Type`.
- New optional var `DISABLE_MAGIC_LINK="true"` turns off `/?code=`.
- Tests: `cd tests/worker && npm ci && npm test` (12 security tests on workerd via Miniflare; run in CI).
- **Deployed (2026-12-01)**: Worker v2 (`cloudflare/worker.js`) + KV assets deployed to Cloudflare Workers (`51/51` assets).

---

## Update 2026-12-01 (late): Stage 1 Label Alignment
- **`index.html`**: Updated Stage 1 `<option value="1">` label to `Stage 1: Sound It Out (CVC)` to match `js/curriculum.js`.
- **Verified**: `jsc tests/unit/test_phonics.js` and `PYTHONDONTWRITEBYTECODE=1 python3 tests/e2e/run_e2e.py` (5/5 CDP E2E checks, 0 console errors).

---

## Update 2026-12-02: Complete Gemini 3.8 Flash TTS Upgrade (`Kore`, 42/42 clips) & Mic/Wrong-Answer Fixes
- Upgraded all `42/42` `.m4a` clips in `audio/voice/` using Gemini 3.8 Flash TTS (`Kore`).
- **Wrong-answer feedback (`css/styles.css`, `js/app.js`)**: Added `.is-wrong` coral/red styling + `pc-wobble` shake on wrong choices, `.pc-feedback.is-wrong` red text (`Oops! Try another one!`), horizontal critter wobble (pausing happy bounce), and `roundSolved` click lock.
- **Speech-verified Mic (`js/mic.js`, `js/app.js`)**: Replaced volume-only detection with Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) verification (`matchesTarget`) against A–Z letter names/sounds/words and CVC words, rejecting unrelated speech with red/oops feedback and hiding the mic row in browsers without `SpeechRecognition`.
- **No-Spoilers Prompts & Natural Tile Voice (`js/curriculum.js`, `js/voice.js`, `js/app.js`, `tests/e2e/run_e2e.py`)**: Removed answer-word spoilers from Stage 0 (`Bear (buh)`) and Stage 2 (`Family -at — CAT`) `displayHint` text so kids cannot copy letters by visual pattern recognition; upgraded `pickBestVoice()` in `voice.js` and CVC phoneme spellings (`luh`, `suh`, `nuh`) for natural tile pronunciation.
- Verified with `jsc tests/unit/test_phonics.js` and `PYTHONDONTWRITEBYTECODE=1 python3 tests/e2e/run_e2e.py` (5/5 CDP E2E checks, 0 console errors), and deployed all `51/51` assets to Cloudflare KV (`PHONICS_DATA`).
