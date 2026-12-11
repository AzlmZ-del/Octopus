import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { parseLogRetentionLimit, SETTING_KEY } from '../lib/constants.js';
import { createStore } from '../lib/store.js';
import { createRuntimeManager } from '../lib/router.js';
import { createHttpHandler } from '../lib/http.js';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const ids = runtime => runtime.listLogsSnapshot().map(log => log.id);

function request(handler, path, payload, method = 'POST') {
  const req = new EventEmitter();
  Object.assign(req, { url: '/__dsh-octopus/api/v1/' + path, method, headers: { 'content-type': 'application/json' } });
  return new Promise((resolve, reject) => {
    const res = { setHeader() {}, end(body) { resolve({ status: this.statusCode, body: body ? JSON.parse(body) : null }); } };
    Promise.resolve(handler(req, res)).catch(reject);
    queueMicrotask(() => { if (payload !== undefined) req.emit('data', Buffer.from(JSON.stringify(payload))); req.emit('end'); });
  });
}

test('retention accepts bounded integers and rejects invalid values', () => {
  for (const value of [1, 100, 10000, '250']) assert.equal(parseLogRetentionLimit(value), Number(value));
  for (const value of ['', ' ', null, undefined, true, false, [], {}, 0, -1, 1.5, NaN, Infinity, 10001, 'invalid']) {
    assert.throws(() => parseLogRetentionLimit(value), /integer between 1 and 10000/);
  }
});

