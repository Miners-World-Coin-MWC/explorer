# MWC halving countdown + Discord alerts — short design

## Intent and why

Make MinersWorldCoin’s next reward halving visible on the existing explorer and send reliable advance warnings to Discord. The current static home page has live chain stats but no halving calculation; the linked Sugarchain countdown uses Sugarchain’s five-second blocks and 12.5M interval, and its local `n` advancement is ineffective. MWC needs its own verified **300,000-block**, **120-second-target** schedule. The source reference’s MIT license permits adaptation, but Sugarchain-specific pricing, reward scaling, timing constants, and logic will not be copied.

## Goals

1. Live home-page countdown for the next MWC reward halving.
2. Show current height, halving block, blocks remaining, progress, estimated time remaining, and halving interval.
3. Estimate time using **120 seconds per block**, clearly labeled approximate; actual chain time varies.
4. Discord incoming-webhook embeds to role `1467596681989193790`.
5. Alerts at **10,000**, **5,000**, **1,000**, **500**, **100**, **10** blocks remaining and at the **halving block**.
6. Mainnet MWC only; API `https://api.minersworld.org`, current height `GET /info` → `result.blocks`.
7. No duplicate alert for the same `targetHeight + milestone`; event keys are retained per halving.
8. Scheduled GitHub Actions checks every five minutes (GitHub’s shortest scheduled interval), plus manual `workflow_dispatch`; `schedule` also requires the workflow on the default branch and does not run in inactive repos. Scheduler cadence does not need exact block-time alignment because checks recover missed checkpoints and detect completed halvings.
9. Keep working render, existing tests, responsive layout, light/dark theme, accessibility, and current API error handling.
10. `handoff.md`, `.claude/napkin.md`, tests, README/usage notes, and verification records remain current.

## Non-goals / anti-goals

- No testnet, other coins, additional halving milestones, countdown for individual blocks’ rewards, reward-amount claims, price/market data, or reward-calendar changes.
- No Discord bot, incoming Discord-side webhook creation, channel administration, `@everyone`, `@here`, user mentions, or unrelated mentions; only the requested role is allowed.
- No secrets, webhook URLs, tokens, or private configuration in repo, tests, logs, commits, or `handoff.md`.
- No new dependency, framework, external countdown widget, redesign, or replacement of existing explorer polling.
- No guarantee of exact real-time Discord delivery; GitHub scheduling can be delayed/dropped. No claim of real Discord delivery unless an authorized test webhook is supplied and verified.
- No test-triggered production webhook calls; unit tests inject fakes.
- No unrelated cleanup or “fix what’s not working” outside relevant currently observed failures; ponytail removes unnecessary additions, not unrelated repo defects.

## Constraints

### Verified project / chain constraints

- Repo is static HTML/CSS/JS on GitHub Pages; any scheduler must run outside the page.
- Existing home page `displayHome()` receives `result.blocks`; renderer must not show testnet data or fake zero when API data is absent/invalid.
- Existing router calls `displayHome()` on home-page route changes; home-page polling also refreshes periodically. Halving renderer reuses existing API/helper/styles where practical.
- `networksConfigs.MWC.api = https://api.minersworld.org`; optional testnet must not affect this feature.
- MWC core: `nSubsidyHalvingInterval = 300000`; `halvings = nHeight / 300000`; first halving `nHeight = 300000`; target spacing `120`.
- Official `result.reward` integer is not needed.
- Escape any rendered values; prefer jQuery `.text()` / `.css()`. Discord JSON is data, not HTML; `allowed_mentions` is restricted.
- Existing style uses current `--accent`, `--bg-card`, `--bg-elev`, `--border-soft`, `--text-main`, `--text-muted`, `--font-mono`, light/dark tokens; `fmtNum()` for integers. No hard-coded second visual system.
- Existing `test-gameasset` must remain green; currently **41/41** via Bun because Node/npm are unavailable locally.
- Repo currently has no test script. Bun 1.4.4 is local; scheduled CI will use Node 22.
- Check PowerShell commands carefully; no `grep`, `node`, or `npm` on local `PATH`.

### Precise halving math

