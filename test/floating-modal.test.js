import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

test('Octopus registers in sidebar.footer.action as a floating modal instead of conversation.view', () => {
  const applyStart = client.indexOf('return e.mount=p4e,e.preload=octoPreloadHome,e})({});');
  assert.ok(applyStart > 0);
  const hostSection = client.slice(applyStart);
  assert.equal(hostSection.includes("conversation.view"), false, 'conversation.view registration removed');
  assert.equal(hostSection.includes('expandConversationArea'), false, 'composer hiding hack removed');
  assert.ok(hostSection.includes("ctx.slots.inject('sidebar.footer.action'"));
  assert.ok(hostSection.includes('octo-floating-overlay'));
  assert.ok(hostSection.includes('octo-floating-window'));
  assert.ok(client.includes('octo-modal-close'), 'R2e header renders in-panel close button when onClose is provided');
});

const hasInnerStart = client.indexOf('function hasInnerOctopusOverlay(');
const hasInnerEnd = client.indexOf('function createFloatingModal(', hasInnerStart);
const hasInner = runInNewContext(client.slice(hasInnerStart, hasInnerEnd) + ';hasInnerOctopusOverlay');

function escapeFixture({ nestedHost = false, trigger = null, host = null, lifecycle = [] } = {}) {
  const start = client.indexOf('function createFloatingModal(');
  const end = client.indexOf('function createSidebarLauncher(', start);
  assert.ok(start >= 0 && end > start);
  const effects = [], refs = [], listeners = new Map();
  let closed = 0, innerOverlay = false;
  const createModal = runInNewContext(client.slice(start, end) + ';createFloatingModal', {
    React: {
      useRef(value) { const ref = { current: value }; refs.push(ref); return ref; },
      useEffect(effect) { effects.push(effect); },
      useCallback(callback) { return callback; },
    },
    h: (type, props, ...children) => ({ type, props, children }),
    readHost: () => ({ locale: 'en' }),
    OctopusApp: { mount: () => { lifecycle.push('mount'); return { update() {}, unmount() { lifecycle.push('unmount'); } }; } },
    MutationObserver: class { observe() {} disconnect() {} },
    document: { body: {} },
    hasInnerOctopusOverlay: nestedHost ? hasInner : () => innerOverlay,
    window: {
      addEventListener(type, handler) { listeners.set(type, handler); },
      removeEventListener(type, handler) { assert.equal(listeners.get(type), handler); listeners.delete(type); },
    },
  });
  const modal = createModal({ get: () => null })({ onClose: () => closed++, triggerRef: { current: trigger } });
  refs[0].current = host || {};
  const nativeDialog = { open: false, showModal() { assert.equal(this.open, false); this.open = true; lifecycle.push('showModal'); }, close() { this.open = false; lifecycle.push('close'); } };
  modal.props.ref.current = nativeDialog;
  const cleanup = effects.map(effect => effect()).filter(Boolean);
  return {
    modal, refs, listeners, nativeDialog, lifecycle,
    get closed() { return closed; },
    setInner(value) { innerOverlay = value; },
    cleanup() { cleanup.forEach(dispose => dispose()); },
  };
}

test('outer window enters native modal mode and closes dialogs before parking the cached app', () => {
  const lifecycle = [];
  const inner = { close() { lifecycle.push('inner-close'); } };
  const host = { firstElementChild: { shadowRoot: { querySelectorAll: () => [inner] } } };
  const f = escapeFixture({ host, lifecycle });
  assert.equal(f.modal.type, 'dialog');
  assert.equal(f.nativeDialog.open, true);
  assert.deepEqual(lifecycle, ['showModal', 'mount']);
  f.cleanup();
  assert.equal(f.nativeDialog.open, false);
  assert.deepEqual(lifecycle, ['showModal', 'mount', 'inner-close', 'close', 'unmount']);
});

