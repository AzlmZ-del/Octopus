import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture({ detached = false, mountFails = false, disposeFails = false, closeFails = false, sharedView, activeDialog } = {}) {
  let cursor = 0, pending = [], currentClose = 0;
  const slots = [], effects = [], events = [], windowListeners = new Map(), triggerListeners = new Map();
  let overlays = [], innerDialogs = [], disposed = false;
  const view = { addEventListener: (key, fn) => { windowListeners.set(key, fn); sharedView?.addEventListener(key, fn); }, removeEventListener: (key, fn) => { assert.equal(windowListeners.get(key), fn); windowListeners.delete(key); sharedView?.removeEventListener(key, fn); } };
  const portal = { get childElementCount() { return overlays.length; }, querySelectorAll: () => overlays };
  const root = { querySelector: selector => selector === 'dialog[open]' ? innerDialogs[0] : portal, querySelectorAll: () => innerDialogs };
  const host = { querySelector: root.querySelector, querySelectorAll: root.querySelectorAll, shadowRoot: root };
  const panel = { contains: target => target === panel || target?.inside === true };
  let focused = null;
  const ownerDocument = { defaultView: view, get activeElement() { return activeDialog?.current ?? focused; }, set activeElement(value) { focused = value; }, body: {} };
  const dialog = { ownerDocument, getRootNode: () => ownerDocument, open: false, firstElementChild: panel, contains: target => target === dialog || target === panel, showModal() { events.push('show'); dialog.open = true; ownerDocument.activeElement = dialog; }, close() { events.push('close'); if (closeFails) throw Error('close failed'); dialog.open = false; ownerDocument.activeElement = null; } };
  const declarations = new Map([['outline', ['2px solid red', '']], ['box-shadow', ['none', 'important']]]);
  const style = { getPropertyValue: key => declarations.get(key)?.[0] ?? '', getPropertyPriority: key => declarations.get(key)?.[1] ?? '', setProperty: (key, value, priority = '') => declarations.set(key, [value, priority]), removeProperty: key => declarations.delete(key) };
  const trigger = { style, isConnected: !detached, attrs: {}, setAttribute: (key, value) => { trigger.attrs[key] = value; events.push('mark'); }, removeAttribute: key => delete trigger.attrs[key], focus: options => { events.push('focus'); assert.equal(options.preventScroll, true); }, addEventListener: (key, fn) => triggerListeners.set(key, fn), removeEventListener: key => triggerListeners.delete(key) };
  const react = {
    useRef(init) { const i = cursor++; return slots[i] ??= { current: init }; },
    useCallback: fn => fn,
    useEffect(fn, deps) { const i = cursor++, previous = effects[i]; if (!previous || deps.some((value, j) => previous.deps[j] !== value)) pending.push(() => { previous?.cleanup?.(); effects[i] = { deps, cleanup: fn() }; }); },
  };
  react.useLayoutEffect = react.useEffect;
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '../client': { setVisible(node, visible) { events.push(['visible', node, visible]); }, mount(node, state, options, onClose) { events.push(['mount', node, state, options, onClose]); if (mountFails) throw Error('invalid options'); return () => { disposed = true; events.push('dispose'); if (disposeFails) throw Error('dispose failed'); }; }, updateHost(node, state) { events.push(['update', node, state]); } },
  };
  const microtasks = [];
  const context = createContext({ queueMicrotask: fn => microtasks.push(fn) });
  const code = ts.transpileModule(readFileSync(new URL('../src/components/floating-modal.tsx', import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(specifier => { const values = imports[specifier]; assert.ok(values, specifier); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  function render(props = {}) {
    cursor = 0; pending = [];
    const tree = module.namespace.CandidateFloatingModal({ onClose: () => currentClose++, triggerRef: { current: trigger }, ...props });
    tree.props.ref.current = dialog;
    tree.props.children.props.children[1].props.ref.current = host;
    for (const effect of pending) effect();
    return tree;
  }
  return { render, events, dialog, host, panel, trigger, windowListeners, triggerListeners,
    get closes() { return currentClose; }, get disposed() { return disposed; },
    setOverlays(value) { overlays = value; }, setInner(value) { innerDialogs = value; },
    cleanup() { const errors = []; for (const effect of effects) { try { effect?.cleanup?.(); } catch (error) { errors.push(error); } } for (const task of microtasks.splice(0)) { try { task(); } catch (error) { errors.push(error); } } if (errors.length) throw errors[0]; },
  };
}
function event(extra = {}) { return { key: 'Escape', defaultPrevented: false, composedPath: () => [], prevented: 0, stopped: 0, preventDefault() { this.defaultPrevented = true; this.prevented++; }, stopPropagation() { this.stopped++; }, ...extra }; }
function overlay(closed = false, child = null) { return { querySelector: () => child, closest: () => closed ? {} : null }; }

test('native modal mounts candidate with explicit host/options, updates host without remounting and uses latest close callback', async () => {
  const f = await fixture();
  let calls = 0;
  const host = { scheme: 'dark', locale: 'en' }, options = { page: 'model' };
  const tree = f.render({ host, options });
  assert.equal(f.events[0], 'show');
  assert.equal(f.events[1][0], 'mount');
  assert.equal(f.events[1][2], host); assert.equal(f.events[1][3], options);
  assert.equal(tree.props['aria-label'], 'Octopus Gateway');
  f.render({ host: { scheme: 'light', locale: 'zh_hans' }, onClose: () => calls++ });
  assert.equal(f.events.filter(item => Array.isArray(item) && item[0] === 'mount').length, 1);
  assert.equal(f.events.filter(item => Array.isArray(item) && item[0] === 'update').length, 2);
  f.windowListeners.get('keydown')(event());
  assert.equal(calls, 1); assert.equal(f.closes, 0);
  f.cleanup();
});

test('header close uses the latest callback and ignores retained hidden content', async () => {
  const f = await fixture();
  f.render();
  const close = f.events.find(event => Array.isArray(event) && event[0] === 'mount')[4];
  let calls = 0;
  f.render({ onClose: () => calls++ });
  close();
  assert.equal(calls, 1);
  f.render({ open: false, onClose: () => calls++ });
  close();
  assert.equal(calls, 1);
  f.render({ open: true, onClose: () => calls++ });
  close();
  assert.equal(calls, 2);
  assert.equal(f.events.filter(event => Array.isArray(event) && event[0] === 'mount').length, 1);
  f.cleanup();
});

test('live inner overlays block Escape and native cancel; closed markers and tooltip-only portal do not', async () => {
  const f = await fixture(), tree = f.render();
  for (const node of [overlay(), overlay(false, overlay())]) {
    f.setOverlays([node]);
    const key = event(); tree.props.onKeyDown(key);
    assert.equal(key.defaultPrevented, false); assert.equal(f.closes, 0);
    tree.props.onCancel(event({ target: f.dialog, currentTarget: f.dialog }));
    assert.equal(f.closes, 0);
  }
  f.setOverlays([overlay(true), overlay(false, overlay(true))]);
  const key = event(); tree.props.onKeyDown(key);
  assert.equal(key.defaultPrevented, true); assert.equal(f.closes, 1);
  f.windowListeners.get('keydown')(key); assert.equal(f.closes, 1);
  f.setOverlays([]); tree.props.onKeyDown(event()); assert.equal(f.closes, 2);
  f.setInner([{ close() {} }]); tree.props.onKeyDown(event()); assert.equal(f.closes, 2);
  f.cleanup();
});

test('cancel from nested dialog is untouched and outside pointers use composedPath or containment', async () => {
  const f = await fixture(), tree = f.render();
  const nested = event({ target: {}, currentTarget: f.dialog }); tree.props.onCancel(nested);
  assert.equal(nested.defaultPrevented, false);
  const pointer = path => event({ currentTarget: f.dialog, target: {}, nativeEvent: { composedPath: () => path } });
  tree.props.onPointerDownCapture(pointer([{}, f.panel])); assert.equal(f.closes, 0);
  tree.props.onPointerDownCapture(event({ currentTarget: f.dialog, target: { inside: true }, nativeEvent: { composedPath: () => [] } })); assert.equal(f.closes, 0);
  const outside = pointer([{}]); tree.props.onPointerDownCapture(outside);
  assert.equal(outside.defaultPrevented, true); assert.equal(f.closes, 1);
  const cancel = event({ target: f.dialog, currentTarget: f.dialog }); tree.props.onCancel(cancel);
  assert.equal(cancel.defaultPrevented, true); assert.equal(f.closes, 2);
  f.cleanup();
});

test('cleanup closes inner dialogs before outer/candidate and safely restores focus with self-clearing listeners', async () => {
  const f = await fixture(); f.render();
  f.setInner([{ close() { f.events.push('inner-close'); } }]);
  f.cleanup();
  assert.deepEqual(f.events.filter(item => typeof item === 'string'), ['show', 'inner-close', 'close', 'dispose', 'mark', 'focus']);
  assert.equal(f.disposed, true); assert.equal(f.windowListeners.size, 0);
  assert.equal(f.trigger.attrs['data-octo-restored-focus'], '');
  f.triggerListeners.get('pointerdown')();
  assert.equal(f.triggerListeners.size, 0);
  assert.equal(f.trigger.attrs['data-octo-restored-focus'], undefined);
});

test('detached trigger is never focused; mount failure closes native dialog', async () => {
  const f = await fixture({ detached: true }); f.render(); f.cleanup();
  assert.equal(f.events.includes('focus'), false); assert.equal(f.triggerListeners.size, 0);
  const failed = await fixture({ mountFails: true });
  assert.throws(() => failed.render(), /invalid options/);
  assert.equal(failed.events.at(-1), 'close');
});

test('focus suppression survives removal of modal styles and restores trigger declarations on interaction', async () => {
  const f = await fixture(); f.render(); f.cleanup();
  assert.equal(f.trigger.style.getPropertyValue('outline'), 'none');
  assert.equal(f.trigger.style.getPropertyPriority('outline'), 'important');
  assert.equal(f.trigger.style.getPropertyValue('box-shadow'), 'none');
  f.triggerListeners.get('blur')();
  assert.equal(f.trigger.style.getPropertyValue('outline'), '2px solid red');
  assert.equal(f.trigger.style.getPropertyPriority('outline'), '');
  assert.equal(f.trigger.style.getPropertyPriority('box-shadow'), 'important');
});

test('window fallback respects dialog ownership and older modal cleanup never steals newer modal focus', async () => {
  const listeners = new Set(), active = { current: null };
  const sharedView = { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) };
  const a = await fixture({ sharedView, activeDialog: active }), b = await fixture({ sharedView, activeDialog: active });
  a.render(); b.render(); active.current = b.dialog;
  const key = event({ composedPath: () => [b.panel, b.dialog] });
  for (const listener of listeners) listener(key);
  assert.equal(a.closes, 0); assert.equal(b.closes, 1);
  const elsewhere = event({ composedPath: () => [{}] });
  for (const listener of listeners) listener(elsewhere);
  assert.equal(elsewhere.defaultPrevented, false);
  a.cleanup();
  assert.equal(a.events.includes('focus'), false);
  assert.equal(listeners.size, 1);
  active.current = null; b.cleanup();
  assert.equal(listeners.size, 0);
});

test('cleanup completes all release steps even when inner close, outer close or dispose throws', async () => {
  for (const failure of ['inner', 'outer', 'dispose']) {
    const f = await fixture({ closeFails: failure === 'outer', disposeFails: failure === 'dispose' }); f.render();
    f.setInner([{ close() { f.events.push('inner-close'); if (failure === 'inner') throw Error('inner failed'); } }]);
    assert.throws(() => f.cleanup(), /failed|cleanup/i);
    assert.equal(f.disposed, true);
    assert.ok(f.events.includes('close'));
    assert.ok(f.events.includes('focus'));
    assert.equal(f.windowListeners.size, 0);
    f.triggerListeners.get('blur')?.();
  }
});

test('closing and reopening preserves one mounted candidate until final disposal', async () => {
  const f = await fixture(); f.render({ open: true, options: { page: 'model' } });
  f.setInner([{ close() { f.events.push('park-inner-close'); } }]);
  const closed = f.render({ open: false });
  assert.equal(f.dialog.open, false);
  assert.equal(f.disposed, false);
  assert.equal(f.events.filter(item => Array.isArray(item) && item[0] === 'mount').length, 1);
  assert.equal(f.events.filter(item => Array.isArray(item) && item[0] === 'visible').at(-1)[2], false);
  const key = event(); closed.props.onKeyDown(key);
  assert.equal(key.defaultPrevented, false); assert.equal(f.closes, 0);
  closed.props.onCancel(event({ target: f.dialog, currentTarget: f.dialog }));
  assert.equal(f.closes, 0);
  f.setInner([]); f.render({ open: true });
  assert.equal(f.dialog.open, true);
  assert.equal(f.events.filter(item => Array.isArray(item) && item[0] === 'mount').length, 1);
  assert.equal(f.events.filter(item => Array.isArray(item) && item[0] === 'visible').at(-1)[2], true);
  f.cleanup(); assert.equal(f.disposed, true);
});

test('repeated programmatic reopen restores the original trigger styles after one interaction', async () => {
  const f = await fixture();
  f.render({ open: true }); f.render({ open: false });
  f.render({ open: true }); f.render({ open: false });
  f.triggerListeners.get('blur')();
  assert.equal(f.trigger.style.getPropertyValue('outline'), '2px solid red');
  assert.equal(f.trigger.style.getPropertyPriority('outline'), '');
  f.cleanup();
});

test('initially closed modal allocates no candidate and lazily mounts on first opening', async () => {
  const f = await fixture(); f.render({ open: false });
  assert.equal(f.events.some(item => item === 'show' || Array.isArray(item) && item[0] === 'mount'), false);
  f.render({ open: true });
  assert.equal(f.events.filter(item => Array.isArray(item) && item[0] === 'mount').length, 1);
  f.render({ open: false }); f.cleanup();
  assert.equal(f.events.filter(item => item === 'dispose').length, 1);
});
