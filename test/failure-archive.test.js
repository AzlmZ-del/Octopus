import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { parseFailureArchiveRetentionDays, SETTING_KEY } from '../lib/constants.js';
import { createStore } from '../lib/store.js';
import { createHttpHandler } from '../lib/http.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFailureArchive } from '../lib/failure-archive.js';
import { createRuntimeManager } from '../lib/router.js';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'octopus-failures-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const archiveFailure = createFailureArchive({ directory, getSecrets: () => ['fixture-secret'] });
  return {
    directory,
    archiveFailure,
    runtime: createRuntimeManager({ archiveFailure }),
    records() {
      return readdirSync(directory).filter(name => name.endsWith('.jsonl'))
        .flatMap(name => readFileSync(join(directory, name), 'utf8').trim().split('\n').map(line => JSON.parse(line)));
    },
  };
}

test('only terminal failures are appended once; retries, success and cancellation are excluded', t => {
  const f = fixture(t);
  const recovered = f.runtime.createRequestLog({ model: 'recovered' });
  f.runtime.updateRequestLog(recovered, { error: 'temporary', retry_errors: [{ error: 'temporary' }] });
  assert.deepEqual(f.records(), []);
  f.runtime.updateRequestLog(recovered, { status: 'success' });
  const canceled = f.runtime.createRequestLog({ model: 'canceled' });
  f.runtime.updateRequestLog(canceled, { status: 'canceled', error: 'user canceled' });
  assert.deepEqual(f.records(), []);
  const failed = f.runtime.createRequestLog({ model: 'failed' });
  f.runtime.updateRequestLog(failed, { status: 'failed', error: 'final', retry_errors: [{ round: 1, error: 'temporary' }, { round: 2, error: 'final' }] });
  f.runtime.updateRequestLog(failed, { duration: 123 });
  assert.equal(f.records().length, 1);
  assert.equal(f.records()[0].retry_errors.length, 2);
});

test('UI eviction and clearing do not lose an active request or delete its archive', t => {
  const f = fixture(t);
  const old = f.runtime.createRequestLog({ model: 'old', requestBody: 'private conversation' });
  for (let i = 0; i < 101; i++) {
    const id = f.runtime.createRequestLog({ model: 'new' });
    f.runtime.updateRequestLog(id, { status: 'success' });
  }
  assert.equal(f.runtime.listLogsSnapshot().length, 100);
  assert.equal(f.runtime.getLogRequestBody(old), '');
  f.runtime.clearCompletedLogs();
  f.runtime.updateRequestLog(old, { status: 'failed', error: 'late failure' });
  f.runtime.updateRequestLog(old, { status: 'failed', error: 'duplicate' });
  f.runtime.clearCompletedLogs();
  assert.equal(f.records().length, 1);
  assert.equal(f.records()[0].model, 'old');
  assert.equal(f.runtime.listLogsSnapshot().length, 0);
});

test('archive survives runtime recreation and omits bodies and configured secrets', t => {
  const f = fixture(t);
  const entry = {
    status: 'failed', model: 'test', error: 'fixture-secret Bearer token-123 sk-testsecret api_key=other-secret https://user:pass@proxy.invalid',
    requestBody: 'private prompt', responseBody: 'private answer', headers: { authorization: 'private header' },
    retry_errors: [{ error: 'fixture-secret' }], error_details: { cause: { message: 'fixture-secret' } },
  };
  f.archiveFailure(entry);
  createFailureArchive({ directory: f.directory })(entry);
  const records = f.records();
  assert.equal(records.length, 2);
  assert.notEqual(records[0].runtime_id, records[1].runtime_id);
  const first = JSON.stringify(records[0]);
  for (const secret of ['fixture-secret', 'token-123', 'sk-testsecret', 'other-secret', 'user:pass', 'private prompt', 'private answer', 'private header']) assert.equal(first.includes(secret), false);
  assert.match(first, /REDACTED/);
  assert.equal(records[0].schema_version, 1);
});

test('archive preserves safe request diagnostics and each retry round', t => {
  const f = fixture(t);
  const requestSummary = {
    body_bytes: 2048, message_count: 3, tool_count: 0, max_output_tokens: 1024,
    stream: true, reasoning_stripped: false,
  };
  const diagnostics = {
    stage: 'stream', request_prepared_ms: 0, fetch_started_ms: 2, headers_received_ms: 12,
    first_body_byte_ms: 14, first_event_ms: 15, first_meaningful_output_ms: 20,
    last_event_ms: 25, ended_ms: 30, response_bytes: 300, event_count: 4,
    malformed_event_count: 0, last_event_type: 'response.failed', terminal_received: true,
    finish_kind: 'error', abort_source: 'idle_timeout',
    timeouts: { first_output_ms: 1000, idle_ms: 2000, total_ms: 3000 },
  };
  const retryErrors = [1, 2].map(round => ({
    round, target_channel_id: round, target_channel_name: `channel-${round}`,
    target_channel_key: `channel-${round}·key`, target_key_name: 'key', target_model: 'model',
    error: `failure-${round}`, error_details: {
      name: 'Error', code: 'ECONNRESET', event_type: 'response.failed', type: 'server_error',
      param: 'model', cause: { name: 'Error', code: 'EPIPE', message: 'connection closed' },
    },
    duration: round * 1e6, output_chars: 0, started_at: `2026-12-07T00:00:0${round}Z`,
    ended_at: `2026-12-07T00:00:0${round + 1}Z`, http_status: 502,
    upstream_request_id: `upstream-${round}`, target_protocol: 4,
    request_summary: { ...requestSummary, reasoning_stripped: round === 2 }, diagnostics,
    retry_decision: round === 1 ? 'retry' : 'attempts_exhausted',
  }));
  f.archiveFailure({
    status: 'failed', correlation_id: 'correlation-123', plugin_version: '2.2.4',
    request_summary: requestSummary, diagnostics, retry_errors: retryErrors,
  });
  const [record] = f.records();
  assert.equal(record.correlation_id, 'correlation-123');
  assert.equal(record.plugin_version, '2.2.4');
  assert.deepEqual(record.request_summary, requestSummary);
  assert.deepEqual(record.diagnostics, diagnostics);
  assert.deepEqual(record.retry_errors, retryErrors);
});

