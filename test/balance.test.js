import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runInNewContext } from 'node:vm';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createChannelBalanceService, validateBalanceUrl } from '../lib/balance.js';
import { balancePathTokens, extractBalanceValue, normalizeBalanceConfig } from '../lib/balance-config.js';
import { createHttpHandler } from '../lib/http.js';
import { createStore } from '../lib/store.js';

const request = { channel_id: 1, url: 'https://api.xingchiapi.com/v1/usage', json_path: '$.data.balance', key_source: 'saved', key_name: 'primary', allow_custom_host: false };
const resolver = async () => [{ address: '93.184.216.34', family: 4 }];
function setup(fetcher, extra = {}) {
  const channel = { base_url: 'https://api.xingchiapi.com/v1', proxy: true, channel_proxy: 'http://proxy.invalid:8080', keys: [{ name: 'primary', key: 'mock-secret', enabled: true }, { name: 'disabled', key: 'disabled-secret', enabled: false }], balance_config: {} };
  const store = { channelDetailGet(id) { assert.equal(id, 1); return channel; }, settingGet() { return 'http://global.invalid:8080'; } };
  return { channel, store, query: createChannelBalanceService({ store, fetcher, resolver, ...extra }) };
}

test('JSON nodes support root, nested properties and array indexes without evaluating scripts', () => {
  assert.deepEqual(balancePathTokens('$.data.items[0].balance'), ['data', 'items', '0', 'balance']);
  assert.equal(extractBalanceValue({ data: { items: [{ balance: '12.340000' }] } }, '$.data.items[0].balance'), '12.340000');
  for (const value of [0, -1.25, 123.45, '12.340000']) assert.equal(extractBalanceValue({ balance: value }, '$.balance'), String(value));
  for (const value of [undefined, null, '', ' ', false, {}, [], 'invalid', '0x12', Infinity]) assert.throws(() => extractBalanceValue({ balance: value }, '$.balance'), /balance_invalid_response/);
  assert.throws(() => extractBalanceValue({ data: {} }, '$.data.balance'), /balance_field_missing/);
  assert.throws(() => extractBalanceValue(Object.create({ balance: 5 }), '$.balance'), /balance_field_missing/);
  for (const path of ['balance', '$', '$..balance', '$.*', '$.a[foo()]', '$.a[-1]', '$.a[01]', '$.constructor', '$.__proto__.balance', '$.a.prototype.x']) assert.throws(() => balancePathTokens(path), /balance_invalid_path/);
});

test('HTTP(S) URLs accept private, Fake-IP, localhost and custom ports without DNS checks', () => {
  for(const url of ['https://api.xingchiapi.com/v1/usage','http://127.0.0.1:8080/usage','http://localhost:8765/usage','https://198.18.0.182:9443/usage']) assert.equal(validateBalanceUrl(url).href,url);
  for(const url of ['file:///secret','ftp://example.com','https://user:pass@example.com','https://example.com/#fragment']) assert.throws(()=>validateBalanceUrl(url),/balance_invalid_url/);
});

test('query uses selected saved key, custom URL/node and channel proxy without returning credentials', async () => {
  const { query } = setup(async (url, init, options) => {
    assert.equal(url, request.url);
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.Authorization, 'Bearer mock-secret');
    assert.equal(init.redirect, 'error'); assert.equal(init.cache, 'no-store');
    assert.ok(init.signal instanceof AbortSignal);
    assert.deepEqual(options, { proxy: true, channelProxy: 'http://proxy.invalid:8080', globalProxy: 'http://global.invalid:8080' });
    return { ok: true, json: async () => ({ data: { balance: '17.2300' }, secret: 'do-not-return' }) };
  });
  const value = await query(request);
  assert.equal(value.balance, '17.2300'); assert.equal(value.key_name, 'primary');
  assert.ok(Number.isFinite(Date.parse(value.checked_at)));
  assert.equal(/mock-secret|do-not-return/.test(JSON.stringify(value)), false);
});

test('manual key can query before channel save; different destination needs no preflight confirmation', async () => {
  let calls = 0;
  const { query } = setup(async (url, init) => { calls++; assert.equal(url, 'https://balance.example/usage'); assert.equal(init.headers.Authorization, 'Bearer temporary'); return { ok: true, json: async () => ({ data: { balance: 0 } }) }; });
  const manual = { url: 'https://balance.example/usage', json_path: '$.data.balance', key_source: 'manual', key: 'temporary' };
  assert.equal((await query(manual)).balance, '0');
  assert.equal(calls, 1);
});

