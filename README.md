# Phonics Critters!

A small, offline-friendly browser game for young pre-readers to explore letter sounds, phonics, and first words through stories and collectible critters.

---

## Why This Exists

Built as a companion to [Hoppy Critters!](https://github.com/Kaathihan/Hoppy-Critters) for a young niece who is just starting to learn letter sounds. Because browser speech-to-text is unreliable for young children's voices (especially on mobile Safari), this template focuses on:

1. **Tap-to-hear and tap-to-match** as the primary flow (works 100% reliably on iPad, iPhone, and Mac).
2. **Optional microphone encouragement** using simple volume detection ("Say the sound out loud to wake the sleepy critter!") that never blocks progress if the mic is skipped or unavailable.
3. **Toy-first motivation**: Solving rounds earns coins to unlock cute critters and hats, with zero "quiz" or "homework" labels.

---

## Quick Start (Local / Offline)

1. Open `index.html` in Safari or Chrome (or run `python3 -m http.server 8090` for microphone testing over `http://localhost`).
2. Note: Browsers require `https://` or `http://localhost` for optional microphone access; `file://` automatically skips the mic prompt and uses tap-only mode.

---

## Self-Hosting Privately on Cloudflare Workers

1. Deploy `cloudflare/worker.js` with a KV namespace bound as `PHONICS_DATA` and secrets `FAMILY_CODE` and `ADMIN_TOKEN`.
2. Upload static assets using `scripts/deploy_assets.py`.

---

## License

[MIT](LICENSE)
