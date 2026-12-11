import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function makeElement() {
    return {
        length: 1,
        value: '',
        attrs: {},
        styles: {},
        text(value) {
            if (arguments.length === 0) return this.value;
            this.value = String(value);
            return this;
        },
        attr(name, value) {
            if (arguments.length === 1) return this.attrs[name];
            this.attrs[name] = String(value);
            return this;
        },
        css(name, value) {
            this.styles[name] = String(value);
            return this;
        }
    };
}

const elements = {};

globalThis.$ = function(selector) {
    const id = selector.startsWith('#') ? selector.slice(1) : selector;
    if (!elements[id]) elements[id] = makeElement();
    return elements[id];
};

globalThis.fmtNum = String;
globalThis.Halving = require('../js/halving.js');

const {
    renderHalvingHeight,
    renderHalvingError,
    renderTick
} = require('../js/displayHalving.js');

function reset() {
    for (const key of Object.keys(elements)) delete elements[key];
    $('#halving-card');
}

test('renders checkpoint remaining, current, target, estimate, and progress', () => {
    reset();
    renderHalvingHeight(299990);

    assert.equal($('#halving-remaining').text(), '10');
    assert.equal($('#halving-current').text(), '299990');
    assert.equal($('#halving-target').text(), '300000');
    assert.equal($('#halving-time').text(), '0d 00:20:00');
    assert.equal($('#halving-status').text(), 'Live chain data · approximate time');
    assert.equal(Number($('#halving-progress').attr('aria-valuenow')) > 99, true);
    assert.equal($('#halving-progress-bar').styles.width.startsWith('99.'), true);
});

test('renders actual halving block without claiming local countdown reached it', () => {
    reset();
    renderHalvingHeight(300000);

    assert.equal($('#halving-remaining').text(), '0');
    assert.equal($('#halving-current').text(), '300000');
    assert.equal($('#halving-target').text(), '300000');
    assert.equal($('#halving-time').text(), 'Halving block reached');
    assert.equal($('#halving-status').text(), 'Halving block reached');
});

test('renders currently passed checkpoints toward the next halving', () => {
    reset();
    renderHalvingHeight(300001);

    assert.equal($('#halving-remaining').text(), '299999');
    assert.equal($('#halving-current').text(), '300001');
    assert.equal($('#halving-target').text(), '600000');
});

test('invalid API heights render an error instead of zero', () => {
    for (const invalid of [-1, 1.5, NaN, Infinity, '300000', null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
        reset();
        $('#halving-remaining').text('stale');
        renderHalvingHeight(invalid);
        assert.equal($('#halving-remaining').text(), '–');
        assert.equal($('#halving-current').text(), '–');
        assert.equal($('#halving-target').text(), '–');
        assert.equal($('#halving-status').text(), 'Invalid chain height.');
        assert.equal($('#halving-progress').attr('aria-valuenow'), '0');
    }
});

test('renderHalvingError resets values, progress, and inserts message as text only', () => {
    reset();
    renderHalvingHeight(299990);
    renderHalvingError('Could not reach API <img src=x onerror=alert(1)>');

    assert.equal($('#halving-status').text(), 'Could not reach API <img src=x onerror=alert(1)>');
    assert.equal($('#halving-status').value.includes('<img src=x onerror=alert(1)>'), true);
    assert.equal($('#halving-time').text(), '–');
    assert.equal($('#halving-remaining').text(), '–');
    assert.equal($('#halving-percent').text(), '–');
    assert.equal($('#halving-progress').attr('aria-valuenow'), '0');
    assert.equal($('#halving-progress-bar').styles.width, '0%');
});

test('renderTick no-ops when halving card is absent', () => {
    reset();
    $('#halving-card').length = 0;
    renderTick();
});