test('invalid and disabled keys and invalid JSON paths never send requests', async () => {
  let calls = 0;
  const { query } = setup(async () => { calls++; });
  for (const patch of [{ channel_id: '1' }, { key_name: 'disabled' }, { key_name: 'unsaved', key: 'browser-secret' }, { json_path: '$..balance' }]) await assert.rejects(query({ ...request, ...patch }), /balance_invalid_request|balance_key_missing|balance_destination_confirmation|balance_invalid_path|balance_invalid_url/);
  await assert.rejects(query({ ...request, key_source: 'manual', key: 'invalid\r\nkey' }), /balance_invalid_key/);
  await assert.rejects(query({ ...request, key_source: 'manual', key: 'token', url: request.url + '?key=token' }), /balance_invalid_key/);
  assert.equal(calls, 0);
});

test('concurrent refreshes share an in-flight request but subsequent refresh fetches again', async () => {
  let resolve, calls = 0;
  const { query } = setup(() => { calls++; return new Promise(r => { resolve = r; }); });
  const a = query(request), b = query(request);
  await new Promise(r => setImmediate(r)); assert.equal(calls, 1);
  resolve({ ok: true, json: async () => ({ data: { balance: 0 } }) });
  assert.equal((await a).balance, '0'); assert.equal((await b).balance, '0');
  const c = query(request); await new Promise(r => setImmediate(r)); assert.equal(calls, 2);
  resolve({ ok: true, json: async () => ({ data: { balance: 4 } }) }); assert.equal((await c).balance, '4');
});

test('upstream failures are sanitized, missing fields stay errors and timeout does not retry', async () => {
  for (const [status, message] of [[401, 'balance_unauthorized'], [403, 'balance_unauthorized'], [429, 'balance_rate_limited'], [500, 'balance_upstream_error']]) {
    const { query } = setup(async () => ({ ok: false, status, text() { throw Error('must not expose mock-secret'); } }));
    await assert.rejects(query(request), error => error.message === message);
  }
  const { query: network } = setup(async () => { throw Error('mock-secret response content'); });
  await assert.rejects(network(request), error => error.message === 'balance_network_error');
  const { query: invalid } = setup(async () => ({ ok: true, json: async () => { throw Error('bad mock-secret JSON'); } }));
  await assert.rejects(invalid(request), /balance_invalid_response/);
  const { query: absent } = setup(async () => ({ ok: true, json: async () => ({ data: {} }) }));
  await assert.rejects(absent(request), /balance_field_missing/);
  let calls = 0;
  const { query: timeout } = setup((_url, init) => { calls++; return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))); }, { timeoutMs: 10 });
  await assert.rejects(timeout(request), /balance_timeout/); assert.equal(calls, 1);
});

test('balance config persists and survives export/import while excluding manual key contents', () => {
  const store = createStore(':memory:'), other = createStore(':memory:');
  try {
    const config = { url: request.url, json_path: request.json_path, key_source: 'manual', key_name: 'primary', key: 'temporary-secret', allow_custom_host: true };
    const channel = store.channelCreate({ name: 'test', base_url: 'https://api.xingchiapi.com', keys: [{ name: 'primary', key: 'saved-key' }], models: [], grants: [], balance_config: config });
    assert.deepEqual(channel.balance_config, normalizeBalanceConfig(config));
    assert.equal(JSON.stringify(channel.balance_config).includes('temporary-secret'), false);
    const updated = store.channelUpdate({ ...channel, balance_config: { ...config, json_path: '$.items[0].credit' } });
    assert.equal(updated.balance_config.json_path, '$.items[0].credit');
    const { balance_config: _config, ...withoutConfig } = updated;
    store.channelUpdate(withoutConfig);
    assert.equal(store.channelDetailGet(channel.id).balance_config.json_path, '$.items[0].credit');
    const dump = store.exportAll();
    assert.equal(JSON.stringify(dump).includes('temporary-secret'), false);
    other.importIncremental(dump);
    assert.deepEqual(other.channelDetailGet(channel.id).balance_config, updated.balance_config);
  } finally { other.close(); store.close(); }
});

test('existing databases acquire balance config without losing channels', () => {
  const folder = mkdtempSync(join(tmpdir(), 'octopus-balance-')), file = join(folder, 'old.db');
  let store;
  try {
    const db = new DatabaseSync(file); db.exec("CREATE TABLE channels (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE); INSERT INTO channels(id,name) VALUES(1,'legacy')"); db.close();
    store = createStore(file);
    assert.equal(store.channelGet(1).name, 'legacy');
    assert.deepEqual(store.channelGet(1).balance_config, normalizeBalanceConfig());
  } finally { store?.close(); rmSync(folder, { recursive: true, force: true }); }
});

