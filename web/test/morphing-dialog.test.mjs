import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture() {
  let active, cursor = 0, pending = [], contextValue, portalContainer;
  const listeners = new Map(), timers = new Map(), outside = new Map();
  const document = {
    body: { classList: { add() { throw Error('Global body lock'); }, remove() { throw Error('Global body lock'); } } },
    activeElement: null,
    querySelector() { throw Error('Global query'); },
    addEventListener(name, callback) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(callback); },
    removeEventListener(name, callback) { listeners.get(name)?.delete(callback); },
    defaultView: { matchMedia: () => ({ matches: true }) },
  };
  const context = createContext({ document, window: document.defaultView, setTimeout: fn => { const id = timers.size + 1; timers.set(id, fn); return id; }, clearTimeout: id => timers.delete(id) });
  const jsx = (type, props) => ({ type, props });
  const react = {
    createContext: () => ({ Provider: 'dialog-provider' }), useContext: () => contextValue,
    useRef(value) { const index = cursor++; return active.slots[index] ??= { current: value }; },
    useState(value) { const index = cursor++; if (!(index in active.slots)) active.slots[index] = value; const owner = active; return [owner.slots[index], next => { owner.slots[index] = typeof next === 'function' ? next(owner.slots[index]) : next; }]; },
    useCallback: fn => fn, useMemo: fn => fn(), useId: () => 'fixture',
    useEffect(effect, deps) { const index = cursor++; const owner = active, previous = owner.effects[index]; if (!previous || deps.some((dep, i) => dep !== previous.deps[i])) pending.push(() => { previous?.cleanup?.(); owner.effects[index] = { deps, cleanup: effect() }; }); },
  };
  const imports = {
    react: { default: react, ...react },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'motion/react': { motion: { div: 'motion.div', img: 'motion.img', button: 'motion.button' }, AnimatePresence: 'AnimatePresence', MotionConfig: 'MotionConfig', useIsPresent: () => active.present },
    'react-dom': { createPortal: (tree, container) => ({ tree, container }) },
    '@/lib/utils': { cn: (...parts) => parts.filter(Boolean).join(' ') },
    'lucide-react': { XIcon: 'X' },
    '@/provider/portal': { usePortalContainer: () => portalContainer },
    '@/hooks/useClickOutside': { default: (ref, dismiss, ignore) => outside.set(active, { ref, dismiss, ignore }) },
  };
  const source = readFileSync(new URL('../src/components/ui/morphing-dialog.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(specifier => {
    assert.ok(Object.hasOwn(imports, specifier), specifier);
    const values = imports[specifier];
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  const create = ({ open = true, present = true, scoped = true } = {}) => {
    const closes = [], overlay = { current: null }, shadow = { activeElement: null };
    const first = { focusCalls: 0, focus() { this.focusCalls++; shadow.activeElement = this; }, closest: () => null };
    const last = { focusCalls: 0, focus() { this.focusCalls++; shadow.activeElement = this; }, closest: () => null };
    const node = { ownerDocument: document, attrs: {}, getRootNode: () => shadow, setAttribute(key, value) { this.attrs[key] = value; }, querySelectorAll: () => [first, last], contains: item => item === node || item === first || item === last };
    const portal = { ownerDocument: document, querySelector: () => overlay.current, getRootNode: () => shadow, contains: item => item === portal || node.contains(item) };
    shadow.querySelector = () => overlay.current;
    const instance = { slots: [], effects: [], open, present, portal: scoped ? portal : undefined, node, first, last, shadow, closes, overlay, trigger: { current: null } };
    return instance;
  };
  const render = (instance, name = 'MorphingDialogContent', props = {}) => {
    active = instance; cursor = 0; pending = []; portalContainer = instance.portal;
    contextValue = { isOpen: instance.open, setIsOpen: value => instance.closes.push(value), uniqueId: 'fixture', triggerRef: instance.trigger };
    const tree = module.namespace[name]({ children: 'content', ...props });
    if (name === 'MorphingDialogContent') tree.props.ref.current = instance.node;
    for (const effect of pending) effect();
    return tree;
  };
  const cleanup = instance => { for (const effect of instance.effects) effect?.cleanup?.(); instance.effects = []; };
  return { create, render, cleanup, document, listeners, timers, outside };
}

function key(key = 'Escape', nodes = [], extra = {}) {
  return { key, target: nodes[0], defaultPrevented: false, stopped: false, composedPath: () => nodes,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...extra };
}
const shape = node => {
  if (Array.isArray(node)) return Array.from(node, shape);
  if (node === null || typeof node !== 'object') return node;
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, shape(value)]));
};