test('archive drops unknown nested metadata and objects injected into scalar fields', t => {
  const f = fixture(t);
  const privateValue = 'private-unrecognized-payload';
  const injected = { body: privateValue, headers: { authorization: privateValue }, arbitrary: { token: privateValue } };
  const requestSummary = { body_bytes: 8, message_count: injected, tool_count: [privateValue], max_output_tokens: Infinity, ...injected };
  const diagnostics = {
    stage: 'fetch', event_count: injected, last_event_type: [privateValue], _started_ms: 123,
    timeouts: { first_output_ms: 1000, idle_ms: injected, total_ms: [privateValue], ...injected },
    ...injected,
  };
  f.archiveFailure({
    status: 'failed', correlation_id: injected, plugin_version: [privateValue],
    request_summary: requestSummary, diagnostics,
    retry_errors: [{
      round: 1, target_model: injected, http_status: [privateValue], retry_decision: injected,
      request_summary: requestSummary, diagnostics, ...injected,
      error_details: { name: 'Error', ...injected, cause: { code: 'EPIPE', ...injected } },
    }, null, privateValue],
  });
  const [record] = f.records();
  assert.equal(JSON.stringify(record).includes(privateValue), false);
  assert.equal(Object.hasOwn(record, 'correlation_id'), false);
  assert.equal(Object.hasOwn(record, 'plugin_version'), false);
  assert.deepEqual(record.request_summary, { body_bytes: 8 });
  assert.deepEqual(record.diagnostics, { stage: 'fetch', timeouts: { first_output_ms: 1000 } });
  assert.deepEqual(record.retry_errors, [{
    round: 1, request_summary: { body_bytes: 8 }, diagnostics: record.diagnostics,
    error_details: { name: 'Error', cause: { code: 'EPIPE' } },
  }]);
  f.archiveFailure({ status: 'failed', request_summary: [injected], diagnostics: [injected], retry_errors: injected });
  const second = f.records()[1];
  for (const key of ['request_summary', 'diagnostics', 'retry_errors']) assert.equal(Object.hasOwn(second, key), false);
});

test('configured secrets are redacted from all retained metadata strings', t => {
  const f = fixture(t);
  f.archiveFailure({
    status: 'failed', correlation_id: 'fixture-secret', plugin_version: 'fixture-secret',
    diagnostics: { stage: 'fixture-secret', last_event_type: 'Bearer event-token', finish_kind: 'fixture-secret' },
    retry_errors: [{
      round: 1, target_channel_name: 'fixture-secret', upstream_request_id: 'fixture-secret',
      retry_decision: 'fixture-secret', error: 'api_key=other-secret',
      error_details: { cause: { message: 'fixture-secret' } },
      diagnostics: { abort_source: 'fixture-secret' },
    }],
  });
  const [record] = f.records();
  const serialized = JSON.stringify(record);
  for (const secret of ['fixture-secret', 'event-token', 'other-secret']) assert.equal(serialized.includes(secret), false);
  assert.equal(record.correlation_id, '[REDACTED]');
  assert.equal(record.diagnostics.last_event_type, 'Bearer [REDACTED]');
  assert.equal(record.retry_errors[0].upstream_request_id, '[REDACTED]');
  assert.equal(record.retry_errors[0].error_details.cause.message, '[REDACTED]');
});

test('retention accepts only integers from one to 365 days', () => {
  for (const value of [1, '7', 365]) assert.equal(parseFailureArchiveRetentionDays(value), Number(value));
  for (const value of ['', ' ', null, undefined, false, [], {}, 0, -1, 1.5, 366, Infinity, 'bad']) {
    assert.throws(() => parseFailureArchiveRetentionDays(value), /integer between 1 and 365/);
  }
});