test('native cancel respects inner overlays and leaves inner cancel events untouched', () => {
  const f = escapeFixture();
  const cancel = () => ({ target: f.nativeDialog, currentTarget: f.nativeDialog, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } });
  f.setInner(true);
  const blocked = cancel(); f.modal.props.onCancel(blocked);
  assert.equal(blocked.prevented, true); assert.equal(f.closed, 0);
  const inner = cancel(); inner.target = {};
  f.modal.props.onCancel(inner); assert.equal(inner.prevented, false); assert.equal(inner.stopped, false);
  f.setInner(false);
  const outer = cancel(); f.modal.props.onCancel(outer);
  assert.equal(outer.prevented, true); assert.equal(f.closed, 1);
  f.cleanup();
});

test('native dialog resets browser dimensions and avoids a second backdrop', () => {
  const css = client.match(/\.octo-floating-overlay\{[^}]+\}/)?.[0];
  for (const rule of ['width:100%', 'height:100%', 'max-width:none', 'max-height:none', 'margin:0', 'border:0']) assert.ok(css.includes(rule), rule);
  assert.ok(client.includes('.octo-floating-overlay::backdrop{background:transparent}'));
  assert.ok(client.includes('.octo-floating-overlay:not([open]){display:none}'));
});

test('closing restores launcher focus with its focus ring suppressed before focusing', () => {
  const attributes = new Map();
  let focused = 0;
  const trigger = {
    isConnected: true,
    setAttribute(name, value) { attributes.set(name, value); },
    focus(options) {
      assert.equal(attributes.get('data-octo-restored-focus'), '');
      assert.equal(options.preventScroll, true);
      focused++;
    },
  };
  const f = escapeFixture({ trigger });
  assert.equal(focused, 0);
  f.cleanup();
  assert.equal(focused, 1);
  assert.equal(f.listeners.size, 0);
  assert.ok(client.includes('.octo-footer-entry[data-octo-restored-focus]:focus{outline:none!important;box-shadow:none!important}'));
});

test('closing does not restore focus to a detached launcher', () => {
  const trigger = {
    isConnected: false,
    setAttribute() { assert.fail('detached launcher must not be changed'); },
    focus() { assert.fail('detached launcher must not be focused'); },
  };
  escapeFixture({ trigger }).cleanup();
});

test('launcher clears restored-focus suppression on keyboard, pointer and blur events', () => {
  const start = client.indexOf('function createSidebarLauncher(');
  const end = client.indexOf('function createPanel(', start);
  const launcher = runInNewContext(client.slice(start, end) + ';createSidebarLauncher', {
    createFloatingModal: () => 'modal',
    React: { useState: () => [false, () => {}], useRef: () => ({ current: null }), useEffect() {} },
    h: (type, props) => ({ type, props }),
    OctopusIcon: 'icon', createPortal: null,
  })({}, () => 'Octopus');
  for (const wide of [true, false]) {
    const button = launcher({ wide });
    for (const event of ['onKeyDown', 'onPointerDown', 'onBlur']) {
      const attributes = new Map([['data-octo-restored-focus', '']]);
      button.props[event]({ currentTarget: { removeAttribute: name => attributes.delete(name) } });
      assert.equal(attributes.has('data-octo-restored-focus'), false, event);
    }
  }
});

