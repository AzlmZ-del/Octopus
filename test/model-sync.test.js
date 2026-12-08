import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createModelSync } from '../lib/model-sync.js';
import { createStore } from '../lib/store.js';

const DAILY_SYNC_KEY = 'model_catalog_daily_sync_date';
const day = (y, m, d, h = 10) => new Date(y, m - 1, d, h);
const dateKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function fakeStore() {
  const settings = new Map();
  const calls = { set: [], backfill: 0 };
  return {
    settings,
    calls,
    settingGet: key => settings.get(key) ?? '',
    settingSet: (key, value) => {
      calls.set.push([key, value]);
      settings.set(key, value);
    },
    llmBackfillMissingPrices: () => {
      calls.backfill++;
      return 0;
    },
  };
}

function makeCatalog(handler) {
  const state = { calls: 0 };
  return {
    state,
    modelCatalog: {
      refresh: async () => {
        state.calls++;
        return handler(state.calls);
      },
    },
  };
}

const silentPrice = () => ({ refresh: async () => {}, lookup: () => null });

test('startup runs once per instance and stamps the successful local date', async () => {
  const store = fakeStore();
  const catalog = makeCatalog(() => ({ models: ['a'], warnings: [] }));
  let changes = 0;
  const sync = createModelSync({
    store,
    modelCatalog: catalog.modelCatalog,
    priceCache: silentPrice(),
    onCatalogChanged: () => changes++,
    now: () => day(2026, 12, 6),
  });

  const first = sync.refreshDailyOnStartup();
  const second = sync.refreshDailyOnStartup();
  assert.equal(first, second, 'concurrent startup calls share one attempt');

  const [r1, r2] = await Promise.all([first, second]);
  assert.equal(catalog.state.calls, 1);
  assert.equal(r1, r2, 'both callers observe the same result object');
  assert.equal(r1.updated, true);
  assert.equal(r1.success, true);
  assert.deepEqual(r1.warnings, []);
  assert.equal(r1.models[0], 'a');
  assert.equal(changes, 1);
  assert.equal(store.settings.get(DAILY_SYNC_KEY), '2026-12-06');
  assert.equal(store.settings.get(DAILY_SYNC_KEY), dateKey(day(2026, 12, 6)));
  assert.deepEqual(store.calls.set, [[DAILY_SYNC_KEY, '2026-12-06']]);
});

test('a new instance on the same local date skips the daily sync', async () => {
  const store = fakeStore();
  const catalog = makeCatalog(() => ({ warnings: [] }));
  const now = () => day(2026, 12, 6);
  const first = createModelSync({ store, modelCatalog: catalog.modelCatalog, priceCache: silentPrice(), now });
  assert.equal((await first.refreshDailyOnStartup()).success, true);
  assert.equal(catalog.state.calls, 1);

  const second = createModelSync({ store, modelCatalog: catalog.modelCatalog, priceCache: silentPrice(), now });
  const skipped = await second.refreshDailyOnStartup();
  assert.deepEqual(skipped, { success: true, updated: false });
  assert.equal(catalog.state.calls, 1, 'same-day startup performs no network refresh');
  assert.equal(second.refreshDailyOnStartup(), second.refreshDailyOnStartup());
});

test('startup failure is not retried on the same instance but is retried by a new instance', async () => {
  const store = fakeStore();
  const catalog = makeCatalog(call => {
    if (call === 1) throw new Error('network down');
    return { warnings: [] };
  });
  const now = () => day(2026, 12, 6);
  const first = createModelSync({ store, modelCatalog: catalog.modelCatalog, priceCache: silentPrice(), now });

  const failure = await first.refreshDailyOnStartup();
  assert.equal(failure.success, false);
  assert.equal(failure.updated, false);
  assert.deepEqual(failure.warnings, ['network down']);
  assert.equal(store.settings.has(DAILY_SYNC_KEY), false, 'failed startup must not stamp the date');

  const cached = await first.refreshDailyOnStartup();
  assert.equal(cached, failure, 'same instance keeps the failed attempt');
  assert.equal(catalog.state.calls, 1, 'same instance does not retry the startup');

  const second = createModelSync({ store, modelCatalog: catalog.modelCatalog, priceCache: silentPrice(), now });
  const retried = await second.refreshDailyOnStartup();
  assert.equal(retried.success, true);
  assert.equal(retried.updated, true);
  assert.equal(catalog.state.calls, 2, 'new instance retries because the date was never stamped');
  assert.equal(store.settings.get(DAILY_SYNC_KEY), '2026-12-06');
});