test('HTTP route handles manual key queries without returning it and disables response caching', async () => {
  const handler = createHttpHandler({ store: { settingGet: () => '' } });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { assert.equal(url, request.url); assert.equal(init.headers.Authorization, 'Bearer transient-secret'); return { ok: true, json: async () => ({ balance: 31.5 }) }; };
  try {
    const req = Readable.from([Buffer.from(JSON.stringify({ url: request.url, json_path: '$.balance', key_source: 'manual', key: 'transient-secret', allow_custom_host: true }))]);
    req.url = '/__dsh-octopus/api/v1/channel/balance'; req.method = 'POST';
    // Numeric IP bypasses DNS only in this isolated fixture; the network call is intercepted.
    const data = JSON.parse(req.read()?.toString() || '{}');
    data.url = 'https://93.184.216.34/v1/usage';
    globalThis.fetch = async (_url, init) => { assert.equal(init.headers.Authorization, 'Bearer transient-secret'); return { ok: true, json: async () => ({ balance: 31.5 }) }; };
    const httpReq = Readable.from([Buffer.from(JSON.stringify(data))]); httpReq.url = req.url; httpReq.method = 'POST';
    const headers = {}; let payload;
    const res = { setHeader(key, value) { headers[key] = value; }, end(text) { payload = JSON.parse(text); } };
    await handler(httpReq, res);
    assert.equal(res.statusCode, 200); assert.equal(headers['cache-control'], 'no-store');
    assert.equal(payload.data.balance, '31.5'); assert.equal(JSON.stringify(payload).includes('transient-secret'), false);
  } finally { globalThis.fetch = originalFetch; }
});

test('balance settings retain configuration fields without manual query controls', async () => {
  const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  const start = client.indexOf('function balancePathTokens('), end = client.indexOf('function JGe(', start);
  const source = client.slice(start, end);
  assert.ok(start > 0 && end > start);
  assert.equal(source.includes('/api/v1/channel/balance'), true);
  assert.equal(source.includes('sameOrigin'), false);
  const slots = [], effects = []; let cursor = 0, calls = 0, resolveQuery, rejectQuery;
  let state = { base_url:'https://api.xingchiapi.com', keys:[{name:'primary',key:'mock-secret',enabled:true}], balance_config:{url:'http://127.0.0.1:8765/usage',json_path:'$.data.balance',key_source:'saved',key_name:'primary'} };
  const node=(type,props)=>({type,...props});
  const render=runInNewContext(source+';OctopusChannelBalance', {
    URL, Date, Number, String, JSON, Error, TypeError, Object, AbortController,
    window:{setTimeout,clearTimeout}, WGe:()=> 'zh_hans', M1:'input', p0:{jsx:node,jsxs:node},
    f0:{Fragment:'fragment',useId:()=> 'balance',useState(initial){const n=cursor++;if(!(n in slots))slots[n]=initial;return[slots[n],v=>{slots[n]=typeof v==='function'?v(slots[n]):v}]},useRef(initial){const n=cursor++;return slots[n]??={current:initial}},useEffect(fn){effects.push(fn)}},
    fetch(){throw Error('browser must not contact upstream')},
    an(path,init){calls++;assert.equal(path,'/api/v1/channel/balance');assert.equal(init.body.url,state.balance_config.url.startsWith('http')?state.balance_config.url:'https://api.xingchiapi.com'+state.balance_config.url);assert.equal(init.body.key_name,'primary');assert.equal(Object.hasOwn(init.body,'key'),false);assert.equal(JSON.stringify(init.body).includes('mock-secret'),false);assert.equal(init.method,'POST');return new Promise((resolve,reject)=>{resolveQuery=resolve;rejectQuery=reject})},
  });
  function tree(){cursor=0;return render({channelId:1,state,setState:v=>{state=v}})}
  function find(n,predicate){if(!n||typeof n!=='object')return;if(predicate(n))return n;for(const child of Array.isArray(n.children)?n.children:[n.children]){const found=find(child,predicate);if(found)return found}}
  tree(); const cleanup=effects[0](); assert.equal(calls,0);
  assert.equal(find(tree(),n=>n.className==='octo-balance-query'),undefined);
  assert.equal(find(tree(),n=>n.type==='output'),undefined);
  assert.ok(find(tree(),n=>n.id==='balance-source'));
  assert.ok(find(tree(),n=>n.id==='balance-key'));
  state.balance_config.url='/v1/usage';
  assert.equal(find(tree(),n=>n.id==='balance-url').value,'/v1/usage');
  assert.equal(find(tree(),n=>n.className==='octo-balance-example'),undefined);
  const resolveUrl=runInNewContext(source+';octoBalanceUrl',{URL});
  assert.equal(resolveUrl('https://api.xingchiapi.com/','/v1/usage'),'https://api.xingchiapi.com/v1/usage');
  assert.equal(resolveUrl('https://example.com/prefix/','usage'),'https://example.com/prefix/usage');
  assert.equal(resolveUrl('https://example.com','https://old.example/usage'),'https://old.example/usage');
  assert.throws(()=>resolveUrl('https://example.com',''),/balance_invalid_url/);
  cleanup();
  assert.equal(calls,0);
});
