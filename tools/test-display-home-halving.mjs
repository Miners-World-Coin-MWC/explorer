import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

let renderedHeights = [];
let renderedErrors = [];
let currentDisplayHeight = 300000;

function element() {
    return {
        html() { return this; },
        text() { return this; },
        attr(name) { return name === 'data-height' ? String(currentDisplayHeight) : ''; },
        removeClass() { return this; },
        first() { return this; },
        closest() { return this; }
    };
}

function $( ) { return element(); }
$.each = function() {};

const context = {
    $,
    setSupply() {},
    displayBurn() {},
    fmtNum: String,
    errorMessages: {},
    showError() {},
    getApi() { return { ticker: 'MWC' }; },
    renderHalvingHeight(height) { renderedHeights.push(height); },
    renderHalvingError(message) { renderedErrors.push(message); },
    networkInfo() { return Promise.resolve({ result: { blocks: 300000, supply: 0 } }); }
};

vm.createContext(context);
vm.runInContext(fs.readFileSync(new URL('../js/displayHome.js', import.meta.url), 'utf8'), context);

function reset() {
    renderedHeights = [];
    renderedErrors = [];
    currentDisplayHeight = 300000;
    context.getApi = function() { return { ticker: 'MWC' }; };
    context.networkInfo = function() { return Promise.resolve({ result: { blocks: 300000, supply: 0 } }); };
}

test('mainnet renders current blocks in halving countdown', async () => {
    reset();
    await context.displayHome();
    assert.deepEqual(renderedHeights, [300000]);
    assert.deepEqual(renderedErrors, []);
});

test('testnet renders mainnet-only halving message', async () => {
    reset();
    context.getApi = function() { return { ticker: 'TMWC' }; };
    await context.displayHome();
    assert.deepEqual(renderedHeights, []);
    assert.deepEqual(renderedErrors, ['MWC mainnet halving countdown; switch to Main Network (MWC).']);
});

test('invalid API height renders halving error instead of zero', async () => {
    reset();
    context.networkInfo = function() { return Promise.resolve({ result: { blocks: -1, supply: 0 } }); };
    await context.displayHome();
    assert.ok(renderedErrors.length > 0, JSON.stringify({ renderedErrors, renderedHeights }));
    assert.equal(renderedHeights.includes(0), false);
});

test('networkInfo rejection renders halving error', async () => {
    reset();
    context.networkInfo = function() { return Promise.reject(new Error('offline')); };
    await context.displayHome();
    await Promise.resolve();
    assert.ok(renderedErrors.length === 1 && renderedErrors[0] === 'Chain data unavailable; retrying automatically…', JSON.stringify({ renderedErrors, renderedHeights }));
    assert.deepEqual(renderedHeights, []);
});