test('catalog warnings keep the date unstamped until a clean run succeeds', async () => {
  const store = fakeStore();
  const catalog = makeCatalog(call =>
    call === 1 ? { warnings: ['目录部分失败：模型列表不完整'] } : { warnings: [] },
  );
  const now = () => day(2026, 12, 6);
  const first = createModelSync({ store, modelCatalog: catalog.modelCatalog, priceCache: silentPrice(), now });

  const partial = await first.refreshDailyOnStartup();
  assert.equal(partial.success, false);
  assert.deepEqual(partial.warnings, ['目录部分失败：模型列表不完整']);
  assert.equal(store.settings.has(DAILY_SYNC_KEY), false, 'partial catalog warnings must not stamp the date');
  assert.equal((await first.refreshDailyOnStartup()).success, false);
  assert.equal(catalog.state.calls, 1, 'warning failure is treated like any failed startup attempt');

  const second = createModelSync({ store, modelCatalog: catalog.modelCatalog, priceCache: silentPrice(), now });
  const clean = await second.refreshDailyOnStartup();
  assert.equal(clean.success, true);
  assert.equal(catalog.state.calls, 2);
  assert.equal(store.settings.get(DAILY_SYNC_KEY), '2026-12-06');
});

test('a price refresh error is reported as a warning and keeps the date unstamped', async () => {
  const store = fakeStore();
  const catalog = makeCatalog(() => ({ warnings: [] }));
  const sync = createModelSync({
    store,
    modelCatalog: catalog.modelCatalog,
    priceCache: {
      refresh: async () => {
        throw new Error('price feed down');
      },
      lookup: () => ({ input: 1 }),
    },
    now: () => day(2026, 12, 6),
  });

  const result = await sync.refreshDailyOnStartup();
  assert.equal(result.success, false);
  assert.equal(result.priced, 0);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /^价格同步失败：price feed down$/);
  assert.equal(store.calls.backfill, 0, 'price backfill is skipped when the price feed fails');
  assert.equal(store.settings.has(DAILY_SYNC_KEY), false, 'price failure must not stamp the date');
});

test('manual refresh ignores the daily date and coalesces concurrent calls', async () => {
  const store = fakeStore();
  store.settings.set(DAILY_SYNC_KEY, '2026-12-06');
  const catalog = makeCatalog(() => ({ warnings: [] }));
  let changes = 0;
  const sync = createModelSync({
    store,
    modelCatalog: catalog.modelCatalog,
    priceCache: silentPrice(),
    onCatalogChanged: () => changes++,
    now: () => day(2026, 12, 6),
  });

  const a = sync.refresh();
  const b = sync.refresh();
  assert.equal(a, b, 'concurrent manual refreshes share one in-flight refresh');
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(catalog.state.calls, 1);
  assert.equal(ra, rb);
  assert.equal(ra.success, true);
  assert.equal(changes, 1);

  const again = await sync.refresh();
  assert.equal(catalog.state.calls, 2, 'manual refresh is not limited by the stored date');
  assert.equal(again.success, true);
  assert.equal(changes, 2);
  assert.equal(store.settings.get(DAILY_SYNC_KEY), '2026-12-06');
});