test('outside dismissal includes all backdrop edges and descendants despite event retargeting', () => {
  for (const targetKind of ['backdrop', 'edge-child', 'retargeted']) {
    const f = escapeFixture();
    const panel = { contains: () => false }, overlay = { firstElementChild: panel };
    const target = targetKind === 'backdrop' ? overlay : {};
    const event = { target, currentTarget: overlay, nativeEvent: { composedPath: () => [target, overlay] }, prevented: false, stopped: false,
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    (f.modal.props.onPointerDownCapture ?? f.modal.props.onPointerDown)(event);
    assert.equal(f.closed, 1, targetKind);
    assert.equal(event.prevented, true); assert.equal(event.stopped, true);
    f.cleanup();
  }
});

test('inside clicks and nested dialogs never dismiss the outer window', () => {
  const f = escapeFixture(), inside = {}, panel = { contains: target => target === inside }, overlay = { firstElementChild: panel };
  for (const event of [
    { target: inside, currentTarget: overlay, nativeEvent: { composedPath: () => [inside, panel, overlay] } },
    { target: {}, currentTarget: overlay, nativeEvent: { composedPath: () => [inside, panel, overlay] } },
  ]) {
    event.preventDefault = () => assert.fail('inside clicks stay usable');
    event.stopPropagation = () => assert.fail('inside handlers must receive their events');
    (f.modal.props.onPointerDownCapture ?? f.modal.props.onPointerDown)(event);
  }
  assert.equal(f.closed, 0); f.cleanup();
});

test('desktop backdrop opts out of native drag hit testing across its full surface', () => {
  const css = client.match(/\.octo-floating-overlay\{[^}]+\}/)?.[0];
  assert.match(css, /-webkit-app-region:\s*no-drag/);
});

function keyEvent(key = 'Escape', prevented = false) {
  return {
    key, defaultPrevented: prevented, propagationStopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.propagationStopped = true; },
  };
}

test('Escape on the main plugin surface closes directly even when propagation is stopped', () => {
  const f = escapeFixture(), event = keyEvent();
  f.modal.props.onKeyDown(event);
  assert.equal(f.closed, 1);
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.propagationStopped, true);
  f.listeners.get('keydown')(event);
  assert.equal(f.closed, 1, 'the same Escape must not close twice');
  f.cleanup();
});

test('inner overlays and handled Escape retain priority over closing the plugin', () => {
  const f = escapeFixture();
  f.setInner(true);
  f.modal.props.onKeyDown(keyEvent());
  assert.equal(f.closed, 0);
  f.setInner(false);
  f.modal.props.onKeyDown(keyEvent('Escape', true));
  f.modal.props.onKeyDown(keyEvent('Enter'));
  assert.equal(f.closed, 0);
  f.modal.props.onKeyDown(keyEvent());
  assert.equal(f.closed, 1);
  f.cleanup();
});

test('window Escape fallback uses the current close callback and removes its listener', () => {
  const f = escapeFixture();
  let latest = 0;
  f.refs[1].current = () => latest++;
  f.listeners.get('keydown')(keyEvent());
  assert.equal(latest, 1);
  assert.equal(f.closed, 0);
  f.cleanup();
  assert.equal(f.listeners.size, 0);
});

test('the prepared app child shadow root blocks outer Escape until its dialog closes', () => {
  const f = escapeFixture({ nestedHost: true });
  let dialogOpen = true;
  const portal = {
    get childElementCount() { return dialogOpen ? 1 : 0; },
    querySelectorAll: () => dialogOpen ? [overlayNode({ state: 'open' })] : [],
  };
  const shadowRoot = { querySelector: selector => selector === '.octo-portal' ? portal : null };
  f.refs[0].current = { firstElementChild: { shadowRoot } };
  f.modal.props.onKeyDown(keyEvent());
  assert.equal(f.closed, 0, 'an edit dialog lives in the prepared app child');
  dialogOpen = false;
  f.modal.props.onKeyDown(keyEvent());
  assert.equal(f.closed, 1, 'a fresh Escape on the main page closes the plugin');
  f.cleanup();
});

