import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createContext, SourceTextModule, SyntheticModule } from 'node:vm';
import ts from 'typescript';

async function fixture({ reduced = false } = {}) {
  let cursor = 0, pending = [], now = 1000, nextId = 0;
  const slots = [], timers = new Map(), frames = new Map(), layers = [], animations = [];
  const context2d = { scale() {}, measureText: () => ({ width: 20 }), fillText() {}, getImageData: () => ({ data: new Uint8ClampedArray(10000).fill(255) }), clearRect() {}, fillRect() {} };
  const view = {
    document: { hidden: false }, devicePixelRatio: 1,
    getComputedStyle: () => ({ color: 'red', font: 'bold 10px sans-serif', fontSize: '10px', lineHeight: '14px' }),
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame(fn) { const id = ++nextId; frames.set(id, fn); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  const doc = { defaultView: view, createElement(tag) {
    const node = { style: {}, setAttribute() {}, appendChild() {}, removed: false, remove() { this.removed = true; }, getContext: () => context2d,
      animate(_keyframes, options) { const animation = { options, canceled: false, finished: new Promise(() => {}), cancel() { this.canceled = true; } }; animations.push(animation); return animation; } };
    if (tag === 'span') layers.push(node);
    return node;
  } };
  const host = { ownerDocument: doc, appendChild() {} };
  const react = {
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = value; }]; },
    useEffect(fn, deps) { const i = cursor++; const old = slots[i]; if (!old || deps.some((v, j) => !Object.is(v, old.deps[j]))) pending.push(() => { old?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); },
  };
  const jsx = (type, props) => { if (props.ref) props.ref.current = host; return { type, props }; };
  const context = createContext({ Date: { now: () => now }, window: {
    setTimeout(fn, ms) { const id = ++nextId; timers.set(id, { fn, ms }); return id; }, clearTimeout(id) { timers.delete(id); },
  } });
  const imports = { react, 'react/jsx-runtime': { jsx, jsxs: jsx } };
  const source = readFileSync(new URL('../src/components/modules/channel/Spend.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(name => { const values = imports[name]; assert.ok(values, `Unexpected runtime dependency ${name}`); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  const render = (component, props) => { cursor = 0; return module.namespace[component](props); };
  return {
    timers, frames, layers, animations,
    commit(component, props) { render(component, props); while (pending.length) pending.shift()(); return render(component, props); },
    time(value) { now = value; },
    expire() { const [id, timer] = timers.entries().next().value; timers.delete(id); timer.fn(); return timer.ms; },
    frame(value) { const queued = [...frames]; frames.clear(); for (const [, fn] of queued) fn(value); },
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
  };
}
const text = tree => tree.props.children.props.children;
const balance = (event, amount = '1.25', at = 1000) => ({ usage_event: event, usage_at: at, single_usage: amount });

test('local spend uses a baseline, positive deltas and independent events without replaying polls', async () => {
  const f = await fixture(); const render = amount => f.commit('LocalSpend', { amount });
  assert.equal(render(100).props.balance, null);
  let tree = render(101.25); const first = tree.props.balance;
  assert.equal(tree.props.prefix, '+'); assert.equal(first.single_usage, '1.25'); assert.equal(first.usage_at, 1000);
  assert.equal(render(101.25).props.balance, first);
  f.time(2000); const next = render(102.5).props.balance;
  assert.ok(next.usage_event > first.usage_event); assert.equal(next.single_usage, '1.25');
  assert.equal(render(0).props.balance, null);
  assert.equal(render(.5).props.balance.single_usage, '0.5');
  assert.equal(render(undefined).props.balance, null); assert.equal(render(500).props.balance, null);
  f.unmount();
});

test('single spend expires, replaces immediately, does not replay and cleans particles on unmount', async () => {
  const f = await fixture(); let state = balance(1);
  const render = () => f.commit('SingleSpend', { balance: state, label: 'Single spending' });
  let tree = render(); assert.equal(text(tree), '-1.25'); assert.equal(tree.props['aria-label'], 'Single spending');
  assert.equal(f.timers.size, 1); render(); assert.equal(f.timers.size, 1);
  f.time(2000); state = balance(2, '2.50', 2000);
  assert.equal(text(render()), '-2.50'); assert.equal(f.layers.length, 1); assert.equal(f.frames.size, 1);
  assert.equal(f.expire(), 5000); assert.equal(text(render()), null); assert.equal(f.layers.length, 2);
  assert.equal(text(render()), null); assert.equal(f.timers.size, 0);
  f.frame(0); assert.ok(f.frames.size > 0); f.frame(560);
  assert.ok(f.layers.every(layer => layer.removed)); assert.equal(f.frames.size, 0);
  state = balance(3, '3', 2000); render(); state = balance(4, '4', 2000); render();
  assert.equal(f.timers.size, 1); assert.equal(f.frames.size, 1);
  f.unmount(); assert.equal(f.timers.size, 0); assert.equal(f.frames.size, 0);
  assert.ok(f.layers.every(layer => layer.removed));
});

test('reduced motion fades for 140ms, caps overlapping exits at three and cancels all on cleanup', async () => {
  const f = await fixture({ reduced: true });
  for (let event = 1; event <= 5; event++) f.commit('SingleSpend', { balance: balance(event), prefix: '+' });
  assert.equal(f.animations.length, 4); assert.equal(f.animations[0].canceled, true);
  assert.ok(f.animations.every(animation => animation.options.duration === 140));
  assert.equal(f.layers[0].textContent, '+1.25');
  assert.equal(f.animations.filter(animation => !animation.canceled).length, 3);
  f.unmount(); assert.ok(f.animations.every(animation => animation.canceled)); assert.equal(f.timers.size, 0);
});

test('missing, zero, invalid and expired spending never create hints or timers', async () => {
  const f = await fixture();
  for (const state of [undefined, balance(0), balance(1, '0'), balance(1, 'NaN'), balance(1, '1', NaN), balance(1, '1', -5000)]) {
    assert.equal(text(f.commit('SingleSpend', { balance: state })), null);
    assert.equal(f.timers.size, 0);
  }
  f.unmount();
});
