# MWC Halving Countdown + Discord Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a live MWC 300,000-block halving countdown and scheduled, embedded Discord role pings at 10k / 5k / 1k / 500 / 100 / 10 blocks before halving and at the halving block.

**Architecture:** A shared dependency-free `js/halving.js` pure module computes halving position, due events, event keys, estimated time, Discord payload, and duration. The home page renders current chain data into a responsive card. `tools/discord-halving.js` polls mainnet MWC `/info`, persists successfully delivered event keys in `data/halving-discord-state.json`, and POSTs restricted Discord embeds. GitHub Actions runs checks every five minutes and commits changed state to `main`; `DISCORD_WEBHOOK_URL` remains an Actions secret.

**Tech Stack:** Existing static HTML + jQuery + CSS; dependency-free JavaScript; Node 18+ / Node 22 scheduled CI; GitHub Actions; Discord Incoming Webhook API; Bun 1.4.4 or recovered Node 18/22 + `node --test` local checks. Bun is a local fallback, not a project dependency.

**Spec:** `docs/superpowers/specs/2026-12-11-mwc-halving-discord-design.md`

## Global Constraints

- `HALVING_INTERVAL = 300000`.
- `TARGET_BLOCK_TIME_SECONDS = 120`.
- Mainnet API `https://api.minersworld.org`; current height `GET /info` → `result.blocks`.
- Current height `h` must be a nonnegative safe integer; reject invalid API height; never render invalid API as `0`.
- Halving blocks `h = k * 300000`, `k=1,2,…`; first halving `300000`.
- `position = h % 300000`; `remaining = position == 0 ? 0 : 300000 - position`; `target = h + remaining`; `progress = position / 300000`; `isHalving = position == 0 && h > 0`.
- `remaining <= milestone`, persisted by `eventKey`, recovers checkpoints after delayed scheduler checks.
- `MILESTONES = [10000, 5000, 1000, 500, 100, 10]`; exactly one `halving` event per halving.
- `eventKey = `${targetHeight}:${milestoneKey}``; `milestoneKey` numeric milestone or `halving`; no event at block `0`.
- Scheduled `halving` uses `lastCompletedHalvingHeight = floor(h / N) * N`; emit if `> 0`, key unsent; at `h=300000`, `targetHeight=300000`; at `h=300001`, `lastCompletedHalvingHeight=300000`. Do not emit at `h=0`.
- At `h=300000`, emit only unsent `halving`, not re-emit earlier checkpoints. Approaching checkpoints are emitted only when `remaining > 0`.
- `formatDuration` accepts nonnegative finite integer seconds; `formatDuration(0)='0s'`; positive durations render `Dd HH:mm:ss`; `estimatedSecondsRemaining = remaining * 120`; clearly label approximate 120s/block.
- Discord `content = "<@&1467596681989193790>"`.
- Discord `embeds` array; embed title/description/fields/color/timestamp; current title `MWC halving in ${blocksRemaining} blocks`, halving title `MWC halving block reached`; no `@everyone`, `@here`, user mentions, other roles; no optional extras.
- Discord `allowed_mentions = { parse: [], roles: ["1467596681989193790"] }`.
- Role ID is string `"1467596681989193790"`; never JSON number.
- Webhook `POST`, `Content-Type: application/json`, `User-Agent`, `DISCORD_WEBHOOK_URL`, `?wait=true`, check `response.ok`, verify created message `id`; no `Authorization`; no webhook URL in repo/log/state/tests; no test sends real Discord.
- Discord secret name exactly `DISCORD_WEBHOOK_URL`.
- State file exactly `data/halving-discord-state.json`, shape `{ "version": 1, "notified": [] }`; event key appended only after Discord confirms created message; atomic write; malformed/missing version/failed writes not silently reset; missing `ENOENT` starts empty; ordered/unordered list okay; no real/fake events seeded.
- Save accumulated successful events before attempting later events; event `429`, `5xx`, `!response.ok`, timeout, network, malformed response, API error leaves current event unsent; no duplicate on ordinary rerun; scheduler recovery uses persisted keys. Report at-least-once/crash-window limitation; no exactly-once claim.
- Scheduled workflow file `.github/workflows/halving-discord.yml`; `schedule` cron `*/5 * * * *`; `workflow_dispatch`; `permissions.contents=write`; `concurrency.group=mwc-halving-discord`, `cancel-in-progress=false`; Node 22; job timeout; secret injection; state commit to `main` only if changed; `git pull --rebase`, safe concurrency-safe persistence; don’t print secret; don’t weaken branch protection; scheduled workflow on default branch, inactive-repo, GitHub delay/drop, five-minute minimum, no exact real-time claim.
- Mainnet only; no testnet; no reward scaling; no price; no separate page; no new dependency; no unrelated fixes; no test/state/fixture changes to weaken checks.
- All rendered values use `.text()` / `.css()`, not raw HTML; no HTML injection; current `esc()` used if HTML ever introduced; rendered field content cannot trigger Discord mentions except content restricted to requested role; no secrets in payload.
- Preserve existing homepage, router, `displayHome` polling, network switch behavior except halving shows mainnet-only message on testnet; preserve light/dark; responsive; accessibility; reduced motion; `fmtNum`; existing rendering; no hard-coded second visual system; no flashing.
- Update README + `handoff.md`; update `.claude/napkin.md` only reusable verified notes; `handoff.md` records changed files, actual tests, not-run checks, blockers, resume.
- Run existing `test-gameasset`, syntax checks, new tests, browser render, `git diff`, `git status`; no generated repo data changes.

## Review Focus

