import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../lib/model-config-ui.js', import.meta.url), 'utf8');
const cacheCode = source.slice(source.indexOf('  const dataCache ='), source.indexOf('  const notify ='));
const hookCode = source.slice(source.indexOf('  function useData('), source.indexOf('  function cleanSourceLabel('));
const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };

function harness(api) {
  let now = 0, cursor = 0, dirty = false, options;
  const cells = [], effects = [], listeners = new Set();
  let updates = 0;
  const equal = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const React = {
    useState(init) {
      const i = cursor++;
      if (!(i in cells)) cells[i] = typeof init === 'function' ? init() : init;
      return [cells[i], next => {
        const value = typeof next === 'function' ? next(cells[i]) : next;
        if (!Object.is(value, cells[i])) { cells[i] = value; dirty = true; updates++; }
      }];
    },
    useRef(init) { const i = cursor++; return cells[i] ??= { current: init }; },
    useCallback(fn, deps) {
      const i = cursor++;
      if (!cells[i] || !equal(cells[i].deps, deps)) cells[i] = { deps, fn };
      return cells[i].fn;
    },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!cells[i] || !equal(cells[i].deps, deps)) {
        const previous = cells[i];
        cells[i] = { deps, cleanup: previous?.cleanup };
        effects.push(() => { previous?.cleanup?.(); cells[i].cleanup = fn(); });
      }
    },
  };
  const document = {
    visibilityState: 'visible',
    addEventListener: (name, fn) => { assert.equal(name, 'visibilitychange'); listeners.add(fn); },
    removeEventListener: (name, fn) => listeners.delete(fn),
  };
  const code = runInNewContext(cacheCode + hookCode + ';({ useData, prefetchData, invalidateDataCache })', {
    api, React, document, Date: { now: () => now },
    setInterval() { throw new Error('the model page must not schedule polling'); },
  });
  const env = {
    ...code, document, listeners,
    render(path = '/api/v1/model/configs', active = true) {
      options = [path, active]; cursor = 0; dirty = false;
      env.value = code.useData(...options);
      for (const effect of effects.splice(0)) effect();
      return env.value;
    },
    async settle() {
      for (let i = 0; i < 16; i++) { await flush(); if (dirty) env.render(...options); }
      return env.value;
    },
    async visibility(value) { document.visibilityState = value; for (const fn of listeners) fn(); return env.settle(); },
    advance(ms) { now += ms; },
    get updates() { return updates; },
    unmount() { for (const cell of cells) cell?.cleanup?.(); },
  };
  return env;
}
const row = name => [{ name, effective: {}, overrides: {}, channels: [] }];

test('opening an active model page renders cached rows, revalidates once, and schedules no polling', async () => {
  const paths = [];
  const env = harness(async path => { paths.push(path); return row('one'); });
  env.render(); await env.settle();
  assert.deepEqual(paths, ['/api/v1/model/configs']);
  const data = env.value.data, reload = env.value.reload, updates = env.updates;
  env.render('/api/v1/model/configs', false); await env.settle();
  assert.equal(paths.length, 1, 'parked page does not check while inactive');
  const value = env.render('/api/v1/model/configs', true);
  assert.equal(value.loading, false, 'cached rows render before the revalidation resolves');
  assert.strictEqual(value.data, data);
  await env.settle();
  assert.deepEqual(paths, ['/api/v1/model/configs', '/api/v1/model/configs'], 'exactly one background check on open');
  assert.strictEqual(env.value.data, data, 'unchanged JSON keeps the cached rows object');
  assert.equal(env.updates, updates, 'unchanged automatic result causes no state update');
  assert.strictEqual(env.value.reload, reload);
  env.advance(120_000); await env.settle();
  assert.equal(paths.length, 2, 'no timer means no periodic request');
  env.unmount();
  assert.equal(env.listeners.size, 0, 'visibility listener is released on unmount');
});

test('a slow initial response does not add polling and a reopen still reaches the API', async () => {
  const pending = [];
  const env = harness(() => new Promise(resolve => pending.push(resolve)));
  env.render(); await flush();
  env.advance(500); pending[0](row('one')); await env.settle();
  env.render('/api/v1/model/configs', false); await env.settle();
  assert.equal(pending.length, 1);
  env.render('/api/v1/model/configs', true); await env.settle();
  assert.equal(pending.length, 2, 'active reopen revalidates even though the cache is recent');
  pending[1](row('one')); await env.settle(); env.unmount();
});

test('a prefetched in-flight config is shared when the model page mounts', async () => {
  let calls = 0, resolve;
  const env = harness(() => { calls++; return new Promise(r => { resolve = r; }); });
  const prefetch = env.prefetchData('/api/v1/model/configs'); await flush();
  env.render(); await flush(); assert.equal(calls, 1);
  resolve(row('one')); await prefetch; await env.settle();
  assert.equal(env.value.data[0].name, 'one'); env.unmount();
});

test('returning promptly to a parked panel rechecks fresh cached rows without a loading state', async () => {
  let name = 'before', calls = 0;
  const env = harness(async () => { calls++; return row(name); });
  env.render(); await env.settle();
  env.render('/api/v1/model/configs', false); await env.settle();
  name = 'after-channel-edit';
  const value = env.render('/api/v1/model/configs', true);
  assert.equal(value.loading, false); assert.equal(value.data[0].name, 'before');
  await env.settle();
  assert.equal(calls, 2, 'the reopened page revalidates immediately, without a timer');
  assert.equal(env.value.data[0].name, 'after-channel-edit');
  env.unmount();
});