test('next local day is retried by a new instance but not by the same instance', async () => {
  const store = fakeStore();
  const catalog = makeCatalog(() => ({ warnings: [] }));
  let current = day(2026, 12, 6);
  const now = () => current;
  const first = createModelSync({ store, modelCatalog: catalog.modelCatalog, priceCache: silentPrice(), now });
  const startupResult = await first.refreshDailyOnStartup();
  assert.equal(startupResult.success, true);
  assert.equal(store.settings.get(DAILY_SYNC_KEY), '2026-12-06');

  current = day(2026, 12, 7);
  const stale = await first.refreshDailyOnStartup();
  assert.equal(stale, startupResult, 'same instance reuses its cached attempt across a date change');
  assert.equal(catalog.state.calls, 1, 'same instance does not auto-refresh on the next local day');
  assert.equal(store.settings.get(DAILY_SYNC_KEY), '2026-12-06', 'same instance leaves the old date stamped');

  const second = createModelSync({ store, modelCatalog: catalog.modelCatalog, priceCache: silentPrice(), now });
  const nextDay = await second.refreshDailyOnStartup();
  assert.equal(nextDay.success, true);
  assert.equal(nextDay.updated, true);
  assert.equal(catalog.state.calls, 2, 'new instance on the next local day retries');
  assert.equal(store.settings.get(DAILY_SYNC_KEY), '2026-12-07');
});

test('SQLite persistence keeps the date across reopen and protects manual prices during backfill', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'octopus-model-sync-'));
  const dbPath = join(folder, 'octopus.db');
  let store = createStore(dbPath);
  try {
    store.llmCreate({ name: 'manual-model', input: 11, output: 22, cache_read: 3, cache_write: 4 });
    store.llmCreate({ name: 'manual-partial', input: 7 });
    store.llmCreate({ name: 'missing-model' });

    const sync = createModelSync({
      store,
      modelCatalog: { refresh: async () => ({ warnings: [] }) },
      priceCache: {
        refresh: async () => {},
        lookup: name => ({ input: 1.5, output: 2.5, cache_read: 0.5, cache_write: 0.25 }),
      },
      now: () => day(2026, 12, 6),
    });
    const result = await sync.refreshDailyOnStartup();
    assert.equal(result.success, true);
    assert.equal(result.priced, 1, 'only the all-zero row is backfilled');
    assert.deepEqual({ ...store.llmGet('manual-model') }, {
      name: 'manual-model', input: 11, output: 22, cache_read: 3, cache_write: 4,
    });
    assert.deepEqual({ ...store.llmGet('manual-partial') }, {
      name: 'manual-partial', input: 7, output: 0, cache_read: 0, cache_write: 0,
    });
    assert.deepEqual({ ...store.llmGet('missing-model') }, {
      name: 'missing-model', input: 1.5, output: 2.5, cache_read: 0.5, cache_write: 0.25,
    }, 'custom price resolver parameters price the missing row');

    store.close();
    store = createStore(dbPath);
    assert.equal(store.settingGet(DAILY_SYNC_KEY), '2026-12-06', 'success date survives a database reopen');
    assert.deepEqual({ ...store.llmGet('manual-model') }, {
      name: 'manual-model', input: 11, output: 22, cache_read: 3, cache_write: 4,
    }, 'manual prices survive a database reopen');

    let catalogCalls = 0;
    const reopened = createModelSync({
      store,
      modelCatalog: { refresh: async () => { catalogCalls++; return { warnings: [] }; } },
      priceCache: { refresh: async () => {}, lookup: () => null },
      now: () => day(2026, 12, 6, 18),
    });
    assert.deepEqual(await reopened.refreshDailyOnStartup(), { success: true, updated: false });
    assert.equal(catalogCalls, 0, 'same local date still skips after reopen');
    assert.deepEqual({ ...store.llmGet('manual-model') }, {
      name: 'manual-model', input: 11, output: 22, cache_read: 3, cache_write: 4,
    }, 'skipping the daily sync preserves manual prices');
  } finally {
    try {
      store.close();
    } catch {}
    rmSync(folder, { recursive: true, force: true });
  }
});
