import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, createContext } from 'node:vm';
import ts from 'typescript';

async function load() {
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/group-panel.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = new SourceTextModule(code, { context: createContext({}) });
  await module.link(() => { throw Error('Unexpected import'); }); await module.evaluate(); return module.namespace;
}
const plain = value => JSON.parse(JSON.stringify(value));
const bounds = { left: 64, top: 54, width: 1472, height: 948 };
const size = { width: 1472, height: 948 };
const cardRect = { left: 234, top: 144, bottom: 240, width: 406 };

test('placement uses local coordinates, cancels scale and flips against container bottom', async () => {
  const { groupPanelPlacement: place } = await load();
  assert.deepEqual(plain(place(cardRect, bounds, size, 460)), { top: 186, left: 170, width: 406, maxHeight: 750, side: 'below' });
  const sx = .985, sy = .97;
  const scaled = place({ left: 72 + 170 * sx, top: 62 + 90 * sy, bottom: 62 + 186 * sy, width: 406 * sx }, { left: 72, top: 62, width: size.width * sx, height: size.height * sy }, size, 460);
  for (const [key, value] of Object.entries({ left: 170, top: 186, width: 406 })) assert.ok(Math.abs(scaled[key] - value) < 1e-8);
  const above = place({ ...cardRect, top: 780, bottom: 876 }, bounds, size, 460);
  assert.equal(above.side, 'above'); assert.equal(above.top, 266); assert.equal(above.maxHeight, 714);
});

test('short windows cap the larger side with stable direction and clamp horizontal overflow', async () => {
  const { groupPanelPlacement: place } = await load();
  const b = { left: 64, top: 54, width: 600, height: 360 }, s = { width: 600, height: 360 };
  const c = { left: 84, top: 214, bottom: 294, width: 240 };
  const first = place(c, b, s, 460);
  assert.deepEqual(plain(first), { top: 12, left: 20, width: 240, maxHeight: 148, side: 'above' });
  assert.deepEqual(plain(place(c, b, s, 460, first.side)), plain(first));
  assert.equal(place({ ...c, left: 900 }, b, s, 460).left, 360);
});

async function fixture(fallback = false) {
  const { observeGroupPanel } = await load();
  const frames = new Map(), listeners = new Map(), published = [], observed = [];
  let sequence = 0, reads = 0, resize, disconnected = false;
  const scope = { addEventListener(type, fn) { listeners.set('scope:' + type, fn); }, removeEventListener(type, fn) { assert.equal(listeners.get('scope:' + type), fn); listeners.delete('scope:' + type); } };
  const view = { innerWidth: 1472, innerHeight: 948,
    requestAnimationFrame(fn) { frames.set(++sequence, fn); return sequence; }, cancelAnimationFrame(id) { frames.delete(id); },
    addEventListener(type, fn) { listeners.set('view:' + type, fn); }, removeEventListener(type, fn) { assert.equal(listeners.get('view:' + type), fn); listeners.delete('view:' + type); },
    ResizeObserver: class { constructor(fn) { resize = fn; } observe(node) { observed.push(node); } disconnect() { disconnected = true; } },
  };
  const ownerDocument = { defaultView: view };
  const root = { ownerDocument, clientWidth: size.width, clientHeight: size.height, getBoundingClientRect() { reads++; return bounds; } };
  const anchor = { ownerDocument, getRootNode: () => scope, getBoundingClientRect() { reads++; return cardRect; } };
  const inner = { nodeType: 1 }, panel = { scrollHeight: 460, offsetHeight: 462, contains: node => node === inner };
  const stop = observeGroupPanel(anchor, panel, fallback ? null : root, value => published.push(value));
  return { stop, frames, listeners, published, observed, resize: () => resize(), inner,
    get reads() { return reads; }, get disconnected() { return disconnected; },
    flush() { const batch = [...frames.values()]; frames.clear(); batch.forEach(fn => fn()); },
  };
}

test('opening measures immediately, observes root/card/panel, and never polls idle frames', async () => {
  const f = await fixture(); assert.equal(f.reads, 2); assert.equal(f.published.length, 1); assert.equal(f.frames.size, 0); assert.equal(f.observed.length, 3);
  for (let i = 0; i < 40; i++) f.flush(); assert.equal(f.reads, 2); f.stop();
});

test('ShadowRoot outer scrolling/resize coalesce, member scrolling is ignored, cleanup cancels late work', async () => {
  const f = await fixture(); const scroll = f.listeners.get('scope:scroll');
  scroll({ type: 'scroll', target: f.inner, composedPath: () => [f.inner] }); assert.equal(f.frames.size, 0);
  for (let i = 0; i < 20; i++) { scroll({ type: 'scroll', target: {}, composedPath: () => [{}] }); f.resize(); f.listeners.get('view:resize')(); }
  assert.equal(f.frames.size, 1); f.flush(); assert.equal(f.reads, 4); assert.equal(f.published.length, 1); assert.equal(f.frames.size, 0);
  f.resize(); const late = [...f.frames.values()]; f.stop();
  assert.equal(f.disconnected, true); assert.equal(f.frames.size, 0); assert.equal(f.listeners.size, 0);
  late.forEach(fn => fn()); scroll({ type: 'scroll', target: {} }); assert.equal(f.reads, 4); assert.equal(f.frames.size, 0);
});

test('standalone observer falls back to viewport coordinates without a provider', async () => {
  const f = await fixture(true); assert.equal(f.published[0].left, cardRect.left); assert.equal(f.published[0].top, cardRect.bottom); assert.equal(f.observed.length, 2); f.stop();
});