function innerDialogFixture({ open = true, present = true } = {}) {
  const start = client.indexOf('function D$('), end = client.indexOf('function O$(', start);
  assert.ok(start >= 0 && end > start);
  const effects = [], refs = [], closes = [], listeners = new Map();
  let listboxOpen = false;
  const render = runInNewContext(client.slice(start, end) + ';D$', {
    w$: () => ({ setIsOpen: value => closes.push(value), isOpen: open, uniqueId: 'edit', triggerRef: { current: null } }),
    j$: {
      useRef(value) { const ref = { current: value }; refs.push(ref); return ref; },
      useEffect(effect) { effects.push(effect); },
      useCallback(callback) { return callback; },
    },
    M$: { jsx: (type, props) => ({ type, props }) }, Lh: { div: 'motion' }, G: (...parts) => parts.filter(Boolean).join(' '),
    Xt: () => ({ querySelector: selector => selector.includes('listbox') && listboxOpen ? {} : null }),
    Zt: () => null, jWe() {}, ym: () => [present],
    document: {
      addEventListener(type, handler) { listeners.set(type, handler); },
      removeEventListener(type, handler) { assert.equal(listeners.get(type), handler); listeners.delete(type); },
    },
  });
  const dialog = render({ children: null });
  const cleanups = effects.map(effect => effect()).filter(Boolean);
  return { dialog, closes, refs, listeners, setListbox(value) { listboxOpen = value; }, cleanup() { cleanups.forEach(fn => fn()); } };
}

test('Escape from an edit field reaches its dialog and is consumed before the outer plugin', () => {
  const inner = innerDialogFixture(), outer = escapeFixture(), event = keyEvent();
  inner.dialog.props.onKeyDown?.(event);
  assert.equal(inner.closes.length, 1, 'close the inner dialog before the host intercepts bubbling');
  assert.equal(event.defaultPrevented, true);
  outer.modal.props.onKeyDown(event);
  assert.equal(outer.closed, 0, 'the same Escape cannot close both levels');
  inner.listeners.get('keydown')(event);
  assert.equal(inner.closes.length, 1, 'document fallback must ignore an already handled Escape');
  inner.cleanup(); outer.cleanup();
});

test('inner document fallback consumes Escape and leaves listboxes and Tab handling alone', () => {
  const inner = innerDialogFixture(), handler = inner.listeners.get('keydown');
  const handled = keyEvent('Escape', true);
  handler(handled);
  inner.setListbox(true);
  const selectEvent = keyEvent();
  handler(selectEvent);
  assert.equal(selectEvent.defaultPrevented, false);
  assert.equal(inner.closes.length, 0);
  inner.setListbox(false);
  handler(keyEvent('Tab'));
  const event = keyEvent();
  handler(event);
  assert.equal(inner.closes.length, 1);
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.propagationStopped, true);
  inner.cleanup();
  assert.equal(inner.listeners.size, 0);
});

test('a closed dialog stops consuming Escape while its exit node remains mounted', () => {
  const inner = innerDialogFixture({ open: false }), outer = escapeFixture();
  const event = keyEvent();
  inner.dialog.props.onKeyDown(event);
  assert.equal(event.defaultPrevented, false);
  assert.equal(inner.closes.length, 0);
  assert.equal(inner.listeners.size, 0, 'closed dialogs do not keep a document fallback');
  outer.modal.props.onKeyDown(event);
  assert.equal(outer.closed, 1);
  inner.cleanup(); outer.cleanup();
});

function overlayNode({ role = 'dialog', state, slot, child = null, parent = null } = {}) {
  return {
    getAttribute(name) { return ({ role, 'data-octo-dialog-state': state, 'data-state': state, 'data-slot': slot })[name] ?? null; },
    closest(selector) { return state === 'closed' || parent?.getAttribute('data-octo-dialog-state') === 'closed' ? this : null; },
    querySelector(selector) { return child; },
  };
}
function overlayHost(nodes, { tooltip = false } = {}) {
  const portal = { childElementCount: nodes.length, querySelectorAll: () => nodes };
  return { firstElementChild: { shadowRoot: {
    querySelector: selector => selector === '.octo-portal' ? portal : tooltip && selector === '[data-radix-popper-content-wrapper]' ? {} : null,
  } } };
}

