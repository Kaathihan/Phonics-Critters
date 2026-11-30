# Phonics Critters!

A small, offline-friendly browser game for young pre-readers to explore letter sounds, phonics, and first words through stories and collectible critters.

**[Play it in your browser](https://kaathihan.github.io/Phonics-Critters/)** (the optional mic check only measures volume; nothing is recorded or uploaded, and progress stays on your device)

[![tests](https://github.com/Kaathihan/Phonics-Critters/actions/workflows/ci.yml/badge.svg)](https://github.com/Kaathihan/Phonics-Critters/actions/workflows/ci.yml)

![Phonics Critters: a bunny and a duck card above letter tiles B, D and A](docs/preview.jpg)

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

## Running Tests

From the repo root, with Node 18+ and Python 3.12+:

```bash
node tests/run-node.js tests/unit/test_phonics.js
CHROME_BIN="$(which google-chrome || which chromium)" \
  PYTHONDONTWRITEBYTECODE=1 python3 tests/e2e/run_e2e.py
```

On macOS, `jsc tests/unit/test_phonics.js` still works. Both suites run on every push via GitHub Actions.

---

## License

[MIT](LICENSE)
