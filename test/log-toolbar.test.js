import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
// Load the pure helpers from the self-contained client without starting React.
const source = client.match(/const octoDefaultLogFilters = [\s\S]*?(?=const octoLogActionCopy)/)?.[0];
assert.ok(source);
const { describe, filter, defaults } = runInNewContext(`${source}\n({ describe: octoDescribeLogs, filter: octoFilterLogs, defaults: octoDefaultLogFilters })`);
const logs = [
  { id: 3, status: 'success', group_id: 7, group_name: '日常分组', target_channel_id: 2, target_channel_name: '主线路', target_model: 'GPT-SOL', retry_errors: [{ target_channel_id: 1, target_channel_name: '备用线路', target_model: 'DeepSeek-V4' }] },
  { id: 2, status: 'failed', group_id: 7, model: '日常分组 / GPT-SOL', target_channel_key: '主线路 备用 Key', target_model: 'GPT-SOL' },
  { id: 1, status: 'canceled', group_id: 8, group_name: '测试分组' },
];
const rows = describe(logs, [{ channel_id: 1, channel_name: '主' }, { channel_id: 2, channel_name: '主线路' }], [{ id: 7, name: '日常分组' }]);
const ids = (options = {}) => Array.from(filter(rows, { ...defaults, ...options }), log => log.id);

test('searches channel, group and model names, including retried routes', () => {
  assert.deepEqual(ids({ query: '  gPt-sOl ' }), [3, 2]);
  assert.deepEqual(ids({ query: '日常分组' }), [3, 2]);
  assert.deepEqual(ids({ query: '备用线路' }), [3]);
  assert.deepEqual(ids({ query: 'deepseek' }), [3]);
  assert.deepEqual(ids({ query: '不存在的模型' }), []);
});

test('combines filters and sorts without treating a successful retry as a failed request', () => {
  assert.deepEqual(ids({ channels: ['2'], groups: ['7'], query: 'gpt', statuses: ['failed'] }), [2]);
  assert.deepEqual(ids({ channels: ['1'], statuses: ['failed'] }), []);
  assert.deepEqual(ids({ channels: ['1'], statuses: ['success'] }), [3]);
  assert.deepEqual(ids({ statuses: ['canceled'] }), [1]);
  assert.deepEqual(ids({ statuses: ['notFailed'] }), [3, 1]);
  assert.deepEqual(ids({ order: 'oldest' }), [1, 2, 3]);
  assert.deepEqual(ids(), [3, 2, 1]);
});

test('includes waiting, retrying and streaming requests in the in-progress filter', () => {
  const activeLogs = [
    { ...logs[0], id: 6, status: 'running', sending: false, target_channel_id: 0, target_channel_name: '', retry_errors: [] },
    { ...logs[0], id: 5, status: 'running', sending: true, round: 2 },
    { ...logs[0], id: 4, status: 'committed' },
    ...logs,
    { id: 0, status: 'unknown' },
  ];
  const activeRows = describe(activeLogs);
  const select = (options = {}) => Array.from(filter(activeRows, { ...defaults, ...options }), log => log.id);
  assert.deepEqual(select({ statuses: ['inProgress'] }), [6, 5, 4]);
  assert.deepEqual(select({ statuses: ['inProgress', 'failed'] }), [6, 5, 4, 2]);
  assert.deepEqual(select({ statuses: ['inProgress', 'success'] }), [6, 5, 4, 3]);
  assert.deepEqual(select({ statuses: ['inProgress'], channels: ['2'], groups: ['7'], query: 'gpt', order: 'oldest' }), [4, 5]);
  assert.deepEqual(select({ statuses: ['notFailed'] }), [3, 1]);
  assert.deepEqual(select(), [6, 5, 4, 3, 2, 1, 0]);
});

test('removes a request from in-progress results when its live status becomes terminal', () => {
  const select = status => Array.from(filter(describe([{ ...logs[0], status }]), { ...defaults, statuses: ['inProgress'] }), log => log.id);
  assert.deepEqual(select('running'), [3]);
  assert.deepEqual(select('committed'), [3]);
  for (const status of ['success', 'failed', 'canceled']) assert.deepEqual(select(status), []);
});

test('selects multiple values inside one filter group and clears them independently', () => {
  assert.deepEqual(ids({ channels: ['1', '2'] }), [3, 2]);
  assert.deepEqual(ids({ channels: ['2'], groups: ['8'] }), []);
  assert.deepEqual(ids({ statuses: ['failed', 'canceled'] }), [2, 1]);
  assert.deepEqual(ids({ statuses: ['notFailed', 'canceled'] }), [3, 1]);
});
