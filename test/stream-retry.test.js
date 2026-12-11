import assert from 'node:assert/strict';
import test from 'node:test';
import { createOctopusAdapter, groupProviderId } from '../lib/adapter.js';
import { PROTOCOL } from '../lib/constants.js';
import { createRuntimeManager } from '../lib/router.js';
import { createStore } from '../lib/store.js';

const protocols = [
  {
    name: 'Chat Completions',
    protocol: PROTOCOL.OpenAIChatCompletion,
    metadata: { choices: [{ delta: { role: 'assistant' } }] },
    content: { choices: [{ delta: { content: 'ok' } }] },
  },
  {
    name: 'Responses',
    protocol: PROTOCOL.OpenAIResponse,
    metadata: { type: 'response.created', response: { id: 'response-test' } },
    content: { type: 'response.output_text.delta', delta: 'ok' },
  },
  {
    name: 'Anthropic',
    protocol: PROTOCOL.AnthropicMessage,
    metadata: { type: 'message_start', message: { usage: { input_tokens: 1 } } },
    content: [
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } },
      { type: 'content_block_stop', index: 0 },
    ],
  },
];

function response(events, { broken = false, onBreak, terminal = true } = {}) {
  if (!broken && terminal) events = [...events, { type: 'response.completed', response: { status: 'completed' } }, { type: 'message_stop' }];
  let index = 0;
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    pull(controller) {
      if (index < events.length) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(events[index++])}\n\n`));
      } else if (broken) {
        onBreak?.();
        controller.error(new TypeError('terminated'));
      } else {
        if (terminal) controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      }
    },
  }), { headers: { 'content-type': 'text/event-stream' } });
}

function fixture(t, { protocol = PROTOCOL.OpenAIResponse, maxAttempts = 2, mode = 'manual', memberCount = 1, relayConfig = {}, ensureBridge } = {}) {
  const store = createStore(':memory:');
  let storeClosed = false;
  const closeStore = () => { if (!storeClosed) { store.close(); storeClosed = true; } };
  t.after(closeStore);
  for (let index = 0; index < memberCount; index++) {
    store.channelCreate({
      name: `test-channel-${index}`,
      base_url: `https://upstream-${index}.invalid`,
      keys: [{ name: 'test-key', key: 'unused' }],
      models: ['test-model'],
      grants: [{ model_name: 'test-model', key_name: 'test-key', protocols: protocol }],
    });
  }
  let group = store.groupCreate({
    name: 'test-group',
    mode,
    relay_config: { member_max_attempts: maxAttempts, member_retry_interval_seconds: 1, ...relayConfig },
    items: store.channelGrantCandidates().map(({ id }) => ({ channel_grant_id: id })),
  });
  if (mode === 'manual') {
    ({ group } = store.groupUpdate(group.id, { active_item_id: group.items[0].id }));
  }
  const archived = [];
  const runtime = createRuntimeManager({ archiveFailure: entry => archived.push(entry) });
  const adapter = createOctopusAdapter({ store, runtime, ensureBridge });
  return {
    adapter,
    closeStore,
    archived,
    group,
    runtime,
    async run(options = {}, onChunk = () => {}) {
      const chunks = [];
      for await (const chunk of adapter.stream({
        provider: groupProviderId(group.id),
        model: 'auto',
        messages: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
        ...options,
      })) { chunks.push(chunk); onChunk(chunk); }
      return { chunks, log: runtime.listLogsSnapshot()[0] };
    },
  };
}

for (const { name, protocol, metadata, content } of protocols) {
  test(`${name}: retries terminated after metadata and returns only the successful output`, async (t) => {
    const { run, archived } = fixture(t, { protocol });
    t.after(() => assert.equal(archived.length, 0));
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      requests++;
      return requests === 1
        ? response([metadata], { broken: true })
        : response([metadata, ...[content].flat()]);
    });
    const { chunks, log } = await run();
    assert.equal(requests, 2);
    assert.equal(log.status, 'success');
    assert.equal(log.round, 2);
    assert.equal(log.retry_errors.length, 1);
    assert.equal(log.retry_errors[0].error, 'terminated');
    assert.equal(chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text).join(''), 'ok');
    assert.equal(chunks.filter((chunk) => chunk.type === 'finish').length, 1);
    assert.equal(chunks.at(-1).reason.kind, 'stop');
  });
}

test('stops metadata-only terminated retries at the configured attempt limit', async (t) => {
  const { run, archived } = fixture(t);
  t.after(() => {
    assert.equal(archived.length, 1);
    assert.equal(archived[0].retry_errors.length, 2);
  });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([protocols[1].metadata], { broken: true });
  });
  const { chunks, log } = await run();
  assert.equal(requests, 2);
  assert.equal(log.status, 'failed');
  assert.equal(log.retry_errors.length, 2);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].reason.failure.message, 'terminated');
});

