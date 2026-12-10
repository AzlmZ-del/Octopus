import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

// The VM has no DOM, so stand in for Element and let the fakes satisfy instanceof.
class FakeElement {}

// Scroll chaining: the plugin overlay sits on top of the host page. Once an inner
// scroller reaches its end the wheel event used to continue into the host document
// and scroll the client UI behind the plugin. The overlay must stop it.
async function load() {
  const code = ts.transpileModule(readFileSync(new URL('../src/components/floating-modal.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const context = createContext({ Element: FakeElement });
  context.window = context;
  const react = {
    createElement: () => null, useCallback: fn => fn, useEffect: () => {}, useLayoutEffect: () => {}, useRef: value => ({ current: value }),
  };
  const imports = {
    react,
    'react/jsx-runtime': { jsx: () => null, jsxs: () => null },
    '../client': { mount: () => () => {}, updateHost: () => {}, setVisible: () => {} },
  };
  const module = new SourceTextModule(code, { context });
  await module.link(name => {
    const values = imports[name];
    assert.ok(values, name);
    return new SyntheticModule(Object.keys(values), function () { for (const [k, v] of Object.entries(values)) this.setExport(k, v); }, { context });
  });
  await module.evaluate();
  return module.namespace;
}

// Minimal element stand-in for the boundary walk.
function element({ scrollTop = 0, clientHeight = 100, scrollHeight = 100, overflowY = 'auto', parent = null } = {}) {
  const el = Object.create(FakeElement.prototype);
  Object.assign(el, {
    scrollTop, clientHeight, scrollHeight,
    ownerDocument: { defaultView: { getComputedStyle: () => ({ overflowY }) } },
    parentElement: parent,
  });
  return el;
}

test('a scroller in the middle of its range keeps scrolling', async () => {
  const ns = await load();
  const scroller = element({ scrollTop: 50, clientHeight: 100, scrollHeight: 300 });
  assert.equal(ns.isAtScrollBoundary(scroller, 100), false, 'down inside the range must not be blocked');
  assert.equal(ns.isAtScrollBoundary(scroller, -100), false, 'up inside the range must not be blocked');
});

test('a scroller at either end is treated as a boundary', async () => {
  const ns = await load();
  const top = element({ scrollTop: 0, clientHeight: 100, scrollHeight: 300 });
  assert.equal(ns.isAtScrollBoundary(top, -100), true, 'scrolling up at the top must be blocked');
  assert.equal(ns.isAtScrollBoundary(top, 100), false, 'scrolling down from the top is still inside');

  const bottom = element({ scrollTop: 200, clientHeight: 100, scrollHeight: 300 });
  assert.equal(ns.isAtScrollBoundary(bottom, 100), true, 'scrolling down at the bottom must be blocked');
  assert.equal(ns.isAtScrollBoundary(bottom, -100), false, 'scrolling up from the bottom is still inside');
});

test('the nearest scrollable ancestor decides, not a non-scrolling wrapper', async () => {
  const ns = await load();
  const scroller = element({ scrollTop: 200, clientHeight: 100, scrollHeight: 300 });
  // A wrapper that cannot scroll must be skipped so the real scroller is used.
  const wrapper = element({ scrollTop: 0, clientHeight: 400, scrollHeight: 400, parent: scroller });
  assert.equal(ns.isAtScrollBoundary(wrapper, 100), true, 'falls through to the ancestor scroller at its end');
});

test('with nothing scrollable under the pointer the event is stopped', async () => {
  const ns = await load();
  const staticBox = element({ clientHeight: 100, scrollHeight: 100 });
  assert.equal(ns.isAtScrollBoundary(staticBox, 100), true);
  assert.equal(ns.isAtScrollBoundary(null, 100), true, 'a null target cannot scroll anything');
});

test('the overlay stops wheel chaining in its markup', () => {
  const source = readFileSync(new URL('../src/components/floating-modal.tsx', import.meta.url), 'utf8');
  assert.match(source, /onWheel=/);
  assert.match(source, /onTouchMove=/);
  assert.match(source, /overscroll-behavior:contain/);
});
