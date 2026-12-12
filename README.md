# MWC Block Explorer

Static, dependency-light blockchain explorer for MinersWorldCoin (MWC). Open `index.html`
(or serve the folder with any static web server) and it talks to `https://api.minersworld.org`.

## On-chain game assets (NFTs) from Miners World

The game "Miners World: Onchain Adventures" anchors every in-game item/NFT to the chain with an
OP_RETURN payload (`MWC-GAME-ASSET` protocol). Transaction pages decode these payloads natively:

- **v2 protocol txs** show an "On-chain game asset" banner + a rich vout row (event type, rarity,
  metadata attributes, control UTXO, previous-event links, hash-integrity badge).
- **INLINE payloads** are fully decoded + SHA-256 verified straight off the chain.
- **COMMITMENT payloads** (only a hash fits on chain) are resolved against the game registry:
  `js/gameasset.js` first tries `GET {GAME_API_BASE}/api/assets/tx/{txid}` (public, CORS `*`), and
  when the live registry is unreachable from browsers — e.g. the game server has no TLS yet, so an
  HTTPS page can't fetch plain HTTP (mixed content) — it falls back to **`data/game-assets.json`**,
  a snapshot published by `tools/build-game-assets.mjs`. Both paths return the canonical body incl.
  `bodyHex`, and the page **re-derives the SHA-256 commitment itself** and badges the asset
  "✔ commitment verified" (or "⚠ mismatch"). Nothing is displayed as verified that isn't re-checked
  against this transaction's own OP_RETURN hash — a stale or forged snapshot can never fake an asset.
- **Legacy v1 JSON anchors** (`{"v":1,"a":"MWC1-…"}`) still decode.

Keeping the snapshot fresh (no TLS needed — the builder talks plain HTTP server-side):

```bash
node tools/build-game-assets.mjs                    # incremental scan + refresh (state: data/.game-assets-state.json)
node tools/build-game-assets.mjs --start 222000     # first full backfill from a height
node tools/build-game-assets.mjs --txid <hex>       # force-include/refresh one transaction
```

`.github/workflows/game-assets.yml` runs it every 30 minutes and publishes the snapshot + state to
the single-commit `game-assets-data` branch (same policy as the richlist). The page loads the
snapshot same-origin first, then the branch's raw URL. Once the game server gets TLS and
`GAME_API_BASE` points at it, live lookups take over automatically and the snapshot becomes the
fallback.

`GAME_API_BASE` in `js/config.js` must be an **HTTPS** origin (or left pointing where TLS will
terminate) — browsers silently block `http://` subresources on an HTTPS page.

Tests (no dependencies, Node 18+):

```bash
node tools/test-gameasset.mjs           # unit tests incl. live chain fixtures + snapshot fallback
node tools/integration-gameasset.mjs    # live chain + live registry end-to-end
```

## MWC reward halving + Discord checkpoints

The existing home page shows a live **MWC reward-halving countdown** on mainnet MWC. It reads `GET https://api.minersworld.org/info`, uses `result.blocks`, and counts toward every **300,000-block** halving. The time remaining is approximate at MWC's **120-second target block time**, not a guaranteed wall-clock timestamp. Invalid chain data and API errors are shown instead of `0`. Testnet shows a mainnet-only message.

Discord checkpoints are sent when blocks remaining before halving reaches **50,000**, **25,000**, **10,000**, **5,000**, **1,000**, **500**, **100**, **10**, or **0 (the halving block)**. Each event is an embedded Discord message pinging role **`1467596681989193790`**; no other mentions are allowed. When the halving block itself is reached, the embed also shows the **next halving block** and estimated time to it (all 64 halvings occur every 300,000 blocks). The webhook secret is read only from **`DISCORD_WEBHOOK_URL`** and must never be committed.

### Discord + GitHub Actions setup

1. In Discord, create an **Incoming Webhook** for the intended server/channel. Do not paste its URL into chat, source, logs, or workflow YAML.
2. Ensure role `1467596681989193790` exists, is **mentionable** (or permits bot mentions), and that the webhook can mention roles and send embeds. The webhook user needs permission in the channel; recipients can adjust their own Discord notification preferences.
3. Add the webhook URL as a GitHub repository **Actions secret named `DISCORD_WEBHOOK_URL`**. Scheduled checks run on `main`, so enable the workflow there. Branch protection may require a separate approved persistence strategy; this workflow does not weaken it.
4. `.github/workflows/halving-discord.yml` runs every **five minutes** (`*/5 * * * *`) and supports **Run workflow** (`workflow_dispatch`). GitHub schedules can be delayed or dropped and this is not exact real-time delivery; its five-minute minimum does not guarantee checkpoint-time delivery. Inactive-repo scheduling restrictions also apply.

