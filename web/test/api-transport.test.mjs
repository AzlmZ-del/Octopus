import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/api/client.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

async function fixture(reply = () => ({ ok: true, status: 200, json: async () => ({ data: { ready: true } }) })) {
  const calls = [], events = [];
  const context = createContext({
    Headers, Event, Error,
    document: { baseURI: 'https://unrelated.invalid/nested/' }, URL,
    window: { dispatchEvent: event => events.push(event.type) },
    fetch: async (url, init) => { calls.push({ url: String(url), init }); return reply(url, init); },
  });
  const module = new SourceTextModule(code, { context });
  await module.link(specifier => {
    assert.equal(specifier, '@tanstack/react-query');
    return new SyntheticModule(['QueryClient'], function () { this.setExport('QueryClient', class {}); }, { context });
  });
  await module.evaluate();
  return { api: module.namespace, calls, events };
}

const plain = value => JSON.parse(JSON.stringify(value));

test('GET preserves encoded query and uses fixed DSH root with same-origin credentials', async () => {
  const f = await fixture();
  assert.deepEqual(plain(await f.api.apiRequest('/api/v1/model/catalog?q=a%2Fb+%E4%B8%AD&channel_id=3')), { ready: true });
  const { url, init } = f.calls[0];
  assert.equal(url, '/__dsh-octopus/api/v1/model/catalog?q=a%2Fb+%E4%B8%AD&channel_id=3');
  assert.equal(init.method, 'GET');
  assert.equal(init.credentials, 'same-origin');
  assert.equal(init.body, undefined);
  assert.equal(init.headers.has('Content-Type'), false);
  assert.equal(init.headers.has('Authorization'), false);
});

test('shared URL helper supplies the same root to future log and group EventSource callers', async () => {
  const { api } = await fixture();
  assert.equal(api.apiUrl('/api/v1/log/overview/stream'), '/__dsh-octopus/api/v1/log/overview/stream');
  assert.equal(api.apiUrl('/api/v1/group/events'), '/__dsh-octopus/api/v1/group/events');
});

test('POST serializes objects and null while absent body remains absent; signal is forwarded unchanged', async () => {
  const f = await fixture();
  const controller = new AbortController();
  await f.api.apiRequest('/api/v1/setting/set', { method: 'POST', body: { key: 'n', value: 12 }, signal: controller.signal });
  assert.equal(f.calls[0].init.body, '{"key":"n","value":12}');
  assert.equal(f.calls[0].init.headers.get('Content-Type'), 'application/json');
  assert.equal(f.calls[0].init.signal, controller.signal);
  await f.api.apiRequest('/api/v1/example', { method: 'POST', body: null });
  assert.equal(f.calls[1].init.body, 'null');
  await f.api.apiRequest('/api/v1/example', { method: 'DELETE' });
  assert.equal(f.calls[2].init.body, undefined);
  assert.equal(f.calls[2].init.method, 'DELETE');
});

test('optional key stays in Authorization header only and clearing it removes the header', async () => {
  const f = await fixture(() => ({ ok: false, status: 503, json: async () => ({ message: 'unavailable' }) }));
  f.api.setAPIKey('test-only-private-token');
  await assert.rejects(f.api.apiRequest('/api/v1/model/list'), err => {
    assert.equal(err.message, 'unavailable');
    assert.equal(err.status, 503);
    assert.equal(err.name, 'ApiError');
    assert.equal(String(err.stack).includes('test-only-private-token'), false);
    assert.equal(JSON.stringify(err).includes('test-only-private-token'), false);
    return true;
  });
  assert.equal(f.calls[0].init.headers.get('Authorization'), 'Bearer test-only-private-token');
  assert.equal(f.calls[0].url.includes('test-only-private-token'), false);
  assert.equal(f.calls[0].init.body, undefined);
  f.api.setAPIKey(null);
  await assert.rejects(f.api.apiRequest('/api/v1/model/list'));
  assert.equal(f.calls[1].init.headers.has('Authorization'), false);
});

test('HTTP errors preserve status/message and unauthorized notification can be suppressed', async () => {
  const f = await fixture(() => ({ ok: false, status: 401, json: async () => ({ message: 'expired' }) }));
  await assert.rejects(f.api.apiRequest('/api/v1/user/status'), err => err instanceof f.api.ApiError && err.status === 401 && err.message === 'expired');
  assert.deepEqual(f.events, ['api:unauthorized']);
  await assert.rejects(f.api.apiRequest('/api/v1/user/status', { dispatchUnauthorized: false }));
  assert.deepEqual(f.events, ['api:unauthorized']);
});

test('invalid JSON errors use status fallback; success preserves legacy null/undefined unwrapping', async () => {
  const f = await fixture(() => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('not json'); } }));
  await assert.rejects(f.api.apiRequest('/api/v1/model/list'), err => err.message === 'Request failed: 502' && err.status === 502);
  const empty = await fixture(() => ({ ok: true, status: 200, json: async () => ({ data: null }) }));
  assert.equal(await empty.api.apiRequest('/api/v1/model/list'), null);
  const invalid = await fixture(() => ({ ok: true, status: 204, json: async () => { throw new SyntaxError('empty'); } }));
  assert.equal(await invalid.api.apiRequest('/api/v1/model/list'), undefined);
});

test('network and abort rejection identities pass through without retries or error decoration', async () => {
  const aborted = new DOMException('cancelled', 'AbortError');
  const f = await fixture(() => { throw aborted; });
  await assert.rejects(f.api.apiRequest('/api/v1/model/list'), err => err === aborted);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.events, []);
});
