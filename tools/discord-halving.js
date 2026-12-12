'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const H = require('../js/halving.js');

const API_INFO_URL = 'https://api.minersworld.org/info';
const STATE_FILE = 'data/halving-discord-state.json';
const REQUEST_TIMEOUT_MS = 15000;
const USER_AGENT = 'MWC-Halving-Bot (https://minersworld.org,1.0.0)';
const WEBHOOK_URL_ENV = 'DISCORD_WEBHOOK_URL';

function safeFetchOptions(options) {
    return Object.assign({}, options, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

async function fetchCurrentHeight(fetchImpl = fetch) {
    let response;
    try {
        response = await fetchImpl(API_INFO_URL, safeFetchOptions({ method: 'GET', headers: { 'User-Agent': USER_AGENT } }));
    } catch {
        throw new TypeError('MWC API request failed');
    }
    if (!response || response.ok !== true) throw new TypeError('MWC API returned an unsuccessful response');

    let data;
    try { data = await response.json(); } catch { throw new TypeError('MWC API returned malformed JSON'); }
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        data.error != null || !data.result || typeof data.result !== 'object') {
        throw new TypeError('MWC API returned an invalid response');
    }

    try { return H.validateHeight(data.result.blocks); } catch { throw new TypeError('MWC API returned an invalid block height'); }
}

async function postDiscord(payload, webhookUrl, fetchImpl = fetch) {
    if (typeof webhookUrl !== 'string' || webhookUrl.trim() === '') throw new TypeError('DISCORD_WEBHOOK_URL is required');

    let endpoint;
    try {
        endpoint = new URL(webhookUrl);
        if (endpoint.protocol !== 'https:') throw new Error('protocol');
    } catch {
        throw new TypeError('DISCORD_WEBHOOK_URL must be a valid HTTPS URL');
    }
    endpoint.searchParams.set('wait', 'true');

    let response;
    try {
        response = await fetchImpl(endpoint.toString(), safeFetchOptions({
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
            body: JSON.stringify(payload),
        }));
    } catch {
        throw new TypeError('Discord webhook request failed');
    }
    if (!response || response.ok !== true) throw new TypeError('Discord webhook returned HTTP ' + (response && Number.isInteger(response.status) ? response.status : 'error'));

    let body;
    try { body = await response.json(); } catch { throw new TypeError('Discord webhook returned malformed JSON'); }
    if (!body || typeof body !== 'object' || typeof body.id !== 'string' || body.id === '') throw new TypeError('Discord webhook did not confirm message creation');
}

function validateState(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1 || !Array.isArray(value.notified)) {
        throw new TypeError('invalid halving state');
    }
    for (const key of value.notified) if (typeof key !== 'string' || key === '') throw new TypeError('invalid halving event key');
    return { version: 1, notified: value.notified.slice() };
}

async function readState(stateFile = STATE_FILE) {
    let raw;
    try { raw = await fs.promises.readFile(stateFile, 'utf8'); } catch (error) {
        if (error && error.code === 'ENOENT') return { version: 1, notified: [] };
        throw error;
    }
    let parsed;
    try { parsed = JSON.parse(raw); } catch { throw new TypeError('halving state contains malformed JSON'); }
    return validateState(parsed);
}

async function writeState(stateFile, state) {
    const checked = validateState(state);
    // Unique temp name per write so concurrent runs never collide on a shared
    // `.tmp` file; atomic rename then publishes the merged state.
    const tmpFile = stateFile + '.tmp-' + process.pid + '-' + crypto.randomBytes(8).toString('hex');
    await fs.promises.mkdir(path.dirname(stateFile), { recursive: true });
    try {
        await fs.promises.writeFile(tmpFile, JSON.stringify(checked, null, 2) + '\n', 'utf8');
        await fs.promises.rename(tmpFile, stateFile);
    } catch (error) {
        try { await fs.promises.unlink(tmpFile); } catch { /* temporary file may not exist */ }
        throw error;
    }
}

