import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createHttpHandler } from '../lib/http.js';
import { createRuntimeManager } from '../lib/router.js';
import { createStore } from '../lib/store.js';

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

test('closeAllStreams terminates active SSE log and group streams cleanly', async () => {
  const runtime = createRuntimeManager();
  const logId = runtime.createRequestLog({ model: 'deepseek / deepseek-flash', group_id: 1 });
  runtime.updateRequestLog(logId, { status: 'success', output_chars: 12 });

  const handler = createHttpHandler({
    store: {},
    runtime,
    probe: {},
    priceCache: {},
  });
  const { server, port } = await startServer(handler);

  try {
    const readSseUntil = (path) =>
      new Promise((resolve, reject) => {
        let data = '';
        let ended = false;
        const req = http.get(`http://127.0.0.1:${port}${path}`, (res) => {
          assert.equal(res.statusCode, 200);
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            data += chunk;
            if (data.includes('\n\n')) {
              resolve({ data, waitEnd: () => new Promise((r) => (ended ? r(true) : res.once('end', () => r(true)))) });
            }
          });
          res.on('end', () => {
            ended = true;
          });
        });
        req.on('error', reject);
      });

    const logStream = await readSseUntil('/__dsh-octopus/api/v1/log/overview/stream');
    assert.match(logStream.data, /event: snapshot/);
    assert.match(logStream.data, /deepseek-flash/);

    const groupStream = await readSseUntil('/__dsh-octopus/api/v1/group/events');
    assert.match(groupStream.data, /: connected/);

    handler.closeAllStreams();

    const [logEnded, groupEnded] = await Promise.all([
      Promise.race([logStream.waitEnd(), new Promise((_, rej) => setTimeout(() => rej(new Error('log stream did not close')), 1000))]),
      Promise.race([groupStream.waitEnd(), new Promise((_, rej) => setTimeout(() => rej(new Error('group stream did not close')), 1000))]),
    ]);
    assert.equal(logEnded, true);
    assert.equal(groupEnded, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('clearing logs broadcasts the remaining active logs without changing homepage statistics', async () => {
  const runtime = createRuntimeManager();
  const store = createStore(':memory:');
  const handler = createHttpHandler({ store, runtime, probe: {}, priceCache: {} });
  const { server, port } = await startServer(handler);
  const events = [];
  const unsubscribe = runtime.subscribeLogEvents((type, data) => events.push([type, data]));
  const base = `http://127.0.0.1:${port}/__dsh-octopus/api/v1`;
  const stats = async () => {
    const response = await fetch(`${base}/stats/total`);
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  try {
    store.recordRequestStats({ success: true, inputTokens: 15, outputTokens: 8, inputCost: 1 });
    store.recordRequestStats({ success: false });
    const before = await stats();
    assert.equal(before.request_success, 1);
    assert.equal(before.request_failed, 1);
    const done = runtime.createRequestLog({ model: 'finished', requestBody: 'request' });
    runtime.setLogResponseBody(done, 'response');
    runtime.updateRequestLog(done, { status: 'success' });
    const running = runtime.createRequestLog({ model: 'running' });
    const committed = runtime.createRequestLog({ model: 'committed' });
    runtime.updateRequestLog(committed, { status: 'committed' });
    const response = await fetch(`${base}/log/clear`, { method: 'DELETE' });
    assert.equal(response.status, 204);
    assert.deepEqual(runtime.listLogsSnapshot().map(log => log.id), [committed, running]);
    assert.ok(!runtime.getLogRequestBody(done));
    assert.ok(!runtime.getLogResponseBody(done));
    assert.equal(events.at(-1)[0], 'snapshot');
    assert.deepEqual(events.at(-1)[1].map(log => log.id), [committed, running]);
    assert.deepEqual(await stats(), before);
  } finally {
    unsubscribe();
    await new Promise(resolve => server.close(resolve));
    store.close();
  }
});
