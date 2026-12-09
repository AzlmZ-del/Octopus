import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, createContext } from 'node:vm';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('../src/components/modules/log/filters.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const module = new SourceTextModule(code, { context: createContext({}) });
await module.link(() => { throw Error('Filters must be pure'); }); await module.evaluate();
const { describeLogs, filterLogs, defaultLogFilters, logOptions } = module.namespace;
const logs = [
    { id: 3, status: 'success', group_id: 7, group_name: '日常分组', target_channel_id: 2, target_channel_name: '主线路', target_model: 'GPT-SOL', retry_errors: [{ target_channel_id: 1, target_channel_name: '备用线路', target_model: 'DeepSeek-V4' }] },
    { id: 2, status: 'failed', group_id: 7, model: '日常分组 / GPT-SOL', target_channel_key: '主线路 备用 Key', target_model: 'GPT-SOL' },
    { id: 1, status: 'canceled', group_id: 8, group_name: '测试分组' },
];
const rows = describeLogs(logs, [{ channel_id: 1, channel_name: '主' }, { channel_id: 2, channel_name: '主线路' }], [{ id: 7, name: '日常分组' }]);
const ids = (options = {}) => Array.from(filterLogs(rows, { ...defaultLogFilters, ...options }), log => log.id);

test('search finds group, model and retried channel names with trimmed case-insensitive terms', () => {
    for (const query of ['  gPt-sOl ', '日常分组']) assert.deepEqual(ids({ query }), [3, 2]);
    for (const query of ['备用线路', 'deepseek']) assert.deepEqual(ids({ query }), [3]);
    assert.deepEqual(ids({ query: 'missing' }), []);
});

test('combined filters match longest legacy channel prefix and preserve retry outcome semantics', () => {
    assert.deepEqual(ids({ channels: ['2'], groups: ['7'], query: 'gpt', statuses: ['failed'] }), [2]);
    assert.deepEqual(ids({ channels: ['1'], statuses: ['failed'] }), []);
    assert.deepEqual(ids({ channels: ['1'], statuses: ['success'] }), [3]);
    assert.deepEqual(ids({ statuses: ['notFailed'] }), [3, 1]);
    assert.deepEqual(ids({ statuses: ['failed', 'canceled'], order: 'oldest' }), [1, 2]);
    assert.deepEqual(ids({ channels: ['1', '2'] }), [3, 2]);
    assert.deepEqual(ids({ channels: ['2'], groups: ['8'] }), []);
    assert.deepEqual(ids(), [3, 2, 1]);
    assert.deepEqual(logs.map(log => log.id), [3, 2, 1]);
});

test('in-progress includes waiting, retrying and streaming and drops terminal requests', () => {
    for (const status of ['running', 'committed', 'success', 'failed', 'canceled']) {
        const selected = filterLogs(describeLogs([{ ...logs[0], status }]), { ...defaultLogFilters, statuses: ['inProgress'] });
        assert.equal(selected.length, ['running', 'committed'].includes(status) ? 1 : 0);
    }
    const rows = describeLogs([{ ...logs[0], id: 6, status: 'running', sending: false }, { ...logs[0], id: 5, status: 'committed' }, ...logs]);
    assert.deepEqual(Array.from(filterLogs(rows, { ...defaultLogFilters, statuses: ['inProgress', 'failed'] }), log => log.id), [6, 5, 2]);
});

test('selected labels survive disappearing logs while duplicate route options collapse', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(logOptions([{ id: '1', name: 'A' }, { id: '1', name: 'A' }], ['2'], { 2: 'B' }))), [['1', 'A'], ['2', 'B']]);
});
