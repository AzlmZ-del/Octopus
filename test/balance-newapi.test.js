import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createChannelBalanceService, getChannelBalanceMonitor } from '../lib/balance.js';
import { normalizeBalanceConfig } from '../lib/balance-config.js';
import { createBalanceTokenStore } from '../lib/balance-token.js';
import { createHttpHandler } from '../lib/http.js';
import { createStore } from '../lib/store.js';

function fixtureChannel(balance_config = {}) {
  return {
    base_url: 'https://newapi.example',
    proxy: false,
    channel_proxy: '',
    keys: [],
    balance_config: {
      url: '/api/user/self',
      json_path: '$.data.quota',
      key_source: 'access_token',
      key_name: '',
      ...balance_config,
    },
  };
}
function memoryCredentials() {
  const records = new Map();
  function assertCredentialKey(key) {
    assert.match(key, /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/);
  }
  return {
    records,
    async readRecord(key) { assertCredentialKey(key); return records.get(key); },
    async describeRecord(key) { assertCredentialKey(key); return { configured: records.has(key), writable: true }; },
    async modifyRecord(key, mutate) {
      assertCredentialKey(key);
      const next = await mutate(records.get(key));
      if (next !== undefined) records.set(key, next);
      return records.get(key);
    },
    async deleteRecord(key) { assertCredentialKey(key); records.delete(key); },
  };
}
function httpRequest(handler, method, url, body, headers = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  req.url = url;
  req.method = method;
  req.headers = { host: '127.0.0.1:2164', ...headers };
  req.socket = { remoteAddress: '127.0.0.1' };
  let text = '';
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key] = value; },
    end(value = '') { text = value; },
  };
  return handler(req, res).then(() => ({ status: res.statusCode, headers: res.headers, body: JSON.parse(text) }));
}

test('divisor converts NewAPI quota without rounding and preserves default one strings', async () => {
  const channel = fixtureChannel();
  const store = { channelDetailGet: () => channel, settingGet: () => '' };
  let quota = 5065609;
  const query = createChannelBalanceService({
    store,
    resolveAccessToken: async (id, url) => {
      assert.equal(id, 7);
      assert.equal(url, 'https://newapi.example/api/user/self');
      return 'nap-test-token';
    },
    fetcher: async (_url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer nap-test-token');
      return { ok: true, json: async () => ({ data: { quota } }) };
    },
  });
  const scaled = await query({ channel_id: 7, divisor: 500000 });
  assert.equal(scaled.balance, '10.131218');
  channel.balance_config.divisor = 1;
  quota = '5065609.000';
  const legacy = await query({ channel_id: 7 });
  assert.equal(legacy.balance, '5065609.000');
  assert.equal(normalizeBalanceConfig({}).divisor, 1);
  for (const divisor of [0, -1, Infinity, NaN, '500000', null]) {
    assert.throws(() => normalizeBalanceConfig({ divisor }), /balance_invalid_divisor/);
  }
});

test('invalid divisor fails before any upstream request', async () => {
  let calls = 0;
  const store = { channelDetailGet: () => fixtureChannel(), settingGet: () => '' };
  const query = createChannelBalanceService({
    store,
    resolveAccessToken: async () => 'nap-test-token',
    fetcher: async () => { calls++; return { ok: true, json: async () => ({ data: { quota: 5 } }) }; },
  });
  await assert.rejects(query({ channel_id: 7, divisor: 0 }), error => error.message === 'balance_invalid_divisor');
  assert.equal(calls, 0);
});

test('monitor source and divisor changes reset usage baseline; default one retains legacy identity', async () => {
  const channel = {
    ...fixtureChannel({ key_source: 'saved', key_name: 'primary', divisor: 1 }),
    keys: [{ name: 'primary', key: 'saved-key', enabled: true }],
  };
  let raw = 100;
  const signatures = [];
  const store = {
    channelDetailGet: () => channel,
    settingGet: () => '',
    channelBalanceUsageRecord(_id, signature) { signatures.push(signature); return '0'; },
    channelBalanceUsageGet() { return '0'; },
  };
  const monitor = getChannelBalanceMonitor(store, {
    fetcher: async () => ({ ok: true, json: async () => ({ data: { quota: raw } }) }),
    resolveAccessToken: async () => 'nap-monitor-token',
  });
  await monitor.query({ channel_id: 3 });
  assert.equal(signatures[0], JSON.stringify(['https://newapi.example/api/user/self', '$.data.quota', 'primary']));
  channel.balance_config = { ...channel.balance_config, divisor: 10 };
  raw = 90;
  await monitor.query({ channel_id: 3 });
  assert.equal(monitor.snapshot()[3].balance, '9');
  assert.equal(monitor.snapshot()[3].single_usage, '0');
  channel.balance_config = { ...channel.balance_config, key_source: 'access_token', key_name: 'stale-saved-name' };
  raw = 80;
  await monitor.query({ channel_id: 3, key_source: 'access_token', key_name: '' });
  assert.notEqual(signatures[2], signatures[1]);
  assert.equal(monitor.snapshot()[3].balance, '8');
  assert.equal(monitor.snapshot()[3].single_usage, '0');
});

