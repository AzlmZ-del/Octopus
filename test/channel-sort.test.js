import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const compareSource = client.slice(client.indexOf('function octoCompareChannels('), client.indexOf('function TKe('));
const compare = runInNewContext(compareSource + ';octoCompareChannels');
const metrics = (count, cost) => ({ request_count: { raw: count }, total_cost: { raw: cost } });
const row = (id, name, count, cost, enabled = true) => ({ channel_id: id, channel_name: name, formatted: metrics(count, cost), enabled });
const ids = rows => Array.from(rows, item => item.channel_id);

test('six channel orders compare raw totals, break metric ties by name, and leave input intact', () => {
  const rows = Object.freeze([row(1, 'Beta', 1000, 2.345), row(2, 'Alpha', 10, 12), row(3, 'Zero', 0, 0), row(4, 'Delta', 10, 2.344)]);
  const expected = { asc: [2, 1, 4, 3], desc: [3, 4, 1, 2], countAsc: [3, 2, 4, 1], countDesc: [1, 2, 4, 3], costAsc: [3, 4, 1, 2], costDesc: [2, 1, 4, 3] };
  for (const [sort, result] of Object.entries(expected)) assert.deepEqual(ids([...rows].sort((a, b) => compare(a, b, sort))), result);
  assert.deepEqual(ids(rows), [1, 2, 3, 4]);
});

function fixture() {
  let rows = [row(1, 'Channel A', 10, 1), row(2, 'Channel B', 20, 2, false)];
  let balances;
  const baselines = { current: new Map() };
  const state = { searchTerms: {}, layouts: {}, sortOrders: {}, channelFilter: 'all' };
  state.setSort = (page, value) => { state.sortOrders[page] = value; };
  const displaySource = client.slice(client.indexOf('function octoChannelDisplayStats('), client.indexOf('function OctopusChannelCardBody('));
  const start = client.indexOf('function TKe('), end = client.indexOf('var DKe,O0,OKe=', start);
  const node = (type, props) => ({ type, ...props });
  const api = runInNewContext(displaySource + compareSource + client.slice(start, end) + ';({ toolbar:TKe, page:EKe, display:octoChannelDisplayStats })', {
    z$: selector => selector(state), uWe: () => ({ data: rows, isError: false, refetch() {} }),
    zt: () => ({ data: balances }), DKe: { useRef: () => baselines, useMemo: fn => fn() },
    O0: { jsx: node }, $g: () => key => key, I$: 'toolbar', C0: 'list', ZGe: 'card', A$: 'dialog', JGe: 'form', J_: 'name-icon', Q_: 'up-icon', W_: 'down-icon',
  });
  return { ...api, state, setRows(value) { rows = value; }, setBalances(value) { balances = value; }, items() { return api.page().children.items; } };
}

test('toolbar accepts all six persisted values and page combines them with search, filters and layouts', () => {
  const f = fixture();
  const options = f.toolbar().sortOptions;
  assert.deepEqual(Array.from(options, option => option.value), ['asc', 'desc', 'countAsc', 'countDesc', 'costAsc', 'costDesc']);
  f.setBalances({});
  for (const option of options) {
    f.toolbar().onSortChange(option.value);
    assert.equal(f.toolbar().sortValue, option.value);
    assert.equal(f.state.sortOrders.channel, option.value);
  }
  f.toolbar().onSortChange('invalid');
  assert.equal(f.state.sortOrders.channel, 'costDesc');
  for (const layout of ['list', 'grid']) {
    f.state.layouts.channel = layout;
    assert.equal(f.page().children.layout, layout);
    assert.deepEqual(ids(f.items()), [2, 1]);
    f.state.channelFilter = 'enabled'; assert.deepEqual(ids(f.items()), [1]);
    f.state.channelFilter = 'disabled'; assert.deepEqual(ids(f.items()), [2]);
    f.state.channelFilter = 'all'; f.state.searchTerms.channel = '  CHANNEL A '; assert.deepEqual(ids(f.items()), [1]);
    f.state.searchTerms.channel = '';
  }
});

test('page sorts the same displayed snapshot through delayed, failed and successful balance publication', () => {
  const f = fixture(); f.state.sortOrders.channel = 'countAsc';
  assert.deepEqual(ids(f.items()), [1, 2]);
  f.setRows([row(1, 'Channel A', 100, 10), row(2, 'Channel B', 20, 2, false)]);
  assert.deepEqual(ids(f.items()), [1, 2], 'pending balance keeps initial display baselines');
  f.setBalances({ 1: { error: 'timeout' } });
  let items = f.items(); assert.deepEqual(ids(items), [1, 2]);
  assert.equal(f.display(items[0], undefined, false, row(1, 'Channel A', 999, 999)), items[0].displayStats, 'virtual card remount uses page snapshot');
  f.setBalances({ 1: { channel_stats: { formatted: metrics(100, 10) } } });
  items = f.items(); assert.deepEqual(ids(items), [2, 1]);
  f.state.sortOrders.channel = 'costDesc'; assert.deepEqual(ids(f.items()), [1, 2]);
  f.setRows([row(1, 'Channel A', 200, 20), row(2, 'Channel B', 300, 30, false)]);
  items = f.items(); assert.deepEqual(ids(items), [2, 1], 'unconfigured channels use live totals while paired channels retain published stats');
  assert.equal(items[1].displayStats.total_cost.raw, 10);
  f.setBalances({}); assert.equal(f.items()[1].displayStats.total_cost.raw, 20);
});

test('empty data keeps loading state and new channel totals initialize without stale baselines', () => {
  const f = fixture(); f.items(); f.setRows(undefined);
  assert.equal(f.page().children.loading, true); assert.deepEqual(ids(f.items()), []);
  f.setRows([row(1, 'Recreated', 50, 5)]);
  assert.equal(f.items()[0].displayStats.request_count.raw, 50);
});

test('new labels exist in all shipped languages and sort preferences remain persisted', () => {
  for (const key of ['countAsc', 'countDesc', 'costAsc', 'costDesc']) assert.equal([...client.matchAll(new RegExp(key + ':`', 'g'))].length, 3);
  assert.ok(client.includes('partialize:e=>({layouts:e.layouts,sortOrders:e.sortOrders,'));
});
