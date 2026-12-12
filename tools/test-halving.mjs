import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const H = require('../js/halving.js');

const N = 300000;
const MILESTONES = [50000, 25000, 10000, 5000, 1000, 500, 100, 10];
const ROLE_ID = '1467596681989193790';
const CONTENT = `<@&${ROLE_ID}>`;
const TIMESTAMP = '2026-12-11T12:34:56.789Z';
const INVALID_HEIGHTS = [
  -1,
  1.5,
  NaN,
  Infinity,
  -Infinity,
  '300000',
  null,
  undefined,
  Number.MAX_SAFE_INTEGER + 1,
  Number.MAX_SAFE_INTEGER * 2,
  '',
  '1',
  [],
  {},
  true,
  false,
];

function approachingEvent(overrides = {}) {
  return {
    key: '300000:10000',
    kind: 'approaching',
    targetHeight: 300000,
    milestoneKey: '10000',
    milestone: 10000,
    currentHeight: 290000,
    blocksRemaining: 10000,
    ...overrides,
  };
}

function halvingEvent(overrides = {}) {
  return {
    key: '300000:halving',
    kind: 'halving',
    targetHeight: 300000,
    milestoneKey: 'halving',
    milestone: null,
    currentHeight: 300000,
    blocksRemaining: 0,
    ...overrides,
  };
}

function keysFor(events) {
  return events.map((event) => event.key);
}

function assertInvalidHeight(value) {
  assert.throws(() => H.validateHeight(value), TypeError);
  assert.throws(() => H.getHalvingState(value), TypeError);
}

test('exports the shared constants and required functions without aliases', () => {
  assert.equal(H.HALVING_INTERVAL, 300000);
  assert.equal(H.TARGET_BLOCK_TIME_SECONDS, 120);
  assert.equal(H.DISCORD_ROLE_ID, ROLE_ID);
  assert.equal(typeof H.DISCORD_ROLE_ID, 'string');
  assert.deepEqual(H.HALVING_MILESTONES, MILESTONES);
  assert.equal(H.HALVING_MILESTONES.length, 8);
  assert.equal(typeof H.validateHeight, 'function');
  assert.equal(typeof H.getHalvingState, 'function');
  assert.equal(typeof H.eventKey, 'function');
  assert.equal(typeof H.getDueAlerts, 'function');
  assert.equal(typeof H.buildDiscordPayload, 'function');
  assert.equal(typeof H.formatDuration, 'function');
});