test('balance token store binds a secret to its HTTPS origin', async () => {
  const credentials = memoryCredentials();
  const tokens = createBalanceTokenStore({ credentials });
  await tokens.save(12, 'https://one.example/api/user/self', 'nap-secret');
  assert.deepEqual(await tokens.status(12, 'https://one.example/other'), { configured: true, available: true });
  assert.equal(await tokens.resolve(12, 'https://one.example/api/user/self'), 'nap-secret');
  assert.equal(await tokens.resolve(12, 'https://two.example/api/user/self'), undefined);
  assert.deepEqual(await tokens.status(12, 'https://two.example/api/user/self'), { configured: false, available: true, destinationChanged: true });
  const savedKey = 'octopus/balance-token-12';
  assert.equal(credentials.records.get(savedKey).payload.origin, 'https://one.example');
  assert.deepEqual([...credentials.records.keys()], [savedKey]);
  await assert.rejects(tokens.save(12, 'http://one.example/api/user/self', 'nap-secret'), /balance_invalid_url/);
  assert.equal(JSON.stringify(await tokens.status(12, 'https://one.example')).includes('nap-secret'), false);
  assert.deepEqual(await tokens.remove(12), { configured: false, available: true });
  assert.deepEqual([...credentials.records.keys()], []);
});

test('balance config normalization and export discard access token fields', () => {
  const store = createStore(':memory:');
  try {
    const secret = 'never-export-nap-token';
    const channel = store.channelCreate({
      name: 'NewAPI',
      base_url: 'https://newapi.example',
      keys: [],
      models: [],
      grants: [],
      balance_config: {
        url: '/api/user/self',
        json_path: '$.data.quota',
        key_source: 'access_token',
        divisor: 500000,
        token: secret,
        access_token: secret,
        secret,
      },
    });
    assert.equal(channel.balance_config.divisor, 500000);
    const exported = JSON.stringify(store.exportAll());
    assert.equal(exported.includes(secret), false);
    assert.equal(JSON.stringify(channel.balance_config).includes(secret), false);
  } finally { store.close(); }
});

test('HTTP balance token route sanitizes save failures and reports origin mismatch safely', async () => {
  const credentials = memoryCredentials();
  const tokens = createBalanceTokenStore({ credentials });
  const channel = fixtureChannel();
  const store = { channelDetailGet(id) { if (id !== 5) throw new Error('missing'); return channel; }, settingGet: () => '' };
  const handler = createHttpHandler({ store, balanceTokens: tokens });

  const saved = await httpRequest(handler, 'POST', '/__dsh-octopus/api/v1/channel/balance-token', {
    channel_id: 5,
    token: 'nap-http-secret',
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.data, { configured: true, available: true });
  assert.equal(JSON.stringify(saved.body).includes('nap-http-secret'), false);

  channel.balance_config.url = 'https://other.example/api/user/self';
  const status = await httpRequest(handler, 'GET', '/__dsh-octopus/api/v1/channel/balance-token?channel_id=5');
  assert.deepEqual(status.body.data, { configured: false, available: true, destinationChanged: true });

  const brokenCredentials = {
    ...memoryCredentials(),
    async modifyRecord() { throw new Error('provider exploded with hidden-token-detail'); },
  };
  const failedHandler = createHttpHandler({
    store: { ...store, channelDetailGet: () => fixtureChannel() },
    balanceTokens: createBalanceTokenStore({ credentials: brokenCredentials }),
  });
  const failure = await httpRequest(failedHandler, 'POST', '/__dsh-octopus/api/v1/channel/balance-token', {
    channel_id: 5,
    token: 'nap-do-not-leak',
  });
  assert.equal(failure.status, 400);
  const responseText = JSON.stringify(failure.body);
  assert.equal(responseText.includes('nap-do-not-leak'), false);
  assert.equal(responseText.includes('provider exploded'), false);
  assert.equal(responseText.includes('hidden-token-detail'), false);
});
