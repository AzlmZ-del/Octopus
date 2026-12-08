import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, createContext } from 'node:vm';
import ts from 'typescript';

async function load() {
  const code = ts.transpileModule(readFileSync(new URL('../src/dsh/host-state.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = new SourceTextModule(code, { context: createContext({}) });
  await module.link(() => { throw Error('Connector must only import types'); });
  await module.evaluate();
  return module.namespace;
}
const plain = value => JSON.parse(JSON.stringify(value));

function fixture({ theme = true, locale = true, failLocale = false, failTheme = false, cleanupThrows = false, eager = false } = {}) {
  let scheme = 'dark', language = 'en-US', themeListener, localeListener;
  const disposed = [], reads = [], subscriptions = [];
  const themeService = { getTheme() { reads.push('theme'); return { active: { colorScheme: scheme } }; } };
  const localeService = {
    getSnapshot() { reads.push('locale'); return { active: language }; },
    subscribe(listener) { subscriptions.push('locale'); if (failLocale) throw Error('locale subscribe failed'); localeListener = listener; if (eager) listener(); return () => { disposed.push('locale'); if (cleanupThrows) throw Error('locale cleanup failed'); }; },
  };
  const ctx = {
    get(name) { assert.ok(name === 'theme' || name === 'locale'); return name === 'theme' ? theme ? themeService : undefined : locale ? localeService : undefined; },
    on(name, listener) { assert.equal(name, 'theme/change'); subscriptions.push(name); if (failTheme) throw Error('theme subscribe failed'); themeListener = listener; if (eager) listener(); return () => { disposed.push('theme'); if (cleanupThrows) throw Error('theme cleanup failed'); }; },
  };
  return { ctx, disposed, reads, subscriptions, setScheme(value) { scheme = value; }, setLocale(value) { language = value; }, themeEvent() { themeListener?.({ active: { colorScheme: 'ignored-event-payload' } }); }, localeEvent() { localeListener?.(); } };
}

test('first publication reads optional services and missing services use light/zh_hans without subscriptions', async () => {
  const { connectHostState } = await load();
  const absent = fixture({ theme: false, locale: false }), states = [];
  const dispose = connectHostState(absent.ctx, state => states.push(state));
  assert.deepEqual(plain(states), [{ scheme: 'light', locale: 'zh_hans' }]);
  assert.deepEqual(absent.subscriptions, []); dispose(); dispose();
  const present = fixture(), next = [];
  const release = connectHostState(present.ctx, state => next.push(state));
  assert.deepEqual(plain(next), [{ scheme: 'dark', locale: 'en' }]);
  assert.ok(Object.isFrozen(next[0])); release();
});

test('legacy locale mapping includes traditional regions and unsupported locales use English', async () => {
  const { mapHostLocale } = await load();
  for (const id of ['zh-Hant', 'zh_hant', 'zh-TW', 'zh-HK', 'zh-MO', 'ZH-hant-TW']) assert.equal(mapHostLocale(id), 'zh_hant', id);
  for (const id of ['zh', 'zh-CN', 'zh-Hans', 'zh-SG']) assert.equal(mapHostLocale(id), 'zh_hans', id);
  for (const id of ['en', 'en-US', 'fr-FR', '']) assert.equal(mapHostLocale(id), 'en', id);
});

test('events reread services and deduplicate normalized scheme/locale changes without preference writes', async () => {
  const { connectHostState } = await load(); const f = fixture(), states = [];
  const dispose = connectHostState(f.ctx, state => states.push(state));
  f.themeEvent(); f.localeEvent(); assert.equal(states.length, 1);
  f.setLocale('en-GB'); f.localeEvent(); assert.equal(states.length, 1);
  f.setScheme('light'); f.themeEvent();
  f.setLocale('zh-HK'); f.localeEvent();
  assert.deepEqual(plain(states), [{ scheme: 'dark', locale: 'en' }, { scheme: 'light', locale: 'en' }, { scheme: 'light', locale: 'zh_hant' }]);
  dispose(); assert.deepEqual([...f.disposed].sort(), ['locale', 'theme']);
  const reads = f.reads.length; f.setScheme('dark'); f.themeEvent(); f.localeEvent();
  assert.equal(states.length, 3); assert.equal(f.reads.length, reads); dispose(); assert.equal(f.disposed.length, 2);
});

test('synchronous subscription notifications still yield one initial publication and partial services retain defaults', async () => {
  const { connectHostState } = await load(); const f = fixture({ eager: true }), states = [];
  const dispose = connectHostState(f.ctx, state => states.push(state)); assert.equal(states.length, 1); dispose();
  for (const options of [{ theme: false }, { locale: false }]) {
    const partial = fixture(options), values = []; const release = connectHostState(partial.ctx, state => values.push(state));
    assert.deepEqual(plain(values[0]), { scheme: options.theme === false ? 'light' : 'dark', locale: options.locale === false ? 'zh_hans' : 'en' }); release();
  }
});

test('partial subscription failure unwinds installed resources, preserves original error and blocks leaked callbacks', async () => {
  const { connectHostState } = await load(); const f = fixture({ failLocale: true, cleanupThrows: true }); let published = 0;
  assert.throws(() => connectHostState(f.ctx, () => published++), /locale subscribe failed/);
  assert.deepEqual(f.disposed, ['theme']); f.themeEvent(); assert.equal(published, 0);
  const first = fixture({ failTheme: true }); assert.throws(() => connectHostState(first.ctx, () => {}), /theme subscribe failed/); assert.deepEqual(first.disposed, []);
});

test('initial read or publish failure unwinds every subscription and late notifications stay inert', async () => {
  const { connectHostState } = await load();
  for (const failure of ['read', 'publish']) {
    const f = fixture(); const originalGet = f.ctx.get;
    if (failure === 'read') f.ctx.get = name => name === 'theme' ? { getTheme() { throw Error('read failed'); } } : originalGet(name);
    let calls = 0;
    assert.throws(() => connectHostState(f.ctx, () => { calls++; throw Error('publish failed'); }), new RegExp(failure + ' failed'));
    assert.deepEqual([...f.disposed].sort(), ['locale', 'theme']);
    f.themeEvent(); f.localeEvent(); assert.equal(calls, failure === 'read' ? 0 : 1);
  }
});

test('dispose attempts all cleanups even when one throws and cannot repeat cleanup or publish', async () => {
  const { connectHostState } = await load(); const f = fixture({ cleanupThrows: true }); let calls = 0;
  const dispose = connectHostState(f.ctx, () => calls++);
  assert.throws(dispose, /cleanup/i); assert.deepEqual([...f.disposed].sort(), ['locale', 'theme']);
  dispose(); f.themeEvent(); f.localeEvent(); assert.equal(calls, 1); assert.equal(f.disposed.length, 2);
});
