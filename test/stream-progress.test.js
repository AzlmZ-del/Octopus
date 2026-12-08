import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutputGate, createStreamWatchdog } from '../lib/stream-progress.js';
import { normalizeRelayConfig } from '../lib/constants.js';

function watchdog(t, overrides = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controller = new AbortController();
  const clock = createStreamWatchdog(controller, { firstTimeoutMs: 30, idleTimeoutMs: 40, totalTimeoutMs: 200, ...overrides });
  t.after(() => clock.dispose());
  return { controller, clock };
}

test('metadata and blank output cannot commit; successful prefix stays lossless', () => {
  const gate = createOutputGate();
  const prefix = [{ type: 'block-start', index: 0, blockType: 'text' }, { type: 'text-delta', index: 0, text: ' \n' }];
  for (const c of prefix) assert.deepEqual(gate.accept(c), []);
  assert.equal(gate.committed, false);
  const content = { type: 'text-delta', index: 0, text: 'answer' };
  assert.deepEqual(gate.accept(content), [...prefix, content]);
  assert.equal(gate.committed, true);
});

test('pending empty structural events have a bounded buffer', () => {
  const gate = createOutputGate();
  assert.throws(() => gate.accept({ type: 'text-delta', text: ' '.repeat(65536) }), /excessive data/);
});

test('buffered response releases all chunks once, including tools, only on request', () => {
  const gate = createOutputGate({ bufferResponse: true });
  const chunks = [
    { type: 'text-delta', index: 0, text: 'answer' },
    { type: 'block-start', index: 1, blockType: 'tool-call' },
    { type: 'block-end', index: 1, block: { type: 'tool-call', id: 'tool', name: 'test', arguments: '{}' } },
  ];
  for (const chunk of chunks) assert.deepEqual(gate.accept(chunk), []);
  assert.deepEqual(gate.release(), chunks);
  assert.deepEqual(gate.release(), []);
});

test('meaningful response buffering has a size limit', () => {
  const gate = createOutputGate({ bufferResponse: true });
  assert.throws(() => gate.accept({ type: 'text-delta', index: 0, text: 'x'.repeat(32 * 1024 * 1024) }), /safe buffer limit/);
});

test('first meaningful output deadline is not extended without progress', t => {
  const { controller } = watchdog(t);
  t.mock.timers.tick(30);
  assert.equal(controller.signal.aborted, true);
  assert.match(controller.signal.reason.message, /first output timeout/);
  assert.equal(controller.signal.reason.timeoutSource, 'first_output_timeout');
});

test('meaningful progress resets idle timeout, but not the total limit', t => {
  const { controller, clock } = watchdog(t, { idleTimeoutMs: 80, totalTimeoutMs: 100 });
  t.mock.timers.tick(20); clock.progress();
  t.mock.timers.tick(60); clock.progress();
  assert.equal(controller.signal.aborted, false);
  t.mock.timers.tick(20);
  assert.match(controller.signal.reason.message, /total timeout after 100ms/);
});

test('a stalled stream reports idle timeout after real output', t => {
  const { controller, clock } = watchdog(t);
  t.mock.timers.tick(10); clock.progress();
  t.mock.timers.tick(39); assert.equal(controller.signal.aborted, false);
  t.mock.timers.tick(1); assert.match(controller.signal.reason.message, /idle timeout/);
});

test('disposing all deadlines prevents stale cancellation', t => {
  const { controller, clock } = watchdog(t);
  clock.progress(); clock.dispose();
  t.mock.timers.tick(1000);
  assert.equal(controller.signal.aborted, false);
});

test('optional idle timeout survives config normalization without changing existing defaults', () => {
  assert.equal(normalizeRelayConfig({}).member_stream_idle_timeout_seconds, undefined);
  assert.equal(normalizeRelayConfig({ member_stream_idle_timeout_seconds: 45 }).member_stream_idle_timeout_seconds, 45);
  assert.equal(normalizeRelayConfig({ member_stream_idle_timeout_seconds: -1, member_stream_total_timeout_seconds: 240 }).member_stream_idle_timeout_seconds, 240);
});
