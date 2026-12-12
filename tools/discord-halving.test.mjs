import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const H = require('../js/halving.js');
const scheduler = require('./discord-halving.js');
const { fetchCurrentHeight, readState, writeState, postDiscord, run } = scheduler;

const TIMESTAMP = '2026-12-11T12:00:00.000Z';
const payload = H.buildDiscordPayload(H.getDueAlerts(300000)[0], TIMESTAMP);
const WEBHOOK = 'https://discord.example/api/webhooks/secret';

function jsonResponse(body, ok = true, status = 200) {
    return { ok, status, async json() { return body; } };
}

function discordOk() {
    return jsonResponse({ id: '123456789' });
}

async function tempState(initial) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mwc-halving-'));
    const file = path.join(dir, 'halving-discord-state.json');
    if (initial !== undefined) await fs.writeFile(file, initial);
    return { dir, file };
}

async function cleanup(temp) {
    await fs.rm(temp.dir, { recursive: true, force: true });
}

test('postDiscord sends restricted embed payload to webhook with wait=true', async () => {
    let request;
    await postDiscord(payload, WEBHOOK, async (url, options) => {
        request = { url: String(url), options };
        return discordOk();
    });
    assert.equal(request.options.method, 'POST');
    assert.equal(request.options.headers['Content-Type'], 'application/json');
    assert.ok(request.options.headers['User-Agent']);
    assert.equal(request.options.headers.Authorization, undefined);
    assert.equal(new URL(request.url).searchParams.get('wait'), 'true');
    assert.deepEqual(JSON.parse(request.options.body), payload);
    assert.equal(JSON.parse(request.options.body).allowed_mentions.parse.length, 0);
    assert.deepEqual(JSON.parse(request.options.body).allowed_mentions.roles, ['1467596681989193790']);
});

test('postDiscord rejects invalid URLs safely and requires a created message id', async () => {
    const secret = 'do-not-print-this-secret';
    for (const url of ['', 'not-a-url', `http://${secret}.example`, 'https://']) {
        await assert.rejects(postDiscord(payload, url, async () => discordOk()), (error) => !error.message.includes(secret));
    }
    for (const response of [jsonResponse({}, true, 200), jsonResponse({ id: '' }), jsonResponse({ id: 123 }), jsonResponse(null)]) {
        await assert.rejects(postDiscord(payload, WEBHOOK, async () => response));
    }
});

test('postDiscord leaves failed checkpoints unsent on HTTP errors, network errors, and malformed responses', async () => {
    for (const status of [400, 429, 500, 503]) await assert.rejects(postDiscord(payload, WEBHOOK, async () => jsonResponse({}, false, status)));
    await assert.rejects(postDiscord(payload, WEBHOOK, async () => { throw new Error('network'); }), (error) => !error.message.includes(WEBHOOK));
    await assert.rejects(postDiscord(payload, WEBHOOK, async () => jsonResponse('not json')));
    await assert.rejects(postDiscord(payload, WEBHOOK, async () => ({ ok: true, async json() { throw new Error('bad json'); } })));
});

test('fetchCurrentHeight reads validated result.blocks from mainnet MWC /info only', async () => {
    let request;
    const height = await fetchCurrentHeight(async (url, options) => {
        request = { url: String(url), options };
        return jsonResponse({ error: null, id: 'api-server', result: { blocks: 242438 } });
    });
    assert.equal(height, 242438);
    assert.equal(request.url, 'https://api.minersworld.org/info');
    assert.equal(request.options.method, 'GET');
    assert.ok(request.options.headers['User-Agent']);
});

test('fetchCurrentHeight rejects API errors, HTTP errors, malformed JSON, and invalid heights', async () => {
    for (const body of [
        null, {}, { error: 'x' }, { error: { code: 1 } }, { result: {} }, { result: null }, { result: { blocks: null } },
        { result: { blocks: -1 } }, { result: { blocks: 1.5 } }, { result: { blocks: '300000' } }, { result: { blocks: NaN } },
        { result: { blocks: Infinity } }, { result: { blocks: Number.MAX_SAFE_INTEGER + 1 } }, { result: { blocks: 1 }, error: 'x' },
    ]) await assert.rejects(fetchCurrentHeight(async () => jsonResponse(body)));
    await assert.rejects(fetchCurrentHeight(async () => jsonResponse({}, false, 503)));
    await assert.rejects(fetchCurrentHeight(async () => { throw new Error('timeout'); }));
    await assert.rejects(fetchCurrentHeight(async () => ({ ok: true, async json() { throw new Error('bad json'); } })));
});

