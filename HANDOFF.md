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
- `.github/workflows/ci.yml` runs unit + E2E on every push; `.github/workflows/pages.yml` publishes only `index.html`, `css/`, `js/`, `audio/` to GitHub Pages.
- On `*.github.io` the app skips `/api/log` remote sync (no backend there); self-hosted Worker deployments are unchanged.
