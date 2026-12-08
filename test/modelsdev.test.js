import assert from 'node:assert/strict';
import test from 'node:test';
import { extractPrices } from '../lib/modelsdev.js';
import { matchSegmentPrice } from '../lib/prices.js';
import { createStore } from '../lib/store.js';

const version = 'deepseek-v4.1-flash-1017';
const canonical = `deepseek/${version}`;
const officialPrice = { input: 0.15, output: 0.6, cache_read: 0.003, cache_write: 0 };

function flash(id, cost = officialPrice, canonicalId = canonical) {
  return { id, family: 'deepseek-flash', canonical_model_id: canonicalId, modalities: { output: ['text'] }, cost };
}

function feed(...models) {
  return {
    deepseek: { models },
    'alibaba-token-plan': { models: [flash(version, { input: 0, output: 0 })] },
  };
}

test('indexes the official price under API and canonical version names', () => {
  const prices = extractPrices(feed(flash('deepseek-flash'), flash('deepseek-v4-flash')));
  for (const name of ['deepseek-flash', 'deepseek-v4-flash', canonical, version]) {
    assert.deepEqual(prices[name], officialPrice);
  }
});

test('does not create aliases from another provider namespace or incomplete prices', () => {
  const other = flash('deepseek-flash', officialPrice, 'other/other-flash-1017');
  const unpriced = flash('deepseek-v4-flash', {});
  const prices = extractPrices(feed(other, unpriced));
  for (const name of ['other/other-flash-1017', 'other-flash-1017', canonical, version]) {
    assert.equal(Object.hasOwn(prices, name), false);
  }
});

test('omits conflicting aliases and keeps prices for actual API IDs', () => {
  const a = flash('deepseek-flash');
  const b = flash('deepseek-v4-flash', { ...officialPrice, output: 1.2 });
  for (const models of [[a, b], [b, a]]) {
    const prices = extractPrices(feed(...models));
    assert.equal(Object.hasOwn(prices, version), false);
    assert.equal(Object.hasOwn(prices, canonical), false);
    assert.deepEqual(prices[a.id], a.cost);
    assert.deepEqual(prices[b.id], b.cost);
  }
  const exact = flash(version, { ...officialPrice, output: 0.9 }, '');
  assert.deepEqual(extractPrices(feed(exact, a))[version], exact.cost);
});

test('rebuilds an existing zero-priced channel model with its official alias', () => {
  const store = createStore(':memory:');
  try {
    store.channelCreate({ name: 'test', base_url: 'https://example.invalid', models: [version] });
    assert.equal(store.llmGet(version).output, 0);
    const cache = new Map(Object.entries(extractPrices(feed(flash('deepseek-flash')))));
    assert.equal(store.llmRebuildPrices((name) => matchSegmentPrice(cache, name)), 1);
    assert.deepEqual({ ...store.llmGet(version) }, { name: version, ...officialPrice });
  } finally {
    store.close();
  }
});

test('backfills only zero-priced models while preserving customized prices', () => {
  const store = createStore(':memory:');
  try {
    store.channelCreate({ name: 'test', base_url: 'https://example.invalid', models: [version, 'claude-fable-5'] });
    store.llmUpdate({ name: 'claude-fable-5', input: 9.5, output: 45, cache_read: 0.9, cache_write: 11 });
    assert.equal(store.llmGet(version).output, 0);
    const cache = new Map(Object.entries(extractPrices(feed(flash('deepseek-flash')))));
    assert.equal(store.llmBackfillMissingPrices((name) => matchSegmentPrice(cache, name)), 1);
    assert.deepEqual({ ...store.llmGet(version) }, { name: version, ...officialPrice });
    assert.equal(store.llmGet('claude-fable-5').input, 9.5);
  } finally {
    store.close();
  }
});