test('honors an attempt limit of one even if only metadata was received', async (t) => {
  const { run } = fixture(t, { maxAttempts: 1 });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([protocols[1].metadata], { broken: true });
  });
  const { log } = await run();
  assert.equal(requests, 1);
  assert.equal(log.status, 'failed');
});

for (const [name, content] of [
  ['text', { type: 'response.output_text.delta', delta: 'partial' }],
  ['reasoning', { type: 'response.reasoning_summary_text.delta', delta: 'partial' }],
  ['tool call', { type: 'response.output_item.added', item: { type: 'function_call', id: 'item-test', call_id: 'call-test', name: 'test_tool' } }],
]) {
  test(`discards buffered ${name} and retries terminated attempts`, async (t) => {
    const { run } = fixture(t);
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      requests++;
      return response([protocols[1].metadata, content], { broken: true });
    });
    const { chunks, log } = await run();
    assert.equal(requests, 2);
    assert.equal(log.status, 'failed');
    assert.ok(!chunks.some((chunk) => chunk.type === 'block-start'));
    assert.equal(chunks.at(-1).reason.failure.message, 'terminated');
  });
}

test('does not retry when the caller cancels a metadata-only stream', async (t) => {
  const { run, archived } = fixture(t);
  t.after(() => assert.equal(archived.length, 0));
  const caller = new AbortController();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([protocols[1].metadata], {
      broken: true,
      onBreak: () => caller.abort(new Error('request canceled by user')),
    });
  });
  const { chunks, log } = await run({ signal: caller.signal });
  assert.equal(requests, 1);
  assert.equal(log.status, 'canceled');
  assert.equal(chunks.at(-1).reason.kind, 'aborted');
});

test('failover switches member after a metadata-only terminated exhausts its attempts', async (t) => {
  const { run, group } = fixture(t, { maxAttempts: 1, mode: 'failover', memberCount: 2 });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(url);
    return requests.length === 1
      ? response([protocols[1].metadata], { broken: true })
      : response([protocols[1].metadata, protocols[1].content]);
  });
  const { chunks, log } = await run();
  assert.equal(requests.length, 2);
  assert.notEqual(requests[0], requests[1]);
  assert.equal(log.status, 'success');
  assert.equal(log.retry_errors.length, 1);
  assert.notEqual(log.retry_errors[0].target_channel_id, log.target_channel_id);
  assert.equal(group.items.length, 2);
  assert.equal(chunks.at(-1).reason.kind, 'stop');
});

for (const { name, protocol, metadata } of protocols) {
  const blankEvents = protocol === PROTOCOL.AnthropicMessage ? [
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: ' ' } },
  ] : protocol === PROTOCOL.OpenAIResponse ? [
    { type: 'response.output_text.delta', delta: ' ' },
    { type: 'response.reasoning_summary_text.delta', delta: ' ' },
  ] : [{ choices: [{ delta: { content: ' ', reasoning_content: ' ' } }] }];
  test(`${name}: discards failed whitespace before retrying`, async t => {
    const { run, archived } = fixture(t, { protocol });
    t.after(() => assert.equal(archived.length, 0));
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => ++requests === 1
      ? response([metadata, ...blankEvents], { broken: true })
      : response([metadata, ...[protocols.find(p => p.protocol === protocol).content].flat()]));
    const { chunks, log } = await run();
    assert.equal(requests, 2);
    assert.equal(log.status, 'success');
    assert.equal(chunks.filter(c => c.type === 'text-delta').map(c => c.text).join(''), 'ok');
    assert.equal(chunks.filter(c => c.type === 'reasoning-delta').length, 0);
    assert.equal(chunks.filter(c => c.type === 'block-start' && c.blockType === 'text').length, 1);
  });
}

test('five configured attempts are honored after whitespace-only failures', async t => {
  const { run } = fixture(t, { maxAttempts: 5 });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([{ type: 'response.output_text.delta', delta: ' ' }], { broken: true });
  });
  const { chunks, log } = await run();
  assert.equal(requests, 5);
  assert.equal(log.round, 5);
  assert.equal(log.retry_errors.length, 5);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].reason.kind, 'error');
});

test('a successful stream retains leading whitespace and its original block order', async t => {
  const { run } = fixture(t);
  t.mock.method(globalThis, 'fetch', async () => response([
    { type: 'response.output_text.delta', delta: ' \n' },
    { type: 'response.output_text.delta', delta: 'answer' },
  ]));
  const { chunks, log } = await run();
  assert.equal(log.status, 'success');
  assert.equal(chunks.filter(c => c.type === 'text-delta').map(c => c.text).join(''), ' \nanswer');
  assert.equal(chunks[0].type, 'block-start');
  assert.equal(chunks.at(-1).reason.kind, 'stop');
});

