import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture({ reduced = false } = {}) {
  let cursor = 0, now = 1000, pending = [], visible = null, replay = false;
  const slots = [], effects = [], animations = [], rowNodes = new Map(), styleReads = [];
  const container = {
    clientWidth: 800, scrollTop: 0,
    ownerDocument: { defaultView: {
      matchMedia: () => ({ matches: reduced }),
      getComputedStyle(node) { styleReads.push(node); return node.visual ?? { transform: 'none', opacity: '1' }; },
    } },
    querySelectorAll: () => Array.from(rowNodes.values()).filter(node => node.connected),
  };
  const effect = (fn, deps) => {
    const i = cursor++, old = effects[i];
    if (replay || !old || !deps || deps.some((value, j) => !Object.is(value, old.deps?.[j]))) {
      pending.push(() => { old?.cleanup?.(); effects[i] = { fn, deps, cleanup: fn() }; });
    }
  };
  const react = {
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
    useMemo(fn) { cursor++; return fn(); }, useCallback(fn) { cursor++; return fn; },
    useEffect: effect, useLayoutEffect: effect,
  };
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    '@tanstack/react-virtual': { useVirtualizer(options) {
      return {
        getVirtualItems: () => Array.from({ length: options.count }, (_, index) => ({ index, key: options.getItemKey(index), start: index * 120, size: 120 })).filter(row => !visible || visible.includes(String(row.key))),
        getTotalSize: () => options.count * 120, measureElement() {},
      };
    } },
  };
  const context = createContext({ Date: { now: () => now } });
  const source = readFileSync(new URL('../src/components/common/VirtualizedGrid.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(name => {
    const values = imports[name]; assert.ok(values, name);
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
  const arrivals = new Map();
  return {
    arrivals, animations, container, rowNodes, styleReads,
    time(value) { now = value; }, visible(keys) { visible = keys; },
    render(ids, enabled = true) {
      cursor = 0; pending = [];
      const tree = module.namespace.VirtualizedGrid({ items: ids.map(id => ({ id })), layout: 'list', columns: { default: 1 }, estimateItemHeight: 104,
        getItemKey: item => `log-${item.id}`, renderItem: item => jsx('card', { id: item.id }),
        getArrivalTime: enabled ? item => arrivals.get(item.id) : undefined });
      tree.props.children.props.ref.current = container;
      for (const node of rowNodes.values()) node.connected = false;
      for (const row of nodes(tree).filter(node => node.props?.['data-virtual-row'])) {
        const key = row.props['data-virtual-row'];
        let node = rowNodes.get(key);
        if (!node) {
          const inner = { animate(keyframes, options) {
            const animation = { key, keyframes, options, canceled: false, finished: new Promise(() => {}), cancel() { this.canceled = true; } };
            animations.push(animation); return animation;
          } };
          node = { dataset: { virtualRow: key }, firstElementChild: inner };
          rowNodes.set(key, node);
        }
        node.connected = true;
        assert.equal(row.props.style.transform, undefined, 'outer measured row keeps top positioning');
        assert.equal(row.props.children.props.className, 'grid', 'only the inner grid receives animations');
      }
      while (pending.length) pending.shift()();
      replay = false;
      return tree;
    },
    disconnect() { for (const entry of effects) { entry?.cleanup?.(); if (entry) entry.cleanup = undefined; } replay = true; },
  };
}
const plain = value => JSON.parse(JSON.stringify(value));

test('snapshots stay still; a fresh row unrolls downward while existing rows move to their new positions', async () => {
  const f = await fixture(); f.render([2, 1]); assert.equal(f.animations.length, 0);
  f.arrivals.set(3, 1000); f.time(1050); f.render([3, 2, 1]);
  assert.equal(f.animations.length, 3);
  const entering = f.animations.find(animation => animation.key === 'row-log-3');
  assert.deepEqual(plain(entering.keyframes), [{ clipPath: 'inset(0 0 100% 0 round 24px)' }, { clipPath: 'inset(0 0 0 0 round 24px)' }]);
  assert.equal(entering.options.duration, 400, 'fresh rows receive the full toast-like animation after delivery');
  assert.equal(entering.options.easing, 'ease');
  for (const animation of f.animations.filter(item => item !== entering)) {
    assert.deepEqual(plain(animation.keyframes), [{ clipPath: 'inset(0 0 0 0 round 24px)', transform: 'translateY(-120px)' }, { clipPath: 'inset(0 0 0 0 round 24px)', transform: 'translateY(0)' }]);
    assert.equal(animation.options.duration, 400);
    assert.equal(animation.options.easing, 'ease');
  }
  f.render([3, 2, 1]); assert.equal(f.animations.length, 3, 'status updates never restart entry');
  assert.ok(f.animations.every(animation => !animation.canceled), 'unchanged row positions preserve in-flight shifts');
  assert.equal(f.styleReads.length, 0, 'initial entry and ordinary updates need no computed style reads');
  f.disconnect(); assert.ok(f.animations.every(animation => animation.canceled));
});

test('successive arrivals preserve the in-flight reveal and both 2D and 3D visual offsets', async () => {
  const f = await fixture(); f.render([2, 1]); f.arrivals.set(3, 1000); f.render([3, 2, 1]);
  const running = [...f.animations];
  f.rowNodes.get('row-log-3').firstElementChild.visual = { transform: 'matrix(1, 0, 0, 1, 0, 0)', clipPath: 'inset(0px 0px 40% 0px round 24px)' };
  f.rowNodes.get('row-log-2').firstElementChild.visual = { transform: 'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -45, 0, 1)', opacity: '1' };
  f.time(1050); f.arrivals.set(4, 1050); f.render([4, 3, 2, 1]);
  assert.ok(running.every(animation => animation.canceled));
  assert.equal(f.styleReads.length, 3);
  const replacements = f.animations.slice(3);
  assert.deepEqual(plain(replacements.find(animation => animation.key === 'row-log-3').keyframes), [
    { clipPath: 'inset(0px 0px 40% 0px round 24px)', transform: 'translateY(-120px)' }, { clipPath: 'inset(0 0 0 0 round 24px)', transform: 'translateY(0)' },
  ]);
  assert.deepEqual(plain(replacements.find(animation => animation.key === 'row-log-2').keyframes), [
    { clipPath: 'inset(0 0 0 0 round 24px)', transform: 'translateY(-165px)' }, { clipPath: 'inset(0 0 0 0 round 24px)', transform: 'translateY(0)' },
  ]);
  assert.deepEqual(plain(replacements.find(animation => animation.key === 'row-log-4').keyframes)[0], { clipPath: 'inset(0 0 100% 0 round 24px)' });
  const count = f.animations.length; f.render([4, 3, 2, 1]);
  assert.equal(f.animations.length, count); assert.equal(f.styleReads.length, 3);
  f.disconnect(); assert.ok(f.animations.every(animation => animation.canceled));
});

test('expired arrivals and consumers without arrival metadata never animate', async () => {
  const f = await fixture(); f.render([1]); f.arrivals.set(2, 800); f.render([2, 1]);
  assert.equal(f.animations.length, 0, '200ms-old arrivals have expired');
  f.arrivals.set(3, 1000); f.render([3, 2, 1], false); assert.equal(f.animations.length, 0);
  f.disconnect();
});

test('scrolling suppresses entry and displacement without replaying when scrolling stops', async () => {
  const f = await fixture(); f.render([1]); f.arrivals.set(2, 1000); f.container.scrollTop = 30;
  f.render([2, 1]); assert.equal(f.animations.length, 0);
  f.render([2, 1]); assert.equal(f.animations.length, 0);
  f.disconnect();
});

test('reduced motion bypasses animations and still consumes arrivals', async () => {
  const f = await fixture({ reduced: true }); f.render([1]); f.arrivals.set(2, 1000); f.render([2, 1]);
  f.render([2, 1]); assert.equal(f.animations.length, 0); f.disconnect();
});

test('Activity cleanup cancels animations and fresh snapshots do not replay after reconnect', async () => {
  const f = await fixture(); f.render([1]); f.arrivals.set(2, 1000); f.render([2, 1]);
  f.disconnect(); assert.ok(f.animations.every(animation => animation.canceled));
  const count = f.animations.length; f.arrivals.clear(); f.render([2, 1]); assert.equal(f.animations.length, count);
  f.arrivals.set(3, 1000); f.render([3, 2, 1]); assert.equal(f.animations.length, count + 3);
  f.disconnect();
});

test('virtual rows that briefly leave the viewport do not replay the same arrival', async () => {
  const f = await fixture(); f.render([1]); f.arrivals.set(2, 1000); f.render([2, 1]);
  const count = f.animations.length;
  f.visible(['row-log-1']); f.render([2, 1]);
  f.visible(null); f.render([2, 1]);
  assert.equal(f.animations.length, count, 'virtual reappearance must retain the played arrival');
  f.disconnect();
});
