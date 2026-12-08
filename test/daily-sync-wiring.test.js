import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { runInNewContext } from 'node:vm';
import { createHttpHandler } from '../lib/http.js';
import { createStore } from '../lib/store.js';
import { createModelSync } from '../lib/model-sync.js';

const read = name => readFileSync(new URL('../lib/' + name, import.meta.url), 'utf8');
async function request(handler, url) {
  const req = Readable.from([]); req.url = url; req.method = 'POST'; req.headers = {};
  let body;
  const res = { setHeader() {}, end(text) { body = JSON.parse(text); } };
  await handler(req, res);
  return { status: res.statusCode, ...body };
}

test('manual catalog HTTP sync uses the coordinator and reports price failure instead of silent success', async () => {
  const store = createStore(':memory:');
  try {
    let calls = 0;
    const modelSync = createModelSync({ store,
      modelCatalog: { async refresh() { calls++; return { count: 1, warnings: [] }; } },
      priceCache: { async refresh() { throw Error('offline price feed'); } },
    });
    const handler = createHttpHandler({ store, runtime: {}, probe: {}, modelSync });
    const first = await request(handler, '/api/v1/model/catalog/refresh');
    assert.equal(first.status, 200); assert.equal(first.data.success, false);
    assert.ok(first.data.warnings.some(w => w.includes('offline price feed')));
    assert.equal(store.settingGet('model_catalog_daily_sync_date'), '');
    await request(handler, '/api/v1/model/catalog/refresh');
    assert.equal(calls, 2, 'manual requests are never limited by the daily startup attempt');
  } finally { store.close(); }
});

test('price cache startup only loads disk and installs lookup; no network or timer is scheduled', () => {
  let fetches = 0, resolver;
  const source = read('pricecache.js').replace(/^import .*;\n/gm, '').replace('export function ', 'function ');
  const make = runInNewContext(source + ';createPriceCache', {
    join: (...parts) => parts.join('/'), dirname: () => '/fixture',
    readFileSync: () => JSON.stringify({ prices: { test: { input: 1 } } }),
    fetchModelsDevPrices: async () => { fetches++; throw Error('unexpected network'); },
    setInterval() { throw Error('unexpected timer'); }, SETTING_KEY: {},
  });
  const cache = make({ store: { dbPath: '/fixture/db', setPriceResolver(fn) { resolver = fn; } } });
  cache.start(); assert.equal(fetches, 0); assert.equal(resolver('test').input, 1);
  assert.equal(cache.schedule, undefined);
});

test('Host schedules one deferred startup attempt and disposal cancels and drains it', async () => {
  const source = read('index.js');
  const start = source.indexOf('  const modelCatalog = createModelCatalogService(');
  const end = source.indexOf('  const httpHandler =', start);
  assert.ok(start > 0 && end > start);
  let run, attempts = 0, stopped = 0, cleared = 0;
  const disposers = [];
  runInNewContext(source.slice(start, end), {
    store: {}, getAttributionHeaders() {}, onCatalogChanged() {}, priceCache: {}, disposers,
    createModelCatalogService: () => ({}),
    createModelSync: () => ({ refreshDailyOnStartup() { attempts++; return Promise.resolve({ success: true }); }, async stop() { stopped++; } }),
    setTimeout(fn, ms) { assert.equal(ms, 1500); run = fn; return { unref() {} }; },
    clearTimeout() { cleared++; }, console,
  });
  assert.equal(attempts, 0); run(); await Promise.resolve(); assert.equal(attempts, 1);
  await disposers[0](); assert.equal(cleared, 1); assert.equal(stopped, 1);
  assert.ok(source.includes('await dispose();'), 'startup work drains before the store closes');
});

test('stopping a pending daily sync drains writes before the database may close', async () => {
  let finish, closed = false, writes = 0;
  const sync = createModelSync({
    store: { settingGet: () => '', settingSet() { assert.equal(closed, false); writes++; }, llmBackfillMissingPrices() { assert.equal(closed, false); return 0; } },
    modelCatalog: { refresh: () => new Promise(resolve => { finish = resolve; }) },
    priceCache: { async refresh() { assert.equal(closed, false); }, lookup: () => null },
    onCatalogChanged() { assert.fail('no publication after stop'); },
  });
  const run = sync.refreshDailyOnStartup();
  let drained = false;
  const stopping = sync.stop().then(() => { drained = true; closed = true; });
  await Promise.resolve(); assert.equal(drained, false);
  finish({ count: 1, warnings: [] });
  await Promise.all([run, stopping]); assert.equal(writes, 1);
  await assert.rejects(sync.refresh(), /stopped/);
});

test('price persistence failure propagates and never advances the successful update time', async () => {
  let stamps = 0;
  const source = read('pricecache.js').replace(/^import .*;\n/gm, '').replace('export function ', 'function ');
  const make = runInNewContext(source + ';createPriceCache', {
    join: (...parts) => parts.join('/'), dirname: () => '/fixture',
    mkdirSync() {}, writeFileSync() { throw Error('disk full'); },
    fetchModelsDevPrices: async () => ({ test: { input: 1 } }),
    SETTING_KEY: { ProxyURL: 'proxy_url', ModelPriceLastUpdate: 'model_price_last_update' },
    console: { warn() {} },
  });
  const cache = make({ store: { dbPath: '/fixture/db', settingGet: () => '', settingSet() { stamps++; } } });
  await assert.rejects(cache.refresh(), /disk full/); assert.equal(stamps, 0);
});

test('client settings describe daily startup sync and the exact factory is embedded', () => {
  const client = read('client.js'), source = read('model-config-ui.js');
  assert.ok(client.includes(source.trimEnd()));
  const start = client.indexOf('function D2e(){'), end = client.indexOf('var H9,U9', start);
  const settings = client.slice(start, end);
  assert.ok(settings.includes('llmPrice.dailySync'));
  assert.equal(settings.includes('ModelInfoUpdateInterval'), false);
  assert.equal(settings.includes('llmPrice.updateInterval'), false);
  assert.equal(read('http.js').includes('priceCache.schedule'), false);
});
