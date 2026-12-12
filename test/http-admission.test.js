import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createHttpHandler, protectHttpHandler } from '../lib/http.js';
import { createStore } from '../lib/store.js';
import { createRuntimeManager } from '../lib/router.js';

function response() {
  const res = new EventEmitter();
  return Object.assign(res, {
    headers: {}, chunks: [], writableEnded: false,
    setHeader(key, value) { this.headers[key] = value; },
    writeHead(status, headers) { this.statusCode = status; Object.assign(this.headers, headers); },
    write(chunk) { this.chunks.push(chunk); },
    end(body) { this.body = body; this.writableEnded = true; this.emit('finish'); },
  });
}
const owner = signal => ({ peer: { principal: { kind: 'owner' }, signal } });

test('host admission refuses every route before body transfer or business dispatch', async () => {
  const routes = [
    ['GET', 'health'], ['GET', 'version'], ['GET', 'channel/detail/1'],
    ['POST', 'channel/create'], ['POST', 'channel/balance'], ['POST', 'channel/balance-token'],
    ['POST', 'channel/xingchi-login'], ['GET', 'setting/export'], ['POST', 'setting/import'],
    ['DELETE', 'log/clear'], ['GET', 'log/overview/stream'], ['GET', 'group/events'],
  ];
  for (const rejection of [401, 403]) {
    let dispatched = 0;
    const connection = { admit(req) { assert.equal(req.headers.cookie, 'fixture'); return { rejection }; } };
    const handler = protectHttpHandler(connection, () => { dispatched++; });
    for (const [method, path] of routes) {
      const req = { method, url: '/__dsh-octopus/api/v1/' + path, headers: { cookie: 'fixture' }, on() { throw Error('Body was read'); } };
      const res = response();
      await handler(req, res);
      assert.equal(res.statusCode, rejection);
      assert.equal(JSON.parse(res.body).message, rejection === 401 ? 'unauthorized' : 'forbidden');
    }
    assert.equal(dispatched, 0);
  }
});

test('missing admission and non-owner or expired Peers never reach business handlers', async () => {
  assert.throws(() => protectHttpHandler({}, () => {}), /requires DSH connection.admit/);
  const controller = new AbortController();
  for (const admission of [
    { peer: { principal: { kind: 'viewer' }, signal: controller.signal } },
    owner(AbortSignal.abort()),
  ]) {
    const res = response();
    await protectHttpHandler({ admit: () => admission }, () => { throw Error('Dispatched'); })({}, res);
    assert.equal(res.statusCode, 403);
  }
  const res = response();
  await protectHttpHandler({ admit() { throw Error('fixture-secret'); } }, () => {})({}, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.includes('fixture-secret'), false);
});

test('authenticated owners receive real HTTP and SSE responses and scope disposal closes streams', async () => {
  const store = createStore(':memory:');
  const runtime = createRuntimeManager();
  const raw = createHttpHandler({ store, runtime });
  const controller = new AbortController();
  const admission = owner(controller.signal);
  const handler = protectHttpHandler({ admit: () => admission }, raw);
  try {
    const req = new EventEmitter();
    Object.assign(req, { method: 'GET', url: '/__dsh-octopus/api/v1/health', headers: {} });
    const health = response();
    await handler(req, health);
    assert.equal(JSON.parse(health.body).data.status, 'ok');
    assert.equal(health.listenerCount('close'), 0);
    req.url = '/__dsh-octopus/api/v1/log/overview/stream';
    const stream = response();
    await handler(req, stream);
    assert.equal(stream.headers['content-type'], 'text/event-stream; charset=utf-8');
    assert.ok(stream.chunks[0].includes('event: snapshot'));
    assert.equal(stream.writableEnded, false);
    controller.abort();
    assert.equal(stream.writableEnded, true);
    stream.emit('close');
    assert.equal(stream.listenerCount('finish'), 0);
  } finally { raw.closeAllStreams(); store.close(); }
});

test('registered prefix requires Connection and wraps all requests before the host request waterfall', () => {
  const source = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8');
  assert.ok(source.includes("export const inject = ['webServer', 'llm', 'connection']"));
  assert.match(source, /handler: protectHttpHandler\(ctx\.connection, \(req, res\) =>\s*ctx\.waterfall\('connection\/request', req, res, \(\) => httpHandler\(req, res\)\)\)/);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.engines.dsh, '>=0.2.2-rc.5');
});
