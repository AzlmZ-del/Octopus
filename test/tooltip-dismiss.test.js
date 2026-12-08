import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

function eventTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, callback, options) { listeners.set(type, { callback, options }); },
    removeEventListener(type, callback) { if (listeners.get(type)?.callback === callback) listeners.delete(type); },
    fire(type, event = {}) { listeners.get(type)?.callback(event); },
  };
}

test('tooltip closes on a sibling scroller inside its shadow root and cleans up listeners', () => {
  const source = client.match(/hk\.useEffect\(\(\)=>\{if\(l\.trigger\)\{[\s\S]*?\}\},\[l\.trigger,d\]\)/)?.[0];
  assert.ok(source);
  const root = eventTarget(), window = eventTarget();
  let closed = 0, cleanup;
  const trigger = { getRootNode: () => root };
  runInNewContext(source, {
    hk: { useEffect: effect => { cleanup = effect(); } },
    l: { trigger }, d: () => closed++, window, document: eventTarget(), Node: Object, _k: fn => fn,
  });
  assert.ok(root.listeners.get('scroll'), 'listen inside the shadow root, where scroll does not cross its boundary');
  assert.equal(root.listeners.get('scroll').options.capture, true);
  root.fire('scroll', { target: { contains: () => false } });
  assert.equal(closed, 1, 'scrolling the list also dismisses the fixed toolbar tooltip');
  window.fire('scroll', { target: { contains: node => node === trigger } });
  assert.equal(closed, 2);
  cleanup();
  assert.equal(root.listeners.size + window.listeners.size, 0);
});

test('hover grace uses the real shadow target and still tracks leaving the plugin', () => {
  const source = client.match(/hk\.useEffect\(\(\)=>\{if\(o\)\{[\s\S]*?\}\},\[c,u,o,l,f\]\)/)?.[0];
  assert.ok(source);
  const document = eventTarget(), inside = {}, host = {};
  let closed = 0, cleared = 0, cleanup;
  runInNewContext(source, {
    hk: { useEffect: effect => { cleanup = effect(); } },
    c: { contains: node => node === inside },
    u: { contains: () => false }, o: [], l: () => closed++, f: () => cleared++,
    oye: point => point.x <= 10, document, _k: fn => fn,
  });
  document.fire('pointermove', { target: host, composedPath: () => [inside, host], clientX: 20, clientY: 0 });
  assert.equal(closed, 0, 'retargeting to the host must not dismiss a hint while its trigger is hovered');
  assert.equal(cleared, 1);
  document.fire('pointermove', { target: host, composedPath: () => [{}, host], clientX: 5, clientY: 0 });
  assert.equal(closed, 0, 'moving through the existing hover grace area keeps the hint readable');
  document.fire('pointermove', { target: host, composedPath: () => [{}, host], clientX: 20, clientY: 0 });
  assert.equal(closed, 1);
  document.fire('pointermove', { target: {}, clientX: 20, clientY: 0 });
  assert.equal(closed, 2, 'leaving the plugin still dismisses the hint');
  cleanup();
  assert.equal(document.listeners.size, 0);
});