test('blank completion is retried to the limit and offers a recovery hint', async t => {
  const { run } = fixture(t);
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([{ type: 'response.output_text.delta', delta: ' ' }]);
  });
  const { chunks, log } = await run();
  assert.equal(requests, 2);
  assert.equal(log.status, 'failed');
  assert.equal(chunks.length, 1);
  assert.match(chunks[0].reason.failure.message, /已尝试 2 次/);
  assert.equal(log.error, 'upstream stream ended without meaningful output');
});

function stalledResponse(events, signal) {
  const encoder = new TextEncoder();
  let onAbort;
  return new Response(new ReadableStream({
    start(controller) {
      for (const e of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
      onAbort = () => controller.error(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) onAbort();
    },
    cancel() { signal.removeEventListener('abort', onAbort); },
  }), { headers: { 'content-type': 'text/event-stream' } });
}

test('metadata and whitespace cannot bypass the first output timeout or retries', async t => {
  const { run } = fixture(t, { relayConfig: { member_stream_first_event_timeout_seconds: 1 } });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (_url, init) => ++requests === 1
    ? stalledResponse([protocols[1].metadata, { type: 'response.output_text.delta', delta: ' ' }], init.signal)
    : response([protocols[1].content]));
  const { chunks, log } = await run();
  assert.equal(requests, 2);
  assert.equal(log.status, 'success');
  assert.match(log.retry_errors[0].error, /first output timeout after 1000ms/);
  const d = log.retry_errors[0].diagnostics;
  assert.equal(d.stage, 'awaiting_output');
  assert.equal(d.abort_source, 'first_output_timeout');
  assert.equal(d.terminal_received, false);
  assert.ok(d.first_event_ms >= 0);
  assert.equal(d.first_meaningful_output_ms, undefined);
  assert.equal(d.timeouts.first_output_ms, 1000);
  assert.equal(chunks.filter(c => c.type === 'text-delta').map(c => c.text).join(''), 'ok');
});

test('stalled real output gets idle timeout without replaying delivered content', async t => {
  const { run } = fixture(t, { relayConfig: { member_stream_idle_timeout_seconds: 1 } });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    requests++;
    return stalledResponse([protocols[1].content], init.signal);
  });
  const { chunks, log } = await run();
  assert.equal(requests, 2);
  assert.equal(log.status, 'failed');
  assert.equal(chunks.length, 1);
  assert.match(chunks.at(-1).reason.failure.message, /idle timeout after 1000ms/);
  assert.equal(log.diagnostics.abort_source, 'idle_timeout');
  assert.equal(log.diagnostics.stage, 'receiving_output');
});

test('terminal stream error archives diagnostics and partial output counts without response text', async t => {
  const { run, archived } = fixture(t);
  t.mock.method(globalThis, 'fetch', async () => {
    const res = response([
      protocols[1].content,
      { type: 'response.failed', response: { error: { message: 'Unable to forward upstream stream', code: 'relay_failed', type: 'server_error', param: null } } },
    ]);
    res.headers.set('x-request-id', 'request-fixture');
    return res;
  });
  const { log } = await run();
  assert.equal(archived.length, 1);
  assert.equal(archived[0].status, 'failed');
  assert.equal(archived[0].output_chars, 2);
  assert.equal(archived[0].committed, false);
  assert.equal(archived[0].http_status, 200);
  assert.equal(archived[0].upstream_request_id, 'request-fixture');
  assert.equal(archived[0].error_details.event_type, 'response.failed');
  assert.equal(archived[0].error_details.code, 'relay_failed');
  assert.equal(archived[0].retry_errors.length, 2);
  assert.equal(log.output_chars, 2);
  assert.equal(archived[0].responseBody, undefined);
  assert.match(log.correlation_id, /^[0-9a-f-]{36}$/);
  assert.match(log.plugin_version, /^\d+\.\d+\.\d+/);
  assert.ok(log.request_summary.body_bytes > 0);
  assert.ok(log.request_summary.message_count >= 1);
  assert.equal(log.request_summary.tool_count, 0);
  assert.equal(log.request_summary.stream, true);
  for (const attempt of log.retry_errors) {
    assert.equal(attempt.http_status, 200);
    assert.equal(attempt.upstream_request_id, 'request-fixture');
    assert.equal(attempt.target_protocol, PROTOCOL.OpenAIResponse);
    assert.ok(Date.parse(attempt.ended_at) >= Date.parse(attempt.started_at));
    const d = attempt.diagnostics;
    assert.equal(d.stage, 'receiving_output');
    assert.equal(d.last_event_type, 'response.failed');
    assert.equal(d.terminal_received, true);
    assert.equal(d.abort_source, 'none');
    assert.equal(d.event_count, 2);
    assert.ok(d.response_bytes > 0);
    assert.ok(d.first_meaningful_output_ms >= d.headers_received_ms);
    assert.ok(d.ended_ms >= d.first_meaningful_output_ms);
    assert.equal(Object.hasOwn(d, '_started_ms'), false);
  }
  assert.equal(log.retry_errors[0].retry_decision, 'attempts_exhausted');
  assert.equal(log.retry_errors[1].retry_decision, 'retry');
});

