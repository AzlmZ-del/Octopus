import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/client.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

async function fixture() {
  const events = [], createdQueries = [], allocatedNodes = [], committedEffects = [];
  const context = createContext({ WeakMap, Error, fetch() { throw Error('Unexpected backend request'); } });
  const jsx = (type, props) => ({ type, props });
  const hostCode = ts.transpileModule(readFileSync(new URL('../src/provider/host.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const values = {
    react: { useEffect: fn => committedEffects.push(fn) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-dom/client': { createRoot: surface => ({ render: tree => events.push(['render', surface, tree]), unmount: () => events.push(['unmount', surface]) }) },
    '@tanstack/react-query': { QueryClient: class { constructor() { createdQueries.push(this); } clear() { events.push(['clear']); } }, QueryClientProvider: 'QueryClientProvider' },
    './provider/locale': { LocaleProvider: 'LocaleProvider' },
    './provider/theme': { ThemeProvider: 'ThemeProvider' },
    './provider/portal': { PortalProvider: 'PortalProvider' },
    './components/ui/tooltip': { TooltipProvider: 'TooltipProvider' },
    './globals.css': {},
    './stores/app': { AppNavigationProvider: 'AppNavigationProvider' },
    './components/common/PageActions': { PageActionsProvider: 'PageActionsProvider' },
    './components/candidate-application': { CandidateApplication() {} },
    './components/modules/log': { Log() {} },
    './components/modules/setting/Log': { SettingLog() {} },
    './components/modules/model/config-ui.js': { createOctopusModelConfigUI: () => {} },
    './components/modules/model/config-runtime': { ModelConfigProvider() {}, ModelConfigPage() {}, ModelParameterButton() {}, ModelParameterStyles() {} },
  };
  const module = new SourceTextModule(code, { context });
  await module.link(specifier => {
    if (specifier === './provider/host') return new SourceTextModule(hostCode, { context });
    if (specifier === './dsh/host-state') return new SourceTextModule(ts.transpileModule(readFileSync(new URL('../src/dsh/host-state.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText, { context });
    assert.ok(Object.hasOwn(values, specifier), `Unexpected dependency: ${specifier}`);
    const exports = values[specifier];
    return new SyntheticModule(Object.keys(exports), function () { for (const [key, value] of Object.entries(exports)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  const ownerDocument = { createElement(tag) {
    const node = { tag, children: [], style: {}, attributes: {}, parent: null,
      setAttribute(key, value) { this.attributes[key] = value; },
      appendChild(child) { child.parent = this; this.children.push(child); },
      remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } },
    };
    allocatedNodes.push(node);
    return node;
  } };
  const container = { ownerDocument, children: [], appendChild(node) { node.parent = this; this.children.push(node); } };
  return { api: module.namespace, events, container, children: container.children, createdQueries, allocatedNodes,
    commit(tree = events.filter(event => event[0] === 'render').at(-1)[2]) {
      const ack = findType(tree, 'PauseCommit');
      ack.type(ack.props);
      for (const effect of committedEffects.splice(0)) effect();
    },
  };
}

test('mount owns one child and provider tree; repeated mount is rejected; unmount releases root and queries', async () => {
  const f = await fixture();
  const dispose = f.api.mount(f.container);
  assert.equal(f.children.length, 1);
  const tree = f.events[0][2];
  assert.equal(tree.type, 'ThemeProvider');
  assert.equal(tree.props.scope, f.children[0]);
  assert.equal(f.children[0].children[1].style.pointerEvents, 'none');
  assert.equal(tree.props.children.type, 'QueryClientProvider');
  assert.equal(tree.props.children.props.children.type, 'LocaleProvider');
  assert.throws(() => f.api.mount(f.container), /already mounted/);
  dispose();
  assert.deepEqual(f.events.map(event => event[0]), ['render', 'unmount', 'clear']);
  assert.equal(f.children.length, 0);
  dispose();
  f.api.unmount(f.container);
  assert.equal(f.events.length, 3);
});

test('stale disposer cannot unmount a later mount in the same caller-owned container', async () => {
  const f = await fixture();
  const old = f.api.mount(f.container);
  old();
  const current = f.api.mount(f.container);
  old();
  assert.equal(f.children.length, 1);
  current();
  assert.equal(f.children.length, 0);
});

test('host initial values and patches stay per container and retain root/query identity', async () => {
  const f = await fixture();
  const second = { ownerDocument: f.container.ownerDocument, appendChild() {} };
  const input = { scheme: 'dark', locale: 'en' };
  const dispose = f.api.mount(f.container, input);
  f.api.mount(second, { locale: 'zh_hant' });
  const first = f.events[0][2];
  assert.equal(first.props.host.scheme, 'dark');
  assert.equal(first.props.host.locale, 'en');
  input.scheme = 'light';
  assert.equal(first.props.host.scheme, 'dark');
  f.api.updateHost(f.container, { locale: 'zh_hans' });
  const updated = f.events[2][2];
  assert.equal(updated.props.host.scheme, 'dark');
  assert.equal(updated.props.host.locale, 'zh_hans');
  assert.equal(updated.props.scope, first.props.scope);
  assert.equal(updated.props.children.props.client, first.props.children.props.client);
  assert.equal(updated.props.children.props.children.props.host, updated.props.host);
  assert.equal(f.events[1][2].props.host.locale, 'zh_hant');
  f.api.updateHost(f.container, { locale: 'zh_hans' });
  assert.equal(f.events.length, 3, 'unchanged patches do not render');
  dispose();
  const count = f.events.length;
  f.api.updateHost(f.container, { scheme: 'light' });
  assert.equal(f.events.length, count, 'updates after disposal do nothing');
  f.api.unmount(second);
});

function findType(tree, name) {
  if (!tree || typeof tree !== 'object') return null;
  if ((typeof tree.type === 'function' ? tree.type.name : tree.type) === name) return tree;
  for (const child of Array.isArray(tree.props?.children) ? tree.props.children : [tree.props?.children]) {
    const found = findType(child, name); if (found) return found;
  }
  return null;
}

test('default diagnostic has an instance portal but does not mount model or upstream application', async () => {
  const f = await fixture();
  f.api.mount(f.container);
  const tree = f.events[0][2];
  const portal = findType(tree, 'PortalProvider');
  assert.ok(portal);
  assert.equal(findType(tree, 'ModelConfigProvider'), null);
  assert.equal(findType(tree, 'ModelConfigPage'), null);
  assert.ok(findType(tree, 'section'));
  assert.equal(portal.props.container.parent, f.children[0]);
  assert.equal(portal.props.container.style.position, 'absolute');
  assert.equal(portal.props.container.style.inset, '0');
  assert.equal(portal.props.container.style.pointerEvents, 'none');
  assert.equal(f.children[0].style.position, 'relative');
  assert.ok(findType(tree, 'style').props.children.includes('[data-octopus-candidate-portal]:empty'));
  f.api.unmount(f.container);
});

test('model opt-in binds each instance portal and query client and survives host updates', async () => {
  const f = await fixture();
  const second = { ownerDocument: f.container.ownerDocument, children: [], appendChild(node) { node.parent = this; this.children.push(node); } };
  const options = { page: 'model' };
  const dispose = f.api.mount(f.container, { locale: 'en' }, options);
  f.api.mount(second, undefined, { page: 'model' });
  options.page = 'diagnostic';
  const first = f.events[0][2], other = f.events[1][2];
  const model = findType(first, 'ModelConfigProvider');
  assert.equal(model.props.portal, findType(first, 'PortalProvider').props.container);
  assert.ok(findType(model, 'ModelConfigPage'));
  assert.equal(findType(model, 'ModelParameterStyles'), null, 'Page already supplies its own styles');
  assert.notEqual(model.props.portal, findType(other, 'ModelConfigProvider').props.portal);
  assert.notEqual(first.props.children.props.client, other.props.children.props.client);
  f.api.updateHost(f.container, { scheme: 'dark' });
  const updated = f.events[2][2];
  assert.equal(findType(updated, 'ModelConfigProvider').props.portal, model.props.portal);
  assert.equal(updated.props.children.props.client, first.props.children.props.client);
  assert.ok(findType(updated, 'ModelConfigPage'));
  dispose();
  assert.equal(f.children.length, 0);
  assert.equal(second.children.length, 1);
  f.api.unmount(second);
  assert.equal(second.children.length, 0);
});

test('invalid mount options are rejected before DOM allocation or query construction', async () => {
  const f = await fixture();
  for (const options of [null, [], 'model', 4, { page: 'home' }, { page: undefined }, { extra: true }, new Date()]) {
    assert.throws(() => f.api.mount(f.container, undefined, options), /options|page/);
  }
  assert.equal(f.allocatedNodes.length, 0);
  assert.equal(f.createdQueries.length, 0);
  assert.equal(f.events.length, 0);
  f.api.mount(f.container, undefined, {});
  assert.equal(findType(f.events[0][2], 'ModelConfigPage'), null);
  f.api.unmount(f.container);
});

test('app close callback stays instance-owned across visibility and host updates', async () => {
  const f = await fixture();
  let closed = 0;
  const onClose = () => closed++;
  for (const invalid of [null, true, {}, 'close']) assert.throws(() => f.api.mount(f.container, undefined, { page: 'app' }, invalid), /callback/);
  assert.equal(f.allocatedNodes.length, 0);
  f.api.mount(f.container, undefined, { page: 'app' }, onClose);
  const app = () => findType(f.events.filter(event => event[0] === 'render').at(-1)[2], 'CandidateApplication');
  assert.equal(app().props.onClose, onClose);
  f.api.setVisible(f.container, false);
  f.api.updateHost(f.container, { locale: 'en' });
  assert.equal(app().props.onClose, onClose);
  assert.equal(app().props.active, false);
  f.commit();
  f.api.setVisible(f.container, true);
  app().props.onClose();
  assert.equal(closed, 1);
  f.api.unmount(f.container);
});

test('visibility immediately updates surface and model active without replacing owned identities', async () => {
  const f = await fixture();
  const dispose = f.api.mount(f.container, undefined, { page: 'model' });
  const initial = f.events[0], tree = initial[2], surface = f.children[0];
  const model = findType(tree, 'ModelConfigProvider');
  const query = tree.props.children.props.client;
  query.retained = { rows: ['cached'] };
  assert.equal(surface.hidden, false);
  assert.equal(surface.inert, false);
  assert.equal(surface.attributes['aria-hidden'], 'false');
  assert.equal(findType(model, 'ModelConfigPage').props.active, true);
  f.api.setVisible(f.container, false);
  assert.equal(surface.hidden, true);
  assert.equal(surface.inert, true);
  assert.equal(surface.attributes['aria-hidden'], 'true');
  const hidden = f.events[1];
  assert.equal(hidden[1], initial[1], 'same React root container');
  assert.equal(hidden[2].type, tree.type);
  assert.equal(hidden[2].props.scope, surface);
  assert.equal(hidden[2].props.children.props.client, query);
  assert.equal(findType(hidden[2], 'ModelConfigProvider').type, model.type);
  assert.equal(findType(hidden[2], 'ModelConfigProvider').props.portal, model.props.portal);
  assert.equal(findType(hidden[2], 'ModelConfigPage').props.active, false);
  f.api.updateHost(f.container, { locale: 'en' });
  assert.equal(findType(f.events[2][2], 'ModelConfigPage').props.active, false);
  assert.equal(surface.hidden, true);
  f.commit();
  f.api.setVisible(f.container, true);
  assert.equal(findType(f.events[3][2], 'ModelConfigPage').props.active, true);
  assert.equal(surface.hidden, false);
  assert.equal(surface.inert, false);
  assert.equal(surface.attributes['aria-hidden'], 'false');
  assert.equal(f.createdQueries.length, 1);
  assert.deepEqual(query.retained.rows, ['cached']);
  assert.equal(f.events.filter(event => event[0] === 'unmount' || event[0] === 'clear').length, 0);
  dispose();
  assert.equal(f.children.length, 0);
  assert.deepEqual(f.events.slice(-2).map(event => event[0]), ['unmount', 'clear']);
});

test('visibility validates booleans atomically and repeated or disposed updates do not render', async () => {
  const f = await fixture();
  f.api.mount(f.container);
  const surface = f.children[0];
  for (const value of [undefined, null, 0, 1, 'false', {}, []]) {
    assert.throws(() => f.api.setVisible(f.container, value), /visible.*boolean/i);
  }
  assert.equal(f.events.length, 1);
  assert.equal(surface.hidden, false);
  f.api.setVisible(f.container, true);
  assert.equal(f.events.length, 1);
  f.api.setVisible(f.container, false);
  f.api.setVisible(f.container, false);
  assert.equal(f.events.length, 2);
  assert.ok(findType(f.events[1][2], 'section'), 'diagnostic tree is retained');
  f.api.unmount(f.container);
  const count = f.events.length;
  f.api.setVisible(f.container, true);
  assert.equal(f.events.length, count);
});

test('visibility does not affect another mounted instance', async () => {
  const f = await fixture();
  const second = { ownerDocument: f.container.ownerDocument, children: [], appendChild(node) { node.parent = this; this.children.push(node); } };
  f.api.mount(f.container, undefined, { page: 'model' });
  f.api.mount(second, undefined, { page: 'model' });
  const other = f.events[1][2];
  f.api.setVisible(f.container, false);
  assert.equal(second.children[0].hidden, false);
  assert.equal(findType(other, 'ModelConfigPage').props.active, true);
  f.api.updateHost(second, { scheme: 'dark' });
  assert.equal(findType(f.events[3][2], 'ModelConfigPage').props.active, true);
  assert.equal(f.children[0].hidden, true);
  f.commit(f.events[2][2]);
  f.api.setVisible(f.container, true);
  assert.equal(findType(f.events[4][2], 'ModelConfigPage').props.active, true);
  f.api.unmount(f.container);
  f.api.unmount(second);
});

test('coalesced resume waits for inactive commit; stale or disposed acknowledgments do nothing', async () => {
  const f = await fixture();
  f.api.mount(f.container, undefined, { page: 'model' });
  f.api.setVisible(f.container, false);
  const old = f.events.at(-1)[2];
  f.api.setVisible(f.container, true);
  assert.equal(findType(f.events.at(-1)[2], 'ModelConfigPage').props.active, false);
  assert.equal(f.children[0].hidden, true);
  f.api.setVisible(f.container, false);
  f.api.setVisible(f.container, true);
  const current = f.events.at(-1)[2];
  f.commit(old);
  assert.equal(f.children[0].hidden, true);
  f.commit(current);
  assert.equal(f.children[0].hidden, false);
  assert.equal(findType(f.events.at(-1)[2], 'ModelConfigPage').props.active, true);
  f.api.setVisible(f.container, false);
  f.api.setVisible(f.container, true);
  const disposed = f.events.at(-1)[2];
  f.api.unmount(f.container);
  const count = f.events.length;
  f.commit(disposed);
  assert.equal(f.events.length, count);
});

test('log and log settings opt-in follow retained visibility without mounting model UI', async () => {
  for (const [page, component] of [['log', 'Log'], ['log-settings', 'SettingLog'], ['app', 'CandidateApplication']]) {
    const f = await fixture(); f.api.mount(f.container, undefined, { page });
    const first = f.events[0][2];
    assert.equal(findType(first, component).props.active, true);
    assert.equal(findType(first, 'ModelConfigProvider'), null);
    f.api.setVisible(f.container, false);
    const hidden = f.events.at(-1)[2];
    assert.equal(findType(hidden, component).props.active, false);
    f.api.setVisible(f.container, true);
    assert.equal(findType(f.events.at(-1)[2], component).props.active, false);
    f.commit();
    assert.equal(findType(f.events.at(-1)[2], component).props.active, true);
    assert.equal(f.events.at(-1)[2].props.children.props.client, first.props.children.props.client);
    f.api.unmount(f.container);
  }
});

function hostContext({ fail = false, cleanupThrows = false } = {}) {
  let scheme = 'dark', locale = 'en-US';
  const listeners = [], releases = [];
  return { listeners, releases,
    get(name) { return name === 'theme' ? { getTheme: () => ({ active: { colorScheme: scheme } }) } : {
      getSnapshot: () => ({ active: locale }), subscribe(fn) { if (fail) throw Error('subscribe failed'); listeners.push(fn); return () => { releases.push('locale'); if (cleanupThrows) throw Error('cleanup failed'); }; },
    }; },
    on(name, fn) { assert.equal(name, 'theme/change'); listeners.push(fn); return () => { releases.push('theme'); if (cleanupThrows) throw Error('cleanup failed'); }; },
    change(nextScheme, nextLocale) { scheme = nextScheme; locale = nextLocale; listeners.forEach(fn => fn()); },
  };
}

test('host binding isolates instances, follows hidden updates and releases replaced subscriptions', async () => {
  const f = await fixture(), a = hostContext(), b = hostContext();
  assert.throws(() => f.api.bindHostState(f.container, a), /not mounted/);
  f.api.mount(f.container);
  const offA = f.api.bindHostState(f.container, a);
  assert.equal(f.events.at(-1)[2].props.host.scheme, 'dark');
  f.api.setVisible(f.container, false);
  a.change('light', 'zh-HK');
  assert.equal(f.events.at(-1)[2].props.host.locale, 'zh_hant');
  const offB = f.api.bindHostState(f.container, b);
  assert.equal(a.releases.length, 2);
  offA(); const count = f.events.length;
  a.change('light', 'fr'); assert.equal(f.events.length, count);
  assert.equal(b.releases.length, 0);
  offB(); offB(); assert.equal(b.releases.length, 2);
  f.api.unmount(f.container);
});

test('host binding cannot update a different container or a remounted instance', async () => {
  const f = await fixture(), a = hostContext(), b = hostContext();
  const other = f.container.ownerDocument.createElement('div'); other.ownerDocument = f.container.ownerDocument;
  f.api.mount(f.container); f.api.mount(other);
  const off = f.api.bindHostState(f.container, a); f.api.bindHostState(other, b);
  a.change('light', 'zh-TW');
  assert.equal(f.events.at(-1)[2].props.scope, f.children[0]);
  f.api.unmount(f.container); assert.equal(a.releases.length, 2);
  f.api.mount(f.container); const count = f.events.length;
  a.change('dark', 'en'); off(); assert.equal(f.events.length, count);
  assert.equal(b.releases.length, 0);
  f.api.unmount(other); f.api.unmount(f.container);
  assert.equal(b.releases.length, 2);
});

test('failed host setup can retry and throwing subscription cleanup cannot skip root or surface disposal', async () => {
  const f = await fixture(); f.api.mount(f.container);
  const broken = hostContext({ fail: true });
  assert.throws(() => f.api.bindHostState(f.container, broken), /subscribe failed/);
  assert.equal(broken.releases.length, 1);
  const live = hostContext({ cleanupThrows: true }); f.api.bindHostState(f.container, live);
  assert.throws(() => f.api.unmount(f.container), /cleanup/);
  assert.equal(live.releases.length, 2);
  assert.equal(f.children.length, 0);
  assert.ok(f.events.some(event => event[0] === 'unmount'));
  assert.ok(f.events.some(event => event[0] === 'clear'));
  const count = f.events.length; live.change('light', 'zh'); assert.equal(f.events.length, count);
  f.api.mount(f.container); f.api.unmount(f.container);
});

test('invalid host input is rejected atomically before mount or rerender', async () => {
  const f = await fixture();
  for (const value of [null, [], 'dark', { scheme: 'system' }, { locale: 'zh-CN' }, { scheme: undefined }, { extra: 1 }]) {
    assert.throws(() => f.api.mount(f.container, value), /Host/);
  }
  assert.equal(f.children.length, 0);
  f.api.mount(f.container, { scheme: 'dark', locale: 'en' });
  assert.throws(() => f.api.updateHost(f.container, { scheme: 'light', locale: 'bad' }), /Host locale/);
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0][2].props.host.scheme, 'dark');
  f.api.unmount(f.container);
});