test('cleanup keeps UTC date boundaries and ignores unrelated files, directories and links', t => {
  const f = fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-06T23:59:59Z') });
  for (const name of ['2026-11-29.jsonl', '2026-11-30.jsonl', '2026-12-06.jsonl', '2026-12-07.jsonl', '2026-02-30.jsonl', 'notes.jsonl']) {
    writeFileSync(join(f.directory, name), 'fixture');
  }
  mkdirSync(join(f.directory, '2026-01-01.jsonl'));
  const external = join(f.directory, 'external');
  mkdirSync(external);
  writeFileSync(join(external, '2026-01-01.jsonl'), 'keep');
  symlinkSync(external, join(f.directory, '2026-01-02.jsonl'), 'junction');
  f.archiveFailure.cleanup();
  const names = readdirSync(f.directory);
  assert.equal(names.includes('2026-11-29.jsonl'), false);
  for (const name of ['2026-11-30.jsonl', '2026-12-06.jsonl', '2026-12-07.jsonl', '2026-02-30.jsonl', 'notes.jsonl', '2026-01-01.jsonl', '2026-01-02.jsonl']) assert.ok(names.includes(name));
  assert.equal(readFileSync(join(external, '2026-01-01.jsonl'), 'utf8'), 'keep');
  createFailureArchive({ directory: join(f.directory, '2026-01-02.jsonl') }).cleanup();
  assert.equal(readFileSync(join(external, '2026-01-01.jsonl'), 'utf8'), 'keep');
  f.archiveFailure.setRetentionDays(1);
  assert.equal(readdirSync(f.directory).includes('2026-11-30.jsonl'), false);
  assert.equal(readdirSync(f.directory).includes('2026-12-06.jsonl'), true);
});

test('cleanup leaves missing directories and non-directory paths untouched', t => {
  const f = fixture(t);
  const messages = [];
  t.mock.method(console, 'error', (...args) => messages.push(args.join(' ')));
  createFailureArchive({ directory: join(f.directory, 'missing') }).cleanup();
  assert.equal(messages.length, 0);
  const file = join(f.directory, 'not-a-directory');
  writeFileSync(file, 'fixture');
  createFailureArchive({ directory: file }).cleanup();
  assert.equal(readFileSync(file, 'utf8'), 'fixture');
});

test('writing a failure removes expired archives without needing a restart', t => {
  const f = fixture(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-06T00:00:00Z') });
  writeFileSync(join(f.directory, '2026-11-29.jsonl'), 'old');
  f.archiveFailure({ status: 'failed', error: 'test' });
  assert.deepEqual(readdirSync(f.directory), ['2026-12-06.jsonl']);
});

test('retention persists, imports atomically and updates the archive through the settings API', async t => {
  const f = fixture(t);
  const path = join(f.directory, 'settings.db');
  let store = createStore(path);
  assert.equal(store.settingGet(SETTING_KEY.FailureArchiveRetentionDays), '7');
  store.settingSet(SETTING_KEY.FailureArchiveRetentionDays, '30');
  const dump = store.exportAll();
  store.close();
  store = createStore(path);
  try {
    assert.equal(store.settingGet(SETTING_KEY.FailureArchiveRetentionDays), '30');
    for (const invalid of [0, 366, null, false, 'bad']) {
      assert.throws(() => store.settingSet(SETTING_KEY.FailureArchiveRetentionDays, invalid));
    }
    assert.throws(() => store.importIncremental({ ...dump, settings: [{ key: SETTING_KEY.FailureArchiveRetentionDays, value: 0 }] }));
    assert.equal(store.settingGet(SETTING_KEY.FailureArchiveRetentionDays), '30');
    const applied = [];
    const handler = createHttpHandler({ store, archiveFailure: { setRetentionDays: value => applied.push(value) }, runtime: { setLogRetentionLimit() {} } });
    async function request(path, payload) {
      const req = new EventEmitter();
      Object.assign(req, { url: '/__dsh-octopus/api/v1/' + path, method: 'POST', headers: {} });
      const result = new Promise(resolve => {
        void handler(req, { setHeader() {}, end(body) { resolve({ status: this.statusCode, body: JSON.parse(body) }); } });
      });
      req.emit('data', Buffer.from(JSON.stringify(payload)));
      req.emit('end');
      return result;
    }
    assert.equal((await request('setting/set', { key: SETTING_KEY.FailureArchiveRetentionDays, value: '2' })).status, 200);
    assert.deepEqual(applied, ['2']);
    assert.equal((await request('setting/set', { key: SETTING_KEY.FailureArchiveRetentionDays, value: 0 })).status, 400);
    assert.deepEqual(applied, ['2']);
    assert.equal((await request('setting/import', dump)).status, 200);
    assert.deepEqual(applied, ['2', '30']);
  } finally { store.close(); }
});

test('archive write failure reports a safe error without disrupting the request', t => {
  const f = fixture(t);
  const blocked = join(f.directory, 'not-a-directory');
  writeFileSync(blocked, 'fixture');
  const messages = [];
  t.mock.method(console, 'error', (...args) => messages.push(args.join(' ')));
  assert.doesNotThrow(() => createFailureArchive({ directory: blocked })({ status: 'failed', error: 'secret' }));
  assert.equal(messages.length, 1);
  assert.match(messages[0], /failed to persist failure archive/);
  assert.equal(messages[0].includes('secret'), false);
});