// Serializes concurrent run() calls within this process so two callers cannot
// read the same state, post the same checkpoint, and overwrite each other's
// persisted keys. Cross-process runs (separate workflow invocations) are
// serialized by the GitHub Actions concurrency group.
const runLocks = new Map();

function drainLock(lock) {
    if (lock.busy || lock.queue.length === 0) return;
    const item = lock.queue.shift();
    lock.busy = true;
    Promise.resolve().then(() => item.task()).then(item.resolve, item.reject).finally(() => {
        lock.busy = false;
        drainLock(lock);
    });
}

async function withRunLock(stateFile, task) {
    let lock = runLocks.get(stateFile);
    if (!lock) { lock = { busy: false, queue: [] }; runLocks.set(stateFile, lock); }
    if (!lock.busy) {
        lock.busy = true;
        try { return await task(); }
        finally {
            lock.busy = false;
            drainLock(lock);
        }
    }
    return new Promise((resolve, reject) => {
        lock.queue.push({ resolve, reject, task });
    });
}

const FORCE_TEST_ALERT_ENV = 'FORCE_TEST_ALERT';
const FORCE_TEST_HEIGHT = 300000;
const FORCE_TEST_EVENT_KEY = FORCE_TEST_HEIGHT + ':halving';

async function run(options = {}) {
    const fetchImpl = options.fetchImpl || fetch;
    const stateFile = options.stateFile || STATE_FILE;
    const webhookUrl = options.webhookUrl === undefined ? process.env[WEBHOOK_URL_ENV] : options.webhookUrl;
    const now = options.now || (() => new Date().toISOString());
    const forceTest = options.forceTest === undefined
        ? process.env[FORCE_TEST_ALERT_ENV] === '1' || process.env[FORCE_TEST_ALERT_ENV] === 'true'
        : options.forceTest;

    return withRunLock(stateFile, async () => {
        let currentHeight;
        if (forceTest) {
            currentHeight = H.validateHeight(FORCE_TEST_HEIGHT);
        } else if (options.currentHeight === undefined) {
            currentHeight = await fetchCurrentHeight(fetchImpl);
        } else {
            currentHeight = H.validateHeight(options.currentHeight);
        }

        const state = await readState(stateFile);
        const notified = new Set(state.notified);
        let due = H.getDueAlerts(currentHeight, Array.from(notified));
        const sent = [];

        if (forceTest) {
            due = [{ kind: 'halving', targetHeight: FORCE_TEST_HEIGHT, milestoneKey: 'halving',
                milestone: null, currentHeight: FORCE_TEST_HEIGHT, blocksRemaining: 0,
                key: H.eventKey(FORCE_TEST_HEIGHT, 'halving') }];
        }

        if (due.length === 0) return { sent, skipped: [] };
        if (typeof webhookUrl !== 'string' || webhookUrl.trim() === '') throw new TypeError(WEBHOOK_URL_ENV + ' is required when checkpoints are due');

        for (const event of due) {
            // Re-read latest state and re-filter: a concurrent run may already
            // have persisted this key since `due` was computed.
            const latest = await readState(stateFile);
            if (new Set(latest.notified).has(event.key)) continue;

            const payload = H.buildDiscordPayload(event, now());
            await postDiscord(payload, webhookUrl, fetchImpl);

            // Persist only after Discord confirms creation. Merge with the
            // latest state so keys added by a concurrent run are not lost.
            const merged = new Set([...latest.notified, event.key]);
            await writeState(stateFile, { version: 1, notified: Array.from(merged) });
            sent.push(event.key);
        }
        return { sent, skipped: [] };
    });
}

async function main() {
    try { await run(); } catch (error) {
        console.error('MWC halving check failed:', error && error.message ? error.message : 'unknown error');
        process.exitCode = 1;
    }
}

if (require.main === module) main();

module.exports = { API_INFO_URL, STATE_FILE, REQUEST_TIMEOUT_MS, fetchCurrentHeight, readState, writeState, postDiscord, run, main };