Durable state is `data/halving-discord-state.json`, shape `{ "version": 1, "notified": [] }`. Event keys are `targetHeight:milestone`, where milestone is `50000`, `25000`, `10000`, `5000`, `1000`, `500`, `100`, `10`, or `halving`. An event is appended only after Discord confirms creation; later saves retain earlier keys. Successfully delivered keys in a run are saved even if a later checkpoint fails. The workflow commits changed state to `main`, uses `concurrency`, rebases, and only pushes if changed. Runs recover currently due unsent checkpoints in the current halving; saved keys are not replayed, older halvings are not retroactively emitted, and block `0` emits nothing.

**Reliability:** delivery + persistence is at-least-once, not exactly-once. Discord `429`, `5xx`, timeouts, other request failures, invalid Discord responses, scheduler outages, and failed state persistence leave events for a later check. An event can be posted but its key not saved if Discord accepted it and persistence then failed; a later check can repost it. There is no in-run `Retry-After` / `retry_after`, exponential retry, or claim of guaranteed delivery. No webhook secret or Discord payload secret is added to repo state.

### Verify

```bash
node tools/test-gameasset.mjs
node --test tools/test-halving.mjs tools/discord-halving.test.mjs tools/test-display-halving.mjs tools/test-display-home-halving.mjs
node --check js/halving.js
node --check js/displayHalving.js
node --check tools/discord-halving.js
```

Serve the unchanged static site with `python -m http.server`, open `http://127.0.0.1:8000`, and check the **MWC reward halving** card on mainnet, approximate countdown, progress, invalid/API-error states, light/dark, responsive layout, and console. Shared `formatDuration(0) === '0s'`, local countdown `left===0` shows `Waiting for halving block…`, and **`Halving block reached`** requires actual `remainingBlocks === 0`, not only the local estimate reaching zero. Unit tests inject fake API/Discord responses; no real Discord message is sent. A real test POST requires explicitly authorized test-webhook access.

### Test a real Discord alert

To verify the end-to-end Discord delivery before relying on scheduled runs:

1. Add the webhook URL as a GitHub repository **Actions secret named `DISCORD_WEBHOOK_URL`** (see setup above).
2. Go to the **Actions** tab → **MWC halving Discord alerts** → **Run workflow** → select the `mwc-halving-discord` branch → **Run workflow**.
3. To force a test alert regardless of the current block height, run the workflow with the repository variable **`FORCE_TEST_ALERT=1`** (or set it as a repository secret). This sends a `MWC halving block reached` embed at block `300000` to your webhook.
4. Confirm the embed appears in your Discord channel, then merge `mwc-halving-discord` into `main` so scheduled `*/5 * * * *` checks run on the default branch.


## What changed in this version
- New design system in `css/style.css` (tokens for dark/light, one accent colour, Inter + JetBrains Mono)
- Cleaner navigation (Wallets / Network / Ecosystem / API), network switcher pill, theme toggle that
  respects system preference *and* a saved choice
- Home: live stat tiles (height, hashrate, difficulty, supply, avg block time), themed chart,
  "x min ago" ages, loading skeletons, highlight on new blocks, polling only while the home page is visible
- Block / transaction / address pages rebuilt as key-value cards with copy buttons, prev/next block
  arrows, confirmation badges, balance summary, labelled addresses
- Search: press `/` to focus, transaction-id fallback no longer fails silently
- Security: all API/URL data is HTML-escaped (`esc()` in `js/ui.js`); jQuery 2.1.1 -> 3.7.1;
  Highcharts pinned to 11.4.8
