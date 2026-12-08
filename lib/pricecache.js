import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SETTING_KEY } from './constants.js';
import { fetchModelsDevPrices } from './modelsdev.js';
import { matchSegmentPrice } from './prices.js';

const CACHE_FILE = 'models-dev-prices.json';

function normalizePrice(row) {
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    input: num(row?.input),
    output: num(row?.output),
    cache_read: num(row?.cache_read),
    cache_write: num(row?.cache_write),
  };
}

function toPriceMap(entries) {
  return new Map(Object.entries(entries || {}).map(([name, row]) => [name, normalizePrice(row)]));
}

/**
 * models.dev price cache: in-memory map and disk mirror; scheduling belongs to model-sync.
 * `lookup` falls back to segment matching so provider-prefixed model names still resolve.
 */
export function createPriceCache({ store, getAttributionHeaders }) {
  const cachePath = join(dirname(store.dbPath), CACHE_FILE);
  let prices = new Map();
  let inflight = null;

  function loadFromDisk() {
    try {
      const raw = JSON.parse(readFileSync(cachePath, 'utf8'));
      prices = toPriceMap(raw?.prices);
    } catch {
      // A missing or corrupt cache is not fatal: the static preset table still answers.
    }
  }

  function persist(updatedAt) {
    try {
      mkdirSync(dirname(cachePath), { recursive: true });
      writeFileSync(cachePath, JSON.stringify({ updated_at: updatedAt, prices: Object.fromEntries(prices) }, null, 2));
    } catch (err) {
      console.warn('[octopus] failed to persist model price cache:', err?.message || err);
      throw err;
    }
  }

  function lookup(name) {
    const key = String(name || '').trim().toLowerCase();
    if (!key || prices.size === 0) return null;
    if (prices.has(key)) return prices.get(key);
    return matchSegmentPrice(prices, key);
  }

  /** Re-price every known model from the online feed, keeping `name` when nothing matched. */
  function applyPrices() {
    return store.llmRebuildPrices((name) => lookup(name));
  }

  async function doRefresh() {
    const fetched = await fetchModelsDevPrices({
      headers: getAttributionHeaders?.() || {},
      globalProxy: store.settingGet(SETTING_KEY.ProxyURL),
    });
    prices = toPriceMap(fetched);
    const updatedAt = new Date().toISOString();
    persist(updatedAt);
    // The coordinator records the daily marker only after the combined sync succeeds.
    store.settingSet(SETTING_KEY.ModelPriceLastUpdate, updatedAt);
    // The feed stays in memory; rows are recalibrated only by rebuild, so manual edits survive.
    return { models: prices.size, updated_at: updatedAt };
  }

  function refresh() {
    if (inflight) return inflight;
    inflight = doRefresh().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  function start() {
    loadFromDisk();
    store.setPriceResolver(lookup);
  }

  return { lookup, refresh, applyPrices, start, cachePath };
}
