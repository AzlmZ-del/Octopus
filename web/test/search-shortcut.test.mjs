import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

// Ctrl+F must read the page from the navigation store the mounted app subscribes
// to, and must not treat the plugin's own role="dialog" shell as an open editor.
// AppNavigationProvider creates a fresh store per mount, so reading the module
// default store left currentPage pinned at 'home' and the shortcut never fired.
async function fixture(initialPage, { openEditor = false, outerShell = true } = {}) {
  let page = initialPage;
  const listeners = [];
  const focused = [];
  const doc = {
    addEventListener: (type, fn) => { if (type === 'keydown') listeners.push(fn); },
    removeEventListener: () => {},
    querySelectorAll: () => [],
  };
  // The mounted plugin lives inside a <dialog role="dialog"> shell; a nested open
  // dialog means an editor is up and the shortcut must stand down.
  const shell = {
    hidden: false, inert: false,
    querySelectorAll: () => openEditor ? [{ closest: () => null }] : [],
    closest: () => null,
  };
  const field = {
    isConnected: true, ownerDocument: doc,
    getRootNode: () => doc,
    closest: selector => (outerShell && selector === '[data-octopus-candidate]' ? shell : null),
    focus: () => focused.push('focus'),
    select: () => focused.push('select'),
  };
  const context = createContext({
    requestAnimationFrame: fn => { fn(); return 1; },
    cancelAnimationFrame: () => {},
    document: doc,
  });
  context.window = context;
  context.window.requestAnimationFrame = fn => { fn(); return 1; };
  context.window.cancelAnimationFrame = () => {};
  // React stand-in that keeps useState/useRef/useEffect/useCallback semantics minimal
  // but runs effects synchronously so the keydown listener is registered.
  const states = [];
  let cursor = 0;
  const refs = [];
  const imports = {
    react: {
      createContext: () => ({ Provider: 'Provider' }),
      createElement: (type, props) => ({ type, props }),
      useContext: () => null,
      // The search input ref must point at the fake field so the hook can register.
      useRef: value => { const i = cursor++; if (value === null) return refs[i] ??= { current: field }; return refs[i] ??= { current: value }; },
      useState: init => { const i = cursor++; if (!(i in states)) states[i] = init; return [states[i], value => { states[i] = value; }]; },
      useEffect: fn => { fn(); },
      useCallback: fn => fn,
      useId: () => 'id',
    },
    zustand: {
      createStore: () => {
        const state = { currentPage: page, searchTerms: {}, layouts: {}, sortOrders: {}, channelFilter: 'all', groupFilter: 'all', modelFilter: 'all', setSearchTerm() {}, setLayout() {}, setSort() {}, setChannelFilter() {}, setGroupFilter() {}, setModelFilter() {} };
        const store = () => state;
        store.getState = () => state;
        store.subscribe = () => () => {};
        return store;
      },
      useStore: (store, selector) => selector(store.getState()),
    },
    'zustand/middleware': { persist: init => init },
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    'lucide-react': Object.fromEntries(['LayoutGrid', 'List', 'Plus', 'Search', 'SlidersHorizontal', 'X'].map(n => [n, n])),
    'use-intl': { useTranslations: () => key => key },
    '@/components/ui/morphing-dialog': Object.fromEntries(['MorphingDialog', 'MorphingDialogContainer', 'MorphingDialogContent', 'MorphingDialogTrigger'].map(n => [n, n])),
    '@/components/ui/popover': { Popover: 'Popover', PopoverContent: 'PopoverContent', PopoverTrigger: 'PopoverTrigger' },
    '@/components/ui/tooltip': Object.fromEntries(['Tooltip', 'TooltipContent', 'TooltipTrigger'].map(n => [n, n])),
    '@/components/ui/button': { buttonVariants: () => '' },
    '@/lib/utils': { cn: (...items) => items.filter(Boolean).join(' ') },
    '@/stores/app': {
      useAppStore: selector => selector({ currentPage: page }),
      useCurrentPageRef: () => () => page,
    },
  };
  const code = ts.transpileModule(readFileSync(new URL('../src/components/common/PageActions.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(name => {
    const values = imports[name];
    assert.ok(values, name);
    return new SyntheticModule(Object.keys(values), function () { for (const [k, v] of Object.entries(values)) this.setExport(k, v); }, { context });
  });
  await module.evaluate();
  cursor = 0;
  const tree = module.namespace.PageActions({
    searchTerm: '', onSearchTermChange() {}, layout: 'grid', onLayoutChange() {},
    sortOptions: [], sortValue: '', onSortChange() {},
    filterOptions: [], filterValue: '', onFilterChange() {},
    children: null,
  });
  return {
    field, focused, tree, shell,
    toolbar() { cursor = 100; return module.namespace.useToolbarPopover(); },
    setPage: value => { page = value; },
    press(overrides = {}) {
      const event = {
        defaultPrevented: false, isComposing: false, ctrlKey: true, altKey: false, metaKey: false, shiftKey: false,
        key: 'f', preventDefault() { this.defaultPrevented = true; }, stopPropagation() {},
        composedPath: () => overrides.outside ? [] : [field, shell],
        ...overrides,
      };
      for (const fn of listeners) fn(event);
      return event;
    },
  };
}

test('closed toolbar tracks initial Tab focus and suppresses mouse-only focus hints', async () => {
  const f = await fixture('log'), toolbar = f.toolbar();
  const focus = () => {
    const event = { prevented: false, preventDefault() { this.prevented = true; } };
    toolbar.trigger.onFocus(event);
    return event.prevented;
  };
  assert.equal(focus(), true);
  f.press({ key: 'Tab', ctrlKey: false });
  assert.equal(focus(), false, 'first Tab into a closed toolbar permits the tooltip');
  toolbar.trigger.onPointerDown();
  assert.equal(focus(), true, 'mouse focus does not reopen a hint');
  toolbar.trigger.onKeyDown({ key: 'Enter' });
  assert.equal(focus(), false);
});

test('toolbar filters appear immediately and skip pointer autofocus while preserving keyboard entry', async () => {
  const f = await fixture('channel'), toolbar = f.toolbar();
  assert.equal(toolbar.content.style.animation, 'none');
  const autofocus = () => {
    const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    toolbar.content.onOpenAutoFocus(event);
    return event.defaultPrevented;
  };
  toolbar.trigger.onPointerDown();
  assert.equal(autofocus(), true);
  toolbar.trigger.onKeyDown({ key: 'Enter' });
  assert.equal(autofocus(), false);
  toolbar.trigger.onPointerDown();
  assert.equal(autofocus(), true);
  f.press({ key: 'Tab', ctrlKey: false });
  assert.equal(autofocus(), false);
});

test('Ctrl+F expands the search field on channel and group pages', async () => {
  for (const page of ['channel', 'group']) {
    const f = await fixture(page);
    const event = f.press();
    assert.equal(event.defaultPrevented, true, `${page}: Ctrl+F must be handled`);
    assert.deepEqual(f.focused, ['focus', 'select'], `${page}: field must be focused and selected`);
  }
});

test('the plugin dialog shell is not mistaken for an open editor', async () => {
  // Regression: the whole plugin renders inside <dialog role="dialog">, so treating
  // any dialog as an editor blocked Ctrl+F on every page except the log page.
  const f = await fixture('channel');
  assert.equal(f.press().defaultPrevented, true, 'outer shell must not block the shortcut');

  const editing = await fixture('channel', { openEditor: true });
  assert.equal(editing.press().defaultPrevented, false, 'a nested open dialog must block the shortcut');
});

test('Ctrl+F still fires when focus sits outside the plugin', async () => {
  const f = await fixture('channel');
  // Clicking empty space moves focus to <body>, so the key event no longer
  // originates inside the plugin. The reference gates on visibility only, and so
  // must this: otherwise the shortcut dies until the user clicks the panel again.
  const event = f.press({ outside: true });
  assert.equal(event.defaultPrevented, true, 'the shortcut must still fire after clicking empty space');
  assert.deepEqual(f.focused, ['focus', 'select']);
});

test('a hidden or inert plugin ignores the shortcut', async () => {
  for (const flag of ['hidden', 'inert']) {
    const f = await fixture('channel');
    f.shell[flag] = true;
    assert.equal(f.press().defaultPrevented, false, `${flag} surface must not react`);
  }
});

test('Ctrl+F is ignored on pages without a search box and while composing', async () => {
  const home = await fixture('home');
  assert.equal(home.press().defaultPrevented, false, 'home has no search field');

  const channel = await fixture('channel');
  assert.equal(channel.press({ isComposing: true }).defaultPrevented, false, 'IME composition must pass through');
  assert.equal(channel.press({ ctrlKey: false, key: 'f' }).defaultPrevented, false, 'plain f must type normally');
  assert.equal(channel.press({ shiftKey: true }).defaultPrevented, false, 'Ctrl+Shift+F is not the shortcut');
});