```text
N = 300000
h = current chain tip height, nonnegative safe integer

position  = h % N
remaining = position == 0 ? 0 : N - position
target    = h + remaining       // current halving height at h % N == 0, else next
cycle     = floor(h / N)
progress  = position / N
isHalving = position == 0 && h > 0
```

- `remaining=10` at `h=299990`, target `300000`; `remaining=0`, `isHalving=true` at `h=300000`; `remaining=299999`, target `600000` at `h=300001`.
- Halving event uses `lastCompletedHalvingHeight = floor(h / N) * N`, emitted if `lastCompletedHalvingHeight > 0`, `eventKey` is unsent, and `h >= lastCompletedHalvingHeight`. At `h=300000`, `lastCompletedHalvingHeight=300000`; at `h=300001`, it remains `300000`. The payload identifies `targetHeight=lastCompletedHalvingHeight`; `currentHeight` is actual check height. At `h=300000`, emit only unsent `halving`, not re-emit all earlier thresholds. `renderHalvingHeight` uses `remaining=0,isHalving=true` only at `h % N == 0`, separately from scheduler event recovery.
- Genesis `h=0` does not emit a halving event; first halving is `300000`. `remaining=0` at `h=0` renders “Halving block reached” only if product wants it; scheduler suppresses event at genesis. Renderer can show currently at a halving checkpoint without emitting Discord.
- Approaching alerts are only evaluated when `remaining > 0`. Condition `remaining <= milestone`, persisted by `eventKey`, makes late checks safe.
- Event key `${targetHeight}:${milestoneKey}` where `milestoneKey` is `10000`, `5000`, `1000`, `500`, `100`, `10`, or `halving`. Retain all keys; no need pruning because there are at most seven per halving.
- If renderer sees `remaining=0`, show `Halving block reached`; after `h` advances, count toward `target=h + remaining`, with `remaining` recomputed for current `h`.
- Invalid `h`: reject negative, fractional, non-number, unsafe integer, `NaN`, infinity; render error, do not silently convert invalid API to `0`.
- Estimated seconds `remaining * 120`; `formatDuration(seconds)` returns `0`, seconds/minutes/hours/days with padded components and correct singular/plural or a compact `Dd HH:mm:ss`. Discord uses same formatting.
- `renderTick()` counts local elapsed time between API refreshes but recalibrates whenever `renderHalvingHeight(validHeight)` receives chain data; it never claims an exact block timestamp. Clamp displayed remaining time at `0`. Stop local rendering cleanly when halving is reached until chain data advances.

### Discord payload

```js
{
  content: "<@&1467596681989193790>",
  embeds: [{
    title: kind === "halving"
      ? "MWC halving block reached"
      : `MWC halving in ${blocksRemaining} blocks`,
    description: kind === "halving"
      ? `Block **${currentHeight}** is a 300,000-block reward-halving checkpoint.`
      : `Current block **${currentHeight}**. Block **${targetHeight}** is **${blocksRemaining}** blocks away. ` +
        `**${milestone}**-block checkpoint reached.`,
    color: 0xF5A524,
    fields: [
      { name: "Current block", value: String(currentHeight), inline: true },
      { name: "Halving block", value: String(targetHeight), inline: true },
      { name: "Blocks remaining", value: String(blocksRemaining), inline: true },
      { name: "Checkpoint", value: kind === "halving" ? "Halving block" : `${milestone} blocks remaining`, inline: true },
      { name: "Estimated time remaining", value: kind === "halving" ? "Halving block reached" : `${formatDuration(blocksRemaining * 120)} (at 120s/block)`, inline: false }
    ],
    timestamp: new Date().toISOString(),
    footer: { text: "MinersWorldCoin · api.minersworld.org" }
  }],
  allowed_mentions: {
    parse: [],
    roles: ["1467596681989193790"]
  }
}
```

- `milestone` title wording in prose must reflect actual `blocksRemaining`, which can be lower when a check is late; field says which checkpoint fired. The core condition remains `remaining <= milestone`.
- `content` supplies actual Discord mention; embed-only content does not reliably ping.
- `allowed_mentions.parse=[]` + `roles=[requestedRoleId]` permits only the requested role.
- No secrets are embedded. No HTML escaping is substituted for Discord `allowed_mentions`.
- Optional `username`, `avatar_url`, `embed.url`, `embed.author`, `embed.thumbnail`, extra fields, reactions, and `@` mentions are not added.
- Keep all embed strings within Discord limits; these generated values are small. No external/untrusted API strings are inserted except numeric height. API data has no authority or instruction effect.

