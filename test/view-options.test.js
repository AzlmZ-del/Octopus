import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const start = client.indexOf('function I$({searchTerm:');
const end = client.indexOf('var L$,R$,z$', start);
assert.ok(start > 0 && end > start);
function fixture(kind = 'view') {
  const slots = [], pending = [], listeners = new Map(); let cursor = 0;
  const doc = { addEventListener(type, fn, capture) { assert.equal(capture, true); listeners.set(type, fn); }, removeEventListener(type, fn, capture) { assert.equal(capture, true); if (listeners.get(type) === fn) listeners.delete(type); } };
  const React = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], value => { slots[index] = value; }]; },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useEffect(fn, deps) { const index = cursor++, old = slots[index]; if (!old || deps.some((v, i) => v !== old.deps[i])) { slots[index] = { deps }; pending.push(() => { old?.cleanup?.(); slots[index].cleanup = fn(); }); } },
  };
  const node = (type, props) => ({ type, ...props });
  const helperStart = client.indexOf('function useOctopusToolbarPopover(');
  const logStart = client.indexOf('function OctopusLogActions({');
  const logEnd = client.indexOf('\nfunction x2e(', logStart);
  const component = kind === 'log' ? client.slice(logStart, logEnd) : client.slice(start, end);
  const render = runInNewContext(client.slice(helperStart, start) + component + (kind === 'log' ? ';OctopusLogActions' : ';I$'), {
    I9: { ...React, useMemo: fn => fn(), useId: () => 'log-filter' }, R9: { jsx: node, jsxs: node },
    useOctoLogActionCopy: () => new Proxy({}, { get: (_, key) => key }),
    i1e: () => ({ logs: [] }), n1e: () => ({ isPending: false }),
    octoDescribeLogs: () => [], octoLogOptions: () => [['1', 'Channel One']], dy: 'delete-icon', hA: 'button',
    L$: React, R$: { jsx: node, jsxs: node }, document: doc,
    useOctopusSearchShortcut() {},
    $g: () => key => key, G: (...s) => s.join(' '), gA: value => value.className,
    q1: 'tooltip', J1: 'tooltip-trigger', OctopusCardTooltipContent: 'tooltip-content',
    LWe: 'popover', RWe: 'popover-trigger', zWe: 'popover-content',
    T$: 'create-dialog', E$: 'create-trigger', O$: 'portal', D$: 'dialog',
    oy: 'search-icon', fy: 'close-icon', bse: 'options-icon', xoe: 'grid-icon', woe: 'list-icon', iy: 'add-icon',
  });
  const root = { activeElement: null };
  const trigger = { ownerDocument: doc, focusCalls: 0, blurCalls: 0, contains: target => target === trigger, getRootNode: () => root, focus() { this.focusCalls++; root.activeElement = this; }, blur() { this.blurCalls++; root.activeElement = null; } };
  const child = {}, content = { contains: target => target === content || target === child };
  function find(tree, match) { if (!tree || typeof tree !== 'object') return; if (match(tree)) return tree; for (const c of [].concat(tree.children || [])) { const n = find(c, match); if (n) return n; } }
  const f = {
    listeners, root, trigger, content, child,
    filters: { query: '', channels: [], groups: [], statuses: [], order: 'newest', labels: { channel: {}, group: {} } },
    tree() { cursor = 0; const tree = render(kind === 'log' ? { filters: f.filters, onChange: update => { f.filters = update(f.filters); }, channels: [], groups: [] } : { searchTerm: '', onSearchTermChange() {}, layout: 'grid', onLayoutChange() {}, sortOptions: [], filterOptions: [], onSortChange() {}, onFilterChange() {} });
      f.treeValue = tree;
      f.popover = find(tree, n => n.type === 'popover'); f.panel = find(tree, n => n.type === 'popover-content'); f.button = find(tree, n => n['aria-label'] === (kind === 'log' ? 'filter' : 'popover.ariaLabel'));
      f.find = predicate => find(f.treeValue, predicate);
      f.button.ref.current = trigger; f.panel.ref.current = content;
      for (const effect of pending.splice(0)) effect(); return tree;
    },
    open(keyboard = false) { f.tree(); if (keyboard) f.button.onKeyDown({ key: 'Enter' }); else f.button.onPointerDown({}); f.popover.onOpenChange(true); f.tree(); },
    closeFocus() { let prevented = false; f.panel.onCloseAutoFocus({ preventDefault() { prevented = true; } }); assert.equal(prevented, true); },
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
  };
  f.tree(); return f;
}

