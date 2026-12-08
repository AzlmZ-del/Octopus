import test from 'node:test';
import assert from 'node:assert/strict';
import { streamProtocolResponse } from '../lib/upstream.js';
import { PROTOCOL } from '../lib/constants.js';

const RESPONSES = PROTOCOL.OpenAIResponse;

function sseResponse(events) {
  const body = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  return new Response(new TextEncoder().encode(body), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

// Parser failures are thrown and converted by the adapter, so capture both chunks and error.
async function drain(events) {
  const chunks = [];
  let error = null;
  try {
    for await (const chunk of streamProtocolResponse({
      response: sseResponse(events),
      protocol: RESPONSES,
      signal: new AbortController().signal,
    })) {
      chunks.push(chunk);
    }
  } catch (err) {
    error = err;
  }
  return { chunks, error };
}

const finishOf = (chunks) => chunks.find((c) => c.type === 'finish')?.reason;
const textOf = (chunks) =>
  chunks
    .filter((c) => c.type === 'text-delta')
    .map((c) => c.text)
    .join('');

const delta = (text) => ({ type: 'response.output_text.delta', delta: text });

test('response.failed 不能再被当成正常结束', async () => {
  const { chunks, error } = await drain([
    delta('部分输出'),
    { type: 'response.failed', response: { status: 'failed', error: { message: 'upstream boom' } } },
  ]);
  assert.equal(textOf(chunks), '部分输出');
  assert.equal(finishOf(chunks), undefined, '不应产出正常 finish');
  assert.match(String(error?.message), /upstream boom/);
});

test('response.incomplete(max_output_tokens) 报 max-tokens', async () => {
  const { chunks, error } = await drain([
    delta('截断'),
    {
      type: 'response.incomplete',
      response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, usage: { input_tokens: 10, output_tokens: 2 } },
    },
  ]);
  assert.equal(error, null);
  assert.equal(finishOf(chunks)?.kind, 'max-tokens');
});

test('response.incomplete(content_filter) 报错', async () => {
  const { error } = await drain([
    delta('x'),
    { type: 'response.incomplete', response: { incomplete_details: { reason: 'content_filter' } } },
  ]);
  assert.match(String(error?.message), /content_filter/);
});

test('正常的 response.completed 仍是 stop', async () => {
  const { chunks, error } = await drain([
    delta('你好'),
    { type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 5, output_tokens: 2 } } },
  ]);
  assert.equal(error, null);
  assert.equal(finishOf(chunks)?.kind, 'stop');
  assert.equal(textOf(chunks), '你好');
});

test('completed 但 status=failed 报错', async () => {
  const { error } = await drain([
    delta('半截'),
    { type: 'response.completed', response: { status: 'failed', error: { message: 'mid-stream failure' } } },
  ]);
  assert.match(String(error?.message), /mid-stream failure/);
});

test('干净 EOF 仍按现有契约结束（不改变既有重试语义）', async () => {
  const { chunks, error } = await drain([delta('半截')]);
  assert.equal(error, null);
  assert.equal(finishOf(chunks)?.kind, 'stop');
});

test('[DONE] 结尾仍视为合法结束', async () => {
  const body = `event: response.output_text.delta\ndata: ${JSON.stringify(delta('ok'))}\n\ndata: [DONE]\n\n`;
  const chunks = [];
  for await (const chunk of streamProtocolResponse({
    response: new Response(new TextEncoder().encode(body), {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    }),
    protocol: RESPONSES,
    signal: new AbortController().signal,
  })) {
    chunks.push(chunk);
  }
  assert.equal(finishOf(chunks)?.kind, 'stop');
});

test('工具调用终态仍是 tool-calls', async () => {
  const { chunks, error } = await drain([
    {
      type: 'response.output_item.added',
      item: { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'bash' },
    },
    { type: 'response.function_call_arguments.delta', item_id: 'fc_1', delta: '{"cmd":' },
    { type: 'response.completed', response: { status: 'completed' } },
  ]);
  assert.equal(error, null);
  assert.equal(finishOf(chunks)?.kind, 'tool-calls');
});

