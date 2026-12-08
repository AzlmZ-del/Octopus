import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, realpathSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const pkg = process.env.DND_PATCH_TEST_DIR ?? dirname(dirname(realpathSync(require.resolve('@hello-pangea/dnd'))));
const read = file => readFileSync(join(pkg, file), 'utf8');
const helperNames = ['dndRoots', 'useDndRoot', 'getDndRoot', 'getDndDocument', 'getDndHead', 'getDndBody', 'getDndActiveElement', 'getDndEventTarget'];
const runtimeNames = [...helperNames, 'getSelector', 'findClosestDragHandleFromEvent', 'tryGetClosestDraggableIdFromEvent', 'findDraggable', 'findDragHandle', 'isAnInteractiveElement', 'isEventInInteractiveElement', 'interactiveTagNames', 'useFocusMarshal', 'createStyleEl', 'useStyleMarshal', 'useAnnouncer', 'useHiddenTextElement'];
function declarations(text, names) {
  const file = ts.createSourceFile('runtime.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  return file.statements.filter(node => (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) || (ts.isVariableStatement(node) && node.declarationList.declarations.some(decl => names.includes(decl.name.getText(file))))).map(node => node.getText(file)).join('\n');
}
function sources(mode) {
  if (mode !== 'src') return read('dist/dnd.' + mode + '.js');
  return ['dnd-root.ts', 'get-elements/find-draggable.ts', 'get-elements/find-drag-handle.ts', 'use-sensor-marshal/find-closest-draggable-id-from-event.ts', 'use-sensor-marshal/is-event-in-interactive-element.ts', 'use-focus-marshal/use-focus-marshal.ts', 'use-style-marshal/use-style-marshal.ts', 'use-announcer/use-announcer.ts', 'use-hidden-text-element/use-hidden-text-element.ts'].map(file => read('src/view/' + file)).join('\n');
}
function fixture(mode) {
  const effects = [], tasks = [], slots = [], frames = []; let cursor = 0;
  const react = {
    useRef(value) { const i = cursor++; return slots[i] ??= { current: value }; },
    useEffect(fn) { effects.push(fn); },
    useMemo(fn) { return fn(); }, useCallback(fn) { return fn; },
  };
  class Element {
    constructor(attrs = {}, parent = null, tag = 'DIV') { this.attrs = attrs; this.parentElement = parent; this.tagName = tag; this.nodeType = 1; this.style = {}; }
    getAttribute(name) { return this.attrs[name] ?? null; }
    setAttribute(name, value) { this.attrs[name] = value; }
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
    matches(selector) { const [, name, value] = selector.match(/^\[([^=]+)="([^"]+)"\]$/); return this.attrs[name] === value; }
    remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
    focus() { this.ownerRoot.activeElement = this; }
  }
  const owner = { nodeType: 9, createElement: () => new Element(), activeElement: null };
  const container = () => ({ children: [], appendChild(node) { node.parent = this; this.children.push(node); } });
  owner.head = container(); owner.body = container(); owner.querySelectorAll = () => [];
  const root = () => ({ ...container(), nodeType: 11, ownerDocument: owner, activeElement: null, querySelectorAll(selector) { return this.nodes.filter(node => node.matches(selector)); }, nodes: [] });
  const a = root(), b = root();
  const attrs = { contextId: 'data-rfd-drag-handle-context-id', draggableId: 'data-rfd-drag-handle-draggable-id' };
  const draggable = { contextId: 'data-rfd-draggable-context-id', id: 'data-rfd-draggable-id' };
  const context = { React: react, ...react, useIsomorphicLayoutEffect: react.useEffect, useLayoutEffect: react.useEffect,
    document: owner, queueMicrotask: fn => tasks.push(fn), setTimeout: fn => tasks.push(fn), requestAnimationFrame: fn => { frames.push(fn); return frames.length; }, cancelAnimationFrame() {},
    isElement: node => node instanceof Element, isHtmlElement: node => node instanceof Element && node.tagName !== 'svg' && node.tagName !== 'path',
    closest: (node, selector) => node.closest(selector), querySelectorAll: (scope, selector) => Array.from(scope.querySelectorAll(selector)),
    warning() {}, invariant(value) { if (!value) throw Error('invariant'); }, memoizeOne: fn => fn,
    dragHandle: attrs, dragHandleAttr: attrs, draggable, attributes: { dragHandle: attrs, draggable },
    prefix: 'data-rfd', getStyles: () => ({ always: 'always', resting: 'resting' }), getStyles$1: () => ({ always: 'always', resting: 'resting' }),
    visuallyHidden: { display: 'none' }, _extends: Object.assign, getId: id => 'announcement-' + id, useUniqueId: () => 'unique', getElementId: ({ contextId }) => 'hidden-' + contextId,
  };
  const code = ts.transpileModule(declarations(sources(mode), runtimeNames).replaceAll(/export (?:default )?/g, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replaceAll('export ', '');
  const api = runInNewContext(code + ';({ ' + runtimeNames.filter(name => name !== 'interactiveTagNames').join(',') + ' })', context);
  const register = (id, getter) => { cursor = 0; api.useDndRoot(id, getter); return effects.splice(0).map(fn => fn()); };
  const runHook = fn => { cursor = slots.length; const result = fn(); return { result, cleanups: effects.splice(0).map(effect => effect()) }; };
  const nodes = (id, where) => {
    const row = new Element({ [draggable.contextId]: id, [draggable.id]: 'member' });
    const handle = new Element({ [attrs.contextId]: id, [attrs.draggableId]: 'member' }, row);
    const svg = new Element({}, handle, 'svg'), path = new Element({}, svg, 'path');
    row.ownerRoot = handle.ownerRoot = where; where.nodes.push(row, handle); return { row, handle, path };
  };
  return { api, owner, a, b, nodes, Element, register, runHook, tasks, frames, slots, flush() { while (tasks.length) tasks.shift()(); } };
}
for (const mode of ['src', 'esm', 'cjs']) {
  test(mode + ': root getters work before effects, isolate contexts and survive effect replay cleanup', () => {
    const f = fixture(mode); let ready = false;
    const clean = f.register('a', () => ready ? f.a : f.owner); ready = true;
    assert.equal(f.api.getDndRoot('a'), f.a);
    // Separate hook instance slots, as independent DragDropContext owners have separate refs.
    f.slots.length = 0; const other = f.register('b', () => f.b);
    assert.equal(f.api.getDndRoot('b'), f.b);
    clean.forEach(fn => fn()); f.flush(); assert.equal(f.api.getDndRoot('a'), f.owner); assert.equal(f.api.getDndRoot('b'), f.b);
    other.forEach(fn => fn()); f.flush(); assert.equal(f.api.dndRoots.size, 0);
    const end = f.register('replay', () => f.a); end.forEach(fn => fn());
    const replay = f.register('replay', () => f.a); f.flush(); assert.equal(f.api.getDndRoot('replay'), f.a);
    replay.forEach(fn => fn()); f.flush(); assert.equal(f.api.dndRoots.size, 0);
  });
  test(mode + ': retargeted mouse/touch/keyboard SVG grips and controls respect context and interaction', () => {
    const f = fixture(mode); f.register('a', () => f.a); f.slots.length = 0; f.register('b', () => f.b);
    const a = f.nodes('a', f.a), b = f.nodes('b', f.b);
    for (const type of ['mousedown', 'touchstart', 'keydown']) {
      const event = { type, target: {}, composedPath: () => [a.path, a.handle, a.row, f.a] };
      assert.equal(f.api.tryGetClosestDraggableIdFromEvent('a', event), 'member');
      assert.equal(f.api.tryGetClosestDraggableIdFromEvent('b', event), null);
      assert.equal(f.api.isEventInInteractiveElement(a.row, event), false);
    }
    const button = new f.Element({}, a.row, 'BUTTON'), svg = new f.Element({}, button, 'svg');
    assert.equal(f.api.isEventInInteractiveElement(a.row, { target: {}, composedPath: () => [svg, button, a.row] }), true);
    assert.equal(f.api.findDraggable('a', 'member'), a.row); assert.equal(f.api.findDragHandle('b', 'member'), b.handle);
    assert.equal(f.api.findDraggable('a', 'missing'), null);
    assert.equal(f.api.tryGetClosestDraggableIdFromEvent('a', { target: a.handle }), 'member');
  });
  test(mode + ': focus, style and aria nodes belong to the owner root and cleanup needs no live getter', () => {
    const f = fixture(mode); let live = f.a; const clean = f.register('a', () => live);
    const { handle } = f.nodes('a', f.a); f.a.activeElement = handle;
    const focus = f.runHook(() => f.api.useFocusMarshal('a'));
    focus.result.tryRecordFocus('member'); f.a.activeElement = null; focus.result.tryRestoreFocusRecorded(); f.frames.splice(0).forEach(fn => fn()); assert.equal(f.a.activeElement, handle);
    const styles = f.runHook(() => f.api.useStyleMarshal('a'));
    const announce = f.runHook(() => f.api.useAnnouncer('a'));
    const hidden = f.runHook(() => f.api.useHiddenTextElement({ contextId: 'a', text: 'Space to drag' }));
    assert.equal(f.a.children.length, 4); assert.equal(f.owner.head.children.length + f.owner.body.children.length, 0);
    announce.result('moved'); assert.ok(f.a.children.some(node => node.textContent === 'moved'));
    live = f.owner; [...styles.cleanups, ...announce.cleanups, ...hidden.cleanups, ...focus.cleanups, ...clean].forEach(fn => fn()); f.flush(); assert.equal(f.a.children.length, 0);
  });
}
test('source helper and both installed runtime helper bodies are generated from one definition', () => {
  const source = declarations(read('src/view/dnd-root.ts'), helperNames);
  const normalize = code => ts.transpileModule(code.replaceAll(/export (?:default )?/g, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replaceAll('export ', '').replaceAll('React.useRef', 'useRef').replaceAll('React.useEffect', 'useEffect').replaceAll(/\s+/g, '');
  for (const format of ['esm', 'cjs']) assert.equal(normalize(declarations(read('dist/dnd.' + format + '.js'), helperNames)), normalize(source));
  for (const file of ['src/view/drag-drop-context/drag-drop-context.tsx', 'dist/dnd.d.ts']) assert.match(read(file), /getRoot\?: \(\) => Document \| ShadowRoot/);
  for (const format of ['esm', 'cjs']) { const text = read('dist/dnd.' + format + '.js'); assert.match(text, /getRoot: props.getRoot/); assert.match(text, /useDndRoot\(props.contextId, props.getRoot\)/); }
});
