import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const start = client.indexOf('function useOctopusSearchShortcut(');
const end = client.indexOf('function useOctopusToolbarPopover(', start);
assert.ok(start > 0 && end > start);
function fixture() {
  const effects = [], listeners = new Map(), frames = new Map();
  let nextFrame = 0, page = 'channel', visible = true, overlays = [], connected = true;
  const doc = { addEventListener(name, fn, capture) { assert.equal(capture, true); listeners.set(name, fn); }, removeEventListener(name, fn, capture) { assert.equal(capture, true); assert.equal(listeners.get(name), fn); listeners.delete(name); } };
  const calls = { focus: 0, select: 0, expanded: 0 };
  const field = { ownerDocument: doc, get isConnected() { return connected; }, getRootNode: () => ({ querySelectorAll: () => overlays }), focus(options) { assert.equal(options.preventScroll, true); calls.focus++; }, select() { calls.select++; } };
  const input = { current: field };
  const scope = { document: doc, octoVisible: true, _y: { getState: () => ({ currentPage: page }) }, window: { requestAnimationFrame(fn) { frames.set(++nextFrame, fn); return nextFrame; }, cancelAnimationFrame(id) { frames.delete(id); } } };
  const hook = runInNewContext(client.slice(start, end) + ';useOctopusSearchShortcut', scope);
  hook({ useEffect: fn => effects.push(fn) }, input, value => { assert.equal(value, true); calls.expanded++; });
  const cleanup = effects[0]();
  return { calls, frames, listeners, input, cleanup,
    page(value) { page = value; }, visible(value) { visible = value; scope.octoVisible = visible; }, connected(value) { connected = value; }, overlays(value) { overlays = value; },
    press(overrides = {}) { const e = { key: 'f', ctrlKey: true, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...overrides }; listeners.get('keydown')(e); return e; },
    flush() { const work = [...frames.values()]; frames.clear(); work.forEach(fn => fn()); },
  };
}

test('Ctrl+F opens, focuses and selects page search on channel, group and log; repeat focuses again', () => {
  for (const page of ['channel', 'group', 'log']) {
    const f = fixture(); f.page(page);
    for (let i = 1; i <= 2; i++) { const e = f.press({ key: i === 1 ? 'f' : 'F' }); assert.equal(e.prevented, true); assert.equal(e.stopped, true); f.flush(); assert.equal(f.calls.focus, i); assert.equal(f.calls.select, i); }
    assert.equal(f.calls.expanded, 2); f.cleanup(); assert.equal(f.listeners.size, 0);
  }
});

test('hidden plugin, other pages, modifiers, composition and consumed keys retain their normal shortcuts', () => {
  const f = fixture();
  for (const page of ['home', 'model', 'probe', 'setting']) { f.page(page); assert.equal(f.press().prevented, false); }
  f.page('channel'); f.visible(false); assert.equal(f.press().prevented, false); f.visible(true);
  for (const extra of [{ ctrlKey: false }, { altKey: true }, { metaKey: true }, { shiftKey: true }, { isComposing: true }, { defaultPrevented: true }, { key: 'g' }]) assert.equal(f.press(extra).prevented, false);
  f.connected(false); assert.equal(f.press().prevented, false); f.connected(true);
  assert.equal(f.calls.expanded, 0); f.cleanup();
});

test('editing overlays keep their keyboard scope, while view options allow page search', () => {
  const f = fixture();
  const overlay = (popover, closed) => ({ matches: () => popover, closest: () => closed ? {} : null });
  f.overlays([overlay(false, false)]); assert.equal(f.press().prevented, false);
  f.overlays([overlay(true, false), overlay(false, true)]); assert.equal(f.press().prevented, true); f.flush(); assert.equal(f.calls.focus, 1);
  f.cleanup();
});

test('pending focus coalesces and is canceled on unmount or skipped after hiding or detachment', () => {
  const f = fixture(); f.press(); f.press(); assert.equal(f.frames.size, 1);
  f.visible(false); f.flush(); assert.equal(f.calls.focus, 0);
  f.visible(true); f.press(); f.connected(false); f.flush(); assert.equal(f.calls.focus, 0);
  f.connected(true); f.press(); f.cleanup(); assert.equal(f.frames.size, 0);
});

test('both shared channel/group toolbar and independent log toolbar install the search shortcut', () => {
  assert.ok(client.includes('useOctopusSearchShortcut(L$,m,p)'));
  assert.ok(client.includes('useOctopusSearchShortcut(I9, searchRef, setSearchOpen)'));
});