test('a second Escape exits immediately with closed dialog nodes and a tooltip still present', () => {
  const outer = escapeFixture({ nestedHost: true });
  const closed = overlayNode({ state: 'closed' });
  outer.refs[0].current = overlayHost([closed, overlayNode({ role: null, child: closed })], { tooltip: true });
  assert.equal(hasInner(outer.refs[0].current), false);
  outer.modal.props.onKeyDown(keyEvent());
  assert.equal(outer.closed, 1);
  outer.cleanup();
});

test('two quick Escape presses close the editor then plugin before rerender or exit cleanup', () => {
  const inner = innerDialogFixture(), outer = escapeFixture({ nestedHost: true });
  const attributes = { 'data-octo-dialog-state': 'open' };
  const node = {
    setAttribute(name, value) { attributes[name] = value; },
    querySelector() { return null; },
    closest() { return attributes['data-octo-dialog-state'] === 'closed' ? this : null; },
  };
  inner.refs[0].current = node;
  outer.refs[0].current = overlayHost([node, overlayNode({ role: null, child: node })], { tooltip: true });
  const first = keyEvent();
  inner.dialog.props.onKeyDown(first);
  outer.modal.props.onKeyDown(first);
  assert.equal(inner.closes.length, 1);
  assert.equal(outer.closed, 0);
  assert.equal(attributes['data-octo-dialog-state'], 'closed');
  const second = keyEvent();
  inner.listeners.get('keydown')(second);
  assert.equal(second.defaultPrevented, false, 'the previous render callback must not swallow the next Escape');
  outer.modal.props.onKeyDown(second);
  assert.equal(inner.closes.length, 1);
  assert.equal(outer.closed, 1);
  inner.cleanup(); outer.cleanup();
});

test('live nested overlays still block Escape while closed menus and tooltip wrappers do not', () => {
  for (const role of ['dialog', 'alertdialog', 'listbox', 'menu']) {
    assert.equal(hasInner(overlayHost([overlayNode({ role, state: 'open' })])), true, role);
    assert.equal(hasInner(overlayHost([overlayNode({ role, state: 'closed' })])), false, role);
  }
  assert.equal(hasInner(overlayHost([overlayNode({ role: null, slot: 'popover-content', state: 'open' })])), true);
  assert.equal(hasInner(overlayHost([], { tooltip: true })), false);
});

test('an exiting editor with a retained open context no longer consumes Escape', () => {
  const inner = innerDialogFixture({ open: true, present: false });
  const outer = escapeFixture({ nestedHost: true }), event = keyEvent();
  assert.equal(inner.dialog.props['data-octo-dialog-state'], 'closed');
  assert.equal(inner.listeners.size, 0, 'presence exit must disable the retained document listener');
  inner.dialog.props.onKeyDown(event);
  assert.equal(event.defaultPrevented, false);
  outer.refs[0].current = overlayHost([overlayNode({ state: inner.dialog.props['data-octo-dialog-state'] })]);
  outer.modal.props.onKeyDown(event);
  assert.equal(outer.closed, 1);
  inner.cleanup(); outer.cleanup();
});