test('halving boundary at 299,999 / 300,000 / 300,001', () => {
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

test('required pure halving boundaries: remaining, target, progress, cycle', () => {
  const cases = [
    { h: 0, remaining: 0, target: 0, progress: 0, cycle: 0, last: 0 },
    { h: 1, remaining: 299999, target: 300000, progress: 1 / N, cycle: 0, last: 0 },
    { h: 299989, remaining: 11, target: 300000, progress: (N - 11) / N, cycle: 0, last: 0 },
    { h: 299990, remaining: 10, target: 300000, progress: (N - 10) / N, cycle: 0, last: 0 },
    { h: 299991, remaining: 9, target: 300000, progress: (N - 9) / N, cycle: 0, last: 0 },
    { h: 299999, remaining: 1, target: 300000, progress: (N - 1) / N, cycle: 0, last: 0 },
    { h: 300000, remaining: 0, target: 300000, progress: 0, cycle: 1, last: N },
    { h: 300001, remaining: 299999, target: 600000, progress: 1 / N, cycle: 1, last: N },
    { h: 599999, remaining: 1, target: 600000, progress: (N - 1) / N, cycle: 1, last: N },
    { h: 600000, remaining: 0, target: 600000, progress: 0, cycle: 2, last: 2 * N },
    { h: 600001, remaining: 299999, target: 900000, progress: 1 / N, cycle: 2, last: 2 * N },
  ];

  for (const expected of cases) {
    const state = H.getHalvingState(expected.h);
    assert.equal(state.height, expected.h, `height ${expected.h}`);
    assert.equal(state.interval, N, `interval ${expected.h}`);
    assert.equal(state.position, expected.h % N, `position ${expected.h}`);
    assert.equal(state.remainingBlocks, expected.remaining, `remaining ${expected.h}`);
    assert.equal(state.targetHeight, expected.target, `target ${expected.h}`);
    assert.equal(state.progress, expected.progress, `progress ${expected.h}`);
    assert.equal(state.cycle, expected.cycle, `cycle ${expected.h}`);
    assert.equal(state.lastCompletedHalvingHeight, expected.last, `lastCompleted ${expected.h}`);
    assert.equal(state.isHalving, expected.h % N === 0 && expected.h > 0, `isHalving ${expected.h}`);
    assert.equal(state.estimatedSecondsRemaining, expected.remaining * 120, `estimatedSeconds ${expected.h}`);
  }
});

test('specific halving checkpoint heights and estimated duration', () => {
  const checkpoints = [
    [250000, 50000, '300000:50000'],
    [275000, 25000, '300000:25000'],
    [290000, 10000, '300000:10000'],
    [295000, 5000, '300000:5000'],
    [299000, 1000, '300000:1000'],
    [299500, 500, '300000:500'],
    [299900, 100, '300000:100'],
    [299990, 10, '300000:10'],
  ];

  for (const [h, remaining, key] of checkpoints) {
    const state = H.getHalvingState(h);
    assert.equal(state.remainingBlocks, remaining);
    assert.equal(state.targetHeight, 300000);
    assert.equal(state.estimatedSecondsRemaining, remaining * 120);
    assert.ok(keysFor(H.getDueAlerts(h)).includes(key));
  }

  assert.equal(H.getHalvingState(299995).remainingBlocks, 5);
  assert.equal(H.getHalvingState(299995).targetHeight, 300000);
});

test('lastCompletedHalvingHeight at halving boundaries', () => {
  assert.equal(H.getHalvingState(0).lastCompletedHalvingHeight, 0);
  assert.equal(H.getHalvingState(299999).lastCompletedHalvingHeight, 0);
  assert.equal(H.getHalvingState(300000).lastCompletedHalvingHeight, 300000);
  assert.equal(H.getHalvingState(300001).lastCompletedHalvingHeight, 300000);
  assert.equal(H.getHalvingState(599999).lastCompletedHalvingHeight, 300000);
  assert.equal(H.getHalvingState(600000).lastCompletedHalvingHeight, 600000);
});

test('eventKey uses targetHeight + numeric milestone or halving', () => {
  assert.equal(H.eventKey(300000, '10000'), '300000:10000');
  assert.equal(H.eventKey(300000, '5000'), '300000:5000');
  assert.equal(H.eventKey(300000, '1000'), '300000:1000');
  assert.equal(H.eventKey(300000, '500'), '300000:500');
  assert.equal(H.eventKey(300000, '100'), '300000:100');
  assert.equal(H.eventKey(300000, '10'), '300000:10');
  assert.equal(H.eventKey(300000, 'halving'), '300000:halving');
  assert.equal(H.eventKey(600000, 'halving'), '600000:halving');
  assert.notEqual(H.eventKey(300000, '10000'), H.eventKey(600000, '10000'));
});

test('eventKey rejects invalid targets and milestone keys', () => {
  for (const targetHeight of [-1, 1.5, NaN, Infinity, '300000', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => H.eventKey(targetHeight, 'halving'), TypeError);
  }
  for (const milestoneKey of ['', 'halving ', 'Halving', '10001', '0', '10000.0', 10000, null, undefined, '<script>']) {
    assert.throws(() => H.eventKey(300000, milestoneKey), TypeError);
  }
});

test('all milestones trigger at remaining == milestone and not at remaining == milestone + 1', () => {
  for (const milestone of MILESTONES) {
    const key = `300000:${milestone}`;
    const atMilestone = H.getDueAlerts(N - milestone);
    assert.ok(keysFor(atMilestone).includes(key), `${key} at remaining=${milestone}`);

    const tooEarly = H.getDueAlerts(N - milestone - 1);
    assert.ok(!keysFor(tooEarly).includes(key), `${key} not at remaining=${milestone + 1}`);
  }
});

test('remaining < milestone with unsent key recovers checkpoint; persisted key suppresses duplicate', () => {
  for (const milestone of MILESTONES) {
    const key = `300000:${milestone}`;
    const lateHeight = N - milestone + 1;
    assert.equal(H.getHalvingState(lateHeight).remainingBlocks, milestone - 1);

    const unsent = H.getDueAlerts(lateHeight, []);
    assert.ok(keysFor(unsent).includes(key), `${key} recovers late`);

    const persisted = H.getDueAlerts(lateHeight, [key]);
    assert.ok(!keysFor(persisted).includes(key), `${key} suppressed after persisted`);
  }
});

test('checkpoint targets use h + remaining and keys are unique per halving', () => {
  for (const milestone of MILESTONES) {
    const currentHeight = N - milestone;
    const event = H.getDueAlerts(currentHeight).find((item) => item.milestone === milestone);
    assert.ok(event);
    assert.equal(event.targetHeight, currentHeight + event.blocksRemaining);
    assert.equal(event.targetHeight, N);
    assert.equal(event.key, H.eventKey(event.targetHeight, event.milestoneKey));
    assert.equal(event.key, `${event.targetHeight}:${milestone}`);
  }

  const secondCycle = H.getDueAlerts(N + (N - 10000)).find((item) => item.milestone === 10000);
  assert.ok(secondCycle);
  assert.equal(secondCycle.targetHeight, 2 * N);
  assert.equal(secondCycle.key, `${2 * N}:10000`);
  assert.ok(keysFor(H.getDueAlerts(N + (N - 10000), [`${N}:10000`])).includes(`${2 * N}:10000`));
});

test('exact checkpoint heights return their own checkpoint, not a neighboring milestone', () => {
  const exact = [
    [250000, '300000:50000'],
    [275000, '300000:25000'],
    [290000, '300000:10000'],
    [295000, '300000:5000'],
    [299000, '300000:1000'],
    [299500, '300000:500'],
    [299900, '300000:100'],
    [299990, '300000:10'],
  ];

  for (const [h, key] of exact) {
    const eventKeys = keysFor(H.getDueAlerts(h));
    assert.ok(eventKeys.includes(key));
  }

  assert.ok(keysFor(H.getDueAlerts(299500)).includes('300000:500'));
  assert.ok(!keysFor(H.getDueAlerts(299500)).includes('600000:500'));
});

test('halving emits at h=300000 and remains recoverable at h=300001 until key saved; no approaching replay', () => {
  const atHalving = H.getDueAlerts(300000);
  assert.deepEqual(atHalving, [halvingEvent()]);
  assert.ok(!keysFor(atHalving).some((key) => key.endsWith(':10000')));
  assert.ok(!keysFor(atHalving).includes('300000:10'));

  const afterHalving = H.getDueAlerts(300001);
  assert.deepEqual(afterHalving, [halvingEvent({ currentHeight: 300001 })]);
  assert.ok(!keysFor(afterHalving).some((key) => key.startsWith('300000:') && key !== '300000:halving'));

  assert.deepEqual(H.getDueAlerts(300001, ['300000:halving']), []);
  assert.deepEqual(H.getDueAlerts(300000, MILESTONES.map((milestone) => `300000:${milestone}`)), [halvingEvent()]);
  assert.deepEqual(
    H.getDueAlerts(300000, [...MILESTONES.map((milestone) => `300000:${milestone}`), '300000:halving']),
    [],
  );
});

test('scheduled halving uses lastCompletedHalvingHeight and emits exactly one halving event per halving', () => {
  const cases = [
    { h: 0, last: 0, emits: false },
    { h: 299999, last: 0, emits: false },
    { h: 300000, last: 300000, emits: true },
    { h: 300001, last: 300000, emits: true },
    { h: 599999, last: 300000, emits: true },
    { h: 600000, last: 600000, emits: true },
  ];

  for (const { h, last, emits } of cases) {
    assert.equal(H.getHalvingState(h).lastCompletedHalvingHeight, last);
    const halvingEvents = H.getDueAlerts(h).filter((event) => event.kind === 'halving');
    if (!emits) {
      assert.deepEqual(halvingEvents, [], `h=${h}`);
    } else {
      assert.equal(halvingEvents.length, 1, `h=${h}`);
      assert.equal(halvingEvents[0].targetHeight, last);
      assert.equal(halvingEvents[0].currentHeight, h);
      assert.equal(halvingEvents[0].key, `${last}:halving`);
    }
  }
});

test('halving emits at h=600000 target=600000; old key does not suppress new key', () => {
  const event = H.getDueAlerts(600000, ['300000:halving']).find((item) => item.kind === 'halving');
  assert.ok(event);
  assert.equal(event.targetHeight, 600000);
  assert.equal(event.key, '600000:halving');
  assert.deepEqual(H.getDueAlerts(600000, ['300000:halving', '600000:halving']), []);
});

test('h=0 emits nothing; h=1 has no checkpoints', () => {
  assert.deepEqual(H.getDueAlerts(0), []);
  assert.deepEqual(H.getDueAlerts(0, []), []);
  assert.deepEqual(H.getDueAlerts(1), []);
  assert.deepEqual(H.getDueAlerts(1, []), []);
});

test('approaching checkpoints are emitted only when remaining > 0; no approaching replay at halving', () => {
  for (const milestone of MILESTONES) {
    const before = H.getDueAlerts(N - milestone + 1);
    assert.ok(keysFor(before).includes(`300000:${milestone}`));
  }

  const atHalving = H.getDueAlerts(N);
  assert.ok(!atHalving.some((event) => event.kind === 'approaching'));
  assert.ok(!keysFor(atHalving).some((key) => key.endsWith(`:${MILESTONES[0]}`)));

  const h = N - 10;
  const snapshot = [];
  const due = H.getDueAlerts(h, snapshot);
  assert.ok(due.length > 0);
  assert.deepEqual(snapshot, [], 'getDueAlerts does not mutate persisted keys');
  assert.deepEqual(H.getDueAlerts(h, keysFor(due)), [], 'persisted keys suppress all currently due events');
});

test('no event before remaining <= milestone; no retroactive older halving; no duplicate keys', () => {
  assert.deepEqual(H.getDueAlerts(1, []), []);
  // remaining = 10001: 50,000 and 25,000 are due (remaining <= milestone) and recover on a fresh check;
  // 10,000 is not yet due (10001 > 10000).
  assert.deepEqual(keysFor(H.getDueAlerts(289999, [])), ['300000:50000', '300000:25000']);
  assert.ok(!keysFor(H.getDueAlerts(290001, ['300000:10000'])).includes('300000:10000'));
  assert.ok(keysFor(H.getDueAlerts(290001)).includes('300000:10000'));
  assert.ok(!keysFor(H.getDueAlerts(300000, ['300000:halving'])).includes('300000:halving'));
  assert.ok(!keysFor(H.getDueAlerts(300001, [])).includes('299990:10'));
  assert.ok(!keysFor(H.getDueAlerts(300001, [])).includes('300000:10'));

  const due = H.getDueAlerts(N - 10);
  const keys = keysFor(due);
  assert.equal(new Set(keys).size, keys.length);
});

test('getDueAlerts rejects invalid heights and invalid notified collections', () => {
  for (const invalid of INVALID_HEIGHTS) {
    assert.throws(() => H.getDueAlerts(invalid), TypeError);
  }
  for (const invalidNotified of [null, '300000:10', {}, ['300000:10', ''], ['300000:10', null], [300000], [1.5]]) {
    assert.throws(() => H.getDueAlerts(299990, invalidNotified), TypeError);
  }
});

test('invalid heights reject: negative, fractional, NaN, infinity, unsafe integer, string, null, undefined, huge', () => {
  for (const invalid of INVALID_HEIGHTS) assertInvalidHeight(invalid);
  assert.throws(() => H.validateHeight(Number.MAX_SAFE_INTEGER + 1), TypeError);
  assert.throws(() => H.getDueAlerts(Number.MAX_SAFE_INTEGER + 1), TypeError);
});

test('validateHeight accepts nonnegative safe integers; derived halving targets must remain safe', () => {
  assert.equal(H.validateHeight(0), 0);
  assert.equal(H.validateHeight(1), 1);
  assert.equal(H.validateHeight(N), N);
  assert.equal(H.validateHeight(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  assert.equal(H.validateHeight(Number.MAX_SAFE_INTEGER - 1), Number.MAX_SAFE_INTEGER - 1);

  // Number.MAX_SAFE_INTEGER itself is a safe height, but h + remaining cannot
  // be represented as a safe next-halving target.
  assert.throws(() => H.getHalvingState(Number.MAX_SAFE_INTEGER), TypeError);
  assert.throws(() => H.getHalvingState(Number.MAX_SAFE_INTEGER - 1), TypeError);
});

test('formatDuration accepts nonnegative finite integer seconds and renders deterministic duration', () => {
  const cases = [
    [0, '0s'],
    [1, '0d 00:00:01'],
    [59, '0d 00:00:59'],
    [60, '0d 00:01:00'],
    [61, '0d 00:01:01'],
    [3599, '0d 00:59:59'],
    [3600, '0d 01:00:00'],
    [86400, '1d 00:00:00'],
    [90061, '1d 01:01:01'],
    [120000, '1d 09:20:00'],
    [1200, '0d 00:20:00'],
    [10 * 120, '0d 00:20:00'],
    [57562000, '666d 05:26:40'],
  ];

  for (const [input, output] of cases) assert.equal(H.formatDuration(input), output, `formatDuration(${input})`);
  assert.equal(H.formatDuration(1200), H.formatDuration(1200));
});

test('formatDuration rejects negative, fractional, infinite, unsafe-type, NaN, null, undefined, string', () => {
  for (const invalid of [-1, -Infinity, Infinity, NaN, 1.5, -1.5, '1', '0', '', null, undefined, true, {}, []]) {
    assert.throws(() => H.formatDuration(invalid), TypeError);
  }
});

test('estimatedSecondsRemaining is remaining * 120, not Sugarchain remaining * 5 + 691200', () => {
  for (const remaining of [10, 100, 10000]) {
    const state = H.getHalvingState(N - remaining);
    assert.equal(state.estimatedSecondsRemaining, remaining * 120);
    assert.notEqual(state.estimatedSecondsRemaining, remaining * 5 + 691200);
  }

  assert.equal(H.formatDuration(N * 120), H.formatDuration(36000000));
  assert.notEqual(H.formatDuration(N * 120), H.formatDuration(N * 5 + 691200));
});

test('buildDiscordPayload renders exact restricted embed contract for approaching checkpoint', () => {
  const event = approachingEvent();
  const payload = H.buildDiscordPayload(event, TIMESTAMP);

  assert.deepEqual(payload, {
    content: CONTENT,
    embeds: [
      {
        title: 'MWC halving in 10000 blocks',
        description:
          'Current block **290000**. Block **300000** is **10000** blocks away. ' +
          '**10000**-block checkpoint reached.',
        color: 0xF5A524,
        fields: [
          { name: 'Current block', value: '290000', inline: true },
          { name: 'Halving block', value: '300000', inline: true },
          { name: 'Blocks remaining', value: '10000', inline: true },
          { name: 'Checkpoint', value: '10000 blocks remaining', inline: true },
          { name: 'Estimated time remaining', value: '13d 21:20:00 (at 120s/block)', inline: false },
        ],
        timestamp: TIMESTAMP,
        footer: { text: 'MinersWorldCoin · api.minersworld.org' },
      },
    ],
    allowed_mentions: { parse: [], roles: [ROLE_ID] },
  });

  assert.equal(payload.embeds.length, 1);
  assert.deepEqual(Object.keys(payload).sort(), ['allowed_mentions', 'content', 'embeds']);
  assert.deepEqual(
    Object.keys(payload.embeds[0]).sort(),
    ['color', 'description', 'fields', 'footer', 'timestamp', 'title'],
  );
  assert.ok(payload.embeds[0].fields.every((field) => typeof field.value === 'string'));
  assert.ok(payload.embeds[0].fields.every((field) => typeof field.name === 'string'));
  assert.equal(payload.allowed_mentions.parse.length, 0);
  assert.deepEqual(payload.allowed_mentions.roles, ['1467596681989193790']);
  assert.equal(typeof payload.allowed_mentions.roles[0], 'string');
});

test('approaching title uses actual blocksRemaining; checkpoint field uses milestone', () => {
  const payload = H.buildDiscordPayload(
    approachingEvent({
      currentHeight: 290020,
      targetHeight: 300000,
      blocksRemaining: 9980,
      milestone: 10000,
      milestoneKey: '10000',
      key: '300000:10000',
    }),
    TIMESTAMP,
  );
  const embed = payload.embeds[0];
  const field = (name) => embed.fields.find((item) => item.name === name).value;

  assert.equal(embed.title, 'MWC halving in 9980 blocks');
  assert.notEqual(embed.title, 'MWC halving in 10000 blocks');
  assert.equal(field('Blocks remaining'), '9980');
  assert.equal(field('Checkpoint'), '10000 blocks remaining');
  assert.equal(field('Checkpoint'), '10000 blocks remaining');
  assert.ok(!field('Checkpoint').includes('9980'));
  assert.ok(embed.description.includes('**9980** blocks away'));
  assert.ok(embed.description.includes('**10000**-block checkpoint reached'));
  assert.ok(field('Estimated time remaining').startsWith('0d 00:00:00') === false);

  const seconds = 9980 * 120;
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const pad = (value) => String(value).padStart(2, '0');
  assert.equal(
    field('Estimated time remaining'),
    `${days}d ${pad(hours)}:${pad(minutes)}:${pad(secs)} (at 120s/block)`,
  );
});

test('payload estimated time uses actual blocksRemaining, not checkpoint milestone', () => {
  const payload = H.buildDiscordPayload(
    approachingEvent({
      currentHeight: 290020,
      targetHeight: 300000,
      blocksRemaining: 9980,
      milestone: 10000,
    }),
    TIMESTAMP,
  );
  const estimate = payload.embeds[0].fields.find((field) => field.name === 'Estimated time remaining').value;
  assert.ok(!estimate.startsWith('13d 21:20:00'));
  assert.equal(estimate, H.formatDuration(9980 * 120) + ' (at 120s/block)');
});

test('buildDiscordPayload renders exact halving contract', () => {
  const payload = H.buildDiscordPayload(halvingEvent(), TIMESTAMP);
  assert.deepEqual(payload, {
    content: CONTENT,
    embeds: [
      {
        title: 'MWC halving block reached',
        description: 'Block **300000** is a 300,000-block reward-halving checkpoint. Next halving at **600000**.',
        color: 0xF5A524,
        fields: [
          { name: 'Current block', value: '300000', inline: true },
          { name: 'Halving block', value: '300000', inline: true },
          { name: 'Blocks remaining', value: '0', inline: true },
          { name: 'Checkpoint', value: 'Halving block', inline: true },
          { name: 'Next halving block', value: '600000', inline: true },
          { name: 'Blocks to next halving', value: '300000', inline: true },
          { name: 'Estimated time remaining', value: '416d 16:00:00 (at 120s/block)', inline: false },
        ],
        timestamp: TIMESTAMP,
        footer: { text: 'MinersWorldCoin · api.minersworld.org' },
      },
    ],
    allowed_mentions: { parse: [], roles: [ROLE_ID] },
  });
});

test('halving payload remains valid when emitted on recovery check at h=300001', () => {
  const payload = H.buildDiscordPayload(halvingEvent({ currentHeight: 300001 }), TIMESTAMP);
  const embed = payload.embeds[0];
  const field = (name) => embed.fields.find((item) => item.name === name).value;
  assert.equal(embed.title, 'MWC halving block reached');
  assert.equal(field('Current block'), '300001');
  assert.equal(field('Halving block'), '300000');
  assert.equal(field('Blocks remaining'), '0');
});

test('buildDiscordPayload accepts injected valid ISO8601 timestamp and defaults to current ISO timestamp', () => {
  const injected = H.buildDiscordPayload(approachingEvent(), '2026-12-11T12:34:56Z');
  assert.equal(injected.embeds[0].timestamp, '2026-12-11T12:34:56Z');

  const withOffset = H.buildDiscordPayload(approachingEvent(), '2026-12-11T12:34:56.123+02:00');
  assert.equal(withOffset.embeds[0].timestamp, '2026-12-11T12:34:56.123+02:00');

  const generated = H.buildDiscordPayload(approachingEvent());
  assert.ok(typeof generated.embeds[0].timestamp === 'string');
  assert.ok(!Number.isNaN(Date.parse(generated.embeds[0].timestamp)));
  assert.equal(generated.embeds[0].timestamp, new Date(generated.embeds[0].timestamp).toISOString());
});

test('buildDiscordPayload rejects invalid event kind, target/current/blocks values, timestamp, and malicious shape', () => {
  for (const kind of ['', 'halving ', 'Halving', 'approach', 'approaching ', null, undefined, 1, {}, '<script>']) {
    assert.throws(() => H.buildDiscordPayload(approachingEvent({ kind }), TIMESTAMP), TypeError);
  }

  for (const targetHeight of [-1, 1.5, NaN, Infinity, '300000', null, undefined, Number.MAX_SAFE_INTEGER + 1, 0]) {
    assert.throws(() => H.buildDiscordPayload(approachingEvent({ targetHeight }), TIMESTAMP), TypeError);
  }
  for (const currentHeight of [-1, 1.5, NaN, Infinity, '300000', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => H.buildDiscordPayload(approachingEvent({ currentHeight }), TIMESTAMP), TypeError);
  }
  for (const blocksRemaining of [-1, 1.5, NaN, Infinity, '1', null, undefined, Number.MAX_SAFE_INTEGER + 1, 0, 10001]) {
    assert.throws(() => H.buildDiscordPayload(approachingEvent({ blocksRemaining }), TIMESTAMP), TypeError);
  }

  for (const blocksRemaining of [-1, 1, 1.5, NaN, Infinity, '0', null, undefined, 0.1]) {
    assert.throws(() => H.buildDiscordPayload(halvingEvent({ blocksRemaining }), TIMESTAMP), TypeError);
  }

  for (const timestamp of ['', 'not-a-timestamp', '2026-12-11T12:34:56Z <script>', null, undefined, 0, {}, []]) {
    // undefined uses the documented default; explicitly invalid defined values reject.
    if (timestamp === undefined) continue;
    assert.throws(() => H.buildDiscordPayload(approachingEvent(), timestamp), TypeError);
  }

  for (const malicious of ['@everyone', '@here', '<@123>', '<@&999>', '<script>alert(1)</script>', '${secret}']) {
    assert.throws(() => H.buildDiscordPayload(approachingEvent({ kind: malicious }), TIMESTAMP), TypeError);
    const payload = H.buildDiscordPayload(approachingEvent(), TIMESTAMP);
    assert.ok(!JSON.stringify(payload).includes(malicious));
  }
});

test('no @everyone, @here, user mentions, other roles, secrets, or injected HTML in generated payload', () => {
  const payload = H.buildDiscordPayload(approachingEvent(), TIMESTAMP);
  const rendered = JSON.stringify(payload);

  assert.ok(!rendered.includes('@everyone'));
  assert.ok(!rendered.includes('@here'));
  assert.ok(!rendered.includes('<@123'));
  assert.ok(!rendered.includes('<@!'));
  assert.ok(!rendered.includes(`<@&999`));
  assert.ok(!rendered.includes(`<@&${ROLE_ID}`) || rendered.includes(CONTENT));
  assert.ok(!rendered.includes('<@&1467596681989193790 '));
  assert.ok(!rendered.includes(`<@&${Number(ROLE_ID)}`));
  assert.ok(!rendered.includes('DISCORD_WEBHOOK_URL'));
  assert.ok(!rendered.includes('Authorization'));
  assert.ok(!rendered.includes('Bearer'));
  assert.ok(!rendered.includes('secret'));
  assert.ok(!rendered.includes('token'));
  assert.ok(!rendered.includes('<script'));
  assert.ok(!rendered.includes('</'));
  assert.ok(!rendered.includes('javascript:'));
  assert.deepEqual(payload.content, CONTENT);
  assert.deepEqual(payload.allowed_mentions, { parse: [], roles: [ROLE_ID] });
});

test('payload event uses exactly contracted fields and no invented aliases', () => {
  const event = H.getDueAlerts(290000).find((item) => item.milestone === 10000);
  assert.deepEqual(event, approachingEvent());
  assert.ok(!('halvingBlock' in event));
  assert.ok(!('actualBlocksRemaining' in event));
  assert.ok(!('blocksRemainingActual' in event));
  assert.ok(!('checkpointBlocksRemaining' in event));
});
