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
- **Implemented**:
  - `js/storage.js`: `phonics_critters_v1` storage, 8 critters, 5 unlockable hats/accessories, Prize Machine.
  - `js/curriculum.js`: Full A–Z letter sounds (Stage 0), beginning letter match (Stage 1), and 3-letter CVC word-to-picture (Stage 2) with 8-attempt mastery promotion.
  - `js/voice.js`: Web Audio seamless sequencing (`AudioContext` + `decodeAudioData`) with `speechSynthesis` fallback.
  - `js/mic.js`: Optional Web Audio volume encouragement (`http://localhost` / `https://`).
  - `index.html`, `css/styles.css`, `js/app.js`: Toy-first UI, Mystery Egg hatching, hat switcher, Grown-Up Corner (`⚙️`).
- **Untested / Next**:
  - Pre-baked `.m4a` voice clips (`audio/voice/*.m4a`) via Gemini TTS (`Kore`).
  - Private Cloudflare Worker (`cloudflare/worker.js`) + `scripts/deploy_assets.py` when ready to host online.

## 4. Next Tasks
1. Add `scripts/build_local_voices.py` + `scripts/upgrade_voices_ai.py` and generate `.m4a` clips for A–Z letters, letter sounds, and celebration lines.
2. Add `cloudflare/worker.js` and `scripts/deploy_assets.py` if you want to host a private family URL.
3. Add Chrome CDP E2E tests (`tests/e2e/run_e2e.py`).
