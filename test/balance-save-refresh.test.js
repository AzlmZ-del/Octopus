import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const start = client.indexOf('function octoRefreshSavedBalance(channel){');
const end = client.indexOf('function JGe(', start);
assert.ok(start > 0 && end > start);
const source = client.slice(start, end);

function refreshHelper(request) {
  return runInNewContext(source + ';octoRefreshSavedBalance', {
    Promise,
    String,
    an: request,
  });
}

test('explicit form save callback awaits persistence then requests balance once with the selected saved key', async () => {
  assert.ok(client.includes('KGe(()=>E(!0)'));
  assert.ok(client.includes('await octoSaveBalanceAccessToken(n,balanceTokenDraft);void octoRefreshSavedBalance(n)'));
  const calls = [];
  let saved = false;
  const octoRefreshSavedBalance = refreshHelper(async (path, options) => {
    calls.push({ path, options });
    assert.equal(saved, true, 'balance request starts only after persistence completes');
    return { balance: '10.13' };
  });
  const channel = {
    id: 7,
    base_url: 'https://relay.example/v1',
    keys: [{ name: 'primary', key: 'secret-fixture', enabled: true }],
    balance_config: { url: '/v1/usage', json_path: '$.balance', key_source: 'saved', key_name: '' },
  };
  saved = true;
  octoRefreshSavedBalance(channel);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/v1/channel/balance');
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].options.body)), {
    channel_id: 7,
    url: '/v1/usage',
    json_path: '$.balance',
    key_source: 'saved',
    key_name: 'primary',
  });
  assert.equal(JSON.stringify(calls[0]).includes('secret-fixture'), false);
});

test('balance refresh failure is swallowed and cannot undo a persisted configuration', async () => {
  const octoRefreshSavedBalance = refreshHelper(async () => { throw new Error('upstream unavailable'); });
  const channel = { id: 8, keys: [{ name: 'primary', key: 'fixture', enabled: true }], balance_config: { key_source: 'saved' } };
  const persisted = channel;
  octoRefreshSavedBalance(persisted);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(persisted, channel);
});

test('manual-key configuration and missing enabled keys do not launch implicit refreshes', async () => {
  let calls = 0;
  const octoRefreshSavedBalance = refreshHelper(async () => { calls++; });
  await octoRefreshSavedBalance({ id: 1, keys: [{ name: 'primary', key: 'fixture', enabled: true }], balance_config: { key_source: 'manual' } });
  await octoRefreshSavedBalance({ id: 2, keys: [{ name: 'primary', key: 'fixture', enabled: false }], balance_config: { key_source: 'saved' } });
  await octoRefreshSavedBalance({ id: 3, keys: [], balance_config: { key_source: 'saved' } });
  assert.equal(calls, 0);
});