test('fetchCurrentHeight accepts valid block height zero', async () => {
    assert.equal(await fetchCurrentHeight(async () => jsonResponse({ error: null, result: { blocks: 0 } })), 0);
});

test('readState starts only on ENOENT; valid state round trips; malformed state fails closed', async () => {
    const temp = await tempState();
    try {
        assert.deepEqual(await readState(temp.file), { version: 1, notified: [] });
        await writeState(temp.file, { version: 1, notified: ['300000:halving', '300000:10'] });
        assert.deepEqual(await readState(temp.file), { version: 1, notified: ['300000:halving', '300000:10'] });
        assert.equal((await fs.readdir(temp.dir)).some((name) => name.endsWith('.tmp')), false);
    } finally { await cleanup(temp); }

    for (const initial of ['', 'not json', 'null', '{}', '{"version":2,"notified":[]}', '{"version":1}', '{"version":1,"notified":null}', '{"version":1,"notified":[""]}', '{"version":1,"notified":[123]}', '{"version":1,"notified":["x"],}']) {
        const invalid = await tempState(initial);
        try { await assert.rejects(readState(invalid.file)); } finally { await cleanup(invalid); }
    }
});

test('readState rejects non-ENOENT read failures', async () => {
    const temp = await tempState();
    try { await assert.rejects(readState(temp.dir)); } finally { await cleanup(temp); }
});

test('run sends due event, persists only after Discord accepts, suppresses duplicate, starts later halving', async () => {
    const temp = await tempState();
    const sent = [];
    const fake = async (url, options) => {
        if (String(url).startsWith('https://discord.example/')) {
            sent.push(JSON.parse(options.body));
            return discordOk();
        }
        throw new Error('unexpected API call');
    };
    try {
        const options = { currentHeight: 300000, stateFile: temp.file, webhookUrl: WEBHOOK, fetchImpl: fake, now: () => TIMESTAMP };
        const first = await run(options);
        assert.deepEqual(first.sent, ['300000:halving']);
        assert.deepEqual((await readState(temp.file)).notified, ['300000:halving']);
        assert.equal(sent.length, 1);
        assert.equal(sent[0].content, '<@&1467596681989193790>');
        assert.equal(sent[0].embeds[0].title, 'MWC halving block reached');
        assert.equal(sent[0].embeds[0].fields.find((f) => f.name === 'Current block').value, '300000');

        assert.deepEqual((await run(options)).sent, []);
        assert.equal(sent.length, 1);
        assert.deepEqual((await run({ ...options, currentHeight: 300001 })).sent, []);
        assert.deepEqual((await run({ ...options, currentHeight: 600000 })).sent, ['600000:halving']);
        assert.equal(sent.length, 2);
    } finally { await cleanup(temp); }
});

test('run reads live height when currentHeight is not injected', async () => {
    const temp = await tempState();
    let discordCalled = false;
    try {
        const result = await run({
            stateFile: temp.file, webhookUrl: WEBHOOK, now: () => TIMESTAMP,
            async fetchImpl(url) {
                if (String(url) === 'https://api.minersworld.org/info') return jsonResponse({ error: null, result: { blocks: 300000 } });
                discordCalled = true;
                return discordOk();
            },
        });
        assert.deepEqual(result.sent, ['300000:halving']);
        assert.equal(discordCalled, true);
    } finally { await cleanup(temp); }
});

test('run sends approaching checkpoint payload', async () => {
    const temp = await tempState(JSON.stringify({ version: 1, notified: ['300000:50000', '300000:25000', '300000:10000', '300000:5000', '300000:1000', '300000:500', '300000:100'] }));
    let posted;
    try {
        const result = await run({
            currentHeight: 299990, stateFile: temp.file, webhookUrl: WEBHOOK, now: () => TIMESTAMP,
            async fetchImpl(url, options) { posted = JSON.parse(options.body); return discordOk(); },
        });
        assert.deepEqual(result.sent, ['300000:10']);
        assert.equal(posted.embeds[0].title, 'MWC halving in 10 blocks');
        assert.equal(posted.embeds[0].fields.find((f) => f.name === 'Blocks remaining').value, '10');
    } finally { await cleanup(temp); }
});

test('run has no-event path without webhook and no state mutation', async () => {
    const temp = await tempState();
    try {
        const result = await run({ currentHeight: 1, stateFile: temp.file, webhookUrl: '', fetchImpl: async () => { throw new Error('must not call'); } });
        assert.deepEqual(result, { sent: [], skipped: [] });
        await assert.rejects(fs.access(temp.file)); // no state write
    } finally { await cleanup(temp); }
});

