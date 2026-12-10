import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture({ raf = true, invalidate = async () => {} } = {}) {
  const instances = [], sources = [], requests = [], frames = new Map(), timers = new Map(), invalidations = [];
  let nextId = 1, now = 1000;
  const runFrames = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); };
  const runTimers = ms => { for (const [id, timer] of [...timers]) if (timer.ms === ms) { timers.delete(id); timer.fn(); } };
  let active, cursor, pending;
  class Stream {
    constructor(url) { this.url = url; this.listeners = new Map(); this.closed = 0; this.readyState = 1; sources.push(this); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    emit(name, data) { assert.ok(this.listeners.has(name), 'handler for ' + name); this.listeners.get(name)({ data: JSON.stringify(data) }); }
    raw(name, data) { this.listeners.get(name)({ data }); }
    close() { this.closed++; }
  }
  const react = {
    useState(init) { const i = cursor++, owner = active; if (!(i in owner.slots)) owner.slots[i] = typeof init === 'function' ? init() : init; return [owner.slots[i], next => { owner.writes++; owner.slots[i] = typeof next === 'function' ? next(owner.slots[i]) : next; }]; },
    useRef(init) { const i = cursor++; return active.slots[i] ??= { current: init }; },
    useEffect(fn, deps) { const i = cursor++, owner = active, old = owner.effects[i]; if (!old || deps.some((value, index) => value !== old.deps[index])) pending.push(() => { old?.cleanup?.(); owner.effects[i] = { deps, cleanup: fn() }; }); },
  };
  const imports = {
    react,
    '@tanstack/react-query': { useMutation: options => options, useQuery: options => options, useQueryClient: () => active.queries },
    './client': { apiUrl: path => '/__dsh-octopus' + path, apiRequest: async (path, options) => { requests.push({ path, options }); return null; } },
  };
  const context = createContext({ Date: { now: () => now }, EventSource: Stream,
    requestAnimationFrame: raf ? fn => { const id = nextId++; frames.set(id, fn); return id; } : undefined,
    cancelAnimationFrame: id => frames.delete(id),
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => timers.delete(id),
  });
  const code = ts.transpileModule(readFileSync(new URL('../src/api/log.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(specifier => { const values = imports[specifier]; assert.ok(values, specifier); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  const create = () => { const instance = { slots: [], effects: [], writes: 0 }; instance.queries = { invalidateQueries(filters, options) { invalidations.push({ owner: instance, filters, options }); return invalidate(filters); } }; instances.push(instance); return instance; };
  const render = (instance, enabled = true, flush = true) => { if (flush) { runFrames(); runTimers(16); } active = instance; cursor = 0; pending = []; const view = module.namespace.useLogs(enabled); for (const effect of pending) effect(); return view; };
  const dispose = instance => { for (const effect of instance.effects) effect?.cleanup?.(); instance.effects = []; };
  return { api: module.namespace, create, render, dispose, sources, requests, frames, timers, invalidations, runFrames, runTimers, time(value) { now = value; } };
}
const row = (id, status = 'success') => ({ id, status });
const ids = view => Array.from(view.logs, log => log.id);
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

test('only new live IDs after a snapshot receive arrival times, never updates or reconnect snapshots', async () => {
  const f = await fixture(), owner = f.create(); f.render(owner); const source = f.sources[0];
  source.emit('snapshot', [row(4)]);
  assert.equal(f.render(owner).arrivals.size, 0);
  source.emit('log', row(5, 'running'));
  assert.equal(f.render(owner).arrivals.get(5), 1000);
  f.time(1100); source.emit('log', row(5, 'committed'));
  assert.equal(f.render(owner).arrivals.get(5), 1000, 'progress does not restart arrival');
  source.emit('log', row(3)); assert.equal(f.render(owner).arrivals.has(3), false);
  f.time(1200); source.emit('log', row(5)); assert.equal(f.render(owner).arrivals.size, 0);
  f.render(owner, false); f.render(owner, true); const fresh = f.sources.at(-1);
  fresh.emit('snapshot', [row(6), row(5)]); assert.equal(f.render(owner).arrivals.size, 0);
  fresh.emit('log', row(7, 'running')); assert.equal(f.render(owner).arrivals.get(7), 1200);
  f.dispose(owner); assert.equal(f.render(owner, false).arrivals.size, 0);
});

test('incremental bursts commit once per RAF and authoritative snapshots cancel pending work', async () => {
  const f = await fixture(), instance = f.create(); f.render(instance); const source = f.sources[0];
  source.emit('snapshot', [row(1, 'running')]);
  const before = instance.writes;
  source.emit('log', row(1, 'committed')); source.emit('log', row(2, 'running')); source.emit('log', row(2, 'committed'));
  assert.equal(f.frames.size, 1); assert.equal(instance.writes, before);
  f.runFrames(); assert.deepEqual(ids(f.render(instance)), [2, 1]); assert.equal(instance.writes, before + 3);
  assert.equal(f.render(instance).logs[0].status, 'committed');
  source.emit('log', row(3, 'running')); assert.equal(f.frames.size, 1);
  source.emit('snapshot', [row(9)]); assert.equal(f.frames.size, 0);
  assert.deepEqual(ids(f.render(instance)), [9]);
  f.dispose(instance);
});

test('RAF fallback uses 16ms and cleanup cancels frame work and CLOSED retry timers', async () => {
  for (const raf of [true, false]) {
    const f = await fixture({ raf }), instance = f.create(); f.render(instance); const source = f.sources[0];
    source.emit('log', row(1, 'running'));
    if (raf) assert.equal(f.frames.size, 1); else assert.equal([...f.timers.values()][0].ms, 16);
    source.readyState = 2; source.onerror();
    assert.equal([...f.timers.values()].filter(timer => timer.ms === 1500).length, 1);
    const lateFrames = [...f.frames.values()], lateTimers = [...f.timers.values()];
    f.render(instance, false, false);
    assert.equal(f.frames.size, 0); assert.equal(f.timers.size, 0);
    const writes = instance.writes;
    lateFrames.forEach(fn => fn()); lateTimers.forEach(timer => timer.fn());
    assert.equal(instance.writes, writes); assert.equal(f.sources.length, 1);
    f.dispose(instance);
  }
});

test('CONNECTING errors use native retry; CLOSED retries once after 1500ms and old source callbacks are inert', async () => {
  const f = await fixture(), instance = f.create(); f.render(instance); const old = f.sources[0];
  old.readyState = 0; old.onerror(); assert.equal(f.timers.size, 0);
  old.readyState = 2; old.onerror(); old.onerror();
  assert.equal(f.timers.size, 1); assert.equal([...f.timers.values()][0].ms, 1500);
  f.runTimers(1500); assert.equal(f.sources.length, 2);
  const fresh = f.sources[1]; fresh.emit('snapshot', [row(4)]);
  old.emit('snapshot', []); old.emit('log', row(100)); old.onopen(); old.onerror();
  assert.deepEqual(ids(f.render(instance)), [4]); assert.equal(f.timers.size, 0);
  fresh.readyState = 2; fresh.onerror(); f.runTimers(1500); assert.equal(f.sources.length, 3);
  f.dispose(instance);
});

test('terminal events refresh cumulative and daily stats plus exact balances only on their owning QueryClient', async () => {
  const f = await fixture(), a = f.create(), b = f.create(); f.render(a); f.render(b); const source = f.sources[0];
  source.emit('snapshot', [row(1, 'running')]);
  source.emit('log', row(1, 'committed')); await settle(); assert.equal(f.invalidations.length, 0);
  source.emit('log', row(1, 'success')); source.emit('log', row(2, 'failed')); source.emit('log', row(3, 'canceled'));
  await settle(); assert.equal(f.invalidations.length, 2);
  assert.deepEqual(f.invalidations.map(call => Array.from(call.filters.queryKey)), [['channels', 'stats'], ['channels', 'balance-cache']]);
  for (const call of f.invalidations) { assert.equal(call.owner, a); assert.equal(call.filters.exact, call.filters.queryKey[1] === 'balance-cache'); assert.equal(call.options.cancelRefetch, true); assert.equal(call.options.throwOnError, true); }
  source.emit('log', row(1, 'success')); source.emit('log', row(2, 'failed')); await settle(); assert.equal(f.invalidations.length, 2);
  f.dispose(a); f.dispose(b);
});

test('cleanup suppresses queued or follow-up statistics invalidations', async () => {
  const f = await fixture(), instance = f.create(); f.render(instance);
  f.sources[0].emit('log', row(1));
  // Let the coordinator queue invalidations, then dispose before those microtasks run.
  await Promise.resolve(); f.dispose(instance); await settle();
  assert.equal(f.invalidations.length, 0);
  assert.equal(f.frames.size, 0);

  const releases = [];
  const pending = await fixture({ invalidate: () => new Promise(resolve => releases.push(resolve)) });
  const owner = pending.create(); pending.render(owner); const source = pending.sources[0];
  source.emit('log', row(1)); await settle();
  source.emit('log', row(2)); pending.dispose(owner); releases.forEach(resolve => resolve()); await settle();
  assert.equal(pending.invalidations.length, 2, 'already-started refresh may settle but cannot launch another batch');
});

test('fallback timer publishes at 16ms and preserves unchanged row identities', async () => {
  const f = await fixture({ raf: false }), instance = f.create(); f.render(instance); const source = f.sources[0];
  source.emit('snapshot', [row(1, 'running')]); const initial = f.render(instance).logs[0];
  source.emit('log', row(2, 'running')); source.emit('log', row(3, 'committed'));
  assert.equal(f.timers.size, 1); assert.equal([...f.timers.values()][0].ms, 16);
  assert.deepEqual(ids(f.render(instance, true, false)), [1]);
  f.runTimers(16); const view = f.render(instance);
  assert.deepEqual(ids(view), [3, 2, 1]); assert.equal(view.logs[2], initial);
  f.dispose(instance);
});

test('completions during pending refresh trigger another batch and rejection never poisons later refreshes', async () => {
  const releases = []; let blocked = true;
  const f = await fixture({ invalidate: () => blocked ? new Promise(resolve => releases.push(resolve)) : Promise.reject(Error('offline')) });
  const a = f.create(); f.render(a); const source = f.sources[0];
  source.emit('log', row(1)); await settle(); assert.equal(f.invalidations.length, 2);
  source.emit('log', row(2)); blocked = false; releases.forEach(resolve => resolve()); await settle();
  assert.equal(f.invalidations.length, 4);
  source.emit('log', row(3)); await settle(); assert.equal(f.invalidations.length, 6);
  f.dispose(a);
});

test('retention precedes authoritative snapshot, deduplicates and sorts IDs without hardcoded 100 cap', async () => {
  const f = await fixture(), instance = f.create(); f.render(instance);
  const source = f.sources[0];
  assert.equal(source.url, '/__dsh-octopus/api/v1/log/overview/stream');
  source.emit('retention', 250);
  source.emit('snapshot', Array.from({ length: 180 }, (_, i) => row(i + 1)));
  assert.equal(f.render(instance).logs.length, 180);
  source.emit('snapshot', [row(1), row(3), row(1, 'failed'), row(2)]);
  const view = f.render(instance);
  assert.deepEqual(ids(view), [3, 2, 1]);
  assert.equal(view.logs[2].status, 'failed'); assert.equal(view.isLoading, false); assert.equal(view.error, null);
  f.dispose(instance);
});

test('incremental updates obey total retention including active rows and retention changes trim immediately', async () => {
  const f = await fixture(), instance = f.create(); f.render(instance); const source = f.sources[0];
  source.emit('retention', 3); source.emit('snapshot', [row(1, 'running'), row(2, 'committed'), row(3)]);
  source.emit('log', row(4));
  assert.deepEqual(ids(f.render(instance)), [4, 3, 2], 'old active rows follow server total-count eviction');
  source.emit('log', row(2, 'failed'));
  assert.equal(f.render(instance).logs[2].status, 'failed');
  source.emit('retention', 1); assert.deepEqual(ids(f.render(instance)), [4]);
  source.emit('retention', 10); assert.deepEqual(ids(f.render(instance)), [4], 'raising cannot restore evicted rows');
  f.dispose(instance);
});

test('clear API relies on replacement snapshot and reconnect snapshots remove records absent on server', async () => {
  const f = await fixture(), instance = f.create(); f.render(instance); const source = f.sources[0];
  source.emit('snapshot', [row(2, 'running'), row(1)]);
  await f.api.useClearLogs().mutationFn();
  assert.equal(f.requests[0].path, '/api/v1/log/clear'); assert.equal(f.requests[0].options.method, 'DELETE');
  source.emit('snapshot', [row(2, 'running')]); assert.deepEqual(ids(f.render(instance)), [2]);
  source.onerror(); assert.equal(f.render(instance).error.message, 'Log stream disconnected');
  source.onopen(); source.emit('snapshot', [row(5)]);
  assert.deepEqual(ids(f.render(instance)), [5]); assert.equal(f.render(instance).error, null);
  source.emit('snapshot', []); assert.deepEqual(ids(f.render(instance)), []);
  f.dispose(instance);
});

test('disabled hook opens nothing, hides by closing stream and ignores every late callback before resuming', async () => {
  const f = await fixture(), instance = f.create(); f.render(instance, false); assert.equal(f.sources.length, 0);
  f.render(instance); const old = f.sources[0]; old.emit('snapshot', [row(1)]);
  f.render(instance, false); assert.equal(old.closed, 1);
  old.emit('log', row(99)); old.emit('snapshot', []); old.emit('retention', 1); old.onerror(); old.onopen();
  assert.deepEqual(ids(f.render(instance, false)), [1]); assert.equal(f.render(instance, false).error, null);
  f.render(instance); assert.equal(f.sources.length, 2); assert.equal(f.render(instance).isLoading, true);
  f.sources[1].emit('snapshot', [row(3), row(2)]); assert.deepEqual(ids(f.render(instance)), [3, 2]);
  f.dispose(instance); assert.equal(f.sources[1].closed, 1);
  f.sources[1].emit('log', row(100)); assert.deepEqual(Array.from(instance.slots[0], log => log.id), [3, 2]);
});

test('malformed payloads never replace valid state and invalid retention is ignored', async () => {
  const f = await fixture(), instance = f.create(); f.render(instance); const source = f.sources[0];
  source.emit('retention', 3); source.emit('snapshot', [row(3), row(2), row(1)]);
  for (const value of [0, -1, 10001, 1.5, '1', null, {}]) source.emit('retention', value);
  source.emit('log', row(4)); assert.deepEqual(ids(f.render(instance)), [4, 3, 2]);
  source.raw('snapshot', '{bad'); source.emit('snapshot', {});
  assert.deepEqual(ids(f.render(instance)), [4, 3, 2]);
  source.raw('log', '{bad'); source.emit('log', null); source.emit('log', { id: '9' });
  assert.deepEqual(ids(f.render(instance)), [4, 3, 2]);
  source.emit('log', row(5)); assert.equal(f.render(instance).error, null);
  f.dispose(instance);
});

test('two mounted hooks own independent streams, retention and cleanup', async () => {
  const f = await fixture(), a = f.create(), b = f.create(); f.render(a); f.render(b);
  f.sources[0].emit('retention', 1); f.sources[0].emit('snapshot', [row(2), row(1)]);
  f.sources[1].emit('snapshot', [row(4), row(3)]);
  assert.deepEqual(ids(f.render(a)), [2]); assert.deepEqual(ids(f.render(b)), [4, 3]);
  f.dispose(a); assert.equal(f.sources[0].closed, 1); assert.equal(f.sources[1].closed, 0); f.dispose(b);
});