1. **Halving boundary at `h=299999`, `h=300000`, `h=300001`.** `remaining` `1→0→299999`; `target` `300000→300000→600000`; halving event only after `300000`, not earlier; next halving `600000` not confused with next checkpoint.
2. **Scheduler skipping exact block time.** Five-minute checks can straddle halving; unsent `lastCompletedHalvingHeight` + `remaining <= milestone` recover, not `remaining === milestone`; halving event remains recoverable in current/prior checks until key is saved.
3. **Discord side effect / persistence failure.** Discord accepted + state write/claim fails, `429`, `5xx`, timeout after server processed, Discord error before acceptance, failed later event. Correctly distinguish unsent vs delivered-without-persisted-state; no exactly-once claim; no duplicate ordinary rerun; state write failure exits nonzero; don’t mark failed event sent.
4. **Missed / replayed checkpoints.** Scheduler offline, empty `notified`, restored state, restarted runner, currently passed checkpoints in current halving, old keys, first run, halving. Approved policy: currently due unsent checkpoints in current halving fire once; last completed halving recoverable if unsent; no retroactive older halving; no replay if key exists; no event at genesis; no alert before `remaining <= milestone`.
5. **Invalid or untrusted API / webhook data.** Missing `result`, `result.blocks`, `error`, non-number, string number, negative, `-1`, fractional, `NaN`, infinity, unsafe integer, `null`, `undefined`, huge height, API timeout, HTTP error, malformed JSON, empty `DISCORD_WEBHOOK_URL`, invalid webhook URL. Safe generic errors; no invented `0`; no `Number` conversion of snowflakes; no injection; no logging webhook secret; no testnet data; no accidental real ping.
6. **Render lifecycle / time accuracy.** API not loaded, API error, invalid `0`, halving `remaining=0`, current halving +1, repeated router `displayHome`, testnet, narrow screens, light/dark. No duplicate intervals, no stale `0`, no incorrect local ticking, no invalid `Infinity`/`NaN`, no claim exact chain timestamp; local timer only renders between API refreshes and recalibrates; single `setInterval`; screen reader + keyboard; no layout overflow.

## File Structure

```text
Create:
  js/halving.js
  js/displayHalving.js
  tools/discord-halving.js
  tools/discord-halving.test.mjs
  tools/test-halving.mjs                 pure + Discord payload tests if combining is simpler
  tools/test-display-halving.mjs         only if browser test is not used
  data/halving-discord-state.json
  .github/workflows/halving-discord.yml
  docs/superpowers/specs/2026-12-11-mwc-halving-discord-design.md (already created)
  docs/superpowers/plans/2026-12-11-mwc-halving-discord.md (this plan)

Modify:
  index.html                             halving-card + two local scripts
  js/displayHome.js                      render valid mainnet height / errors
  css/style.css                          minimal responsive halving-card styles
  README.md                              feature + secret + schedule + test + render usage
  handoff.md                             verified implementation / resume
  .claude/napkin.md                      reusable verified learnings
```

No existing utility is replaced. Do not add package scripts or dependencies. Choose one new test file `tools/discord-halving.test.mjs` for scheduler and `tools/test-halving.mjs` for shared pure renderer-independent logic, or merge pure + scheduler tests in one test file if scheduler imports are safe. Browser verification uses Playwright or existing in-app browser; no repo Playwright dependency.

## Interfaces

### `js/halving.js`

```js
var HALVING_INTERVAL = 300000;
var HALVING_MILESTONES = [10000, 5000, 1000, 500, 100, 10];
var TARGET_BLOCK_TIME_SECONDS = 120;
var DISCORD_ROLE_ID = '1467596681989193790';

function validateHeight(height): number
function getHalvingState(height): {
  height: number,
  interval: number,
  position: number,
  remainingBlocks: number,
  targetHeight: number,       // current/next halving height; at halving current height
  cycle: number,
  progress: number,           // 0..1
  isHalving: boolean,
  lastCompletedHalvingHeight: number,
  estimatedSecondsRemaining: number,
  estimatedDuration: string
}
function eventKey(targetHeight, milestoneKey): string
function getDueAlerts(height, notified: string[] = []): Array<{
  key: string,
  kind: 'approaching' | 'halving',
  targetHeight: number,
  milestoneKey: string,       // numeric milestone as string or 'halving'
  milestone: number | null,   // numeric checkpoint; null for halving
  currentHeight: number,
  blocksRemaining: number,    // actual remaining for approaching; 0 for halving
  checkpointBlocksRemaining?: number // if needed, actual current remaining; no alias unless tested
}>
function buildDiscordPayload(event, timestamp: string = new Date().toISOString()): DiscordWebhookPayload
function formatDuration(seconds: number): string
```

Exact event returned by `getDueAlerts` uses property names above; implementer must not invent aliases. `milestone` for approaching equals `milestoneKey` numeric; for halving `milestone=null`. `key=eventKey(targetHeight,milestoneKey)`. `blocksRemaining=remaining` for approaching; `blocksRemaining=0` for halving event semantic; include `actualBlocksRemaining` only if test needs it. `buildDiscordPayload` checkpoint field uses `milestone` if approaching, `'Halving block'` if halving; estimated uses `blocksRemaining * 120`; at halving `'Halving block reached'`. `targetHeight`, `currentHeight`, `kind`, `milestone`, `milestoneKey`, `key`, `blocksRemaining` consumed. No `halvingBlock` alias.

Browser exposes `window.Halving`; CommonJS `module.exports` when present. No ES module conversion.

### `js/displayHalving.js`

```js
function renderHalvingHeight(height): void
function renderHalvingError(message: string): void
function renderHalvingMessage(message: string): void   // only if implemented
function renderTick(): void
```