function dialogProviderFixture() {
  const start = client.indexOf('function PWe('), end = client.indexOf('function T$(', start);
  const hooks = [], pending = [];
  let cursor = 0, current = null, trigger = null;
  const root = { focusCalls: 0, attributes: {}, focus(options) { this.focusCalls++; this.options = options; current = this; }, setAttribute(name, value) { this.attributes[name] = value; } };
  const renderProvider = runInNewContext(client.slice(start, end) + ';PWe', {
    octoDialogTransition: {}, N$: { Provider: 'provider' }, Cte: 'transition',
    M$: { jsx: (type, props) => ({ type, props }) },
    j$: {
      useState(initial) { const index = cursor++; if (!hooks[index]) hooks[index] = { value: initial }; return [hooks[index].value, value => { hooks[index].value = value; }]; },
      useId() { cursor++; return 'editor'; },
      useRef(initial) { const index = cursor++; return hooks[index] ??= { current: initial }; },
      useMemo(factory) { cursor++; return factory(); },
      useLayoutEffect(effect, deps) {
        const index = cursor++, previous = hooks[index];
        if (!previous || deps.some((value, i) => value !== previous.deps[i])) pending.push(() => { previous?.cleanup?.(); hooks[index] = { deps, cleanup: effect() }; });
      },
    },
    Yt: () => root,
  });
  return {
    root,
    setTrigger(node) { trigger = node; },
    focus(node) { current = node; },
    get focused() { return current; },
    render() { cursor = 0; const tree = renderProvider({ children: null }); tree.props.value.triggerRef.current = trigger; pending.splice(0).forEach(effect => effect()); return tree.props.value; },
  };
}

test('closing an editor focuses the main page without reopening the edit tooltip', () => {
  const f = dialogProviderFixture();
  let tooltipOpen = false;
  const trigger = { isConnected: true, focus() { tooltipOpen = true; f.focus(this); } };
  f.setTrigger(trigger);
  let provider = f.render();
  assert.equal(f.root.focusCalls, 0, 'initial closed dialogs must not steal focus');
  provider.setIsOpen(true); provider = f.render();
  f.focus({ name: 'edit-input' });
  provider.setIsOpen(false); f.render();
  assert.equal(f.focused, f.root);
  assert.equal(tooltipOpen, false, 'programmatic return focus must not target the edit tooltip trigger');
  assert.equal(f.root.attributes.tabindex, '-1');
  assert.equal(f.root.options.preventScroll, true);
  const outer = escapeFixture(), event = keyEvent();
  outer.modal.props.onKeyDown(event);
  assert.equal(outer.closed, 1);
  outer.cleanup();
  f.render();
  assert.equal(f.root.focusCalls, 1, 'unrelated rerenders must not steal focus');
});

test('closing after cancellation or save falls back to the plugin root if its trigger disappeared', () => {
  const f = dialogProviderFixture();
  let provider = f.render();
  provider.setIsOpen(true); provider = f.render();
  f.setTrigger({ isConnected: false, focus() { throw Error('detached trigger'); } });
  f.focus({ name: 'edit-input' });
  provider.setIsOpen(false); f.render();
  assert.equal(f.focused, f.root);
  assert.equal(f.root.focusCalls, 1);
});

test('hasInnerOctopusOverlay protects inner dialogs, drawers, and popovers from closing the outer floating modal on Escape', () => {
  const fnStart = client.indexOf('function hasInnerOctopusOverlay(');
  const fnEnd = client.indexOf('function createFloatingModal(', fnStart);
  assert.ok(fnStart > 0 && fnEnd > fnStart);
  const hasInner = runInNewContext(client.slice(fnStart, fnEnd) + ';hasInnerOctopusOverlay');

  assert.equal(hasInner(null), false);
  assert.equal(hasInner({ shadowRoot: { querySelector: () => null } }), false);
  assert.equal(
    hasInner({
      shadowRoot: {
        querySelector: (sel) => (sel === 'dialog[open]' ? {} : null),
      },
    }),
    true,
  );
  assert.equal(
    hasInner({
      shadowRoot: {
        querySelector: (sel) => {
          if (sel === '.octo-portal') {
            return {
              childElementCount: 1,
              querySelectorAll: () => [overlayNode({ state: 'open' })],
            };
          }
          return null;
        },
      },
    }),
    true,
  );
  assert.equal(
    hasInner({
      shadowRoot: {
        querySelector: (sel) => {
          if (sel === '.octo-portal') {
            return { childElementCount: 1, querySelectorAll: () => [] };
          }
          return null;
        },
      },
    }),
    false,
    'non-modal toast container inside .octo-portal does not block Escape close',
  );
});