### Scheduler + persistence

**Chosen: GitHub Actions scheduled workflow + persistent repo state on `main`.**

Rationale / tradeoffs: smallest addition for this static repo; no server; one runner; no cache-only data loss; simple repo secret. GitHub’s scheduler is not real-time. Persistent checks recover events after delayed runs. State commits to `main` trigger repo processing and require write permission; conflicts must be retried. A separate `halving-state` branch or external KV is a production hardening alternative, not extra scope unless approved.

Workflow:

```yaml
name: MWC halving Discord alerts
on:
  schedule:
    - cron: "*/5 * * * *"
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
      - run: node tools/discord-halving.js
        env:
          DISCORD_WEBHOOK_URL: ${{ secrets.DISCORD_WEBHOOK_URL }}
      - name: Persist notified checkpoints
        if: git diff --quiet data/halving-discord-state.json == false  # conceptual; implement shell test
        run: ...
```

Conceptual YAML `if` above is not final; implementation uses a shell `if git diff --quiet …; then … fi`.

- Before scanning, `git pull --rebase` or checkout current `main`; concurrency prevents overlapping runs in this workflow only.
- State file `data/halving-discord-state.json`, shape `{ "version": 1, "notified": ["300000:10000", …], "updatedAt": "…" }`. `notified` is the required state; `updatedAt` optional and not needed. Start `{ "version":1, "notified":[] }`; **missed-alert policy on first run:** all currently due unsent checkpoints for current halving with `remaining <= milestone` are eligible and will fire once, unless user chooses future-only. Confirm before implementation. Recommendation preserves no-skipped checks but can replay old checkpoints on a fresh scheduler.
- **Scaling scheduler constraints** in the accepted design: one runner checks current height only; it does not infer historical thresholds except via `remaining <= milestone` for current halving. Alerts for checkpoints passed in earlier halvings are not retroactively sent. Corrupt/missing state handling must not silently reset and spam; missing initial state starts empty; malformed state fails closed. Recommendation pending user confirmation.
- **Atomic state:** write temp + rename after each successfully accepted Discord POST; save earlier events before attempting later events; on error, persist accumulated successes if possible and fail workflow. Mark event only after Discord returns `response.ok`. Discord incoming webhooks normally return `204`; `?wait=true` can request confirmation of created message. No claim of exactly-once across a crash between Discord accepting a POST and state persistence; persistent state prevents repeats on ordinary reruns, but that crash can duplicate. Requirement does not force distributed transactional exactly-once.
- **Failure/retry:** no mark on network error, `429`, or `5xx`; next scheduled run retries while `remaining <= milestone`. Honor `retry_after` / `Retry-After` for in-run retries only if implemented; otherwise rely on later runs. Bounded timeouts (15s); failure exits nonzero with a safe error (never log webhook URL). No failure should mark event sent. API `/info` errors leave all events untouched.
- **Webhook URL:** repository secret `DISCORD_WEBHOOK_URL`; scheduler checks presence and exits nonzero without printing its value. Do not add it to `.env`, README examples containing a real URL, GitHub Actions logs, or `handoff.md`. Role ID is not a secret but comes from user; hard-code requested ID or read `DISCORD_ROLE_ID` default `1467596681989193790`. Recommendation: hard-code requested role ID; expose only `DISCORD_WEBHOOK_URL`.
- **State commit:** `git add data/halving-discord-state.json`; `git diff --cached`; commit only if changed; `git pull --rebase`; retry a bounded number of times on concurrent `main` update; push. If state commit push fails after Discord POST, report duplicate risk; do not falsely claim delivery + persistence. State commit requires repo permissions / branch protection allowing Actions pushes. If `main` forbids it, stop and ask for separate state branch/KV rather than weakening branch protection.

### Minimal implementation