test('failure diagnostics distinguish waiting for headers from HTTP rejection', async t => {
  const { run, archived } = fixture(t, { maxAttempts: 1, relayConfig: { member_stream_first_event_timeout_seconds: 1 } });
  t.mock.method(globalThis, 'fetch', async (_url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
  }));
  await run();
  assert.equal(archived[0].diagnostics.stage, 'awaiting_headers');
  assert.equal(archived[0].diagnostics.abort_source, 'first_output_timeout');
  assert.equal(archived[0].diagnostics.headers_received_ms, undefined);
  assert.equal(archived[0].retry_errors[0].http_status, 0);
  t.mock.method(globalThis, 'fetch', async () => new Response('denied', { status: 401, headers: { 'request-id': 'auth-id' } }));
  await run();
  assert.equal(archived[1].diagnostics.stage, 'http_error');
  assert.equal(archived[1].retry_errors[0].upstream_request_id, 'auth-id');
  assert.equal(archived[1].retry_errors[0].retry_decision, 'non_retryable');
  assert.equal(archived[1].diagnostics.response_bytes, 6);
  assert.notEqual(archived[0].correlation_id, archived[1].correlation_id);
});

test('retry history keeps each response status and request ID independently', async t => {
  const { run, archived } = fixture(t);
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    attempts++;
    return new Response('failure', { status: attempts === 1 ? 503 : 401, headers: { 'x-request-id': `request-${attempts}` } });
  });
  await run();
  assert.equal(archived.length, 1);
  assert.deepEqual(archived[0].retry_errors.map(e => [e.http_status, e.upstream_request_id, e.retry_decision]), [
    [401, 'request-2', 'non_retryable'], [503, 'request-1', 'retry'],
  ]);
});

test('unexpected request errors are archived without swallowing the original exception', async t => {
  const { run, runtime, archived } = fixture(t);
  t.mock.method(globalThis, 'fetch', async () => response([protocols[1].content]));
  t.mock.method(runtime, 'recordRouteSuccess', () => { throw new Error('fixture stats failure'); });
  await assert.rejects(run(), /fixture stats failure/);
  assert.equal(archived.length, 1);
  assert.equal(archived[0].error, 'fixture stats failure');
  assert.equal(archived[0].diagnostics.stage, 'finalizing');
  assert.equal(archived[0].diagnostics.terminal_received, true);
  assert.equal(archived[0].diagnostics.finish_kind, 'stop');
});

const streamReadFailure = {
  type: 'error',
  error: { message: 'Upstream response stream was interrupted', type: 'error', code: 'upstream_stream_read_error' },
};

for (const maxAttempts of [1, 3]) {
  test(`stream read error honors ${maxAttempts} group attempts and archives one final failure`, async t => {
    const { run, archived } = fixture(t, { maxAttempts });
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => { requests++; return response([streamReadFailure]); });
    const { chunks, log } = await run();
    assert.equal(requests, maxAttempts);
    assert.equal(log.retry_errors.length, maxAttempts);
    assert.equal(archived.length, 1);
    assert.equal(archived[0].error_details.code, 'upstream_stream_read_error');
    assert.equal(archived[0].committed, false);
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].reason.kind, 'error');
  });
}

for (const content of [
  { type: 'response.output_text.delta', delta: 'discarded' },
  { type: 'response.reasoning_summary_text.delta', delta: 'discarded' },
  { type: 'response.output_item.added', item: { type: 'function_call', id: 'discarded', call_id: 'discarded', name: 'discarded_tool' } },
]) {
  test(`stream read recovery discards buffered ${content.type}`, async t => {
    const { run, archived } = fixture(t);
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => ++requests === 1
      ? response([content, streamReadFailure]) : response([protocols[1].content]));
    const { chunks, log } = await run();
    assert.equal(requests, 2);
    assert.equal(log.status, 'success');
    assert.equal(log.retry_errors.length, 1);
    assert.equal(archived.length, 0);
    assert.equal(JSON.stringify(chunks).includes('discarded'), false);
    assert.equal(chunks.filter(c => c.type === 'text-delta').map(c => c.text).join(''), 'ok');
  });
}