- Bug fixes: input links pointed to `#/tx/...` (a route that doesn't exist) -> `#/transaction/...`;
  coinbase transactions no longer produce `NaN` fees; "load more" buttons used the wrong `this`;
  home page re-downloaded blocks and redrew the chart every 10s even with no new block;
  `loadPeers.js` was being run on the home page; duplicate script includes; manifest icon paths

## Structure
- `index.html` – explorer (hash-routed SPA: `#/block/…`, `#/transaction/…`, `#/address/…`, `#/height/…`)
- `js/ui.js` – shared helpers (escaping, number formatting, copy/QR handlers)
- `js/display*.js` – one renderer per page/section
- `css/style.css` – everything visual; other pages (`peers.html`, `webwallet.html`, …) share it

## Richlist
`richlist.html` shows the top addresses by balance. The explorer API has no "all balances" endpoint, so a
small script builds a snapshot by replaying the chain through the existing API (no dependencies, Node 18+):

```bash
node tools/build-richlist.js --estimate   # count transactions + estimate how long the first run takes
node tools/build-richlist.js              # first run = full crawl (resumable: Ctrl+C is safe, just run it again)
node tools/build-richlist.js --verify 10  # optional: cross-check the top 10 against /balance/<address>
node tools/build-richlist.js --testnet    # testnet snapshot -> data/richlist-testnet.json (page: richlist.html?testnet=1)
```

The first run walks every block and transaction. Later runs only process blocks added since the last run,
so schedule it, for example every 15 minutes:

```cron
*/15 * * * * cd /path/to/explorer && node tools/build-richlist.js >> richlist.log 2>&1
```

Then publish `data/richlist.json` with the site. Useful flags: `--concurrency 6`, `--delay <ms>` (pause between
batches to go easy on the API), `--top 5000` (addresses kept in the file), `--confirmations 10` (stay behind the tip).
`data/.richlist-state.json` is the resume state: keep it on the machine that runs the job, don't publish it.

### Automating the richlist with GitHub Actions
`.github/workflows/richlist.yml` runs `tools/build-richlist.js` every 30 minutes (and on demand from the Actions tab).
Each run restores the saved crawl state, processes only new blocks, and force-pushes `richlist.json` + the state to a
single-commit `richlist-data` branch, so the repository never accumulates snapshot history. `richlist.html` loads
`https://raw.githubusercontent.com/Miners-World-Coin-MWC/explorer/richlist-data/richlist.json` first (derived automatically on `*.github.io`;
otherwise edit `REMOTE_URL` in `js/richlist.js`) and falls back to `data/richlist.json`.

Setup is just uploading the project (including the `.github` folder and, if you already ran the crawl locally, the `data` folder,
which holds the resume file `data/.richlist-state.json`). The workflow starts by itself and continues from that file; if it is
absent it simply does the first crawl itself.

The first crawl, if the workflow has to do it, runs in chunks of up to 330 minutes per run.

## Mining pool stats
`pools.html` shows which pools and miners are finding blocks. There are no pool APIs and no database: the builder reads the
coinbase transaction of each block through the existing API and records which address received the block reward.

It keeps two things in `poolstats.json`: a rolling window of the most recent blocks (default 2000) and an all-time tally per
reward address covering every block back to the genesis block. The recent blocks are read first, then the history is filled in
backwards; it can be stopped and resumed at any time.

```bash
node tools/build-poolstats.js                 # recent blocks first (minutes), then the whole history (hours); later runs only add new blocks
node tools/build-poolstats.js --skip-history  # recent window only
node tools/build-poolstats.js --window 5000   # keep a longer recent window
```

`.github/workflows/poolstats.yml` runs it every 30 minutes (in 22-minute slices, so the history scan simply continues over several
runs) and publishes `poolstats.json` to a single-commit `poolstats-data` branch (separate from the richlist branch). The page reads it
from there (URL derived automatically on `*.github.io`, otherwise edit `REMOTE_URL` in `js/pools.js`) and falls back to
`data/poolstats.json`. To skip the wait, run the script once on your own machine and upload `data/poolstats.json` in the repo's
`data` folder: the workflow continues from whichever copy has scanned the most blocks.

Naming pools: edit `data/pools.json`.
- `pools` maps a reward address to a pool name (and optional website). Several addresses can share one name and are shown as one row.
- `ignore` lists fee addresses that every coinbase pays (dev fee etc.) so they are never mistaken for the miner.
Addresses with no name show as "Unlabelled" on the page; address labels from `js/addressLabels.js` are used as a fallback.
Name changes apply to the whole history immediately because names are looked up when the page renders.
