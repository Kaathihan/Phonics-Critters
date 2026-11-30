# Phonics Critters! — Project Handoff

## 1. Goal
Build **Phonics Critters!**, a companion offline-first browser game for pre-readers learning letter sounds, phonics blending, and sight-picture matching, using the same toy-first, zero-homework design as Hoppy Critters!.

## 2. Design Rules
1. **Tap-first, mic-optional**: Never require speech-to-text accuracy to pass a round. Use tap-to-hear + tap-matching-letter/picture as the core loop, with optional Web Audio mic volume encouragement ("Say it out loud!").
2. **Zero reading required**: Every prompt is spoken aloud with clear visual icons.
3. **No school framing**: Frame rounds as waking sleepy critters, feeding letter-loving pets, or unlocking treasure chests.

## 3. Current State
- **Scaffolded**: `index.html`, `css/styles.css`, `js/app.js`, `js/voice.js`, `js/mic.js`, `tests/unit/test_phonics.js`, `README.md`, `ACCESS.md`, `GEMINI.md`, `LICENSE`.
- **Untested on live Cloudflare Worker**: Not yet deployed; create a separate Worker (`phonics-critters`) and GitHub repo when ready.

## 4. Next Tasks
1. Generate pre-baked Gemini TTS `.m4a` clips for letter sounds (`/a/`–`/z/`) and cute phonics stories.
2. Add more minigames (Rhyme Bubbles, Blend Rocket).
3. Create a GitHub repo and push `main` when ready.
