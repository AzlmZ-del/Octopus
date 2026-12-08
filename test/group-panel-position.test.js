import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const source = client.slice(client.indexOf('function octoGroupPanelPlacement('), client.indexOf('function l8('));
const placement = runInNewContext(source + ';octoGroupPanelPlacement');
const bounds = { left: 64, top: 54, width: 1472, height: 948 };
const size = { width: 1472, height: 948 };
const card = { left: 234, top: 144, bottom: 240, width: 406 };
const plain = value => JSON.parse(JSON.stringify(value));

test('group members align with the card inside an offset floating window', () => {
  assert.deepEqual(plain(placement(card, bounds, size, 460)), {
    top: 186, left: 170, width: 406, maxHeight: 750, side: 'below',
  });
});

test('placement stays in local coordinates during shared window scale and movement', () => {
  const scale = 0.985;
  const transformedBounds = { left: 72, top: 62, width: size.width * scale, height: size.height * scale };
  const transformedCard = { left: 72 + 170 * scale, top: 62 + 90 * scale, bottom: 62 + 186 * scale, width: 406 * scale };
  const result = placement(transformedCard, transformedBounds, size, 460);
  for (const [key, expected] of Object.entries({ left: 170, top: 186, width: 406 })) {
    assert.ok(Math.abs(result[key] - expected) < 1e-8, `${key} must cancel the parent transform`);
  }
});

test('a panel opens upward near the container bottom instead of the browser bottom', () => {
  const result = placement({ ...card, top: 780, bottom: 876 }, bounds, size, 460);
  assert.equal(result.side, 'above');
  assert.equal(result.top, 266);
  assert.equal(result.maxHeight, 714);
});

test('short windows cap the panel to the larger available side without flipping repeatedly', () => {
  const smallBounds = { left: 64, top: 54, width: 600, height: 360 };
  const smallSize = { width: 600, height: 360 };
  const smallCard = { left: 84, top: 214, bottom: 294, width: 240 };
  const first = placement(smallCard, smallBounds, smallSize, 460);
  const next = placement(smallCard, smallBounds, smallSize, 460, first.side);
  assert.deepEqual(plain(first), { top: 12, left: 20, width: 240, maxHeight: 148, side: 'above' });
  assert.deepEqual(plain(next), plain(first));
});

function observeHarness() {
  const frames = new Map(), listeners = new Map(), published = [], observed = [];
  let sequence = 0, reads = 0, disconnected = false, resize;
  const root = {
    clientWidth: size.width, clientHeight: size.height,
    getBoundingClientRect() { reads++; return bounds; },
    addEventListener(type, handler) { listeners.set(`root:${type}`, handler); },
    removeEventListener(type, handler) { assert.equal(listeners.get(`root:${type}`), handler); listeners.delete(`root:${type}`); },
  };
  const anchor = { getBoundingClientRect() { reads++; return card; } };
  const inner = {};
  const panel = { scrollHeight: 460, offsetHeight: 462, contains: node => node === inner };
  const window = {
    addEventListener(type, handler) { listeners.set(`window:${type}`, handler); },
    removeEventListener(type, handler) { assert.equal(listeners.get(`window:${type}`), handler); listeners.delete(`window:${type}`); },
  };
  const observe = runInNewContext(source + ';octoObserveGroupPanel', {
    window,
    ResizeObserver: class {
      constructor(fn) { resize = fn; }
      observe(node) { observed.push(node); }
      disconnect() { disconnected = true; }
    },
    requestAnimationFrame(fn) { frames.set(++sequence, fn); return sequence; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  const stop = observe(anchor, panel, root, value => published.push(value));
  return { frames, listeners, published, observed, inner, stop,
    get reads() { return reads; }, get disconnected() { return disconnected; },
    resize() { resize([]); },
    flush() { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); },
  };
}

test('opening measures immediately and does not keep an animation-frame polling loop', () => {
  const h = observeHarness();
  assert.equal(h.published.length, 1);
  assert.equal(h.reads, 2);
  assert.equal(h.frames.size, 0);
  assert.equal(h.observed.length, 3);
  for (let i = 0; i < 40; i++) h.flush();
  assert.equal(h.reads, 2);
  h.stop();
});

test('resize and outer scroll are coalesced while member scrolling performs no measurements', () => {
  const h = observeHarness();
  const scroll = h.listeners.get('root:scroll');
  scroll({ type: 'scroll', target: h.inner });
  assert.equal(h.frames.size, 0);
  for (let i = 0; i < 20; i++) {
    scroll({ type: 'scroll', target: {} });
    h.resize();
    h.listeners.get('window:resize')();
  }
  assert.equal(h.frames.size, 1);
  h.flush();
  assert.equal(h.reads, 4);
  assert.equal(h.published.length, 1, 'unchanged geometry does not rerender the member tree');
  assert.equal(h.frames.size, 0);
  h.resize();
  h.stop();
  assert.equal(h.frames.size, 0);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.disconnected, true);
});

test('desktop panel mounts before measuring and uses the plugin root coordinate space', () => {
  const group = client.slice(client.indexOf('MQe=(0,A8.memo)'), client.indexOf('function PQe()'));
  assert.ok(group.includes('octoObserveGroupPanel(_.current,v.current,Yt(),S)'));
  assert.ok(group.includes('!d&&h&&(0,jQe.createPortal)'));
  assert.ok(group.includes('`absolute z-40 flex flex-col min-h-0 overflow-hidden'));
  assert.ok(group.includes('maxHeight:x?.maxHeight'));
  assert.ok(group.includes('h-101 min-h-0 shrink overflow-hidden'));
  assert.equal(group.includes('getBoundingClientRect'), false);
  assert.equal(group.includes('requestAnimationFrame'), false);
});