```text
js/halving.js
  constants + validateHeight + getHalving + getDueAlerts + eventKey + formatDuration + buildDiscordPayload
  browser global + optional CommonJS export; no bundler

js/displayHalving.js
  renderHalvingHeight(validHeight)
  renderHalvingError(message)
  renderTick()
  one-second local countdown + periodic API rendering reuses existing displayHome refresh
  no polling added if displayHome already refreshes
  only render when mainnet MWC selected

index.html
  halving-card inserted after stat-grid on homepage
  scripts js/halving.js + js/displayHalving.js after existing helpers
  current copy / initial loading state; no injected untrusted content

css/style.css
  small .halving-card grid/progress rules using existing tokens; responsive + reduced motion

js/displayHome.js
  after valid mainnet height, renderHalvingHeight(height)
  on API error renderHalvingError(...); no global behavior changes

tools/discord-halving.js
  fetch MWC /info with timeout + response validation
  read/validate persistent state
  compute getDueAlerts(height, notified)
  POST Discord JSON per event
  append eventKey + save only on success
  export pure/testable functions; `main()` runs when invoked
  no test framework; `node:test` + assert in tools/discord-halving.test.mjs OR Bun test locally

.github/workflows/halving-discord.yml
  schedule + dispatch + concurrency + Node 22 + secret + state persistence

data/halving-discord-state.json
  {version:1,notified:[]}; tracked, never seeded with fake sent events

README.md
  short webhook secret setup + scheduler + render + verification; no real webhook URL
```

Keep scope minimal: no abstractions beyond shared pure math, no optional configuration nobody requested. Reuse `networkInfo()` for web height when mainnet; scheduler uses hard-coded mainnet API. Reuse `fmtNum`, existing `.card`, `.stat-tile`, responsive layout, current theme. No `esc()` needed for `.text()`, but required if any HTML string is ever introduced.

## Live render

```text
┌──────────────────────────────────────────────────────────────────┐
│ MWC reward halving                         every 300,000 blocks  │
│                                                                  │
│ blocks remaining             current block       halving block   │
│ 57,562                       242,438             300,000          │
│                                                                  │
│ D Days  HH:MM:SS remaining · estimated at 120s/block             │
│ [===========>                                      ] 80.8%       │
│                                                                  │
│ Checkpoints: 10k · 5k · 1k · 500 · 100 · 10 · halving           │
│ Live source: api.minersworld.org                                 │
└──────────────────────────────────────────────────────────────────┘
```

- Card inserted on existing homepage; separate `halving.html` and duplicate API polling are not needed.
- Status values start “Loading chain data…”; API error says unavailable, never `0`.
- `aria-live="polite"`, `aria-atomic`, `role="timer"`, descriptive `aria-label`; progress has accessible current value/text. Visual progress bar is decorative if text conveys it.
- `renderHalvingHeight` validates height; `renderTick` updates only when halving-card exists/visible.
- On halving `remaining=0`, show `Halving block reached`, full/zero progress accordingly, and `isHalving`; next halving display after chain advances.
- Poll API 10–30s (reuse home 10s); tick displayed time 1s; recalibrate on each valid height. Re-render integer `fmtNum`.
- `prefers-reduced-motion`: no animation needed; progress changes are value updates, not flashing. Light/dark uses tokens. Layout single column on narrow screens; `min-width:0`, readable monospace numeric text, no fixed overflow.

## Approaches considered

1. **GitHub Actions scheduled workflow — chosen.**
   No server; repo-local; persistent event keys; threshold-crossing recovers delayed checks. Schedule not real-time; persistence requires repo write or separate state.
2. **Self-hosted always-on poller.**
   More precise cadence; persistent local/SQLite state; requires server operations. Rejected for minimal repo change.
3. **Cloudflare Worker + KV + cron.**
   Strong production reliability and persistence; separate cloud service/config; rejected for smallest change.
4. **Static render only.**
   Satisfies live display but not Discord; rejected.
5. **Copy Sugarchain page and replace constants.**
   Would retain broken `n`, wrong five-second timing, hardcoded `+691200`, wrong reward scaling, and no webhook; rejected.
6. **Discord-only scheduler, no web render.**
   Meets alerts but not live render; rejected.

## Builder calls / decisions