for (const kind of ['view', 'log']) {
test(`${kind}: outside pointer closes despite retargeting while composed-path panel and trigger clicks remain inside`, () => {
  const f = fixture(kind); f.open();
  assert.equal(f.popover.open, true);
  f.listeners.get('pointerdown')({ target: {}, composedPath: () => [f.child, f.content, {}] }); f.tree(); assert.equal(f.popover.open, true);
  f.listeners.get('pointerdown')({ target: {}, composedPath: () => [f.trigger, {}] }); f.tree(); assert.equal(f.popover.open, true);
  f.listeners.get('pointerdown')({ target: {}, composedPath: () => [{}, {}] }); f.tree(); assert.equal(f.popover.open, false);
  assert.equal(f.listeners.size, 0); f.closeFocus(); assert.equal(f.trigger.focusCalls, 0);
});

test('mouse close does not restore a focus ring or reopen tooltip', () => {
  const f = fixture(kind); f.open(); f.root.activeElement = f.trigger;
  let prevented = false; f.button.onFocus({ preventDefault() { prevented = true; } }); assert.equal(prevented, true);
  f.popover.onOpenChange(false); f.tree(); f.closeFocus();
  assert.equal(f.trigger.focusCalls, 0); assert.equal(f.trigger.blurCalls, 1);
});

test('keyboard Escape retains focus return, but Tab moving outside keeps its destination', () => {
  const f = fixture(kind); f.open(true);
  f.listeners.get('keydown')({ key: 'Escape' }); f.popover.onOpenChange(false); f.tree(); f.closeFocus(); assert.equal(f.trigger.focusCalls, 1);
  f.open(true); const destination = {}; f.root.activeElement = destination;
  f.listeners.get('keydown')({ key: 'Tab' }); f.listeners.get('focusin')({ target: destination, composedPath: () => [destination] }); f.tree();
  assert.equal(f.popover.open, false); f.closeFocus(); assert.equal(f.trigger.focusCalls, 1); assert.strictEqual(f.root.activeElement, destination);
});

test('keyboard focus hints remain allowed and all capture listeners unload', () => {
  const f = fixture(kind); f.open(true); let prevented = false;
  f.button.onFocus({ preventDefault() { prevented = true; } }); assert.equal(prevented, false);
  f.listeners.get('focusin')({ target: f.child, composedPath: () => [f.child, f.content] }); f.tree(); assert.equal(f.popover.open, true);
  assert.equal(f.listeners.size, 3); f.unmount(); assert.equal(f.listeners.size, 0);
});

test(`${kind}: retargeted internal Radix outside events are canceled but real outside events are allowed`, () => {
  const f = fixture(kind); f.open();
  for (const node of [f.content, f.trigger]) {
    let prevented = false;
    f.panel.onInteractOutside({ detail: { originalEvent: { target: {}, composedPath: () => [f.child, node] } }, preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
  }
  let prevented = false;
  f.panel.onInteractOutside({ detail: { originalEvent: { target: {}, composedPath: () => [{}] } }, preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
});
}

test('log channel multi-selection survives an internal click and closes only on outside interaction', () => {
  const f = fixture('log'); f.open();
  f.listeners.get('pointerdown')({ target: {}, composedPath: () => [f.child, f.content] });
  f.find(n => n.type === 'button' && n.children === 'Channel One').onClick(); f.tree();
  assert.deepEqual(Array.from(f.filters.channels), ['1']); assert.equal(f.popover.open, true);
  assert.equal(f.find(n => n.type === 'button' && n.children === 'Channel One')['aria-pressed'], true);
  f.listeners.get('pointerdown')({ target: {}, composedPath: () => [{}] }); f.tree();
  assert.equal(f.popover.open, false); assert.deepEqual(Array.from(f.filters.channels), ['1']);
});
