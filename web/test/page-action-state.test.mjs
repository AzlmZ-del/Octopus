import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import { createStore } from 'zustand/vanilla';
import { persist, createJSONStorage } from 'zustand/middleware';
import ts from 'typescript';

async function fixture() {
    const storage = new Map();
    let selected = null, slot;
    const imports = {
        react: { createContext: () => ({}), createElement: (type, props, children) => ({ type, props: { ...props, children } }), useContext: () => selected, useRef: value => ({ current: value }), useState: init => [slot ??= init(), () => {}], useEffect() {}, useId: () => 'id' },
        zustand: { createStore, useStore: (store, selector) => selector(store.getState()) },
        'zustand/middleware': { persist: (init, options) => persist(init, { ...options, storage: createJSONStorage(() => ({ getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) })) }) },
        'react/jsx-runtime': { jsx() {}, jsxs() {} },
        'lucide-react': Object.fromEntries(['LayoutGrid', 'List', 'Plus', 'Search', 'SlidersHorizontal', 'X'].map(name => [name, name])),
        'use-intl': { useTranslations() {} },
        '@/components/ui/morphing-dialog': Object.fromEntries(['MorphingDialog', 'MorphingDialogContainer', 'MorphingDialogContent', 'MorphingDialogTrigger'].map(name => [name, name])),
        '@/components/ui/popover': { Popover: 'Popover', PopoverContent: 'PopoverContent', PopoverTrigger: 'PopoverTrigger' },
        '@/components/ui/tooltip': Object.fromEntries(['Tooltip', 'TooltipContent', 'TooltipTrigger'].map(name => [name, name])),
        '@/stores/app': { useAppStore: () => 'channel', useCurrentPageRef: () => () => 'channel' },
        '@/components/ui/button': { buttonVariants() {} }, '@/lib/utils': { cn() {} },
    };
    const code = ts.transpileModule(readFileSync(new URL('../src/components/common/PageActions.tsx', import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    const context = createContext({}); const module = new SourceTextModule(code, { context });
    await module.link(name => { const values = imports[name]; assert.ok(values, name); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
    await module.evaluate();
    return {
        create() { slot = undefined; return module.namespace.PageActionsProvider({ children: null }).props.value; },
        within(store, selector) { selected = store; try { return module.namespace.usePageActionsStore(selector); } finally { selected = null; } },
        saved() { return JSON.parse(storage.get('page-actions-storage')); },
    };
}

test('view options and searches stay inside their owning provider', async () => {
    const f = await fixture(), a = f.create(), b = f.create();
    f.within(a, state => state.setSearchTerm)('channel', 'Alpha');
    a.getState().setSort('channel', 'costDesc'); a.getState().setLayout('channel', 'list'); a.getState().setChannelFilter('enabled');
    assert.equal(f.within(a, state => state.searchTerms.channel), 'Alpha');
    assert.equal(b.getState().searchTerms.channel, undefined);
    assert.equal(b.getState().sortOrders.channel, undefined);
    assert.equal(b.getState().layouts.channel, undefined);
    assert.equal(b.getState().channelFilter, 'all');
    b.getState().setGroupFilter('empty'); b.getState().setModelFilter('free');
    assert.equal(a.getState().groupFilter, 'all'); assert.equal(a.getState().modelFilter, 'all');
});

test('new providers restore persisted views but never another instance search draft', async () => {
    const f = await fixture(), a = f.create();
    a.getState().setSearchTerm('model', 'private search');
    a.getState().setSort('channel', 'countDesc'); a.getState().setLayout('channel', 'list'); a.getState().setChannelFilter('disabled');
    const state = f.create().getState();
    assert.equal(state.sortOrders.channel, 'countDesc'); assert.equal(state.layouts.channel, 'list'); assert.equal(state.channelFilter, 'disabled');
    assert.equal(state.searchTerms.model, undefined);
    assert.equal(f.saved().state.searchTerms, undefined);
    assert.equal(typeof state.setSort, 'function');
});