test('container uses each provider portal with absolute positioning and keeps default body/fixed fallback', async () => {
  const f = await fixture();
  const a = f.create(), b = f.create(), fallback = f.create({ scoped: false });
  for (const instance of [a, b, fallback]) {
    assert.equal(f.render(instance, 'MorphingDialogContainer'), null);
    for (const timer of f.timers.values()) timer();
    const portal = f.render(instance, 'MorphingDialogContainer');
    assert.equal(portal.container, instance.portal ?? f.document.body);
    const children = portal.tree.props.children.props.children;
    assert.ok(children[0].props.className.startsWith(instance.portal ? 'absolute' : 'fixed'));
    assert.ok(children[1].props.className.startsWith(instance.portal ? 'absolute' : 'fixed'));
    assert.ok(children[0].props.className.split(' ').includes('octo-dialog-backdrop'));
    assert.ok(children[1].props.className.split(' ').includes('octo-dialog-wrap'));
    assert.deepEqual(shape(children[0].props.initial), { opacity: 0 });
    assert.deepEqual(shape(children[0].props.animate), { opacity: 1 });
    assert.deepEqual(shape(children[0].props.exit), { opacity: 0 });
    assert.equal(portal.tree.props.initial, false);
    assert.equal(portal.tree.props.mode, 'sync');
    f.cleanup(instance);
  }
});

test('Escape consumes inner close once, ignores handled keys and stops stale callbacks before rerender', async () => {
  const f = await fixture(), a = f.create();
  const tree = f.render(a);
  const handled = key('Escape', [a.first, a.node, a.portal], { defaultPrevented: true });
  tree.props.onKeyDown(handled);
  assert.equal(a.closes.length, 0);
  const event = key('Escape', [a.first, a.node, a.portal]);
  tree.props.onKeyDown(event);
  assert.deepEqual(a.closes, [false]);
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.stopped, true);
  assert.equal(a.node.attrs['data-octo-dialog-state'], 'closed');
  for (const callback of f.listeners.get('keydown')) callback(event);
  const next = key('Escape', [a.first, a.node, a.portal]);
  for (const callback of f.listeners.get('keydown')) callback(next);
  assert.equal(next.defaultPrevented, false);
  assert.equal(a.closes.length, 1);
  f.cleanup(a);
  assert.equal(f.listeners.get('keydown').size, 0);
});

test('closed and exiting content neither consume Escape nor retain fallback listeners', async () => {
  const f = await fixture();
  for (const options of [{ open: false }, { open: true, present: false }]) {
    const instance = f.create(options), tree = f.render(instance);
    assert.equal(tree.props['data-octo-dialog-state'], 'closed');
    const event = key('Escape', [instance.node, instance.portal]);
    tree.props.onKeyDown(event);
    assert.equal(event.defaultPrevented, false);
    assert.equal(instance.closes.length, 0);
    assert.equal(f.listeners.get('keydown')?.size ?? 0, 0);
    f.cleanup(instance);
  }
});

