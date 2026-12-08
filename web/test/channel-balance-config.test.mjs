import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const plain = value => JSON.parse(JSON.stringify(value));
async function fixture() {
  const context = createContext({}), calls = [];
  const state = new SourceTextModule(compile('../src/components/modules/channel/state.ts'), { context });
  await state.link(() => { throw Error('State should only import types'); }); await state.evaluate();
  let response = { configured: true, available: true };
  const imports = {
    '@tanstack/react-query': { queryOptions: value => value, useQuery() {}, useMutation() {}, useQueryClient() {} },
    '../lib/channel-stats': { createChannelStatsCoordinator() {}, channelDisplayStats() {} },
    './client': { apiRequest: async (path, options) => { calls.push({ path, options }); if (response instanceof Error) throw response; return response; } },
    './queries': { channelStatsQueryOptions: { queryKey: ['channels', 'stats'] }, groupListQueryOptions: {}, modelListQueryOptions: {} },
    './stats': { formatStatsMetrics() {} },
  };
  const api = new SourceTextModule(compile('../src/api/channel.ts'), { context });
  await api.link(specifier => { const values = imports[specifier]; assert.ok(values, specifier); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); }); await api.evaluate();
  const detail = config => ({ ...state.namespace.toChannelDetail(state.namespace.emptyFormState, 7), balance_config: config });
  return { state: state.namespace, api: api.namespace, calls, detail, setResponse(value) { response = value; } };
}
const config = { url: '/api/user/self', json_path: '$.data.quota', key_source: 'access_token', key_name: '', divisor: 500000 };

test('balance configuration roundtrips all supported sources without aliasing', async () => {
  const f = await fixture();
  for (const source of ['saved', 'manual', 'access_token']) {
    const input = { ...config, key_source: source, key_name: 'primary' };
    const state = f.state.fromChannel(f.detail(input));
    assert.deepEqual(plain(state.balance_config), input); assert.notEqual(state.balance_config, input);
    const saved = f.state.toChannelDetail(state, 7);
    assert.deepEqual(plain(saved.balance_config), input); assert.notEqual(saved.balance_config, state.balance_config);
    saved.balance_config.url = '/changed'; assert.equal(state.balance_config.url, input.url);
  }
});

test('both read and save whitelist configuration and exclude secret drafts', async () => {
  const f = await fixture();
  const state = f.state.fromChannel(f.detail({ ...config, token: 'read-private-token', key: 'read-manual-secret', access_token: 'read-other-secret' }));
  assert.deepEqual(Object.keys(state.balance_config).sort(), Object.keys(config).sort());
  state.balance_config.token = 'save-private-token'; state.balance_config.key = 'save-manual-secret'; state.balanceTokenDraft = { token: 'top-secret' }; state.manualKey = 'manual-secret';
  const saved = f.state.toChannelDetail(state, 7);
  assert.deepEqual(plain(saved.balance_config), config);
  assert.equal(JSON.stringify(saved).includes('secret'), false); assert.equal(JSON.stringify(saved).includes('private-token'), false);
});

test('old data without balance config stays omitted, partial configs use server defaults and divisor rejects invalid values', async () => {
  const f = await fixture(); const old = f.detail(undefined); delete old.balance_config;
  const state = f.state.fromChannel(old); assert.equal(state.balance_config, undefined);
  assert.equal(Object.hasOwn(f.state.toChannelDetail(state, 7), 'balance_config'), false);
  assert.equal(Object.hasOwn(f.state.toChannelDetail(f.state.emptyFormState, 0), 'balance_config'), false);
  const partial = f.state.fromChannel(f.detail({ url: ' /usage ' }));
  assert.deepEqual(plain(partial.balance_config), { url: '/usage', json_path: '$.balance', key_source: 'saved', key_name: '', divisor: 1 });
  for (const divisor of [0, -1, NaN, Infinity, '100', null]) {
    assert.throws(() => f.state.toChannelDetail({ ...state, balance_config: { ...config, divisor } }, 7), /balance_invalid_divisor/);
  }
});

test('credential status uses encoded GET channel ID and forwards signal without returning secret fields', async () => {
  const f = await fixture(), signal = new AbortController().signal;
  f.setResponse({ configured: false, available: true, destinationChanged: true, token: 'should-not-return' });
  const status = await f.api.getBalanceTokenStatus(7, signal);
  assert.equal(f.calls[0].path, '/api/v1/channel/balance-token?channel_id=7');
  assert.equal(f.calls[0].options.signal, signal); assert.equal(f.calls[0].options.body, undefined);
  assert.deepEqual(plain(status), { configured: false, available: true, destinationChanged: true });
});

test('credential save and remove only post their intended fields and forward signal', async () => {
  const f = await fixture(), signal = new AbortController().signal;
  const draft = { token: 'test-post-only', extra: 'drop-me' };
  const result = await f.api.saveBalanceToken(7, draft, signal);
  assert.deepEqual(plain(f.calls[0].options.body), { channel_id: 7, token: 'test-post-only' });
  assert.equal(f.calls[0].options.method, 'POST'); assert.equal(f.calls[0].options.signal, signal);
  assert.equal(f.calls[0].path.includes('test-post-only'), false); assert.equal(JSON.stringify(result).includes('test-post-only'), false);
  await f.api.saveBalanceToken(7, { remove: true, token: 'must-not-send' }, signal);
  assert.deepEqual(plain(f.calls[1].options.body), { channel_id: 7, remove: true });
  assert.equal(f.calls[1].options.signal, signal);
  const error = Error('balance_token_save_failed'); f.setResponse(error);
  await assert.rejects(f.api.saveBalanceToken(7, draft), value => value === error);
});