test('stream read error uses group retry delay, cooldown and failover', async t => {
  const { run, runtime, group, archived } = fixture(t, { mode: 'failover', memberCount: 2, maxAttempts: 2, relayConfig: { member_retry_interval_seconds: 2 } });
  const requests = [], delays = [];
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (callback, delay, ...args) => {
    delays.push(delay);
    return schedule(callback, delay, ...args);
  });
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    return response(requests.length <= 2 ? [streamReadFailure] : [protocols[1].content]);
  });
  const { log } = await run();
  assert.equal(requests.length, 3);
  assert.equal(requests[0], requests[1]);
  assert.notEqual(requests[1], requests[2]);
  assert.ok(delays.includes(2000));
  assert.ok(runtime.routeStateOf(group).cooldowns[group.items[0].id] > Date.now());
  assert.equal(log.status, 'success');
  assert.equal(archived.length, 0);
});

for (const type of ['authentication_error', 'permission_error', 'invalid_request_error']) {
  test(`stream read code cannot override ${type}`, async t => {
    const { run } = fixture(t);
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      requests++;
      return response([{ ...streamReadFailure, error: { ...streamReadFailure.error, type } }]);
    });
    await run();
    assert.equal(requests, 1);
  });
}

test('stream read code cannot override caller cancellation', async t => {
  const { run, archived } = fixture(t);
  const caller = new AbortController();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    caller.abort(new Error('request canceled by user'));
    return response([streamReadFailure]);
  });
  const { chunks } = await run({ signal: caller.signal });
  assert.equal(requests, 1);
  assert.equal(chunks.at(-1).reason.kind, 'aborted');
  assert.equal(archived.length, 0);
});

test('interrupted message alone does not turn an unknown error into a retry', async t => {
  const { run } = fixture(t);
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([{ type: 'error', error: { message: streamReadFailure.error.message, type: 'error', code: 'unknown_error' } }]);
  });
  await run();
  assert.equal(requests, 1);
});

for (const [label, fields, expectedRequests] of [
  ['without structured classification', {}, 1],
  ['with upstream_error', { type: 'upstream_error' }, 2],
  ['with authentication_error', { type: 'authentication_error' }, 1],
  ['with content_filter overriding upstream_error', { type: 'upstream_error', code: 'content_filter' }, 1],
]) {
  test(`Upstream request failed ${label} follows the reference retry policy`, async t => {
    const { run, archived } = fixture(t, { maxAttempts: 2 });
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      requests++;
      return response([{ type: 'response.failed', response: { error: { message: 'Upstream request failed', ...fields } } }]);
    });
    const { log, chunks } = await run();
    assert.equal(requests, expectedRequests);
    assert.equal(log.status, 'failed');
    assert.equal(log.error, 'Upstream request failed');
    assert.deepEqual(log.retry_errors.map(entry => entry.retry_decision), expectedRequests === 2
      ? ['attempts_exhausted', 'retry'] : ['non_retryable']);
    assert.equal(archived.length, 1);
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].reason.kind, 'error');
  });
}

const forwardingFailure = {
  type: 'response.failed',
  response: { error: { message: 'Unable to forward upstream stream', type: 'upstream_error' } },
};

for (const maxAttempts of [1, 3]) {
  test(`forwarding failure follows the group limit of ${maxAttempts} attempts and archives only the final failure`, async t => {
    const { run, archived } = fixture(t, { maxAttempts });
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      requests++;
      return response([protocols[1].metadata, forwardingFailure]);
    });
    const { chunks, log } = await run();
    assert.equal(requests, maxAttempts);
    assert.equal(log.retry_errors.length, maxAttempts);
    assert.equal(archived.length, 1);
    assert.equal(archived[0].error_code, 'SERVER');
    assert.equal(chunks.at(-1).reason.failure.code, 'SERVER');
  });
}

test('forwarding failure uses the group retry interval and a successful retry is not archived', async t => {
  const { run, archived } = fixture(t, { relayConfig: { member_retry_interval_seconds: 2 } });
  const delays = [];
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (callback, delay, ...args) => {
    delays.push(delay);
    return schedule(callback, delay, ...args);
  });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => ++requests === 1
    ? response([forwardingFailure]) : response([protocols[1].content]));
  const { chunks, log } = await run();
  assert.equal(requests, 2);
  assert.ok(delays.includes(2000));
  assert.equal(log.status, 'success');
  assert.equal(log.retry_errors.length, 1);
  assert.equal(archived.length, 0);
  assert.equal(chunks.filter(chunk => chunk.type === 'text-delta').map(chunk => chunk.text).join(''), 'ok');
});

test('forwarding failure cools the member and fails over according to the group strategy', async t => {
  const { run, runtime, group, archived } = fixture(t, { mode: 'failover', memberCount: 2, maxAttempts: 2 });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    return response(requests.length <= 2 ? [forwardingFailure] : [protocols[1].content]);
  });
  const { log } = await run();
  assert.equal(requests.length, 3);
  assert.equal(requests[0], requests[1]);
  assert.notEqual(requests[1], requests[2]);
  assert.ok(runtime.routeStateOf(group).cooldowns[group.items[0].id] > Date.now());
  assert.equal(log.status, 'success');
  assert.equal(archived.length, 0);
});

