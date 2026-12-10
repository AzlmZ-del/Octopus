import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

async function fixture(kind, stored = {}) {
  const storage = new Map(Object.entries(stored));
  let active, cursor, pending;
  const context = createContext({
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    fetch() { throw Error('Unexpected backend request'); },
    // No document or window: providers must only touch the explicit scope.
  });
  const jsx = (type, props) => ({ type, props });
  const react = {
    createContext: () => ({}), useContext: () => active?.tree?.props.value,
    useState(init) {
      const index = cursor++;
      if (!(index in active.slots)) active.slots[index] = typeof init === 'function' ? init() : init;
      const owner = active;
      return [owner.slots[index], value => { owner.slots[index] = typeof value === 'function' ? value(owner.slots[index]) : value; }];
    },
    useLayoutEffect(fn, deps) {
      const index = cursor++;
      if (!active.deps[index] || deps.some((value, i) => value !== active.deps[index][i])) {
        active.deps[index] = deps;
        const owner = active;
        pending.push(() => { owner.cleanups[index]?.(); owner.cleanups[index] = fn(); });
      }
    },
  };
  const module = new SourceTextModule(compile('../src/provider/' + kind + '.tsx'), { context });
  await module.link(specifier => {
    if (specifier === './host') return new SourceTextModule(compile('../src/provider/host.ts'), { context });
    let values;
    if (specifier === 'react') values = react;
    else if (specifier === 'react/jsx-runtime') values = { jsx, jsxs: jsx };
    else if (specifier === 'use-intl') values = { IntlProvider: 'IntlProvider' };
    else if (specifier.endsWith('.json')) values = { default: JSON.parse(readFileSync(new URL('../src/' + specifier.slice(2), import.meta.url), 'utf8')) };
    else throw Error('Unexpected import ' + specifier);
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  const Provider = module.namespace[kind === 'theme' ? 'ThemeProvider' : 'LocaleProvider'];
  const create = () => {
    const classes = new Set();
    const frames = new Map(), layouts = [];
    let frameId = 0;
    return { slots: [], deps: [], cleanups: [], frames, layouts,
      scope: { lang: '', style: {}, ownerDocument: { defaultView: {
        requestAnimationFrame(fn) { const id = ++frameId; frames.set(id, fn); return id; },
        cancelAnimationFrame(id) { frames.delete(id); },
      } }, getBoundingClientRect() { layouts.push([...classes]); return {}; },
      classList: { add: name => classes.add(name), remove: name => classes.delete(name), toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) } }, classes };
  };
  const render = (instance, host, scoped = true) => {
    active = instance; cursor = 0; pending = [];
    instance.tree = Provider({ children: 'content', scope: scoped ? instance.scope : undefined, host });
    for (const effect of pending) effect();
    return instance.tree;
  };
  return { create, render, storage };
}

test('theme system resolves host initially and on update without global document or media access', async () => {
  const f = await fixture('theme');
  const a = f.create(), b = f.create();
  assert.equal(f.render(a, { scheme: 'dark', locale: 'en' }).props.value.resolvedTheme, 'dark');
  assert.equal(a.classes.has('dark'), true);
  f.render(b, { scheme: 'light', locale: 'zh_hans' });
  assert.equal(b.classes.has('dark'), false);
  f.render(a, { scheme: 'light', locale: 'en' });
  assert.equal(a.scope.style.colorScheme, 'light');
  assert.equal(f.storage.size, 0, 'host updates do not persist a local preference');
  f.render(a, undefined, false);
});

test('theme changes settle colors before removing the instance transition guard and cancel stale frames', async () => {
  const f = await fixture('theme'), a = f.create(), b = f.create();
  f.render(a, { scheme: 'light', locale: 'en' });
  f.render(b, { scheme: 'dark', locale: 'en' });
  assert.ok(a.layouts[0].includes('octo-theme-changing'));
  assert.ok(b.layouts[0].includes('dark'));
  const stale = [...a.frames.values()][0];
  f.render(a, { scheme: 'dark', locale: 'en' });
  assert.equal(a.frames.size, 1);
  assert.equal([...a.frames.values()].includes(stale), false);
  assert.ok(a.layouts.at(-1).includes('dark'));
  assert.equal(a.scope.style.colorScheme, 'dark');
  [...a.frames.values()][0](); a.frames.clear();
  assert.equal(a.classes.has('octo-theme-changing'), false);
  assert.equal(a.classes.has('dark'), true);
  assert.equal(b.classes.has('octo-theme-changing'), true, 'other instance retains its own pending update');
  f.render(b, undefined, false);
  assert.equal(b.frames.size, 0);
  assert.equal(b.classes.has('octo-theme-changing'), false);
});

test('theme guard disables color transitions but preserves switch movement and page animations', () => {
  const css = readFileSync(new URL('../src/styles/octopus-theme.css', import.meta.url), 'utf8');
  const guard = css.match(/\.octo-root\.octo-theme-changing,[^{]+\{([^}]+)\}/);
  assert.ok(guard); assert.equal(guard[1], 'transition:none!important');
  assert.match(css, /\.octo-theme-glyph\{transition:transform \.32s cubic-bezier\(\.22,1,\.36,1\)!important\}/);
});

test('explicit theme overrides host, validates selections and does not change another mounted instance', async () => {
  const f = await fixture('theme', { 'octopus-theme': 'light' });
  const a = f.create(), b = f.create();
  let tree = f.render(a, { scheme: 'dark', locale: 'en' });
  f.render(b, { scheme: 'dark', locale: 'en' });
  assert.equal(tree.props.value.resolvedTheme, 'light');
  tree.props.value.setTheme('dark');
  f.render(a, { scheme: 'light', locale: 'en' });
  assert.equal(a.scope.style.colorScheme, 'dark');
  f.render(b, { scheme: 'dark', locale: 'en' });
  assert.equal(b.scope.style.colorScheme, 'light');
  tree = f.render(a, { scheme: 'light', locale: 'en' });
  tree.props.value.setTheme('invalid');
  assert.equal(f.storage.get('octopus-theme'), 'dark');
  tree.props.value.setTheme('system');
  assert.equal(f.render(a, { scheme: 'light', locale: 'en' }).props.value.resolvedTheme, 'light');
});

test('locale defaults to system, applies host locale/messages and isolates scopes', async () => {
  const f = await fixture('locale');
  const a = f.create(), b = f.create();
  let tree = f.render(a, { scheme: 'light', locale: 'en' });
  assert.equal(tree.props.value.locale, 'system');
  assert.equal(tree.props.value.resolvedLocale, 'en');
  assert.equal(tree.props.children.props.locale, 'en');
  assert.ok(tree.props.children.props.messages.scheduledProbe);
  f.render(b, { scheme: 'light', locale: 'zh_hans' });
  tree = f.render(a, { scheme: 'dark', locale: 'zh_hant' });
  assert.equal(tree.props.children.props.locale, 'zh-Hant');
  assert.equal(a.scope.lang, 'zh-Hant');
  assert.equal(b.scope.lang, 'zh-Hans');
  assert.equal(f.storage.size, 0);
});

test('saved and explicit locale override host until system is selected, preserving storage fields', async () => {
  const f = await fixture('locale', { 'octopus-settings': JSON.stringify({ state: { locale: 'en', preserved: 1 }, version: 0 }) });
  const a = f.create(), b = f.create();
  let tree = f.render(a, { scheme: 'dark', locale: 'zh_hant' });
  f.render(b, { scheme: 'light', locale: 'zh_hans' });
  assert.equal(a.scope.lang, 'en');
  tree.props.value.setLocale('zh_hans');
  tree = f.render(a, { scheme: 'dark', locale: 'en' });
  assert.equal(a.scope.lang, 'zh-Hans');
  assert.equal(tree.props.value.resolvedLocale, 'zh_hans');
  assert.equal(b.scope.lang, 'en');
  tree.props.value.setLocale('zh-CN');
  assert.equal(JSON.parse(f.storage.get('octopus-settings')).state.locale, 'zh_hans');
  tree.props.value.setLocale('system');
  f.render(a, { scheme: 'dark', locale: 'zh_hant' });
  assert.equal(a.scope.lang, 'zh-Hant');
  assert.equal(JSON.parse(f.storage.get('octopus-settings')).state.preserved, 1);
});

test('malformed saved preferences fall back to system without backend requests', async () => {
  for (const kind of ['theme', 'locale']) {
    const f = await fixture(kind, { 'octopus-theme': 'invalid', 'octopus-settings': '{bad' });
    const tree = f.render(f.create(), { scheme: 'dark', locale: 'en' });
    assert.equal(tree.props.value[kind === 'theme' ? 'theme' : 'locale'], 'system');
    if (kind === 'locale') {
      tree.props.value.setLocale('en');
      assert.equal(JSON.parse(f.storage.get('octopus-settings')).state.locale, 'en');
    }
  }
});