- Scheduling: GitHub Actions (user-selected).
- Persistence: repo-persisted notified keys on `main`, simplest; separate `halving-state` branch or external KV preferred if `main` is protected. This sub-choice needs approval before implementation.
- Render placement: existing homepage.
- Estimated time: verified fixed `120` target blocks/second relationship, i.e. `remaining * 120`, labeled approximate; no live measured-rate complexity.
- Embed color `0xF5A524`, titles/fields as above; current MWC palette retained.
- Ping role only; `parse=[]`; requested role `1467596681989193790`.
- Scope mainnet; no testnet.
- Cron every five minutes (GitHub minimum); conditional sending makes reduced cadence safe for eventual delivery, not exact real-time.
- `DISCORD_WEBHOOK_URL` secret name.
- Send currently due unsent checkpoints on scheduler recovery; confirm missed-alert policy.
- No block `0` Discord event.
- Failure handling: retry on later runs for unsent events; API failure changes nothing; state corruption fails closed; no exactly-once claim.

## Required tests

### Pure halving

- `h=0`, `1`, `299989`, `299990`, `299991`, `299999`, `300000`, `300001`, `599999`, `600000`, `600001`; test `remaining`, `target`, `progress`, `cycle`.
- Exact boundaries `h=299990` `remaining=10`, `h=299995` `remaining=5`, `h=299999` `remaining=1`, `h=300000` `isHalving`, `h=300001` target `600000`. Wait `h=299995` does not align `5000`; separate checkpoints:
  - `h = 300000 - 10000 = 290000` `remaining=10000`
  - `h = 300000 - 5000 = 295000` `remaining=5000`
  - `h = 300000 - 1000 = 299000` `remaining=1000`
  - `h = 300000 - 500 = 299500` `remaining=500`
  - `h = 300000 - 100 = 299900` `remaining=100`
  - `h = 300000 - 10 = 299990` `remaining=10`
- `remaining=0`, `isHalving`, `target`, `cycle`; next cycle at `600000`.
- Milestones each fires when `remaining === milestone`, and late check `remaining === milestone - 1` only if `remaining <= milestone`; no early trigger at `remaining=milestone+1`.
- No approaching alert at `remaining=0`; separate halving only; no block-0 halving; no event for `remaining > 10000`; event keys unique; keys retained per target; next target not blocked by prior notified keys.
- Event key `targetHeight:milestone`; no event duplicated if called repeatedly with persisted key; events sent for one halving do not suppress later halving.
- Negative, `-1`, `1.5`, `NaN`, `Infinity`, `-Infinity`, `Number.MAX_SAFE_INTEGER + 1`, strings/null/undefined rejected. `Number.MAX_SAFE_INTEGER` validation is allowed but derived target remains safe integer only if input leaves room; simpler reject input if `h + N` cannot remain safe, or calculate target safely. Requirement MWC heights are small; test rejects unsafe `h`, not necessarily `MAX_SAFE_INTEGER`. `h=MAX_SAFE_INTEGER` would make target unsafe if naïve; reject if no next halving can be represented safely.
- `formatDuration(0)`, `1`, `59`, `60`, `61`, `3599`, `3600`, `86400`, `90061`, `remaining*120`; integer seconds; no negative. `formatDuration` input validation.
- `remaining * 120` exact estimate at `remaining=10`, `100`, `10000`, `300000`; no use Sugarchain `5` or `+691200`.
- `buildDiscordPayload` exact title/fields/color/timestamp injection; role `<@&1467596681989193790>`; `allowed_mentions={parse:[],roles:["146…"]}`; no `@everyone`, `@here`, other users/roles; embed + content both; `kind`; actual `blocksRemaining` vs `milestone` not confused; embed field values are strings; no secrets.
- Timestamp injected for deterministic test; `formatDuration` deterministic.
- Render uses `.text`, no HTML injection; invalid height not rendered as `0`; error message no untrusted HTML; `fmtNum`.
- `renderHalvingHeight(299990)` actual browser shows remaining `10`, target `300000`, `1,000` etc correctly; live render test.
- `renderHalvingHeight(300000)` shows halving reached; `renderHalvingHeight(300001)` counts to `600000`.
- Local tick doesn’t fabricate chain progress; recalibration from API overrides estimate; invalid API leaves error not stale-zero; render timer interval is singleton; no duplicate intervals after router revisit; polling doesn’t call render on testnet; clears/stops if halving-card removed.

