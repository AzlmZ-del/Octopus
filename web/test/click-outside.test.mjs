import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture() {
  const listeners = new Map(), removed = [], effects = [];
  let closed = 0, ignored = false;
  const ownerDocument = {
    addEventListener(type, fn, capture) { assert.equal(capture, true); listeners.set(type, fn); },
    removeEventListener(type, fn, capture) { assert.equal(listeners.get(type), fn); assert.equal(capture, true); removed.push(type); },
  };
  const inside = {}, retargeted = {};
  const element = { ownerDocument, contains: target => target === inside };
  const ref = { current: element };
  const source = readFileSync(new URL('../src/hooks/useClickOutside.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = createContext({ document: { addEventListener() { throw Error('Wrong document'); } } });
  const module = new SourceTextModule(code, { context });
  await module.link(name => {
    assert.equal(name, 'react');
    return new SyntheticModule(['useEffect'], function () { this.setExport('useEffect', fn => effects.push(fn())); }, { context });
  });
  await module.evaluate();
  module.namespace.default(ref, () => closed++, () => ignored);
  return { ref, element, inside, retargeted, listeners, removed, effects,
    get closed() { return closed; }, ignore(value) { ignored = value; } };
}

test('shadow-retargeted inside clicks stay inside while genuine outside clicks dismiss', async () => {
  const f = await fixture();
  for (const type of ['pointerdown', 'touchstart']) {
    f.listeners.get(type)({ target: f.retargeted, composedPath: () => [f.inside, f.element, f.retargeted] });
    assert.equal(f.closed, 0);
    f.listeners.get(type)({ target: f.inside });
    assert.equal(f.closed, 0);
  }
  f.listeners.get('pointerdown')({ target: f.retargeted, composedPath: () => [f.retargeted] });
  assert.equal(f.closed, 1);
});

test('ignore guard and detached refs suppress dismissal; cleanup removes both owner listeners', async () => {
  const f = await fixture();
  f.ignore(true);
  f.listeners.get('pointerdown')({ target: f.retargeted });
  assert.equal(f.closed, 0);
  f.ignore(false);
  f.ref.current = null;
  f.listeners.get('touchstart')({ target: f.retargeted });
  assert.equal(f.closed, 0);
  f.effects[0]();
  assert.deepEqual(f.removed, ['pointerdown', 'touchstart']);
});