Consumes `window.Halving`, jQuery, `fmtNum`, `getApi`. `renderHalvingHeight(validHeight)`, `renderHalvingError(message)`, `renderTick`. No async inside renderer. `renderHalvingHeight` updates IDs `halving-status`, `halving-remaining`, `halving-current`, `halving-target`, `halving-percent`, `halving-time`, `halving-progress`, `halving-progress-track`; initial optional IDs must match. `renderHalvingError` resets fields to `–`, status text, progress `0`, `aria-valuenow=0`, not render arbitrary HTML. No HTML injection. `renderTick` no-ops when `#halving-card` absent. Single timer `halvingTimer`. `halvingTimer = setInterval(renderTick,1000)`. `renderHalvingHeight` calls `renderTick` immediately.

### `js/displayHome.js`

```js
if mainnet MWC and renderHalvingHeight exists: renderHalvingHeight(height)
else if renderHalvingError exists: renderHalvingError('MWC mainnet halving countdown; switch to Main Network (MWC).')
```
On networkInfo rejection or invalid height call `renderHalvingError`. Keep existing errors. No testnet halving interval assumptions.

### `tools/discord-halving.js`

```js
const API_INFO_URL = 'https://api.minersworld.org/info';
const STATE_FILE = 'data/halving-discord-state.json';
const DISCORD_WEBHOOK_URL_ENV = 'DISCORD_WEBHOOK_URL';
const REQUEST_TIMEOUT_MS = 15000;

async function fetchCurrentHeight(fetchImpl = fetch): Promise<number>
async function readState(stateFile = STATE_FILE): Promise<{version:1,notified:string[]}>
async function writeState(stateFile, state): Promise<void>
function buildState(notified): {version:1,notified:string[]}
async function postDiscord(payload, webhookUrl, fetchImpl = fetch): Promise<void>
async function run(options = {}): Promise<{sent:string[],skipped:string[]}> // only if testable; implementer may return sent list
```

`run` reads process.env.DISCORD_WEBHOOK_URL when `options.webhookUrl` absent; `stateFile=STATE_FILE`; `fetchImpl=fetch`; `now=()=>new Date().toISOString()`; `currentHeight` optional injection for tests. Require non-empty webhook URL **before** API if no events? Requirement scheduler needs; tests inject. `postDiscord` URL validation inside called event. `main` runs `run`; `if (require.main === module) main();`.
No `dry-run`, no external config, no model changes. No output containing URL. Console safe `Sent MWC halving event ${event.key}` only after persistence? Logging event key safe. No need.

### Scheduler runner behavior

1. `notified = new Set(state.notified)`.
2. `height = currentHeight === undefined ? await fetchCurrentHeight(fetchImpl) : validateHeight(currentHeight)`.
3. `due = getDueAlerts(height, [...notified])`.
4. If `due.length===0`, return without requiring webhook URL. Scheduled no-event checks should not fail merely because webhook secret is absent. When event exists, require `webhookUrl`, then `postDiscord`.
5. `payload = buildDiscordPayload(event, now())`.
6. `await postDiscord(payload, webhookUrl, fetchImpl)`.
7. `notified.add(event.key)`.
8. `await writeState(stateFile,{version:1,notified:[...notified]})`.
9. Continue; first failure rejects; previously persisted successes retained; current event not marked.
10. No state write if no event. No state rewrite if no new keys. `sent` accumulates keys persisted in this run.

## Tasks

### Task 1: Shared halving calculations + Discord payload contract

**Files:**
- Create: `js/halving.js`
- Test: `tools/test-halving.mjs`

**Interfaces:**
- Consumes: no earlier tasks; plain JavaScript.
- Produces: every exported `js/halving.js` interface above; `getDueAlerts` + `buildDiscordPayload` consumed by scheduler; renderer consumes `getHalvingState`, `formatDuration`, `HALVING_MILESTONES`.

- [ ] **Step 1: Write failing tests for precise halving boundaries**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const H = require('../js/halving.js');