test('run rejects missing webhook only when an event is due and safe error has no URL', async () => {
    const temp = await tempState();
    try {
        await assert.rejects(run({ currentHeight: 300000, stateFile: temp.file, webhookUrl: '', fetchImpl: async () => discordOk() }), (error) => !error.message.includes(WEBHOOK));
        assert.deepEqual((await readState(temp.file)).notified, []);
    } finally { await cleanup(temp); }
});

test('429 at halving leaves key unsent and retries successfully without replaying sent keys', async () => {
    const temp = await tempState();
    try {
        const options = { currentHeight: 300000, stateFile: temp.file, webhookUrl: WEBHOOK, now: () => TIMESTAMP };
        await assert.rejects(run({ ...options, fetchImpl: async () => jsonResponse({ retry_after: 1 }, false, 429) }));
        assert.deepEqual((await readState(temp.file)).notified, []);
        assert.deepEqual((await run({ ...options, fetchImpl: async () => discordOk() })).sent, ['300000:halving']);
        assert.deepEqual((await run({ ...options, fetchImpl: async () => { throw new Error('must not call'); } })).sent, []);
    } finally { await cleanup(temp); }
});

test('partial success is persisted when a later event fails; failed event retries without resending saved keys', async () => {
    const prefilled = ['600000:50000', '600000:25000', '600000:10000', '600000:5000', '600000:1000', '600000:500', '300000:halving'];
    const temp = await tempState(JSON.stringify({ version: 1, notified: prefilled }));
    // At h=599999, only 600000:100 + 600000:10 are unsent among events for target 600000;
    // 300000:halving is already persisted and other 600000 checkpoints are prefilled.
    let calls = 0;
    const options = { currentHeight: 599999, stateFile: temp.file, webhookUrl: WEBHOOK, now: () => TIMESTAMP };
    try {
        await assert.rejects(run({
            ...options,
            async fetchImpl() {
                calls++;
                return calls === 1 ? discordOk() : jsonResponse({}, false, 500);
            },
        }));
        let saved = (await readState(temp.file)).notified;
        assert.ok(saved.includes('600000:100'));
        assert.equal(saved.includes('600000:10'), false);

        const retrySent = [];
        await run({ ...options, async fetchImpl(url, request) { retrySent.push(JSON.parse(request.body)); return discordOk(); } });
        saved = (await readState(temp.file)).notified;
        assert.ok(saved.includes('600000:10'));
        assert.equal(retrySent.length, 1); // only failed event; 600000:100 not replayed
    } finally { await cleanup(temp); }
});

test('concurrent run() calls serialize and do not duplicate or lose keys', async () => {
    const temp = await tempState();
    const sent = [];
    try {
        const options = { currentHeight: 300000, stateFile: temp.file, webhookUrl: WEBHOOK, now: () => TIMESTAMP };
        const fake = async (url, optionsArg) => {
            if (String(url).startsWith('https://discord.example/')) {
                sent.push(JSON.parse(optionsArg.body));
                return discordOk();
            }
            throw new Error('unexpected API call');
        };
        // Fire two concurrent runs against the same state file; only the halving
        // event should be posted once and persisted exactly once.
        const [first, second] = await Promise.all([
            run({ ...options, fetchImpl: fake }),
            run({ ...options, fetchImpl: fake }),
        ]);
        assert.deepEqual(first.sent, ['300000:halving']);
        assert.deepEqual(second.sent, []);
        assert.equal(sent.length, 1);
        assert.equal(sent[0].content, '<@&1467596681989193790>');
        assert.deepEqual((await readState(temp.file)).notified, ['300000:halving']);
        // A third run now finds nothing due.
        assert.deepEqual((await run({ ...options, fetchImpl: fake })).sent, []);
    } finally { await cleanup(temp); }
});

test('FORCE_TEST_ALERT sends a halving alert regardless of block height', async () => {
    const temp = await tempState();
    const sent = [];
    try {
        const options = { stateFile: temp.file, webhookUrl: WEBHOOK, now: () => TIMESTAMP };
        const fake = async (url, optionsArg) => {
            if (String(url).startsWith('https://discord.example/')) {
                sent.push(JSON.parse(optionsArg.body));
                return discordOk();
            }
            throw new Error('unexpected API call');
        };
        const result = await run({ ...options, forceTest: true, fetchImpl: fake });
        assert.deepEqual(result.sent, ['300000:halving']);
        assert.equal(sent.length, 1);
        assert.equal(sent[0].content, '<@&1467596681989193790>');
        assert.equal(sent[0].embeds[0].title, 'MWC halving block reached');
        assert.deepEqual((await readState(temp.file)).notified, ['300000:halving']);
    } finally { await cleanup(temp); }
});