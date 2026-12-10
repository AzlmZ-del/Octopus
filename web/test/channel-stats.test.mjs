import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import { QueryClient } from '@tanstack/react-query';
import ts from 'typescript';

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const stamp = n => `2026-12-04T13:00:0${n}.000Z`;
const balance = (n, amount = '100', extra = {}) => ({ balance: amount, checked_at: stamp(n), ...extra });
const row = (id = 4, cost = 1) => ({ channel_id: id, channel_name: 'fixture', enabled: true, models: [], input_cost: cost, output_cost: 0, request_success: 10, request_failed: 1 });
const format = item => ({ channel_id: item.channel_id, formatted: { total_cost: { raw: item.input_cost }, request_count: { raw: item.request_success + item.request_failed } } });
const plain = value => JSON.parse(JSON.stringify(value));

async function fixture() {
  const context = createContext({});
  const helper = new SourceTextModule(compile('../src/lib/channel-stats.ts'), { context });
  await helper.link(() => { throw Error('Helper must only import types'); }); await helper.evaluate();
  let current, rows = [row()], invalidate = async () => {}, response;
  let readDaily = async client => client.getQueryData(['channels', 'stats']);
  const calls = [], queries = [], clients = [];
  const makeClient = () => {
    const client = new QueryClient(); clients.push(client);
    client.setQueryData(['channels', 'stats'], rows);
    client.invalidateQueries = async (filters, behavior) => { calls.push({ client, filters, behavior }); await invalidate(client); };
    return client;
  };
  const imports = {
    '@tanstack/react-query': { queryOptions: options => options, useMutation: options => options, useQueryClient: () => current, useQuery: options => { queries.push(options); return options; } },
    './client': { apiRequest: async (path, options) => { calls.push({ path, options }); if (response instanceof Error) throw response; if (path === '/api/v1/channel/stats?days=1') return rows; return response; } },
    './queries': { channelStatsQueryOptions: { queryKey: ['channels', 'stats'] }, groupListQueryOptions: { queryKey: ['groups', 'list'] }, modelListQueryOptions: { queryKey: ['models', 'list'] } },
    './stats': { formatStatsMetrics: item => ({ total_cost: { raw: item.input_cost + item.output_cost }, request_count: { raw: item.request_success + item.request_failed } }) },
  };
  const module = new SourceTextModule(compile('../src/api/channel.ts'), { context });
  await module.link(specifier => {
    if (specifier === '../lib/channel-stats') return helper;
    const values = imports[specifier]; assert.ok(values, specifier);
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  }); await module.evaluate();
  const coordinator = (client = makeClient()) => ({ client, ...helper.namespace.createChannelStatsCoordinator(client, format, () => readDaily(client)) });
  return { api: module.namespace, helper: helper.namespace, coordinator, makeClient, calls, queries,
    within(client, action) { current = client; return action(module.namespace); },
    setRows(client, value) { client.setQueryData(['channels', 'stats'], value); },
    setInvalidate(value) { invalidate = value; }, setDaily(value) { readDaily = value; }, setResponse(value) { response = value; },
    cleanup() { clients.forEach(client => client.clear()); },
  };
}

test('new successful checks publish balance and stats together, never exposing a partial pending pair', async () => {
  const f = await fixture(), c = f.coordinator();
  const first = await c.sync({ 4: balance(1) });
  assert.equal(first[4].channel_stats.formatted.total_cost.raw, 1);
  f.setRows(c.client, [row(4, 2)]);
  let release; f.setInvalidate(() => new Promise(resolve => { release = resolve; }));
  let resolved = false; const pending = c.sync({ 4: balance(2, '99') }).then(value => { resolved = true; return value; });
  await Promise.resolve(); await Promise.resolve(); assert.equal(resolved, false);
  assert.equal(first[4].balance, '100'); assert.equal(first[4].channel_stats.formatted.total_cost.raw, 1);
  release(); const next = await pending;
  assert.equal(next[4].balance, '99'); assert.equal(next[4].channel_stats.formatted.total_cost.raw, 2);
  f.cleanup();
});