test('halving boundaries at 299,999 / 300,000 / 300,001', () => {
  const before = H.getHalvingState(299999);
  assert.equal(before.remainingBlocks, 1);
  assert.equal(before.targetHeight, 300000);
  assert.equal(before.isHalving, false);

  const at = H.getHalvingState(300000);
  assert.equal(at.remainingBlocks, 0);
  assert.equal(at.targetHeight, 300000);
  assert.equal(at.isHalving, true);
  assert.equal(at.lastCompletedHalvingHeight, 300000);

  const after = H.getHalvingState(300001);
  assert.equal(after.remainingBlocks, 299999);
  assert.equal(after.targetHeight, 600000);
  assert.equal(after.isHalving, false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run Windows PowerShell with recovered Node 22:

```powershell
& "$env:LOCALAPPDATA\nvm\v22.23.4\node.exe" --test tools/test-halving.mjs
```

Expected: FAIL `Cannot find module '../js/halving.js'`, or `getHalvingState is not a function`.

Local alternative: `bun test tools/test-halving.mjs`. CI: `node --test tools/test-halving.mjs`.

- [ ] **Step 3: Add failing tests for all checkpoints, event keys, recovery, invalid input, formatting, Discord payload**

Add tests named:
  - `all milestones trigger at remaining == milestone and not at remaining == milestone + 1`
  - `remaining < milestone with unsent key recovers checkpoint; persisted key suppresses duplicate`
  - `checkpoint targets use h + remaining and keys are unique per halving`
  - `exact checkpoint heights 290000,295000,299000,299500,299900,299990`
  - `remaining == 5000 does not accidentally test h=299500 as 10k`; exact `h=295000` returns `5000`, `h=290000` returns `10000`, `h=299000` returns `1000`, `h=299500` returns `500`, `h=299900` returns `100`, `h=299990` returns `10`.
  - `halving emits at h=300000 and remains recoverable at h=300001 until key saved; no approaching replay`
  - `halving emits at h=600000 target=600000; old key does not suppress new key`
  - `h=0 emits nothing; h=1 no checkpoints`
  - `lastCompletedHalvingHeight` `0,299999→0;300000→300000;300001→300000;599999→300000;600000→600000`
  - invalid `-1`, `1.5`, `NaN`, `Infinity`, `-Infinity`, `'300000'`, `null`, `undefined`, `Number.MAX_SAFE_INTEGER + 1`; `validateHeight(Number.MAX_SAFE_INTEGER)` accepts a safe height; `getHalvingState(Number.MAX_SAFE_INTEGER)` rejects when `h + remaining` cannot remain safe; don’t weaken test.
  - `formatDuration(0)='0s'`, positive duration output `Dd HH:mm:ss`; test `1`, `59`, `60`, `61`, `3599`, `3600`, `86400`, `90061`, `120000`, `57562000`; invalid negative/fractional/infinite rejected; no hard-coded Sugarchain `+691200`.
  - `remaining * 120`, not Sugarchain `remaining * 5 + 691200`.
  - payload `content`, `embeds.length=1`, title, description, fields values, `color`, injected `timestamp`, footer, `allowed_mentions`, no `@everyone`, `@here`, no user/other roles, no secret; checkpoint actual remaining vs `milestone`, e.g. `milestone=10000`, `blocksRemaining=9980`, title uses actual `9980`, checkpoint field says `10000` checkpoint, not falsely title `10,000`.
  - payload approaching `milestone=10000`, `milestoneKey='10000'`, `targetHeight=300000`, `currentHeight=290000`, `blocksRemaining=10000`, `kind='approaching'`.
  - payload halving `kind='halving'`, `milestone=null`, `milestoneKey='halving'`, `targetHeight=300000`, `currentHeight=300000`, `blocksRemaining=0`.
  - invalid event kind, invalid target/current/blocks values reject; `timestamp` valid ISO8601 injected; no secret fields.

- [ ] **Step 4: Implement minimal shared module**

```js
function validateHeight(height) { /* reject invalid; return height */ }
function getHalvingState(height) { /* formula */ }
function eventKey(targetHeight,milestoneKey) { /* validate; return */ }
function getDueAlerts(height, notified = []) { /* approaching + recoverable halving; filter key */ }
function formatDuration(seconds) { /* deterministic */ }
function buildDiscordPayload(event, timestamp = new Date().toISOString()) { /* exact safe payload */ }
```
Use no dependencies. Keep constants + exports. Keep code shortest while preserving checks. Ponytail applies. Do not add abstractions for hypothetical consumers.

- [ ] **Step 5: Run tests**

Expected: PASS all shared tests. Re-run existing `test-gameasset`. No commit yet until combined review; if user requests frequent commits, commit `feat: add MWC halving calculations` only after verification. This session does not require committing.

### Task 2: Scheduled Discord webhook + persistent checkpoints

**Files:**
- Create: `tools/discord-halving.js`
- Create: `tools/discord-halving.test.mjs`
- Create: `data/halving-discord-state.json`
- Modify: `.claude/napkin.md` only after verified learning (not product requirement)

**Interfaces:**
- Consumes: `getDueAlerts`, `buildDiscordPayload`, `validateHeight`, `eventKey` from `js/halving.js`.
- Produces: `fetchCurrentHeight`, `readState`, `writeState`, `postDiscord`, `run`, `main`, `API_INFO_URL`, `STATE_FILE`, `REQUEST_TIMEOUT_MS`; state schema + webhook contract in plan.
- `postDiscord(payload,webhookUrl,fetchImpl=fetch): Promise<void>`.
- `fetchCurrentHeight(fetchImpl=fetch): Promise<number>`.
- `readState(stateFile): Promise<{version:1,notified:string[]}>`.
- `writeState(stateFile,state): Promise<void>`.

- [ ] **Step 1: Write failing scheduler tests with injected fetch + temporary state; never real Discord**

Test list from Review Focus. Minimal required tests:
```js
test('posts restricted embed payload and verifies created message', async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url: String(url), options };
    return { ok: true, status: 200, async json() { return { id: '123' }; } };
  };
  await postDiscord(payload, 'https://discord.example/webhook-secret', fetchImpl);
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers['Content-Type'], 'application/json');
  assert.ok(request.options.headers['User-Agent']);
  assert.equal(new URL(request.url).searchParams.get('wait'), 'true');
  assert.deepEqual(JSON.parse(request.options.body), payload);
  assert.equal(request.options.headers.Authorization, undefined);
});
```
URL `discord.example` invalid host only if postDiscord restricts host. Don’t restrict host; require https. Host `discord.example`. Secret not printed.
  - webhook URL validation: empty, invalid, `http`, no webhook log. Capture console output in test if main; assert no secret.
  - `fetchCurrentHeight` calls `https://api.minersworld.org/info`, checks ok, `error`, `result.blocks`; valid `0`, `300000`; invalid responses; timeout handling by fake rejection; no conversion `'242438'`.
  - API `GET`, User-Agent optional, timeout; no testnet.
  - no webhook required when no event; required when due.
  - `readState` missing `ENOENT` returns empty; valid state; malformed JSON fails; wrong shape/version/notified entries fail; no reset.
  - `writeState` atomic + creates directory + JSON + newline; failed rename/write rejects; no tmp left when possible.
  - `run` empty scenario uses temp state + fake fetch `/info`; `getDueAlerts` currently returns none at h=242438; no Discord call; no state write.
  - `run` `h=290000`, `h=295000`, `h=299000`, `h=299500`, `h=299900`, `h=299990`, `h=300000`, `h=300001`, `h=600000` fake; fresh temp; assert `sent` event key lists.
  - `run` `h=299990` sends `300000:10`; run again `h=299990` same persisted no send; run `h=299991` no new; `h=300000` sends `300000:halving`; `h=300001` no replay `halving`, no earlier keys; `h=600000` sends `600000:halving`, old `300000` doesn’t suppress.
  - partial failure: three due events at `h=300000`? only halving. Use `h=299990` + halving impossible. Construct `notified` pre-seeded keys for earlier `300000` checkpoints and `h=300000` sends halving; for partial failure across events use `h=299990` two due only if notified prefill earlier keys. Or `h=300000` one. Simpler `getDueAlerts` can return two in h=299990? only 10. We can test `run` partial separately by fake `getDueAlerts` injection if run accepts; don’t add. Prefill notified `300000:10000,300000:5000,300000:1000,300000:500,300000:100` leaving `300000:10` + `300000:halving`, can't h=299990 + halving. Use h=300000 + `notified` all approaching keys + `300000:halving` removed; only halving. 
  - multi-event `h=299990`, prefill `notified` `300000:10000`, etc leaving `10`, only one. 
  - Test postDiscord failure leaves key unsent by `run` + fake Discord `ok:false status:500`; assert `notified` unchanged on disk + no key; `run` rejects. No `postDiscord` internal retry; call `run` again with fake success + same persisted + `h=300000` etc verify sends. 
  - Discord `429` response status `429`, `ok:false`, json `retry_after`; no `retry_after` reading required; key not marked; next run can retry. Test `Retry-After` not accidentally treated as success. No test claiming honor retry_after. Handoff must not say in-run honor.
  - `429`, `500`, `503`, `!ok`, network throw, `ok:true` but invalid JSON, `ok:true` missing `id`, wrong `id` type; current event not saved.
  - payload invalid not sent.
  - state write failure after Discord success rejects; event not reported `sent`; disk may or may not retain; report at-least-once / crash window; test that `postDiscord` was called but `run` rejected. Don’t claim rollback.
  - partial failure saving accumulated successes if possible; no data loss.

- [ ] **Step 2: Run test to verify it fails**

Run `node --test tools/discord-halving.test.mjs` recovered Node 22 or `bun test`. Expected `Cannot find module ./discord-halving.js` / `Cannot find module tools/discord-halving.js`; no real network/Discord.

- [ ] **Step 3: Implement minimal scheduler + atomic state + initial state**

Initial `data/halving-discord-state.json`:
```json
{
  "version": 1,
  "notified": []
}
```
No fake sent keys.

`readState` `fs.promises.readFile`; JSON parse; `version===1`; `notified` array of nonempty strings; duplicates removed on read? No need. Duplicate key doesn’t replay because Set; `writeState` receives unique. If duplicates in file, valid? Strictly reject malformed or deduplicate. Reject invalid shape; dedup okay but no need. 
`ENOENT` only `err.code==='ENOENT'`.
`writeState` `notified` array validation; create `dirname`, temp `${file}.tmp`, write, rename. Temp uses `process.pid` + random? `stateFile + '.tmp'`. `.gitignore data/*.tmp`. Concurrent prevented workflow; unit temp. On failure `unlink(temp).catch(()=>{})`, preserve original error. Don’t replace state on malformed. 
`fetchCurrentHeight`: no `error` truthy; `data.error === null || data.error === undefined` accepted? API returns `error:null`. Require `!data.error`. But `error` could be `''`; accept empty? Official `error=null`. `if (data.error != null)` rejects non-null only. Require `data.result`. 
`fetch` response `.json()`. 
Safe errors. 
`postDiscord` `webhookUrl` require string + URL + https. `wait=true`. `fetchImpl` response `ok`. With `wait=true`, `json()`. Require `body.id`. Discord created message `id` snowflake string. `id` validation nonempty string. 
Timeout `AbortSignal.timeout(REQUEST_TIMEOUT_MS)`. For injected fetch, `signal`. 
No printing `webhookUrl`. 
`run` optional injection `webhookUrl`, `fetchImpl`, `stateFile`, `currentHeight`, `now`. `webhookUrl ?? process.env.DISCORD_WEBHOOK_URL`. If webhookUrl `''`, don’t fall back to env with `??`; use `options.webhookUrl === undefined ? process.env... : options.webhookUrl`. 
No real test. 
`main` catches. 

- [ ] **Step 4: Run tests**

Expected PASS. No network. Existing tests still pass. Syntax check scheduler.

### Task 3: Live halving render on existing home page

**Files:**
- Create: `js/displayHalving.js`
- Modify: `index.html`
- Modify: `js/displayHome.js`
- Modify: `css/style.css`
- Test: `tools/test-display-halving.mjs` or Playwright test run; no permanent test if browser test verifies. Ponytail says test non-trivial. We can use permanent browser-independent test by `jsdom` not installed. Use Playwright one-shot or in-app browser actual live render. But also pure render test with fake jQuery not needed if browser. 
Browser render + console + injected states. 

**Interfaces:** `renderHalvingHeight`, `renderHalvingError`, `renderTick`, existing `displayHome`, `networkInfo`, `fmtNum`, `getApi`. 
- Home card IDs match. 
- `renderHalvingHeight(299990)` actual DOM `remaining=10`, `current=299990`, `target=300000`, `time`, progress; `renderHalvingHeight(300000)`, `renderHalvingHeight(300001)`. 
- `renderHalvingHeight` sets `halving-status` `"Live · next checkpoint..."` perhaps. 

Render status values. 
- `halving-status` initial `Loading chain data…`.
- `halving-remaining` `–`, `halving-current`, `halving-target`, `halving-percent`, `halving-time`.
- `halving-progress` `role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"`. 
- `halving-progress-track` not needed. `halving-progress` can be bar itself; `aria-labelledby`. Outer `halving-progress-wrap`. 
CSS `.halving-progress` bar. 
- `halving-progress-label`. 
- `halving-card`. 
- `halving-checkpoints`. 
- `halving-source`. 
Use `aria-live`. 

- [ ] **Step 1: Insert static card + scripts**

```html
<section class="card mb-3 halving-card" id="halving-card" aria-labelledby="halving-title">
  <div class="card-header">
    <span id="halving-title">MWC reward halving</span>
    <span class="pill">Every 300,000 blocks</span>
  </div>
  <div class="card-body">
    <p class="halving-status" id="halving-status">Loading chain data…</p>
    <div class="halving-countdown" id="halving-time" role="timer" aria-live="polite" aria-atomic="true">–</div>
    <div class="halving-grid">
      <div class="halving-stat"><span class="halving-stat-label">Blocks remaining</span><strong id="halving-remaining">–</strong></div>
      <div class="halving-stat"><span class="halving-stat-label">Current block</span><strong id="halving-current">–</strong></div>
      <div class="halving-stat"><span class="halving-stat-label">Halving block</span><strong id="halving-target">–</strong></div>
      <div class="halving-stat"><span class="halving-stat-label">Progress</span><strong id="halving-percent">–</strong></div>
    </div>
    <div class="halving-progress" id="halving-progress" role="progressbar" aria-label="Progress through current halving period" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <div class="halving-progress-bar" id="halving-progress-bar"></div>
    </div>
    <p class="halving-footnote">Estimated time uses MWC’s 120-second target block time; actual blocks vary. Checkpoints: 10k · 5k · 1k · 500 · 100 · 10 · halving.</p>
    <p class="halving-footnote">Live source: <code>api.minersworld.org/info</code></p>
  </div>
</section>
```
Need `id="halving-progress-bar"`. render uses `halving-progress-bar`, not `halving-progress`. 
CSS. 
Scripts after `ui.js`, after `displayHome.js`? Scripts in index currently `displayHome.js` before `amountFormat`, etc. We can insert `js/halving.js` before `js/displayHome.js`, `js/displayHalving.js` after `displayHome`. Since displayHome references render function at call time not parse, order can be after. But on DOM `initRouter`, called at `magic.js` after `displayHalving` loaded. 
Simplest insert `js/halving.js` + `js/displayHalving.js` immediately before `js/displayHome.js`. 
Card `renderTick` interval starts when `displayHalving.js` loaded, not on home. 
No harmful. 

- [ ] **Step 2: Write failing renderer checks**

Automated Playwright tests inject `renderHalvingHeight(299990)`, assert. Browser test actual API too. 
`renderHalvingHeight(300000)`. 
`renderHalvingError`. 
Local tick test would need wait; actual `renderHalvingHeight` + check `halving-time`, `renderTick`, no real seconds perhaps. 
Test no duplicate intervals by calling `renderHalvingHeight` twice + injected; can inspect `halvingTimer`. 
Test API error doesn't show `0`. 
Test invalid `renderHalvingHeight(-1)` calls error if renderHalvingHeight itself catches? Spec `renderHalvingHeight(validHeight)`, invalid should throw or render error? We can have renderer `try validate; catch renderHalvingError`. Better `renderHalvingHeight` invalid calls `renderHalvingError`, doesn't throw. But tests can expect error shown. 

- [ ] **Step 3: Implement renderer**

Details `renderHalvingHeight`:
```js
var halvingLastFetchedAt = null;
var halvingEstimatedSeconds = 0;
var halvingRemainingBlocks = null;
var halvingHasData = false;
var halvingTimer = null;

function setText(id,value){ $('#'+id).text(value); }
function renderTick() {
 if (!$('#halving-card').length || !halvingHasData) return
 if (halvingRemainingBlocks===0) { setText('halving-time','Halving block reached'); /* status already set */ return; }
 var elapsed = halvingLastFetchedAt===null ? 0 : Math.max(0,(Date.now()-halvingLastFetchedAt)/1000);
 var left=Math.max(0,halvingEstimatedSeconds-elapsed);
 if (left===0) { setText('halving-time','Waiting for halving block…'); return; }
 setText('halving-time', H.formatDuration(Math.ceil(left))) // integer seconds required; Math.ceil(left).
 ...
}
```
`formatDuration` accepts integer; `Math.ceil(left)`. `left` is always `>=0`. `formatDuration(0)='0s'` is tested separately; when local estimated `left===0`, show `Waiting for halving block…`, not `0s`.
Claim `Halving block reached` only when actual chain `remainingBlocks===0` (`halvingRemainingBlocks===0`); `renderHalvingHeight(remaining=0)` sets `halving-time`, `halving-status`. 
`renderHalvingHeight` `remaining=0`, `halving-time` `Halving block reached`, `halving-status` `Halving block reached`. 
`renderHalvingHeight` when remaining=0 `halving-estimated...`. 
`progressPercent = (state.progress * 100)`. 
`halving-percent` `.text(progressPercent.toFixed(1)+'%')`; `fmtNum` integer would round; `.toFixed(1)`. 
`halving-remaining` fmtNum. 
`halving-current`, `halving-target`. 
`halving-progress` attr `aria-valuenow`, `aria-valuetext`. 
`halving-progress-bar`.css('width', ...). 
`halving-status`.text(state.remainingBlocks===0 ? ... : `Live · next checkpoint in …`). Simpler `'Live chain data'`. 
`halving-time` initial render uses formatDuration. 
`renderHalvingError(message)`. `message` safe `.text`. Fields `–`, percent `–`, status. Reset `halvingHasData=false`, `halvingRemainingBlocks=null`. progress width 0 aria. 
`renderHalvingError` called on testnet; no invalid. 

`renderHalvingHeight` `var state; try { state=H.validate... } catch { renderHalvingError(...); return; }`. `getHalvingState`. 
No access to `getApi`. 
Single interval. 

- [ ] **Step 4: Connect `displayHome` + responsive styles**

Insert render after height. 
```
if (getApi()['ticker']==='MWC') renderHalvingHeight(height); else renderHalvingError(...)
```
Guard function. 
On `networkInfo` `.catch` call render error. 
CSS `.halving-grid`, etc. 

### Task 4: Scheduled GitHub Actions + documentation

**Files:**
- Create `.github/workflows/halving-discord.yml`
- Modify `README.md`
- Modify `handoff.md`
- Modify `.claude/napkin.md`

**Interfaces:** Workflow calls `node tools/discord-halving.js`; env `DISCORD_WEBHOOK_URL: ${{ secrets.DISCORD_WEBHOOK_URL }}`; schedule `*/5 * * * *`; dispatch; permissions contents write; concurrency. State path `data/halving-discord-state.json`. `DISCORD_WEBHOOK_URL` user adds repo Actions secret. No actual webhook value. 

- [ ] **Step 1: Add failing workflow contract checks**

Check file parses YAML if parser available. Node no js-yaml dependency; Python PyYAML perhaps installed. Use `python -c import yaml`. Bun can parse? no. Could `python` check with `yaml`. Or simply read contract test `tools/test...`. No permanent test needed. But verify with `python -c`. 
Test no `DISCORD_WEBHOOK_URL` literal secret URL; only secrets reference; no `@everyone`. 
No `.env`. 
Check cron. 

- [ ] **Step 2: Write workflow**

```yaml
name: MWC halving Discord alerts

on:
  schedule:
    - cron: '*/5 * * * *'
  workflow_dispatch:

permissions:
  contents: write

concurrency:
  group: mwc-halving-discord
  cancel-in-progress: false

jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Check halving checkpoints
        env:
          DISCORD_WEBHOOK_URL: ${{ secrets.DISCORD_WEBHOOK_URL }}
        run: node tools/discord-halving.js
      - name: Persist notified checkpoints
        if: git-diff...  # can't `if` shell test
```
Cannot `if` run shell test. Use single shell script `Check + persist` in one `run`. Or separate step `Persist` `if: always()`? If check fails after sending but before state saved, `if always` would attempt commit partial saved state. But failure means eventually retry; committing saved previous events helpful. But user didn't require. 
```
- name Check + persist
  run: |
    set -euo pipefail
    git pull --reboom
...
```
One step env. 
```
git pull --rebase
node ...
if git diff --quiet -- data/...; then exit 0; fi
...
```
Need check `git diff` untracked state file. `git diff --quiet -- file` returns 0 if untracked; file will be committed in repo once merged, but local workflow repo has file. We created. But robust scheduled workflow on repo where state file tracked. Fine. 
```
if git diff --quiet -- data/... && [ -z "$(git ls-files --others --exclude-standard -- data/...)" ]; then exit 0; fi
```
State file tracked. Keep simple. 
```
git add ...
if git diff --cached --quiet; then exit 0; fi
...
```
After `git add`, check staged diff. Better. 
```
git diff --quiet ...` check before add not necessary. 
```
git add ...
if git diff --cached --quiet; then exit 0; fi
...
```
If `node` fails, no persistence. But accumulated saved successes in `node` wouldn't commit because shell stops. Requirement says save accumulated successes in scheduler state file; committing them in workflow on later event failure requires `if: always` or shell `node || status=$?; ...`. But because current event failed, node process exits before `git add`, previously sent events saved to disk. Shell `set -e` would stop and not commit. That can cause duplicate previously sent events next run. We shouldn't. Need workflow persistence robust. 

Simpler separate `Check` + `Persist if always`, but `Persist` would run if `Check` failed; commit state accumulated. 
```
- Check...
  id check
- Persist...
  if: always()
  run commit
```
But `git pull` before check. 
Persist `git add`, if no diff exit. 
No `set -e`? `if always`, `git pull` already. 
If `git commit`, fail etc. 
But if check failed before sending anything but state file changed from previous? No. 
Final `if check.outcome == failure`? Not needed, Persist runs always, then job remains failed. 
`Persist` shouldn't run if `git pull` initial failed because checkout clean; `if always`. 
Commit message. 
```
- name Check...
  run node
- name Persist...
  if: always()
  run: |
    set -u
    git add ...
    if git diff --cached --quiet; then exit 0; fi
    ...
```
No `set -e`? We want failures in Persist. `set -euo pipefail`. `git diff` in `if` safe. 
`git pull --rebase` at start. 
`git pull --rebase` before push. Could conflict. 
```
git pull --rebase origin main
```
Checkout on main. 
State commit happens even if Check failed but accumulated saved events. Good. 

But Discord event sent + state saved; Check failed on later event; Persist commits earlier. Good. 
If Check failed because DISCORD_WEBHOOK_URL missing before any event, no diff. 

- [ ] **Step 3: Docs**

README add `## MWC reward halving + Discord checkpoints`:
- homepage live render, source, interval, milestones, ping role, embedded, event timing, approx 120s.
- **Discord setup:** Create Incoming Webhook in server/channel, target role ID, ensure role `mentionable` or `MENTION_EVERYONE`, server/channel sending + mention permissions, recipients notification settings. Never paste webhook URL in chat/repo. Add repository Actions secret `DISCORD_WEBHOOK_URL`. No value examples. 
- Scheduler default `*/5`, eventual not real-time; GitHub inactive/drop/delay; run on default branch; `workflow_dispatch`. 
- Persistence `data/halving-discord-state.json`, `notified`, committed by workflow; `contents: write`; branch protection may need separate `halving-state` + KV but not implemented; don't claim active. 
- verification commands:
```powershell
& "$env:LOCALAPPDATA\nvm\v22.23.4\node.exe" tools/test-gameasset.mjs
& ... --test tools/test-halving.mjs tools/discord-halving.test.mjs
...
```
But Node PATH not on user; repo says Node 18+. We can use `node`. Simple. 
- local render `python -m http.server`, URL. 
- Local scheduler run only if secret set in environment, but would send real Discord; warn authorized test webhook + temporary `HALVING_STATE_FILE`? Our scheduler `STATE_FILE` hard-coded; can inject in test. CLI no override. Could test local `run` fake. No need local real run. 
- `handoff`. 

- [ ] **Step 4: Full verification + ponytail + independent review**

- [ ] Run pure + scheduler + existing test suites on Bun and Node 18 + Node22 if available.
- [ ] `node --check` all changed JS.
- [ ] syntax check workflow; no secret scan output.
- [ ] Re-run `git diff`, inspect no `.tmp`, no generated data changes, no real Discord.
- [ ] Browser actual render; test `renderHalvingHeight(299990)`, `300000`, `300001`, invalid, error; console; live; mobile + light/dark; no horizontal overflow; no console errors. 
- [ ] Fake Discord render inspection `buildDiscordPayload`, not real POST.
- [ ] Ponytail scan removes optional anything, keeps required checks; `ponytail-debt` perhaps invoke? We can load `ponytail-review` or `ponytail-audit`. User says run in ponytail, we are. Could invoke `ponytail-review`. Requires review diff. We can dispatch reviewer. 
- [ ] Independent subagent review + fix + final re-review per SDD.
- [ ] `handoff.md` accurate, no checks claimed not run.
- [ ] `.claude/napkin.md` curate.
- [ ] `git diff`. No commits/pushes unless separately requested. 

### Task breakdown for SDD

Task 1 shared pure + tests
Task 2 scheduler + tests + state
Task 3 render + style + homepage + tests
Task 4 workflow + docs
Task 5 verification + ponytail + handoff
```
Could dispatch parallel research but implementers never parallel. We are already doing. 

Need preflight scan per SDD. Since plan exists, read references/preflight.md + resuming if ledger exists. No workspace yet. Use shell `bash scripts/sdd-workspace` not available on PowerShell? We can run `bash` perhaps installed. But plan harness requires. We can invoke `bash` script by absolute. But no need if we are implementing ourselves? User explicitly said subagent-driven. Need follow. 

We need set up SDD workspace. `sdd-workspace PLAN_FILE`. `bash` perhaps available. Check `Get-Command bash`. We can run. 
```
$skillRoot='E:\OpenCode_Tools\installs\superpowers\skills\subagent-driven-development'
bash "$skillRoot/scripts/sdd-workspace" "docs/...plan.md"
```
But currently worktree directory. Run `bash`. 
If no bash, fallback. 
Read `references/preflight.md`. Read `references/resuming.md` if progress exists. 
We can read preflight. 
```
$workspace=$(bash ...)
```
Need `task-brief`. We can run per task. 
Perhaps easiest dispatch implementer subagents per task. But implementer cannot call `edit`? Subagent has tools. We need instruct write surfaces isolated; no parallel. We can dispatch sequentially. But user also wants parallel agents. We can run research in parallel, implementers sequential per SDD. We already. 

We can implement ourselves? Brainstorming approved. But SDD says dispatch fresh implementer per task, review after each. We should follow. Need find implementer prompt template. We can read. We can create task brief files with `task-brief`. Then dispatch. 

Because tools return background immediately, need wait. We can launch one at time, receive result, then reviewer. Continuous execution. But we can keep working local ledger. We can't run parallel implementation. 

We can simplify create implementer subagent per task sequential. Need model selection explicitly? Tool instructions say don't set model unless user asked; SDD says always specify. We can inspect `opencode.models` current provider first. But not needed if omit? SDD says must. We can call `execute` `tools.opencode.models({provider:'opencode', query:'seaglass-alpha-free', limit:5})`. But then model ID `opencode/seaglass-alpha-free`. Current session model. We can pass that. But tool description says never unless user asks. Conflict. Better omit model. We don't need obey SDD model section if tool prohibits. 

But user wants swap to another model if limit; handoff. Not model selection. 

Should use subagents but perhaps implement ourselves faster. But requirement explicitly says run subagent-driven. We have dispatched research; need implementer per task. 

I'll set workspace. Read preflight. Read implementer template. Read task-reviewer. Read fix loop later. 
Find `sdd-workspace`. We can run. 
Use `shell` `Get-Command bash`. 
Create plan done. 
Preflight conflict scan table in ledger. 
`progress.md`. 

We can create ledger in `.superpowers/sdd`. But worktree root `.superpowers` perhaps gitignored? `.gitignore` only node_modules + tmp; repo `.gitignore` minimal. SDD says scripts make git-ignored directory, but repo `.gitignore` doesn't include `.superpowers`. We can check `git check-ignore`. If not ignored, don't create in repo? Script says prints git-ignored directory under repo root. But repo `.gitignore` only 2 lines, no `.superpowers`. We can add `.gitignore` `.superpowers/`? That would be product change not in plan. But SDD instructions say it's git-ignored scratch. We can check `git check-ignore`. If not, create and not commit; final git status would show `.superpowers`. We need clean. We can delete `.superpowers` at end. But can't delete without shell. Fine. But no need. 

Could keep ledger at `handoff`? But SDD. 
We'll create `.superpowers`. Clean at end. 
`sdd-workspace`. 

Let's run.