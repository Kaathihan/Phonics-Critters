# Project Rules — Phonics Critters!

1. **Read context first**: Before taking any action, read `HANDOFF.md` and `ACCESS.md` in full.
2. **Update handoff and commit**: After completing any task, update `HANDOFF.md` and commit your changes with a clear message.
3. **Test before claiming success**: Run the automated checks before stating that anything works.
4. **Ask before deploying or touching data**: Always ask the user for explicit confirmation before deploying to Cloudflare Workers/KV, deleting files, or modifying stored data.
5. **Public repo hygiene**: Never commit private live URLs (`*.workers.dev`), personal emails, Cloudflare Account/KV IDs, secrets, API keys, family codes, admin tokens, or children's names. Load personal deployment config from `~/.phonics-critters.env` outside the repo.
