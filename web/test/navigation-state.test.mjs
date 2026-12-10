import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import { createStore } from 'zustand/vanilla';
import { persist, createJSONStorage } from 'zustand/middleware';
import ts from 'typescript';

async function fixture(saved) {
  const storage = new Map(saved === undefined ? [] : [['nav-storage', JSON.stringify({ state: { currentPage: saved }, version: 0 })]]);
  let selected = null, slot;
  const imports = {
    react: { createContext: () => ({}), createElement: (type, props, children) => ({ type, props: { ...props, children } }), useContext: () => selected,
      useCallback: fn => fn,
      useState: init => [slot ??= init(), () => {}] },
    zustand: { createStore, useStore: (store, selector) => selector(store.getState()) },
    'zustand/middleware': { persist: (initializer, options) => persist(initializer, { ...options, storage: createJSONStorage(() => ({ getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) })) }) },
    'lucide-react': Object.fromEntries(['Home', 'Radio', 'FolderTree', 'Settings', 'Logs', 'Activity'].map(name => [name, name])),
  };
  const code = ts.transpileModule(readFileSync(new URL('../src/stores/app.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const context = createContext({});
  const module = new SourceTextModule(code, { context });
  await module.link(name => { const values = imports[name]; assert.ok(values, name); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  return {
    create() { slot = undefined; return module.namespace.AppNavigationProvider({ children: null }).props.value; },
    within(store, selector) { selected = store; try { return module.namespace.useAppStore(selector); } finally { selected = null; } },
  };
}

test('navigation stores isolate mounted instances while new instances read the saved initial page', async () => {
  const f = await fixture(), first = f.create(), second = f.create();
  f.within(first, state => state.setCurrentPage)('channel');
  assert.equal(first.getState().currentPage, 'channel');
  assert.equal(second.getState().currentPage, 'home');
  assert.equal(f.create().getState().currentPage, 'channel');
  f.within(second, state => state.setCurrentPage)('log');
  assert.equal(first.getState().currentPage, 'channel');
  assert.equal(second.getState().currentPage, 'log');
  assert.throws(() => first.getState().setCurrentPage('unknown'), /Unknown/);
});

test('persisted navigation validates pages, restores model under settings, and cannot replace actions', async () => {
  for (const [saved, expected] of [['model', 'setting'], ['log', 'log'], ['invalid', 'home'], [null, 'home']]) {
    const f = await fixture(saved), store = f.create();
    assert.equal(store.getState().currentPage, expected);
    assert.equal(typeof store.getState().setCurrentPage, 'function');
    store.getState().setCurrentPage('model');
    assert.equal(store.getState().currentPage, 'model');
  }
});