test('balance publication waits for cumulative and daily data and retries failed daily reads', async () => {
  const f = await fixture(), c = f.coordinator();
  f.setDaily(async () => [row(4, .5)]);
  const first = await c.sync({ 4: balance(1) });
  assert.equal(first[4].daily_stats.formatted.total_cost.raw, .5);
  f.setRows(c.client, [row(4, 3)]);
  let release; f.setDaily(() => new Promise(resolve => { release = resolve; }));
  let resolved = false;
  const pending = c.sync({ 4: balance(2, '98') }).then(value => { resolved = true; return value; });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(resolved, false); assert.equal(first[4].balance, '100');
  release([row(4, 1.5)]);
  const second = await pending;
  assert.equal(second[4].balance, '98'); assert.equal(second[4].channel_stats.formatted.total_cost.raw, 3);
  assert.equal(second[4].daily_stats.formatted.total_cost.raw, 1.5);
  f.setDaily(async () => { throw Error('daily unavailable'); });
  const failed = await c.sync({ 4: balance(3, '97') });
  assert.equal(failed[4].balance, '98'); assert.equal(failed[4].daily_stats, second[4].daily_stats);
  f.setDaily(async () => []);
  assert.equal((await c.sync({ 4: balance(3, '97') }))[4].balance, '98');
  f.setDaily(async () => [row(4, 2)]);
  assert.equal((await c.sync({ 4: balance(3, '97') }))[4].daily_stats.formatted.total_cost.raw, 2);
  f.cleanup();
});

test('duplicate/concurrent/older checks do not refresh twice; clear allows the same check to republish', async () => {
  const f = await fixture(), c = f.coordinator(); const input = { 4: balance(1) };
  const [first, second] = await Promise.all([c.sync(input), c.sync(input)]);
  assert.equal(first[4].channel_stats, second[4].channel_stats); assert.equal(f.calls.length, 1);
  await c.sync({ 4: balance(3, '97') });
  assert.equal((await c.sync({ 4: balance(2, '99') }))[4].balance, '97'); assert.equal(f.calls.length, 2);
  f.setRows(c.client, [row(4, 0)]); await c.clear();
  const next = await c.sync({ 4: balance(3, '97') }); assert.equal(next[4].channel_stats.formatted.total_cost.raw, 0);
  for (const call of f.calls) { assert.deepEqual(plain(call.filters), { queryKey: ['channels', 'stats'], exact: true }); assert.deepEqual(plain(call.behavior), { throwOnError: true, cancelRefetch: true }); }
  f.cleanup();
});

test('balance errors, refreshing and stats read failure retain pairs and allow same-check retry', async () => {
  const f = await fixture(), c = f.coordinator(); const first = await c.sync({ 4: balance(1) });
  for (const extra of [{ refreshing: true }, { error: 'balance_timeout' }]) {
    const next = await c.sync({ 4: balance(2, '99', extra) }); assert.equal(next[4].balance, '100'); assert.equal(next[4].channel_stats, first[4].channel_stats);
  }
  f.setInvalidate(() => { throw Error('stats unavailable'); });
  assert.equal((await c.sync({ 4: balance(2, '99') }))[4].balance, '100');
  f.setInvalidate(async () => {}); f.setRows(c.client, [row(4, 2)]);
  assert.equal((await c.sync({ 4: balance(2, '99') }))[4].balance, '99');
  f.cleanup();
});

test('initial invalid checks and missing stats never publish balance, disappeared channels release state', async () => {
  const f = await fixture(), c = f.coordinator(); assert.equal(await c.sync(undefined), undefined);
  for (const value of [{ refreshing: true }, { balance: '100' }, { checked_at: stamp(1) }, balance(1, 'bad'), balance(1, '100', { error: 'failed' })]) assert.equal((await c.sync({ 4: value }))[4].balance, undefined);
  assert.equal(f.calls.length, 0);
  f.setRows(c.client, []); assert.equal((await c.sync({ 4: balance(1) }))[4].balance, undefined);
  f.setRows(c.client, [row()]); assert.equal((await c.sync({ 4: balance(1) }))[4].balance, '100');
  await c.sync({}); assert.equal((await c.sync({ 4: { error: 'failed' } }))[4].balance, undefined);
  f.cleanup();
});

