# Napkin Runbook

## Curation Rules
- Re-prioritize on every read.
- Keep recurring, high-value notes only.
- Max 10 items per category.
- Each item includes date + "Do instead".

## Execution & Validation (Highest Priority)
1. **[2026-12-11] Verify static-site changes in a real browser**
   Do instead: serve the repo, render `index.html`, check light/dark and mobile layouts, inspect console errors, and verify live API data.
2. **[2026-12-11] Run repo tests with recovered Node or Bun**
   Do instead: run `bun tools/test-gameasset.mjs` or recovered Node; run targeted checks for new pure logic and do not install dependencies.
3. **[2026-12-11] Check actual output before claiming completion**
   Do instead: run `git diff`, `git status`, targeted tests, and a live render; report skipped checks explicitly.

## Shell & Command Reliability
1. **[2026-12-11] PowerShell has no `grep` command**
   Do instead: use the `grep` tool, `Select-String`, or `rg` if installed; avoid Unix-only shell snippets.
2. **[2026-12-11] Node/npm are not on PATH; recovered Node 18/22 are available**
   Do instead: use recovered Node 18/22 from `%LOCALAPPDATA%\nvm`, or `bun` for local JS checks; no installation is required.

## Domain Behavior Guardrails
1. **[2026-12-11] MWC uses 300,000-block reward halvings**
   Do instead: keep interval `300000`, target block time `120` seconds, chain MWC on `https://api.minersworld.org`, and do not reuse Sugarchain intervals, price fields, or reward scaling.
2. **[2026-12-11] `/info` returns chain tip in `result.blocks`**
   Do instead: derive current height from `data.result.blocks`, validate it is a safe nonnegative integer, and keep API errors distinct from block height `0`.
3. **[2026-12-11] Explorer network can switch to testnet**
   Do instead: scope this feature to MWC unless explicitly requested; never accidentally query `/testnet` for mainnet halving alerts.

## User Directives
1. **[2026-12-11] Use requested collaboration skills**
   Do instead: run subagent-driven-development + dispatching-parallel-agents + ecc-parallel-execution-optimizer + ponytail; check skills before work.
2. **[2026-12-11] Keep napkin-memory active**
   Do instead: read `.claude/napkin.md`, curate it, merge duplicates, cap each category at 10, add only reusable entries.
3. **[2026-12-11] Use headroom**
   Do instead: call `headroom_compress`, `headroom_retrieve`, or `headroom_stats`; if proxy `127.0.0.1:8787` is unreachable, report it while using local fallbacks.
4. **[2026-12-11] Use awesome-design-md**
   Do instead: check `E:\OpenCode_Tools\installs\awesome-design-md\design-md` for references, but preserve existing MWC tokens and components.
5. **[2026-12-11] Create `handoff.md`**
   Do instead: keep current state, verified facts, changed files, tests, blockers, open questions, and exact next commands/steps current.
6. **[2026-12-11] Halving countdown + Discord alerts requirements**
   Do instead: ping role `1467596681989193790`; embed; milestones now **50k/25k/10k/5k/1k/500/100/10 blocks + halving**; API `https://api.minersworld.org`; show live render. Scheduler hardened (unique tmp, merge-on-write, in-process lock, concurrent-run test). All 59 tests pass; committed `13dd973`.