test('retention setting defaults to 100 and persists across reopen and backup import', t => {
  const folder = mkdtempSync(join(tmpdir(), 'octopus-log-limit-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  let store = createStore(join(folder, 'settings.db'));
  try {
    assert.equal(store.settingGet(SETTING_KEY.LogRetentionLimit), '100');
    store.settingSet(SETTING_KEY.LogRetentionLimit, '250');
    const dump = store.exportAll();
    store.close(); store = createStore(join(folder, 'settings.db'));
    assert.equal(store.settingGet(SETTING_KEY.LogRetentionLimit), '250');
    const restoredRuntime = createRuntimeManager({ logRetentionLimit: store.settingGet(SETTING_KEY.LogRetentionLimit) });
    assert.equal(restoredRuntime.getLogRetentionLimit(), 250);
    const copy = createStore(':memory:');
    try {
      copy.importIncremental(dump);
      assert.equal(copy.settingGet(SETTING_KEY.LogRetentionLimit), '250');
      for (const value of [0, 10001, 'bad', '', null, false]) {
        assert.throws(() => copy.settingSet(SETTING_KEY.LogRetentionLimit, value));
        assert.equal(copy.settingGet(SETTING_KEY.LogRetentionLimit), '250');
      }
      assert.throws(() => copy.importIncremental({ ...dump, settings: [{ key: SETTING_KEY.LogRetentionLimit, value: 0 }] }));
      assert.equal(copy.settingGet(SETTING_KEY.LogRetentionLimit), '250');
    } finally { copy.close(); }
  } finally { store.close(); }
});

test('request logs and details survive database reopen without resurrecting active requests', t => {
  const folder = mkdtempSync(join(tmpdir(), 'octopus-log-history-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, 'history.db');
  let store = createStore(path);
  try {
    let runtime = createRuntimeManager({ logHistory: store.logHistory });
    const success = runtime.createRequestLog({ model: 'fixture', requestBody: 'sample request' });
    runtime.setLogResponseBody(success, 'sample response');
    runtime.updateRequestLog(success, { status: 'success', cost: .25, target_channel_name: 'sample channel' });
    const failed = runtime.createRequestLog({ model: 'failed' });
    runtime.updateRequestLog(failed, { status: 'failed', error: 'sample failure', retry_errors: [{ round: 1, error: 'sample retry' }] });
    const active = runtime.createRequestLog({ model: 'interrupted' });
    runtime.updateRequestLog(active, { status: 'committed', sending: true });
    store.close(); store = createStore(path);
    const archived = [];
    runtime = createRuntimeManager({ logHistory: store.logHistory, archiveFailure: log => archived.push(log) });
    assert.deepEqual(ids(runtime), [active, failed, success]);
    assert.equal(runtime.getLogRequestBody(success), 'sample request');
    assert.equal(runtime.getLogResponseBody(success), 'sample response');
    const logs = runtime.listLogsSnapshot();
    assert.equal(logs[0].status, 'canceled'); assert.equal(logs[0].sending, false);
    assert.equal(logs[0].error_code, 'GATEWAY_RESTARTED');
    assert.equal(logs[1].retry_errors[0].error, 'sample retry');
    assert.equal(logs[2].cost, .25); assert.equal(logs[2].target_channel_name, 'sample channel');
    assert.equal(archived.length, 0, 'restoration must not archive failures twice');
    assert.equal(JSON.stringify(store.exportAll()).includes('sample request'), false);
    assert.ok(runtime.createRequestLog({ model: 'after restart' }) > active);
  } finally { store.close(); }
});

test('persisted retention and clearing stay effective after reactivation and IDs never rewind', () => {
  const store = createStore(':memory:');
  try {
    let runtime = createRuntimeManager({ logHistory: store.logHistory, logRetentionLimit: 3 });
    for (let i = 0; i < 5; i++) {
      const id = runtime.createRequestLog({ model: 'fixture', requestBody: `request-${i}` });
      runtime.updateRequestLog(id, { status: 'success' });
    }
    assert.deepEqual(store.logHistory.load().map(row => row.entry.id), [3, 4, 5]);
    runtime.setLogRetentionLimit(2);
    runtime = createRuntimeManager({ logHistory: store.logHistory, logRetentionLimit: 2 });
    assert.deepEqual(ids(runtime), [5, 4]);
    const active = runtime.createRequestLog({ model: 'active' });
    runtime.clearCompletedLogs();
    assert.deepEqual(store.logHistory.load().map(row => row.entry.id), [active]);
    runtime.updateRequestLog(4, { status: 'failed' });
    assert.deepEqual(store.logHistory.load().map(row => row.entry.id), [active]);
    runtime.updateRequestLog(active, { status: 'success' }); runtime.clearCompletedLogs();
    runtime = createRuntimeManager({ logHistory: store.logHistory });
    assert.deepEqual(ids(runtime), []);
    assert.ok(runtime.createRequestLog({ model: 'next' }) > active);
  } finally { store.close(); }
});

test('streaming character updates do not write history and persistence errors do not fail requests', () => {
  let writes = 0;
  const logHistory = { nextId: () => 1, load: () => [], remove() {}, save() { writes++; } };
  const runtime = createRuntimeManager({ logHistory });
  const id = runtime.createRequestLog({ model: 'fixture' });
  for (let i = 1; i <= 100; i++) runtime.updateRequestLog(id, { output_chars: i });
  assert.equal(writes, 1);
  runtime.updateRequestLog(id, { status: 'success' }); assert.equal(writes, 2);
  logHistory.save = () => { throw Object.assign(Error('fixture'), { code: 'SQLITE_FULL' }); };
  const original = console.error; const errors = [];
  try {
    console.error = (...args) => errors.push(args);
    assert.doesNotThrow(() => runtime.updateRequestLog(id, { cost: 1 }));
    assert.equal(runtime.listLogsSnapshot()[0].cost, 1); assert.equal(errors.length, 1);
  } finally { console.error = original; }
});

test('restoring interrupted logs still succeeds when saving the canceled state fails', () => {
  const source = createRuntimeManager();
  source.createRequestLog({ model: 'interrupted' });
  const logHistory = {
    nextId: () => 2, load: () => [{ entry: source.listLogsSnapshot()[0], requestBody: 'sample', responseBody: '' }],
    save() { throw Object.assign(Error('disk full'), { code: 'SQLITE_FULL' }); }, remove() {},
  };
  const original = console.error; const errors = [];
  try {
    console.error = (...args) => errors.push(args);
    const restored = createRuntimeManager({ logHistory });
    assert.equal(restored.listLogsSnapshot()[0].status, 'canceled');
    assert.equal(restored.getLogRequestBody(1), 'sample');
    assert.equal(errors.length, 1);
  } finally { console.error = original; }
});

test('failed disk clearing preserves the visible logs and automatic trimming cannot fail a request', () => {
  const logHistory = { nextId: () => 1, load: () => [], save() {}, remove() { throw Error('disk unavailable'); } };
  const runtime = createRuntimeManager({ logHistory, logRetentionLimit: 1 });
  const id = runtime.createRequestLog({ model: 'fixture' });
  runtime.updateRequestLog(id, { status: 'success' });
  assert.throws(() => runtime.clearCompletedLogs(), /disk unavailable/);
  assert.deepEqual(ids(runtime), [id]);
  const original = console.error; const errors = [];
  try {
    console.error = (...args) => errors.push(args);
    assert.doesNotThrow(() => runtime.createRequestLog({ model: 'next' }));
    assert.deepEqual(ids(runtime), [id + 1]); assert.equal(errors.length, 1);
  } finally { console.error = original; }
});

test('default runtime keeps 100 while a larger configured limit retains over 100 records', () => {
  for (const [limit, expected] of [[undefined, 100], [250, 150]]) {
    const runtime = createRuntimeManager(limit === undefined ? {} : { logRetentionLimit: limit });
    for (let i = 0; i < 150; i++) runtime.updateRequestLog(runtime.createRequestLog({ model: 'fixture' }), { status: 'success' });
    assert.equal(ids(runtime).length, expected);
    assert.equal(ids(runtime)[0], 150);
  }
});

test('lowering retention trims oldest bodies and broadcasts the authoritative snapshot', () => {
  const runtime = createRuntimeManager({ logRetentionLimit: 5 });
  for (let i = 1; i <= 5; i++) {
    const id = runtime.createRequestLog({ model: 'fixture', requestBody: 'request-' + i });
    runtime.setLogResponseBody(id, 'response-' + i);
    runtime.updateRequestLog(id, { status: 'success' });
  }
  const events = [];
  runtime.subscribeLogEvents((...args) => events.push(args));
  runtime.setLogRetentionLimit('2');
  assert.equal(runtime.getLogRetentionLimit(), 2);
  assert.deepEqual(ids(runtime), [5, 4]);
  assert.equal(runtime.getLogRequestBody(1), '');
  assert.equal(runtime.getLogResponseBody(1), '');
  assert.equal(runtime.getLogRequestBody(4), 'request-4');
  assert.deepEqual(events.map(event => event[0]), ['retention', 'snapshot']);
  assert.deepEqual(events[1][1].map(log => log.id), [5, 4]);
  runtime.setLogRetentionLimit(5);
  assert.deepEqual(ids(runtime), [5, 4], 'increasing retention cannot recover evicted logs');
  for (let i = 0; i < 4; i++) runtime.createRequestLog({ model: 'new' });
  assert.deepEqual(ids(runtime), [9, 8, 7, 6, 5]);
  assert.throws(() => runtime.setLogRetentionLimit(0));
  assert.equal(runtime.getLogRetentionLimit(), 5);
});

test('evicting an active log preserves cancellation and late failure archiving', () => {
  const archived = [], runtime = createRuntimeManager({ logRetentionLimit: 2, archiveFailure: entry => archived.push(entry) });
  const old = runtime.createRequestLog({ model: 'active' });
  const controller = new AbortController();
  runtime.registerAbortControllers(old, controller);
  runtime.createRequestLog({ model: 'new' }); runtime.createRequestLog({ model: 'newer' });
  runtime.setLogRetentionLimit(1);
  runtime.stopRequest(old);
  assert.equal(controller.signal.aborted, true);
  runtime.updateRequestLog(old, { status: 'failed', error: 'late' });
  assert.equal(archived.length, 1);
  assert.equal(archived[0].id, old);
  assert.equal(ids(runtime).length, 1);
  assert.equal(ids(runtime).includes(old), false);
});

test('settings API applies valid retention immediately and invalid requests leave state unchanged', async () => {
  const store = createStore(':memory:'), runtime = createRuntimeManager();
  const handler = createHttpHandler({ store, runtime });
  try {
    for (let i = 0; i < 5; i++) runtime.createRequestLog({ model: 'fixture' });
    const result = await request(handler, 'setting/set', { key: SETTING_KEY.LogRetentionLimit, value: '2' });
    assert.equal(result.status, 200);
    assert.deepEqual(ids(runtime), [5, 4]);
    assert.equal(store.settingGet(SETTING_KEY.LogRetentionLimit), '2');
    for (const value of ['bad', 0, null, 10001]) {
      assert.equal((await request(handler, 'setting/set', { key: SETTING_KEY.LogRetentionLimit, value })).status, 400);
      assert.equal(runtime.getLogRetentionLimit(), 2);
    }
    const dump = store.exportAll();
    dump.settings = [{ key: SETTING_KEY.LogRetentionLimit, value: '1' }];
    assert.equal((await request(handler, 'setting/import', dump)).status, 200);
    assert.deepEqual(ids(runtime), [5]);
  } finally { handler.closeAllStreams(); store.close(); }
});

test('SSE sends the configured retention before its initial snapshot', async () => {
  const runtime = createRuntimeManager({ logRetentionLimit: 250 }), store = createStore(':memory:');
  for (let i = 0; i < 150; i++) runtime.createRequestLog({ model: 'fixture' });
  const handler = createHttpHandler({ store, runtime });
  const req = new EventEmitter(), res = new EventEmitter(), chunks = [];
  Object.assign(req, { url: '/__dsh-octopus/api/v1/log/overview/stream', method: 'GET' });
  Object.assign(res, { writeHead(status) { this.statusCode = status; }, write(chunk) { chunks.push(chunk); }, end() { this.writableEnded = true; } });
  try {
    await handler(req, res);
    assert.equal(res.statusCode, 200);
    assert.ok(chunks[0].startsWith('event: retention\ndata: 250\n\nevent: snapshot\n'));
    const snapshot = chunks[0].split('event: snapshot\ndata: ')[1].trim();
    assert.equal(JSON.parse(snapshot).length, 150);
    runtime.setLogRetentionLimit(2);
    assert.ok(chunks.some(chunk => chunk.startsWith('event: retention\ndata: 2\n')));
    assert.equal(JSON.parse(chunks.at(-1).split('data: ')[1]).length, 2);
    const source = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8');
    assert.ok(source.includes('logRetentionLimit: store.settingGet(SETTING_KEY.LogRetentionLimit)'));
  } finally { handler.closeAllStreams(); store.close(); }
});

function logClient() {
  const from = client.indexOf('function octoEmitLogs('), to = client.indexOf('function octoStopLogStream(', from);
  const listeners = new Map();
  const api = runInNewContext(client.slice(from, to) + ';({start:octoStartLogStream,flush:octoFlushLogs,logs:()=>octoLogSnap.logs})', {
    octoLogMap: new Map(), octoLogSubs: new Set(), octoLogSnap: {}, octoLogEs: null, octoLogRaf: 0, octoLogDirty: false, octoLogRetryTimer: 0,
    nn: '/fixture', on: { invalidateQueries() {} }, zh: { queryKey: ['channels', 'stats'] },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, clearTimeout() {},
    EventSource: class { constructor() { this.readyState = 1; } addEventListener(name, callback) { listeners.set(name, callback); } },
  });
  api.start();
  return { ...api, emit(name, data) { listeners.get(name)({ data: JSON.stringify(data) }); } };
}

test('client honors server retention above 100 and trims snapshots and incremental updates', () => {
  const c = logClient();
  c.emit('retention', 250);
  c.emit('snapshot', Array.from({ length: 180 }, (_, i) => ({ id: i + 1, status: 'running' })));
  assert.equal(c.logs().length, 180);
  c.emit('log', { id: 181, status: 'running' }); c.flush();
  assert.equal(c.logs().length, 181);
  c.emit('retention', 3); c.flush();
  assert.deepEqual(Array.from(c.logs(), log => log.id), [181, 180, 179]);
  for (const invalid of [0, 10001, 1.5, null, '100']) c.emit('retention', invalid);
  c.emit('log', { id: 182, status: 'running' }); c.flush();
  assert.deepEqual(Array.from(c.logs(), log => log.id), [182, 181, 180]);
});

function settingsUI() {
  const from = client.indexOf('function k2e(){'), to = client.indexOf('var W9,', from);
  const hooks = [], effects = [], saved = [], clearCalls = [], notices = [];
  let cursor = 0, rows = [{ key: 'log_retention_limit', value: '100' }], failure = false;
  const node = (type, props) => ({ ...props, type });
  const render = runInNewContext(client.slice(from, to) + ';k2e', {
    $g: () => key => key, $8: () => ({ data: rows }),
    n1e: () => ({ mutate() { clearCalls.push(true); }, isPending: false }),
    e5: () => ({ isPending: false, mutate(value, callbacks) { saved.push(value); failure ? callbacks.onError(Error('failed')) : callbacks.onSuccess(); callbacks.onSettled(); } }),
    octoLogSettingsReact: {
      useState(initial) { const index = cursor++; hooks[index] ??= { value: initial }; return [hooks[index].value, value => { hooks[index].value = value; }]; },
      useRef(initial) { const index = cursor++; return hooks[index] ??= { current: initial }; },
      useId() { cursor++; return 'log-limit'; },
      useEffect(callback, deps) { const index = cursor++; if (hooks[index]?.deps[0] !== deps[0]) { hooks[index] = { deps }; effects.push(callback); } },
    },
    W9: { jsx: node, jsxs: node }, M1: 'input', hA: 'button', cse: 'icon', dy: 'icon',
    V: { success: value => notices.push(value) },
  });
  const find = (tree, type) => tree && typeof tree === 'object' ? tree.type === type ? tree : (Array.isArray(tree.children) ? tree.children : [tree.children]).map(child => find(child, type)).find(Boolean) : undefined;
  const draw = () => { cursor = 0; const tree = render(); effects.splice(0).forEach(effect => effect()); return tree; };
  return { draw, input: () => find(draw(), 'input'), saved, clearCalls, notices, fail(value) { failure = value; }, rows(value) { rows = value; }, find };
}

test('log settings input loads values, validates on blur, saves on Enter and permits retry', () => {
  const f = settingsUI();
  f.draw();
  assert.equal(f.input().value, '');
  f.input().onBlur();
  assert.equal(f.saved.length, 0, 'an empty default does not save or show an error');
  assert.equal(f.input()['aria-invalid'], false);
  assert.equal(f.input().min, 1); assert.equal(f.input().max, 10000);
  assert.equal(f.input().placeholder, 'log.retention.hint');
  assert.equal(f.find(f.draw(), 'p'), undefined, 'range guidance is shown only as a placeholder');
  assert.equal(f.input()['aria-describedby'], undefined);
  assert.ok(client.includes('hint:`默认100，最大10000`'));
  for (const value of ['0', '10001', '2.5', 'bad']) {
    f.input().onChange({ target: { value } }); f.input().onBlur();
    assert.equal(f.saved.length, 0);
    assert.equal(f.find(f.draw(), 'p').id, 'log-limit-error');
    assert.equal(f.find(f.draw(), 'p').className, 'sr-only', 'validation text does not appear below the input');
    assert.equal(f.input()['aria-describedby'], 'log-limit-error');
    assert.equal(f.input()['aria-invalid'], true);
  }
  f.input().onChange({ target: { value: '250' } });
  let prevented = false;
  f.input().onKeyDown({ key: 'Enter', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(JSON.parse(JSON.stringify(f.saved)), [{ key: 'log_retention_limit', value: '250' }]);
  f.input().onBlur(); assert.equal(f.saved.length, 1, 'unchanged values are not saved twice');
  f.fail(true); f.input().onChange({ target: { value: '500' } }); f.input().onBlur();
  assert.equal(f.input()['aria-invalid'], true);
  f.fail(false); f.input().onBlur(); assert.equal(f.saved.length, 3);
  f.rows(undefined); f.draw(); assert.equal(f.input().disabled, true);
});

test('blank retention uses 100 while saved custom limits remain visible', () => {
  const f = settingsUI();
  f.rows([{ key: 'log_retention_limit', value: '350' }]);
  f.draw();
  assert.equal(f.input().value, '350');
  f.input().onChange({ target: { value: '' } });
  f.input().onBlur();
  assert.deepEqual(JSON.parse(JSON.stringify(f.saved)), [{ key: 'log_retention_limit', value: '100' }]);
  assert.equal(f.input().value, '');
  assert.equal(f.input()['aria-invalid'], false);
  f.input().onBlur();
  assert.equal(f.saved.length, 1, 'blank default is not saved repeatedly');
  f.input().onChange({ target: { value: '100' } });
  f.input().onBlur();
  assert.equal(f.input().value, '');
  assert.equal(f.saved.length, 1, 'explicit 100 uses the same default display');
  f.rows([{ key: 'log_retention_limit', value: '100' }]);
  f.draw();
  assert.equal(f.input().value, '');
  f.input().onChange({ target: { value: '10000' } });
  f.input().onBlur();
  assert.equal(f.input().value, '10000');
  assert.equal(f.saved.at(-1).value, '10000');
});