test('channels publish independently and spend timing starts only once at paired publication', async () => {
  const f = await fixture(), c = f.coordinator(); f.setRows(c.client, [row(4), row(5, 5)]);
  const first = await c.sync({ 4: balance(1, '99', { usage_event: 1, usage_at: 1, single_usage: '1' }), 5: balance(1, '50') });
  assert.ok(first[4].usage_at > 1);
  const unchanged = await c.sync({ 4: balance(1, '99', { usage_event: 1, usage_at: 1 }), 5: balance(2, '49', { error: 'failed' }) });
  assert.equal(unchanged[4].usage_at, first[4].usage_at); assert.equal(unchanged[5].channel_stats, first[5].channel_stats);
  f.cleanup();
});

test('display selection follows explicit display stats, pair, live unconfigured or frozen baseline priority', async () => {
  const f = await fixture(); const display = f.helper.channelDisplayStats;
  const baseline = { formatted: { value: 1 } }, live = { formatted: { value: 2 } }, pair = { channel_stats: { formatted: { value: 3 } } };
  assert.equal(display(live, undefined, false, baseline), baseline.formatted);
  assert.equal(display(live, { error: 'failed' }, true, baseline), baseline.formatted);
  assert.equal(display(live, pair, true, baseline), pair.channel_stats.formatted);
  assert.equal(display(live, undefined, true, baseline), live.formatted);
  const custom = { ...live, displayStats: { value: 4 } }; assert.equal(display(custom, pair, true, baseline), custom.displayStats);
  f.cleanup();
});

test('cache hooks share pairing only inside a QueryClient and forward enabled signal and 1000ms polling', async () => {
  const f = await fixture(), a = f.makeClient(), b = f.makeClient(); f.setRows(b, [row(4, 7)]);
  const qa = f.within(a, api => api.useChannelBalanceCache(false)); const qb = f.within(b, api => api.useChannelBalanceCache());
  assert.deepEqual(plain(qa.queryKey), ['channels', 'balance-cache']); assert.equal(qa.enabled, false); assert.equal(qb.enabled, true); assert.equal(qa.refetchInterval, 1000);
  f.setResponse({ 4: balance(1) }); const signal = new AbortController().signal;
  const first = await qa.queryFn({ signal }); const other = await qb.queryFn({ signal });
  assert.equal(first[4].channel_stats.formatted.total_cost.raw, 1); assert.equal(other[4].channel_stats.formatted.total_cost.raw, 7);
  const get = f.calls.find(call => call.path); assert.equal(get.path, '/api/v1/channel/balance-cache'); assert.equal(get.options.signal, signal);
  f.setRows(a, [row(4, 2)]); await f.api.clearChannelBalanceStats(a);
  assert.equal((await qa.queryFn({ signal }))[4].channel_stats.formatted.total_cost.raw, 2);
  assert.equal((await qb.queryFn({ signal }))[4].channel_stats.formatted.total_cost.raw, 7);
  f.cleanup();
});

test('saved refresh never sends saved key secret, skips manual/missing keys and swallows refresh failure', async () => {
  const f = await fixture();
  const channel = { id: 7, keys: [{ name: 'primary', key: 'test-private-key', enabled: true }], balance_config: { url: '/v1/usage', json_path: '$.balance', key_source: 'saved' } };
  await f.api.refreshSavedChannelBalance(channel);
  assert.deepEqual(plain(f.calls[0]), { path: '/api/v1/channel/balance', options: { method: 'POST', body: { channel_id: 7, url: '/v1/usage', json_path: '$.balance', key_source: 'saved', key_name: 'primary' } } });
  assert.equal(JSON.stringify(f.calls).includes('test-private-key'), false);
  f.calls.length = 0;
  await f.api.refreshSavedChannelBalance({ ...channel, balance_config: { key_source: 'manual' } });
  await f.api.refreshSavedChannelBalance({ ...channel, keys: [] }); assert.equal(f.calls.length, 0);
  f.setResponse(Error('upstream unavailable'));
  await f.api.refreshSavedChannelBalance({ ...channel, balance_config: { key_source: 'access_token', divisor: 500000 } });
  assert.equal(f.calls[0].options.body.divisor, 500000); assert.equal(f.calls[0].options.body.key_name, '');
  f.cleanup();
});
