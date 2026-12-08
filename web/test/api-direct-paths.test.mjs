import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture(name, reply = () => { throw Error('Unexpected fetch'); }) {
  const calls = [], sources = [], effects = [], invalidations = [], downloads = [], revoked = [], blobs = [];
  const states = [], frames = new Map();
  const flushFrames = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); };
  class ApiError extends Error { constructor(status, message) { super(message); this.status = status; this.name = 'ApiError'; } }
  class EventSourceStub {
    constructor(url, options) { this.url = url; this.options = options; this.listeners = new Map(); this.closed = 0; sources.push(this); }
    addEventListener(name, fn) { this.listeners.set(name, fn); }
    close() { this.closed++; }
  }
  const context = createContext({
    Error, Date, Map, String, Number, JSON, Infinity, FormData, EventSource: EventSourceStub,
    requestAnimationFrame: fn => { const id = frames.size + 1; frames.set(id, fn); return id; }, cancelAnimationFrame: id => frames.delete(id), setTimeout, clearTimeout,
    fetch: async (url, init) => { calls.push({ url, init }); return reply(url, init); },
    URL: { createObjectURL: blob => { blobs.push(blob); return 'blob:offline'; }, revokeObjectURL: url => revoked.push(url) },
    document: { createElement: () => ({ click() { downloads.push({ href: this.href, download: this.download }); }, remove() {} }), body: { appendChild() {} } },
  });
  const queryClient = { invalidateQueries: options => invalidations.push(options), setQueryData() {}, setQueriesData() {}, removeQueries() {} };
  const imports = {
    '@tanstack/react-query': { useMutation: options => options, useQuery: options => options, useQueryClient: () => queryClient },
    react: { useRef: value => ({ current: value }), useEffect: fn => effects.push(fn()), useState: value => { const index = states.length; states.push(value); return [value, next => { states[index] = typeof next === 'function' ? next(states[index]) : next; }]; } },
    './client': { apiUrl: path => '/__dsh-octopus' + path, apiRequest: () => { throw Error('Unexpected JSON request'); }, ApiError },
    './queries': { groupListQueryOptions: { queryKey: ['groups', 'list'] } },
  };
  const source = readFileSync(new URL('../src/api/' + name + '.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(specifier => {
    assert.ok(Object.hasOwn(imports, specifier), specifier);
    const values = imports[specifier];
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  return { api: module.namespace, calls, sources, effects, invalidations, downloads, revoked, blobs, states, ApiError, flushFrames };
}

const plain = value => JSON.parse(JSON.stringify(value));
const jsonReply = (ok, status, data) => ({ ok, status, headers: new Headers({ 'content-type': 'application/json' }), json: async () => data });

test('group hook shares fixed-root EventSource and closes only after its final subscriber leaves', async () => {
  const f = await fixture('group');
  f.api.useGroup(1, true, false);
  assert.equal(f.sources.length, 0);
  f.api.useGroup(1, true, true);
  f.api.useGroup(2, true, true);
  assert.equal(f.sources.length, 1);
  const stream = f.sources[0];
  assert.equal(stream.url, '/__dsh-octopus/api/v1/group/events');
  assert.equal(stream.options, undefined, 'legacy uses default same-origin EventSource credentials');
  stream.onopen();
  assert.deepEqual(plain(f.invalidations), [{ queryKey: ['groups', 'list'] }, { queryKey: ['groups', 'detail'] }]);
  f.effects[1]();
  assert.equal(stream.closed, 0);
  f.effects[2]();
  assert.equal(stream.closed, 1);
  f.api.useGroup(3, true, true);
  assert.equal(f.sources.length, 2);
  f.effects[3]();
  assert.equal(f.sources[1].closed, 1);
});

test('log hook uses fixed-root default credentials and disposes its EventSource', async () => {
  const f = await fixture('log');
  f.api.useLogs();
  const stream = f.sources[0];
  assert.equal(stream.url, '/__dsh-octopus/api/v1/log/overview/stream');
  assert.equal(stream.options, undefined);
  stream.onopen();
  assert.equal(f.states[1], false);
  stream.listeners.get('log')({ data: '{"id":3,"status":"running"}' });
  f.flushFrames();
  assert.equal(f.states[0][0].id, 3);
  stream.onerror();
  assert.equal(f.states[2].message, 'Log stream disconnected');
  f.effects[0]();
  assert.equal(stream.closed, 1);
});

test('export fetch preserves blob and server filename and releases the object URL', async () => {
  const blob = new Blob(['backup-json'], { type: 'application/json' });
  const f = await fixture('setting', () => ({ ok: true, status: 200, headers: new Headers({ 'content-disposition': 'attachment; filename="saved.json"' }), blob: async () => blob }));
  assert.deepEqual(plain(await f.api.useExportDB().mutationFn()), { filename: 'saved.json' });
  assert.equal(f.calls[0].url, '/__dsh-octopus/api/v1/setting/export');
  assert.equal(f.calls[0].init.credentials, 'same-origin');
  assert.equal(f.calls[0].init.method, 'GET');
  assert.equal(f.calls[0].init.body, undefined);
  assert.deepEqual(f.blobs, [blob]);
  assert.deepEqual(f.downloads, [{ href: 'blob:offline', download: 'saved.json' }]);
  assert.deepEqual(f.revoked, ['blob:offline']);
});

test('export HTTP and invalid-JSON errors preserve status fallback and never download', async () => {
  for (const malformed of [false, true]) {
    const f = await fixture('setting', () => ({ ok: false, status: 503, json: async () => { if (malformed) throw Error('not json'); return { message: 'export unavailable' }; } }));
    await assert.rejects(f.api.useExportDB().mutationFn(), err => err instanceof f.ApiError && err.status === 503 && err.message === (malformed ? 'Request failed: 503' : 'export unavailable'));
    assert.equal(f.downloads.length, 0);
    assert.equal(f.revoked.length, 0);
  }
});

test('import sends unchanged file as multipart FormData with browser-owned Content-Type', async () => {
  const f = await fixture('setting', () => jsonReply(true, 200, { data: { rows_affected: { channels: 2 } } }));
  const file = new File(['{"channels":[]}'], 'offline.json', { type: 'application/json' });
  assert.deepEqual(plain(await f.api.useImportDB().mutationFn(file)), { rows_affected: { channels: 2 } });
  const { url, init } = f.calls[0];
  assert.equal(url, '/__dsh-octopus/api/v1/setting/import');
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'same-origin');
  assert.ok(init.body instanceof FormData);
  assert.equal(init.body.get('file'), file);
  assert.equal(init.headers, undefined);
});

test('import preserves JSON and text HTTP errors as ApiError and leaves input file intact', async () => {
  for (const isJson of [true, false]) {
    const f = await fixture('setting', () => isJson ? jsonReply(false, 400, { message: 'invalid backup' }) : { ok: false, status: 413, headers: new Headers({ 'content-type': 'text/plain' }), text: async () => 'too large' });
    const file = new File(['original'], 'offline.json');
    await assert.rejects(f.api.useImportDB().mutationFn(file), err => err instanceof f.ApiError && err.status === (isJson ? 400 : 413) && err.message === (isJson ? 'invalid backup' : 'too large'));
    assert.equal(await file.text(), 'original');
    assert.equal(f.calls.length, 1);
    assert.equal(f.downloads.length, 0);
  }
});
