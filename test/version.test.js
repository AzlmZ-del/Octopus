import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { createHttpHandler } from '../lib/http.js';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

async function request(handler, path) {
  let payload;
  const headers = {};
  const response = { setHeader(key, value) { headers[key] = value; }, end(body) { payload = JSON.parse(body); } };
  await handler({ url: '/__dsh-octopus/api/v1/' + path, method: 'GET' }, response);
  return { status: response.statusCode, headers, payload };
}

test('version endpoint exposes current manifest version and forbids response caching', async () => {
  const result = await request(createHttpHandler({}), 'version');
  assert.equal(result.status, 200);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(result.payload.data.version, manifest.version);
});

test('version route rereads the manifest for every query without reloading the module', () => {
  const source = readFileSync(new URL('../lib/http.js', import.meta.url), 'utf8');
  const start = source.indexOf("if (pathname === '/api/v1/version'");
  const end = source.indexOf("if (pathname === '/api/v1/health'", start);
  const route = source.slice(start, end).replace('import.meta.url', "'file:///plugin/lib/http.js'");
  let version = '1.2.1', reads = 0;
  const run = () => runInNewContext(`(()=>{${route}})()`, {
    pathname: '/api/v1/version', method: 'GET', URL,
    readFileSync() { reads++; return JSON.stringify({ version }); },
    res: { setHeader() {} }, ok: (_res, data) => data,
  });
  assert.equal(run().version, '1.2.1');
  version = '1.2.2';
  assert.equal(run().version, '1.2.2');
  assert.equal(reads, 2);
});

test('panel-open effect checks once per opening, never while hidden or on unrelated renders', async () => {
  const start = client.indexOf('Z9.useEffect(()=>{if(!visible)return;let cancelled=false;');
  const end = client.indexOf('},[visible]);', start) + '},[visible]);'.length;
  assert.ok(start > 0 && end > start);
  const effect = client.slice(start, end);
  let previous, cleanup, calls = 0, displayed;
  const pending = [];
  const render = visible => runInNewContext(effect, {
    visible,
    Z9: { useEffect(fn, deps) {
      if (previous === deps[0]) return;
      cleanup?.(); previous = deps[0]; cleanup = fn();
    } },
    an(path) { assert.equal(path, '/api/v1/version'); calls++; return new Promise((resolve, reject) => pending.push({ resolve, reject })); },
    octoSetVersion: version => { displayed = version; },
  });
  render(false);
  assert.equal(calls, 0);
  render(true); render(true);
  assert.equal(calls, 1);
  pending.shift().resolve({ version: '1.2.1' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(displayed, '1.2.1');
  render(false); render(false);
  assert.equal(calls, 1);
  render(true);
  assert.equal(calls, 2);
  render(false);
  pending.shift().resolve({ version: 'stale' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(displayed, '1.2.1', 'ignore response after closing');
  render(true);
  pending.shift().reject(new Error('offline'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(displayed, '1.2.1', 'keep last version on failure');
  assert.equal(calls, 3, 'no automatic retry');
  assert.ok(!/setInterval|setTimeout|addEventListener/.test(effect));
  assert.equal(client.split('an(`/api/v1/version`)').length - 1, 1);
});
