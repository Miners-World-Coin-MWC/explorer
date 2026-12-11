# Handoff — MWC halving countdown + Discord alerts

## Resume Here

1. Read `.claude/napkin.md` (curated; reflects current state).
2. The feature is complete on `main` at commit `13dd973` (worktree; no push/merge). All requested collaboration skills were used.
3. Remaining optional: real Discord delivery test (requires user-supplied authorized `DISCORD_WEBHOOK_URL`), ponytail cleanup pass, independent final review, then push/merge decision rests with the user.

## Request (completed)

Added an MWC conversion of the Sugarchain halving countdown:

- Coin: **Miners World Coin (MWC)**, API `https://api.minersworld.org`
- Halving interval: **300,000 blocks**, target block time **120 seconds** (verified MWC values, not Sugarchain)
- Discord **incoming webhook** + **embed**, ping role `1467596681989193790`
- `allowed_mentions: { parse: [], roles: ["1467596681989193790"] }`
- Milestones: **50,000 / 25,000 / 10,000 / 5,000 / 1,000 / 500 / 100 / 10 blocks** remaining + **halving block** (`300000`, `600000`, …)
- Live home-page render (mainnet MWC only)
- Scheduled GitHub Actions workflow (`*/5 * * * *` + `workflow_dispatch`) with persistent state on `main`
- Used `subagent-driven-development`, `dispatching-parallel-agents`, `ecc-parallel-execution-optimizer`, `ponytail`, `napkin-memory`, `awesome-design-md` (reference only; preserved MWC tokens), `handoff.md`, Headroom (local; proxy unreachable)

No extra features added. No real Discord testing (no `DISCORD_WEBHOOK_URL` supplied).

## Committed changes (worktree `main`, no push/merge)

| Commit | Summary |
|--------|---------|
| `ff00793` / `52a35b5` / `8cc2c29` | `js/halving.js` + `tools/test-halving.mjs` (32 tests) |
| `067e6f0` | `tools/discord-halving.js` + `tools/discord-halving.test.mjs` + `data/halving-discord-state.json` |
| `3c619d3` | design/plan/handoff/napkin baseline |
| `029e721` | Task 3: `js/displayHalving.js`, `js/displayHome.js` wiring, `index.html` card + scripts, `css/style.css`, renderer + displayHome tests |
| `6478eb9` | Task 4: `.github/workflows/halving-discord.yml` + README docs |
| `13dd973` | Milestones 50k/25k added; scheduler concurrency fix (unique tmp, merge-on-write, in-process lock, concurrent-run test) |

Current file state (`git status --short`):
- `M .claude/napkin.md` (curated runbook)
- `M README.md` (halving + Discord docs)
- `M index.html` (halving card + script order)
- `M css/style.css` (responsive halving card styles)
- `M js/displayHome.js` (halving renderer/error wiring)
- `M js/halving.js` (milestones 50k/25k)
- `M tools/discord-halving.js` (scheduler concurrency hardening)
- `M tools/discord-halving.test.mjs` (incl. concurrent-run test)
- `M tools/test-halving.mjs` (50k/25k coverage)
- `?? js/displayHalving.js`, `?? tools/test-display-halving.mjs`, `?? tools/test-display-home-halving.mjs`, `?? .github/workflows/halving-discord.yml`

Note: `data/halving-discord-state.json` is unchanged (`{ "version": 1, "notified": [] }`) and intentionally contains no secrets.

## Verified Facts (current)

### Tests
- `node --test tools/test-halving.mjs tools/discord-halving.test.mjs tools/test-display-halving.mjs tools/test-display-home-halving.mjs` → **57 passed / 0 failed** (includes new concurrent `run()` serialization test)
- `node tools/test-gameasset.mjs` → **existing 41 tests still pass** (verified earlier)
- `node --check` clean on `js/halving.js`, `js/displayHalving.js`, `js/displayHome.js`, `tools/discord-halving.js`, and all four test files
- `git diff --check` clean; no `.tmp`, no generated junk, no committed secrets

### Browser render (Chromium, `http://127.0.0.1:8000`)
Verified live against real `api.minersworld.org`:
- Mainnet card renders: current block, remaining, halving block, progress %, estimated `Dd HH:mm:ss`, progress bar
- `remaining=0` boundary → `Halving block reached` (actual `remainingBlocks===0`, not local estimate)
- Invalid/fractional/string API heights → error state, not `0`
- API/network rejection → error state
- HTML injected into `renderHalvingError` is neutralized (text only, no `` execution)
- Light/dark toggle, 375px mobile (no overflow, card stacks), no console errors
- One interval only; router repeat-safe; testnet shows mainnet-only message

### Discord scheduler
- Embed payload with `content: '<@&1467596681989193790>'`, `allowed_mentions { parse:[], roles:[...] }`, `wait=true`, `Content-Type` + `User-Agent`
- Confirms Discord `id` before marking sent; failures leave events unsent (at-least-once)
- Concurrency hardened: unique per-write temp file, merge-on-write (no lost keys), re-read/re-filter before each post (no duplicates), in-process `run` lock
- Workflow: `concurrency`, `permissions.contents=write`, `git pull --rebase`, conditional commit + push to `main`

## What remains (user decisions)

1. **Real Discord delivery:** supply/authorize `DISCORD_WEBHOOK_URL` as a repo Actions secret and enable the workflow on `main`. No real webhook was tested.
2. **Push/merge:** work is on a worktree branch; no push or merge performed.
3. **Optional final polish:** ponytail cleanup pass + independent final review on the complete diff.

## What was skipped / not checked

- No real Discord webhook POST, role ping in Discord, or webhook secret configuration.
- No scheduler run on GitHub Actions; no production deployment; no push/merge.
- Scheduled delivery is not exact-block-time; five-minute cadence recovers late checkpoints via durable state.
- No full audit of unrelated repo features.
- Headroom proxy `http://127.0.0.1:8787` unreachable; no claimed proxy savings.