test('strict response parsing rejects EOF without a terminal event', async () => {
  await assert.rejects(async () => {
    for await (const chunk of streamProtocolResponse({ response: sseResponse([delta('partial')]), protocol: RESPONSES, requireTerminal: true })) {}
  }, /before terminal event/);
});

for (const contentType of ['text/event-stream', 'application/json']) {
  test(`oversized ${contentType} input is rejected before delivery`, async () => {
    let canceled = false;
    const response = new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(32 * 1024 * 1024 + 1)); },
      cancel() { canceled = true; },
    }), { headers: { 'content-type': contentType } });
    await assert.rejects(async () => {
      for await (const chunk of streamProtocolResponse({ response, protocol: RESPONSES, requireTerminal: true })) {}
    }, /safe buffer limit/);
    assert.equal(canceled, true);
  });
}

test('diagnostics count bytes and malformed events without retaining payloads', async () => {
  const diagnostics = {};
  const body = ': heartbeat\n\ndata: not-json\n\ndata: ' + JSON.stringify({ type: 'private-payload-marker', delta: 'private-body-marker' }) + '\n\ndata: ' + JSON.stringify({ type: 'response.completed', response: { status: 'completed' } }) + '\n\n';
  for await (const chunk of streamProtocolResponse({
    response: new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
    protocol: RESPONSES, diagnostics, requireTerminal: true,
  })) {}
  assert.equal(diagnostics.response_bytes, Buffer.byteLength(body));
  assert.equal(diagnostics.event_count, 3);
  assert.equal(diagnostics.malformed_event_count, 1);
  assert.equal(diagnostics.terminal_received, true);
  assert.equal(diagnostics.last_event_type, 'response.completed');
  assert.ok(diagnostics.first_event_ms >= diagnostics.first_body_byte_ms);
  assert.equal(JSON.stringify(diagnostics).includes('private-'), false);
});

for (const protocol of [PROTOCOL.OpenAIChatCompletion, RESPONSES, PROTOCOL.AnthropicMessage]) {
  test(`diagnostics observe terminal events for protocol ${protocol}`, async () => {
    const diagnostics = {};
    const events = protocol === PROTOCOL.OpenAIChatCompletion
      ? [{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }]
      : protocol === RESPONSES ? [delta('ok'), { type: 'response.completed' }]
        : [{ type: 'content_block_start', index: 0, content_block: { type: 'text' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } }, { type: 'content_block_stop', index: 0 }, { type: 'message_stop' }];
    for await (const chunk of streamProtocolResponse({ response: sseResponse(events), protocol, diagnostics, requireTerminal: true })) {}
    assert.equal(diagnostics.terminal_received, true);
    assert.equal(diagnostics.event_count, events.length);
  });
}

test('JSON diagnostics count response bytes without recording JSON fields', async () => {
  const diagnostics = {};
  const response = Response.json({ status: 'completed', output: [{ type: 'message', content: [{ text: 'private-answer' }] }] });
  for await (const chunk of streamProtocolResponse({ response, protocol: RESPONSES, diagnostics })) {}
  assert.ok(diagnostics.response_bytes > 0);
  assert.equal(diagnostics.last_event_type, 'json.response');
  assert.equal(diagnostics.terminal_received, true);
  assert.equal(diagnostics.event_count, 0);
  assert.equal(JSON.stringify(diagnostics).includes('private-answer'), false);
});

test('queued JSON is not recorded as a terminal response', async () => {
  const diagnostics = {};
  await assert.rejects(async () => {
    for await (const chunk of streamProtocolResponse({ response: Response.json({ status: 'queued' }), protocol: RESPONSES, diagnostics })) {}
  }, /queued/);
  assert.equal(diagnostics.terminal_received, false);
});

test('保留原有 error 事件行为', async () => {
  const { error } = await drain([{ type: 'error', error: { message: 'rate limited' } }]);
  assert.match(String(error?.message), /rate limited/);
});