for (const mode of ['manual', 'failover']) {
  test(`forwarding failure never changes an explicitly selected member in ${mode} mode`, async t => {
    const { run, archived } = fixture(t, { mode, memberCount: 2, maxAttempts: 2 });
    const requests = [];
    t.mock.method(globalThis, 'fetch', async url => {
      requests.push(url);
      return response([forwardingFailure]);
    });
    const { log } = await run({ model: 'test-model@test-channel-0' });
    assert.equal(requests.length, 2);
    assert.equal(requests[0], requests[1]);
    assert.equal(log.status, 'failed');
    assert.equal(archived.length, 1);
  });
}

for (const content of [
  protocols[1].content,
  { type: 'response.reasoning_summary_text.delta', delta: 'thinking' },
  { type: 'response.output_item.added', item: { type: 'function_call', id: 'tool-item', call_id: 'tool-call', name: 'test_tool' } },
]) {
  test(`forwarding failure after buffered ${content.type} retries without leaking output`, async t => {
    const { run, archived } = fixture(t, { mode: 'failover', memberCount: 2, maxAttempts: 3 });
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      requests++;
      return response([content, forwardingFailure]);
    });
    const { chunks } = await run();
    assert.ok(requests > 1);
    assert.equal(chunks.length, 1);
    assert.equal(archived.length, 1);
    assert.equal(archived[0].committed, false);
    assert.equal(chunks.at(-1).reason.failure.code, 'SERVER');
  });
}

for (const content of [
  { type: 'response.output_text.delta', delta: 'discarded' },
  { type: 'response.reasoning_summary_text.delta', delta: 'discarded' },
  { type: 'response.output_item.added', item: { type: 'function_call', id: 'discarded', call_id: 'discarded', name: 'discarded_tool' } },
]) {
  test(`successful recovery discards failed ${content.type} and retains only the winner`, async t => {
    const { run, archived } = fixture(t);
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => ++requests === 1
      ? response([content, forwardingFailure]) : response([protocols[1].content]));
    const { chunks, log } = await run();
    assert.equal(requests, 2);
    assert.equal(log.status, 'success');
    assert.equal(archived.length, 0);
    assert.equal(JSON.stringify(chunks).includes('discarded'), false);
    assert.equal(chunks.filter(c => c.type === 'text-delta').map(c => c.text).join(''), 'ok');
    assert.equal(chunks.filter(c => c.type === 'finish').length, 1);
  });
}

for (const status of [400, 401, 403, 413, 422]) {
  test(`HTTP ${status} is not retried or failed over`, async t => {
    const { run } = fixture(t, { mode: 'failover', memberCount: 2 });
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => { requests++; return new Response('invalid request', { status }); });
    await run();
    assert.equal(requests, 1);
  });
}

for (const error of [
  { message: 'invalid key', type: 'authentication_error' },
  { message: 'invalid input', type: 'invalid_request_error' },
  { message: 'balance exhausted', code: 'insufficient_quota', type: 'upstream_error' },
  { message: 'request rejected', code: 'content_filter', type: 'upstream_error' },
  { message: 'unknown failure' },
]) {
  test(`non-transient event ${error.code || error.type || error.message} is not retried`, async t => {
    const { run } = fixture(t, { mode: 'failover', memberCount: 2 });
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      requests++;
      return response([protocols[1].content, { type: 'response.failed', response: { error } }]);
    });
    const { chunks } = await run();
    assert.equal(requests, 1);
    assert.equal(chunks.length, 1);
  });
}

for (const status of ['cancelled', 'incomplete']) {
  test(`JSON ${status} cannot deliver tools or trigger transient retries`, async t => {
    const { run } = fixture(t);
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      requests++;
      return Response.json({ status, error: { message: 'Unable to forward upstream stream', type: 'upstream_error' }, output: [{ type: 'function_call', name: 'bad', call_id: 'bad', arguments: '{}' }] });
    });
    const { chunks } = await run();
    assert.equal(requests, 1);
    assert.equal(chunks.length, 1);
  });
}

test('reload waits for a slow upstream to exit and does not access a closed store', async t => {
  const started = Promise.withResolvers(), released = Promise.withResolvers();
  let upstreamSignal;
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    upstreamSignal = init.signal;
    started.resolve();
    await released.promise;
    return response([protocols[1].content]);
  });
  const f = fixture(t);
  const pending = f.run();
  await started.promise;
  let closed = false;
  const disposed = f.adapter.dispose().then(() => { f.closeStore(); closed = true; });
  assert.equal(upstreamSignal.aborted, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closed, false);
  released.resolve();
  const { chunks, log } = await pending;
  await disposed;
  assert.equal(log.status, 'canceled');
  assert.equal(chunks.at(-1).reason.kind, 'aborted');
  assert.equal(f.archived.length, 0);
  const late = await f.run();
  assert.equal(late.chunks.at(-1).reason.kind, 'aborted');
});