test('fallback keyboard listeners isolate two portal roots and Tab reads ShadowRoot activeElement', async () => {
  const f = await fixture(), a = f.create(), b = f.create();
  f.render(a); f.render(b);
  a.shadow.activeElement = a.last;
  const tab = key('Tab', [a.last, a.node, a.portal]);
  for (const callback of f.listeners.get('keydown')) callback(tab);
  assert.equal(a.first.focusCalls, 2, 'initial focus plus wrapped Tab');
  assert.equal(b.first.focusCalls, 1, 'other dialog only gets initial focus');
  assert.equal(tab.defaultPrevented, true);
  const backwards = key('Tab', [a.first, a.node, a.portal], { shiftKey: true });
  for (const callback of f.listeners.get('keydown')) callback(backwards);
  assert.equal(a.last.focusCalls, 1);
  const escape = key('Escape', [b.first, b.node, b.portal]);
  for (const callback of f.listeners.get('keydown')) callback(escape);
  assert.equal(a.closes.length, 0);
  assert.deepEqual(b.closes, [false]);
  f.cleanup(a); f.cleanup(b);
  assert.equal(f.listeners.get('keydown').size, 0);
});

test('live select/popover overlays and composed paths protect inner interactions without cross-root queries', async () => {
  const f = await fixture(), a = f.create(), b = f.create();
  const tree = f.render(a); f.render(b);
  a.overlay.current = {};
  const escape = key('Escape', [a.first, a.node, a.portal]);
  tree.props.onKeyDown(escape);
  assert.equal(escape.defaultPrevented, false);
  assert.equal(f.outside.get(a).ignore({ target: {}, composedPath: () => [] }), true);
  a.overlay.current = null;
  b.overlay.current = {};
  const portalled = { closest: selector => selector.includes('select-content') || selector.includes('popover-content') ? {} : null };
  assert.equal(f.outside.get(a).ignore({ target: {}, composedPath: () => [portalled, a.portal] }), true);
  assert.equal(f.outside.get(a).ignore({ target: {}, composedPath: () => [{}] }), false);
  f.outside.get(a).dismiss();
  assert.deepEqual(a.closes, [false]);
  f.cleanup(a); f.cleanup(b);
});

test('presence changes clean live listeners and outside dismissal stops while exit nodes remain', async () => {
  const f = await fixture(), a = f.create();
  f.render(a);
  assert.equal(f.listeners.get('keydown').size, 1);
  a.present = false;
  const exiting = f.render(a);
  assert.equal(exiting.props['data-octo-dialog-state'], 'closed');
  assert.equal(f.listeners.get('keydown').size, 0);
  f.outside.get(a).dismiss();
  assert.equal(a.closes.length, 0);
  a.open = false;
  f.render(a);
  f.cleanup(a);
  assert.equal(f.listeners.get('keydown').size, 0);
});

test('standalone content uses its owner and ShadowRoot for focus without locking body', async () => {
  const f = await fixture(), a = f.create({ scoped: false });
  const tree = f.render(a);
  a.shadow.activeElement = a.last;
  const tab = key('Tab', [a.last, a.node]);
  for (const callback of f.listeners.get('keydown')) callback(tab);
  assert.equal(tab.defaultPrevented, true);
  assert.equal(a.shadow.activeElement, a.first);
  const escape = key('Escape', [a.first, a.node]);
  tree.props.onKeyDown(escape);
  assert.deepEqual(a.closes, [false]);
  f.cleanup(a);
});

test('open trigger stays a non-Motion hidden source across repeated renders with unchanged layout identity', async () => {
  const f = await fixture(), a = f.create({ open: false });
  const original = f.render(a, 'MorphingDialogTrigger', { style: { width: 100 } });
  assert.equal(original.type, 'motion.div');
  a.open = true;
  for (let i = 0; i < 4; i++) {
    const tree = f.render(a, 'MorphingDialogTrigger', { children: i, style: { width: 100 } });
    assert.equal(tree.type, 'div');
    assert.equal(tree.props.layoutId, undefined);
    assert.equal(tree.props.style.visibility, 'hidden');
    assert.equal(tree.props.style.pointerEvents, 'none');
    assert.equal(tree.props.style.width, 100);
    assert.equal(tree.props.onKeyDown, undefined);
  }
  a.open = false;
  const reopened = f.render(a, 'MorphingDialogTrigger');
  assert.equal(reopened.props.layoutId, original.props.layoutId);
  assert.equal(reopened.props.tabIndex, 0);
});
