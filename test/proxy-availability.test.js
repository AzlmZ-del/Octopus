import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

const target = 'https://upstream.invalid/v1/models';
const proxy = 'http://sample-user:sample-secret@proxy.invalid:8080';
const proxyAgent = 'export class ProxyAgent { constructor(uri) { this.uri = uri; } }';
const proxyFetch = 'export async function fetch(url, init) { return { url, init, via: "proxy" }; }';
let sequence = 0;

async function harness(t, source = `${proxyAgent}\n${proxyFetch}`) {
  const id = ++sequence;
  let imports = 0;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'undici') return nextResolve(specifier, context);
      imports++;
      if (source === null) throw Object.assign(new Error('mock undici unavailable'), { code: 'ERR_MODULE_NOT_FOUND' });
      return { url: `data:text/javascript,${encodeURIComponent(source)}#${id}`, shortCircuit: true };
    },
  });
  t.after(() => hooks.deregister());
  const direct = t.mock.method(globalThis, 'fetch', async (url, init) => ({ url, init, via: 'direct' }));
  const { upstreamFetch } = await import(`../lib/upstream.js?proxy-test=${id}`);
  return { upstreamFetch, direct, imports: () => imports };
}

for (const [name, source] of [
  ['undici import fails', null],
  ['ProxyAgent is missing', proxyFetch],
  ['fetch is missing', proxyAgent],
]) {
  test(`configured proxy fails closed when ${name}`, async t => {
    const env = await harness(t, source);
    for (const options of [{ proxy: true, globalProxy: proxy }, { proxy: true, channelProxy: proxy }]) {
      await assert.rejects(env.upstreamFetch(target, {}, options), /proxy.*unavailable/i);
    }
    assert.equal(env.direct.mock.callCount(), 0);
  });
}

test('direct requests do not load proxy support and preserve request options', async t => {
  const env = await harness(t, null);
  const signal = new AbortController().signal;
  const init = { method: 'POST', body: 'payload', signal, headers: { shared: 'request' } };
  for (const options of [{}, { proxy: true }, { proxy: false, channelProxy: proxy, globalProxy: proxy }]) {
    const result = await env.upstreamFetch(target, init, { ...options, attribution: { shared: 'attribution', client: 'octopus' } });
    assert.equal(result.via, 'direct');
    assert.deepEqual(result.init, { ...init, headers: { shared: 'request', client: 'octopus' } });
  }
  assert.equal(env.direct.mock.callCount(), 3);
  assert.equal(env.imports(), 0);
});

test('HTTP and HTTPS proxies use a cached dispatcher and channel takes precedence', async t => {
  const env = await harness(t);
  const signal = new AbortController().signal;
  const init = { method: 'POST', body: 'payload', signal, headers: { shared: 'request' } };
  for (const channelProxy of [proxy, 'https://proxy.invalid:8443']) {
    const options = { proxy: true, channelProxy, globalProxy: 'socks5://ignored.invalid:1080', attribution: { shared: 'attribution', client: 'octopus' } };
    const first = await env.upstreamFetch(target, init, options);
    const second = await env.upstreamFetch(target, init, options);
    assert.equal(first.via, 'proxy');
    assert.equal(first.init.dispatcher.uri, channelProxy);
    assert.equal(first.init.dispatcher, second.init.dispatcher);
    assert.deepEqual(first.init, { ...init, headers: { shared: 'request', client: 'octopus' }, dispatcher: first.init.dispatcher });
  }
  const global = await env.upstreamFetch(target, {}, { proxy: true, globalProxy: proxy });
  assert.equal(global.init.dispatcher.uri, proxy);
  assert.equal(env.direct.mock.callCount(), 0);
});

test('SOCKS5H uses the SOCKS5 dispatcher with proxy-side hostname resolution', async t => {
  const env = await harness(t);
  for (const protocol of ['socks5:', 'socks5h:']) {
    const result = await env.upstreamFetch(target, {}, { proxy: true, globalProxy: `${protocol}//proxy.invalid:1080` });
    assert.equal(result.init.dispatcher.uri, 'socks5://proxy.invalid:1080');
  }
  assert.equal(env.direct.mock.callCount(), 0);
});

test('unsupported proxy protocols fail before loading a dispatcher', async t => {
  const env = await harness(t);
  for (const protocol of ['socks:', 'ftp:', 'file:']) {
    await assert.rejects(env.upstreamFetch(target, {}, {
      proxy: true, channelProxy: `${protocol}//proxy.invalid`,
    }), /Unsupported proxy protocol/i);
  }
  assert.equal(env.imports(), 0);
  assert.equal(env.direct.mock.callCount(), 0);
});

test('invalid proxy URLs fail without exposing credentials or contacting the target', async t => {
  const env = await harness(t);
  await assert.rejects(env.upstreamFetch(target, {}, {
    proxy: true, globalProxy: 'http://sample-user:sample-secret@',
  }), error => {
    assert.match(error.message, /invalid proxy URL/i);
    assert.doesNotMatch(error.message, /sample-user|sample-secret/);
    return true;
  });
  assert.equal(env.imports(), 0);
  assert.equal(env.direct.mock.callCount(), 0);
});

test('proxy initialization errors fail without exposing credentials or falling back', async t => {
  const env = await harness(t, `export class ProxyAgent { constructor(uri) { throw new Error(uri); } }\n${proxyFetch}`);
  await assert.rejects(env.upstreamFetch(target, {}, { proxy: true, globalProxy: proxy }), error => {
    assert.match(error.message, /proxy.*initializ/i);
    assert.doesNotMatch(error.message, /sample-user|sample-secret/);
    return true;
  });
  assert.equal(env.direct.mock.callCount(), 0);
});

test('proxy transport errors never fall back to direct fetch', async t => {
  const env = await harness(t, `${proxyAgent}\nexport async function fetch() { throw new Error('mock proxy transport failed'); }`);
  await assert.rejects(env.upstreamFetch(target, {}, { proxy: true, globalProxy: proxy }), /mock proxy transport failed/);
  assert.equal(env.direct.mock.callCount(), 0);
});