test('reload covers bridge preparation and rejects a prepared call from the old adapter', async t => {
  const ready = Promise.withResolvers();
  let waiting = false;
  const f = fixture(t, { ensureBridge: () => waiting ? ready.promise : null });
  const prepared = await f.adapter.prepareCall(groupProviderId(f.group.id), 'auto');
  waiting = true;
  const pending = f.run();
  const listing = f.adapter.listModels(groupProviderId(f.group.id));
  const disposed = f.adapter.dispose();
  ready.resolve(null);
  const { chunks } = await pending;
  await disposed;
  assert.equal(chunks.at(-1).reason.kind, 'aborted');
  assert.deepEqual(await listing, []);
  assert.deepEqual(f.runtime.listLogsSnapshot(), []);
  const late = [];
  for await (const chunk of prepared.stream({ model: 'auto' })) late.push(chunk);
  assert.equal(late.at(-1).reason.kind, 'aborted');
  await assert.rejects(f.adapter.resolveModel(groupProviderId(f.group.id), 'auto'), /gateway reload/);
});

test('successful tool output is withheld until the upstream terminal event', async t => {
  let finish;
  let prefixReceived;
  const received = new Promise(resolve => { prefixReceived = resolve; });
  const encoder = new TextEncoder();
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({ start(controller) {
    controller.enqueue(encoder.encode('data: ' + JSON.stringify({ type: 'response.output_item.added', item: { type: 'function_call', id: 'tool', call_id: 'call', name: 'test_tool' } }) + '\n\n'));
    controller.enqueue(encoder.encode('data: ' + JSON.stringify({ type: 'response.function_call_arguments.delta', item_id: 'tool', delta: '{}' }) + '\n\n'));
    finish = () => { controller.enqueue(encoder.encode('data: ' + JSON.stringify({ type: 'response.completed', response: { status: 'completed' } }) + '\n\n')); controller.close(); };
    prefixReceived();
  } }), { headers: { 'content-type': 'text/event-stream' } }));
  const f = fixture(t);
  const observed = [];
  const pending = f.run({}, chunk => observed.push(chunk));
  await received;
  let settled = false;
  pending.then(() => { settled = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  assert.equal(observed.length, 0);
  finish();
  const { chunks } = await pending;
  assert.equal(chunks.filter(c => c.type === 'block-end' && c.block.type === 'tool-call').length, 1);
  assert.equal(chunks.at(-1).reason.kind, 'tool-calls');
});

test('cancellation after buffered tool output never delivers it or retries', async t => {
  const { run, archived } = fixture(t);
  const caller = new AbortController();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([{ type: 'response.output_item.added', item: { type: 'function_call', id: 'tool', call_id: 'call', name: 'test_tool' } }], { broken: true, onBreak: () => caller.abort(new Error('request canceled by user')) });
  });
  const { chunks } = await run({ signal: caller.signal });
  assert.equal(requests, 1);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].reason.kind, 'aborted');
  assert.equal(archived.length, 0);
});

test('missing terminal event discards partial output and recovers', async t => {
  const { run } = fixture(t);
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => ++requests === 1
    ? response([{ type: 'response.output_text.delta', delta: 'discarded' }], { terminal: false })
    : response([protocols[1].content]));
  const { chunks } = await run();
  assert.equal(requests, 2);
  assert.equal(JSON.stringify(chunks).includes('discarded'), false);
});

test('invalid tool arguments are neither delivered nor retried', async t => {
  const { run } = fixture(t);
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([
      { type: 'response.output_item.added', item: { type: 'function_call', id: 'tool', call_id: 'call', name: 'test_tool' } },
      { type: 'response.function_call_arguments.delta', item_id: 'tool', delta: '{"unfinished":' },
    ]);
  });
  const { chunks } = await run();
  assert.equal(requests, 1);
  assert.equal(chunks.length, 1);
  assert.match(chunks[0].reason.failure.message, /invalid tool arguments/);
});

test('authentication signature errors cannot bypass the retry exclusion', async t => {
  const { run } = fixture(t);
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([{ type: 'response.failed', response: { error: { message: 'invalid signature', type: 'authentication_error', code: 'invalid_api_key' } } }]);
  });
  await run();
  assert.equal(requests, 1);
});

test('reasoning cleanup cannot exceed the group attempt budget', async t => {
  const { run } = fixture(t, { maxAttempts: 1 });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return response([{ type: 'response.failed', response: { error: { message: 'invalid encrypted_content' } } }]);
  });
  await run();
  assert.equal(requests, 1);
});

