'use strict';

const fs = require('node:fs');
const path = require('node:path');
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
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.error != null || !data.result || typeof data.result !== 'object') {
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
    const tempFile = stateFile + '.tmp';
    await fs.promises.mkdir(path.dirname(stateFile), { recursive: true });
    try {
        await fs.promises.writeFile(tempFile, JSON.stringify(checked, null, 2) + '\n', 'utf8');
        await fs.promises.rename(tempFile, stateFile);
    } catch (error) {
        try { await fs.promises.unlink(tempFile); } catch { /* temporary file may not exist */ }
        throw error;
    }
}

async function run(options = {}) {
    const fetchImpl = options.fetchImpl || fetch;
    const stateFile = options.stateFile || STATE_FILE;
    const webhookUrl = options.webhookUrl === undefined ? process.env[WEBHOOK_URL_ENV] : options.webhookUrl;
    const now = options.now || (() => new Date().toISOString());
    const state = await readState(stateFile);
    const notified = new Set(state.notified);
    const currentHeight = options.currentHeight === undefined
        ? await fetchCurrentHeight(fetchImpl)
        : H.validateHeight(options.currentHeight);
    const due = H.getDueAlerts(currentHeight, Array.from(notified));
    const sent = [];

    if (due.length === 0) return { sent, skipped: [] };
    if (typeof webhookUrl !== 'string' || webhookUrl.trim() === '') throw new TypeError(WEBHOOK_URL_ENV + ' is required when checkpoints are due');

    for (const event of due) {
        const payload = H.buildDiscordPayload(event, now());
        await postDiscord(payload, webhookUrl, fetchImpl);
        notified.add(event.key);
        await writeState(stateFile, { version: 1, notified: Array.from(notified) });
        sent.push(event.key);
    }
    return { sent, skipped: [] };
}

async function main() {
    try { await run(); } catch (error) {
        console.error('MWC halving check failed:', error && error.message ? error.message : 'unknown error');
        process.exitCode = 1;
    }
}

if (require.main === module) main();

module.exports = { API_INFO_URL, STATE_FILE, REQUEST_TIMEOUT_MS, fetchCurrentHeight, readState, writeState, postDiscord, run, main };