### Scheduler

Fake `fetch`, fake `post`, temporary state; no real Discord.

- API `GET https://api.minersworld.org/info`, `result.blocks`; response `error` non-null rejected; `result` missing rejected; `blocks` invalid rejected; network / non-OK / malformed JSON rejected; timeout rejected; no event on API failure.
- `GET /info` current height valid; no use of `reward`, `supply`, `difficulty`, Sugarchain price, testnet, or current reward value.
- `getDueAlerts(h, notified)` returns exactly currently due checkpoints and `halving`, filters persisted keys; inside `remaining <= milestone`; no duplicate; late check sends unsent; old `notified` keys don’t interfere.
- `h=299990` returns `10000?` No, returns `10` only if `10,000` already notified or actual `remaining=10`; at `h=290000`, returns `10000`. Specifically test `h=290000`, `h=295000`, `h=299000`, `h=299500`, `h=299900`, `h=299990`, `h=300000`. Correctly align checkpoints.
- State initial `{version:1,notified:[]}`; `ENOENT` starts empty; malformed JSON fails; invalid shape fails; unknown `version` fails; write atomic; `notified` strings; directory created; failed write doesn’t report success; prior events saved if later event fails; mark only after fake Discord success; `429`, `500`, network, `!response.ok`, malformed response if `?wait=true` requires body leaves unsent; `429` doesn’t burn event; retry on later run; no webhook URL error safe; webhook URL never logged.
- Discord POST `Content-Type`, JSON body, `POST`, `allowed_mentions`, `embeds`, `content`, correct URL secret; no secret in generated payload; `?wait=true` only if verified.
- Running `run()` twice against same persisted state sends no duplicate; run at successive heights sends each checkpoint once; at `300000` after previous checkpoints doesn’t re-send; at `600000` sends `halving` for new `targetHeight`.
- `h=0` no event; `h=300000` emits halving `targetHeight=300000`; `h=600000` emits halving `targetHeight=600000`.
- `updatedAt` if included doesn’t create event duplication; state update committed only when `notified` changed.

### Repo checks

```powershell
bun tools/test-gameasset.mjs
bun test tools/discord-halving.test.mjs   # or node --test with Node installed
git diff --check
git diff
git status --short
```

CI uses `node --test tools/discord-halving.test.mjs`, Bun-compatible syntax where possible. Existing tests not rewritten.

### Live render

Serve repo with `python -m http.server`, open `http://127.0.0.1:8000/#/`, inspect actual home render. Require no console errors; verify live current height, target, remaining, progress, formatted time, updating time, correct `remaining=10` screenshot/render case, halving case if injectable in test, invalid API case, light/dark, mobile/desktop, keyboard, reduced motion, existing homepage blocks/stats/chart not regressed. Browser screenshots are verification only, not repo changes.

### Scheduler verification

- `workflow_dispatch` dry run / local `node tools/discord-halving.js` with no real `DISCORD_WEBHOOK_URL`: payload-level tests only; missing secret fails safely.
- With user-provided test webhook only: send one test event, inspect Discord embed + actual role ping + fields + timestamp + no unwanted mentions; run again same state to verify no duplicate; test one threshold with isolated temporary state if authorized; restore actual scheduler state carefully without marking real events sent falsely.
- Real schedule cannot be verified until workflow is merged to default branch, secret added, GitHub Actions permission allows persistence, API + Discord reachable. Report these as not checked otherwise.
- `handoff.md` updated with files, tests, blockers, exact resume commands; napkin updated with reusable learnings only.

## Approval required

Approve this short design, including **repo-persisted notified keys on `main`** or choose **separate `halving-state` branch / GitHub Actions cache / external KV**, and confirm **missed-alert policy on first run / restored state**. On approval, invoke `writing-plans`, then `subagent-driven-development` with independent pure-math/scheduler, web-render, workflow/docs lanes only where write surfaces are disjoint; implementation lanes touching shared files run sequentially. End with ponytail simplification, independent review, full verification, `handoff.md`, and explicit skipped checks / residual risks.