test('large HTTP error responses are canceled after the diagnostic prefix', async t => {
  const { run } = fixture(t);
  let canceled = false;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new TextEncoder().encode('x'.repeat(4096))); },
    cancel() { canceled = true; },
  }), { status: 400 }));
  const { chunks } = await run();
  assert.equal(canceled, true);
  assert.ok(chunks[0].reason.failure.message.length < 850);
});

for (const protocol of [PROTOCOL.OpenAIChatCompletion, PROTOCOL.OpenAIResponse, PROTOCOL.AnthropicMessage]) {
  test(`truncated JSON tool response is not delivered for protocol ${protocol}`, async t => {
    const { run } = fixture(t, { protocol });
    const tool = { type: 'function_call', call_id: 'call', name: 'test_tool', arguments: '{}' };
    t.mock.method(globalThis, 'fetch', async () => Response.json(protocol === PROTOCOL.OpenAIResponse
      ? { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [tool] }
      : protocol === PROTOCOL.OpenAIChatCompletion
        ? { choices: [{ finish_reason: 'length', message: { tool_calls: [{ id: 'call', function: { name: 'test_tool', arguments: '{}' } }] } }] }
        : { stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 'call', name: 'test_tool', input: {} }] }));
    const { chunks } = await run();
    assert.equal(chunks.length, 1);
    assert.match(chunks[0].reason.failure.message, /incomplete tool calls/);
  });
}

for (const protocol of [PROTOCOL.OpenAIChatCompletion, PROTOCOL.AnthropicMessage]) {
  test(`structured overloaded error is retried for protocol ${protocol}`, async t => {
    const { run } = fixture(t, { protocol });
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => ++requests === 1
      ? response([{ type: 'error', error: { message: 'Overloaded', type: 'overloaded_error' } }])
      : response([protocols.find(p => p.protocol === protocol).content].flat()));
    const { log } = await run();
    assert.equal(requests, 2);
    assert.equal(log.status, 'success');
  });
}

test('failed JSON with tools is discarded before a successful retry', async t => {
  const { run } = fixture(t);
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => ++requests === 1
    ? Response.json({ status: 'failed', error: { message: 'Unable to forward upstream stream', type: 'upstream_error' }, output: [{ type: 'function_call', name: 'discarded_tool', call_id: 'call', arguments: '{}' }] })
    : response([protocols[1].content]));
  const { chunks } = await run();
  assert.equal(requests, 2);
  assert.equal(JSON.stringify(chunks).includes('discarded_tool'), false);
});

for (const format of ['JSON', 'SSE']) {
  for (const reason of ['error', 'content_filter', 'tool_calls']) {
    test(`Chat ${format} ${reason} cannot misclassify failed tools as success`, async t => {
      const { run, archived } = fixture(t, { protocol: PROTOCOL.OpenAIChatCompletion });
      let requests = 0;
      const tool = { id: 'call', index: 0, type: 'function', function: { name: 'test_tool', arguments: '{}' } };
      t.mock.method(globalThis, 'fetch', async () => {
        requests++;
        if (requests > 1) return response([protocols[0].content]);
        return format === 'JSON'
          ? Response.json({ choices: [{ finish_reason: reason, message: { content: 'buffered', tool_calls: [tool] } }] })
          : response([{ choices: [{ delta: { content: 'buffered', tool_calls: [tool] }, finish_reason: reason }] }]);
      });
      const { chunks, log } = await run();
      if (reason === 'tool_calls') {
        assert.equal(requests, 1);
        assert.equal(chunks.at(-1).reason.kind, 'tool-calls');
        assert.equal(chunks.filter(c => c.type === 'block-end' && c.block.type === 'tool-call').length, 1);
      } else {
        assert.equal(chunks.some(c => c.type !== 'finish' && JSON.stringify(c).includes('buffered')), false);
        assert.equal(chunks.some(c => c.type === 'block-start' && c.blockType === 'tool-call'), false);
        assert.equal(requests, reason === 'error' ? 2 : 1);
        assert.equal(log.status, reason === 'error' ? 'success' : 'failed');
        assert.equal(archived.length, reason === 'error' ? 0 : 1);
        assert.equal(chunks.at(-1).reason.kind, reason === 'error' ? 'stop' : 'error');
      }
    });
  }
}

test('unknown model is archived even before an upstream call', async t => {
  const { run, archived } = fixture(t);
  const { chunks } = await run({ model: 'not-a-model' });
  assert.equal(chunks.at(-1).reason.failure.code, 'UNKNOWN_MODEL');
  assert.equal(archived.length, 1);
  assert.equal(archived[0].error_code, 'UNKNOWN_MODEL');
});