test('hidden document skips the check and each visible resume rechecks once, without polling', async () => {
  let calls = 0;
  const env = harness(async () => { calls++; return row(String(calls)); });
  env.document.visibilityState = 'hidden';
  env.render('/api/v1/model/configs', true); await env.settle();
  assert.equal(calls, 0, 'a hidden mount does not request');
  await env.visibility('visible');
  assert.equal(calls, 1, 'resume triggers one silent recheck');
  await env.visibility('hidden');
  await env.advance(120_000); await env.settle();
  assert.equal(calls, 1, 'staying hidden never polls');
  await env.visibility('visible');
  assert.equal(calls, 2, 'a later resume rechecks once, not repeatedly');
  env.unmount();
});

test('manual refresh bypasses a fresh cache while an automatic reopen joins in-flight work', async () => {
  let calls = 0, resolve;
  const env = harness(() => { calls++; return new Promise(r => { resolve = r; }); });
  env.render(); await flush(); assert.equal(calls, 1);
  env.render('/api/v1/model/configs', false); await flush();
  env.render('/api/v1/model/configs', true); await flush();
  assert.equal(calls, 1, 'slow automatic request is shared across a reopen');
  resolve(row('one')); await env.settle();
  const manual = env.value.reload(); await flush(); assert.equal(calls, 2);
  resolve(row('two')); await manual; await env.settle(); assert.equal(env.value.data[0].name, 'two');
  env.unmount();
});

test('late automatic response cannot replace a newer manual result in state or shared cache', async () => {
  const pending = [];
  const env = harness(() => new Promise(resolve => pending.push(resolve)));
  env.render(); await flush(); const manual = env.value.reload(); await flush();
  assert.equal(pending.length, 2);
  pending[1](row('new')); await manual; await env.settle();
  pending[0](row('old')); await env.settle();
  assert.equal(env.value.data[0].name, 'new');
  assert.equal((await env.prefetchData('/api/v1/model/configs'))[0].name, 'new');
  env.unmount();
});

test('failed background check retains rows and a following reopen recovers', async () => {
  let fail = false;
  const env = harness(async () => { if (fail) throw new Error('fixture unavailable'); return row('one'); });
  env.render(); await env.settle(); const data = env.value.data;
  env.render('/api/v1/model/configs', false); await env.settle();
  fail = true;
  env.render('/api/v1/model/configs', true); await env.settle();
  assert.equal(env.value.error, 'fixture unavailable'); assert.strictEqual(env.value.data, data);
  env.render('/api/v1/model/configs', false); await env.settle();
  fail = false;
  env.render('/api/v1/model/configs', true); await env.settle();
  assert.equal(env.value.error, ''); assert.equal(env.value.data[0].name, 'one');
  env.unmount();
});

test('unmount ignores a pending response while preserving it for the next cache read', async () => {
  let resolve;
  const env = harness(() => new Promise(r => { resolve = r; }));
  env.render(); await flush(); const updates = env.updates;
  env.unmount(); resolve(row('late')); await flush();
  assert.equal(env.updates, updates);
  assert.equal((await env.prefetchData('/api/v1/model/configs'))[0].name, 'late');
});

test('a list recheck leaves unsaved detail edits untouched and save invalidates before reloading', async () => {
  let rows = row('one');
  const env = harness(async path => path === '/api/v1/model/configs' ? rows : { name: 'one', overrides: { defaultEffort: 'low' } });
  const details = await env.prefetchData('/api/v1/model/config?name=one&channel_id=0');
  const draft = { ...details.overrides, defaultEffort: 'high' };
  env.render(); await env.settle();
  rows = row('two');
  env.render('/api/v1/model/configs', false); await env.settle();
  const value = env.render('/api/v1/model/configs', true);
  assert.equal(value.loading, false);
  await env.settle();
  assert.equal(env.value.data[0].name, 'two');
  assert.strictEqual(await env.prefetchData('/api/v1/model/config?name=one&channel_id=0'), details, 'detail cache is not invalidated by a list check');
  assert.equal(draft.defaultEffort, 'high');
  assert.ok(source.includes('notify();\n        await state.reload();\n        setDirty(false);\n        onSaved?.();'));
  assert.equal(/await state\.reload\(\);\s*notify\(\);/.test(source), false);
  env.unmount();
});

test('visibility resume never refreshes detail data behind unsaved edits', async () => {
  let calls = 0;
  const env = harness(async () => { calls++; return { overrides: { defaultEffort: 'low' } }; });
  env.render('/api/v1/model/config?name=one&channel_id=0'); await env.settle();
  const data = env.value.data;
  await env.visibility('hidden'); await env.visibility('visible');
  assert.equal(calls, 1); assert.strictEqual(env.value.data, data);
  assert.equal(env.listeners.size, 0); env.unmount();
});

test('the factory source no longer schedules a list polling timer', () => {
  assert.equal(cacheCode.includes('setInterval'), false);
  assert.equal(hookCode.includes('setInterval'), false);
  assert.equal(hookCode.includes('refreshInterval'), false);
  assert.ok(hookCode.includes("document.addEventListener('visibilitychange', resume)"), 'resume keeps a one-shot visibility recheck');
});
