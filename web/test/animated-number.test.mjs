import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createContext, SourceTextModule, SyntheticModule } from 'node:vm';
import ts from 'typescript';

async function fixture() {
  let cursor = 0, pending = [], stateWrites = 0, formatterCount = 0, reconnect = false;
  const slots = [], animations = [], element = { textContent: '' };
  let renderedText;
  const react = {
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { stateWrites++; slots[i] = value; }]; },
    useMemo(fn, deps) { const i = cursor++; if (!slots[i] || deps.some((v, j) => !Object.is(v, slots[i].deps[j]))) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useEffect(fn, deps) { const i = cursor++; const old = slots[i]; if (reconnect || !old || deps.some((v, j) => !Object.is(v, old.deps[j]))) pending.push(() => { old?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); },
  };
  react.useLayoutEffect = react.useEffect;
  const jsx = (type, props) => {
    if (props.ref) props.ref.current = element;
    const text = String(props.children ?? '');
    if (text !== renderedText) element.textContent = text;
    renderedText = text;
    return { type, props };
  };
  const context = createContext({ Intl: { NumberFormat: class extends Intl.NumberFormat { constructor(...args) { super(...args); formatterCount++; } } } });
  const imports = { react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'motion/react': { animate(from, to, options) { const animation = { from, to, options, stopped: false, stop() { this.stopped = true; } }; animations.push(animation); return animation; } } };
  const source = readFileSync(new URL('../src/components/common/AnimatedNumber.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(name => { const values = imports[name]; assert.ok(values, name); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  const render = props => { cursor = 0; return module.namespace.AnimatedNumber(props); };
  return {
    animations, element,
    commit(props) { render(props); while (pending.length) pending.shift()(); reconnect = false; return render(props); },
    disconnect() { for (const slot of slots) { slot?.cleanup?.(); if (slot?.cleanup) slot.cleanup = undefined; } reconnect = true; },
    writes: () => stateWrites, formatters: () => formatterCount,
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
  };
}

test('default number animates from zero, writes frames to the DOM and commits only the final value', async () => {
  const f = await fixture();
  assert.equal(f.commit({ value: '1,234.50' }).props.children, '0.00');
  const animation = f.animations[0];
  assert.equal(animation.from, 0); assert.equal(animation.to, 1234.5);
  assert.equal(animation.options.duration, .8); assert.equal(animation.options.ease, 'easeOut');
  const writes = f.writes(); animation.options.onUpdate(1000.25);
  assert.equal(f.element.textContent, '1,000.25'); assert.equal(f.writes(), writes);
  animation.options.onUpdate(1234.5); assert.equal(f.writes(), writes + 1);
  assert.equal(f.commit({ value: '1,234.50' }).props.children, '1,234.50');
  assert.equal(f.formatters(), 1);
  f.unmount(); assert.equal(animation.stopped, true);
});

test('updates-only first value, paused changes, resume and recovery from invalid input never replay', async () => {
  const f = await fixture();
  const props = { value: '1234.50', grouping: false, updatesOnly: true };
  assert.equal(f.commit(props).props.children, '1234.50'); assert.equal(f.animations.length, 0);
  f.commit({ ...props, value: '1235.50' }); const first = f.animations[0];
  first.options.onUpdate(1235); assert.equal(f.element.textContent, '1235.00');
  assert.equal(f.commit({ ...props, value: '1400.50', active: false }).props.children, '1400.50');
  assert.equal(first.stopped, true); assert.equal(f.animations.length, 1);
  f.commit({ ...props, value: '1500.50', active: false });
  assert.equal(f.commit({ ...props, value: '1500.50', active: true }).props.children, '1500.50');
  assert.equal(f.animations.length, 1);
  f.commit({ ...props, value: '1501.50' }); assert.equal(f.animations[1].from, 1500.5);
  assert.equal(f.commit({ ...props, value: '—' }).props.children, '—');
  assert.equal(f.animations[1].stopped, true);
  assert.equal(f.commit({ ...props, value: '1600.50' }).props.children, '1600.50');
  assert.equal(f.animations.length, 2);
  assert.equal(f.commit({ ...props, value: undefined }).props.children, '-');
  f.commit({ ...props, value: 1700 }); assert.equal(f.animations.length, 2);
  f.unmount();
});

test('active updates restart from the last frame and formatting changes reuse cached formatters', async () => {
  const f = await fixture(); const props = { value: 10, updatesOnly: true };
  f.commit(props); f.commit({ ...props, value: 20 });
  const first = f.animations[0]; first.options.onUpdate(15);
  f.commit({ ...props, value: 30, duration: 400 });
  assert.equal(first.stopped, true); assert.equal(f.animations[1].from, 15);
  assert.equal(f.animations[1].options.duration, .4); assert.equal(f.formatters(), 1);
  f.commit({ value: '30.00', grouping: false, updatesOnly: true }); assert.equal(f.formatters(), 2);
  f.unmount(); assert.ok(f.animations.every(animation => animation.stopped));
});

test('an interrupted animation adopts an equal target when formatting changes', async () => {
  const f = await fixture(); const props = { updatesOnly: true, grouping: false };
  f.commit({ ...props, value: 10 }); f.commit({ ...props, value: 20 });
  const animation = f.animations[0]; animation.options.onUpdate(15);
  assert.equal(f.element.textContent, '15');
  const tree = f.commit({ ...props, value: '15.00' });
  assert.equal(animation.stopped, true); assert.equal(f.animations.length, 1);
  assert.equal(tree.props.children, '15.00'); assert.equal(f.element.textContent, '15.00');
  f.commit({ ...props, value: '15.00' }); assert.equal(f.element.textContent, '15.00');
  f.unmount();
});

test('home numbers replay from zero on reveal but live updates continue from the current value', async () => {
  const f = await fixture(); const props = { value: 100, replayOnReveal: true };
  f.commit(props); f.animations[0].options.onUpdate(100); f.commit(props);
  f.commit({ ...props, value: 120 });
  assert.equal(f.animations[1].from, 100);
  f.animations[1].options.onUpdate(110);
  f.disconnect(); assert.equal(f.animations[1].stopped, true);
  assert.equal(f.commit({ ...props, value: 140 }).props.children, '0');
  assert.equal(f.animations[2].from, 0); assert.equal(f.animations[2].to, 140);
  f.animations[2].options.onUpdate(140); f.commit({ ...props, value: 140 });
  f.disconnect(); f.commit({ ...props, value: 140 });
  assert.equal(f.animations[3].from, 0); assert.equal(f.animations[3].to, 140);
  assert.equal(f.animations[3].options.duration, .8);
  f.unmount();
});

test('Activity effect teardown stops frames and reconnect adopts the latest target without replay', async () => {
  const f = await fixture(); const props = { value: 10, updatesOnly: true };
  f.commit(props); f.commit({ ...props, value: 20 });
  f.animations[0].options.onUpdate(15);
  f.disconnect(); assert.equal(f.animations[0].stopped, true);
  assert.equal(f.commit({ ...props, value: 30 }).props.children, '30');
  assert.equal(f.animations.length, 1);
  f.commit({ ...props, value: 40 }); assert.equal(f.animations[1].from, 30);
  f.unmount();
});
