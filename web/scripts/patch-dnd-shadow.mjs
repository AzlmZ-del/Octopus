import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import ts from 'typescript';

const directory = resolve(process.argv[2] ?? '');
assert.equal(JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).version, '18.0.1');
const helper = `import { useRef, useEffect } from 'react';

type RootGetter = () => Document | ShadowRoot;
const dndRoots = new Map<string, { getRoot?: RootGetter; release: object | null }>();

export function useDndRoot(contextId: string, getRoot?: RootGetter) {
  const entry = useRef<{ getRoot?: RootGetter; release: object | null }>({ getRoot, release: null }).current;
  entry.getRoot = getRoot;
  dndRoots.set(contextId, entry);
  useEffect(() => {
    entry.release = null;
    dndRoots.set(contextId, entry);
    return () => {
      const release = {};
      entry.release = release;
      queueMicrotask(() => {
        if (entry.release === release && dndRoots.get(contextId) === entry) dndRoots.delete(contextId);
      });
    };
  }, [contextId, entry]);
}

export function getDndRoot(contextId: string): Document | ShadowRoot {
  return dndRoots.get(contextId)?.getRoot?.() ?? document;
}
export function getDndDocument(contextId: string): Document {
  const root = getDndRoot(contextId);
  return root.nodeType === 9 ? root as Document : root.ownerDocument!;
}
export function getDndHead(contextId: string): HTMLElement | ShadowRoot {
  const root = getDndRoot(contextId);
  return root.nodeType === 9 ? (root as Document).head : root as ShadowRoot;
}
export function getDndBody(contextId: string): HTMLElement | ShadowRoot {
  const root = getDndRoot(contextId);
  return root.nodeType === 9 ? (root as Document).body : root as ShadowRoot;
}
export function getDndActiveElement(contextId: string): Element | null {
  let active = getDndRoot(contextId).activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}
export function getDndEventTarget(event: Event): EventTarget | null {
  return event.composedPath?.().find(node => (node as Node).nodeType === 1) ?? event.target;
}
`;
function change(file, transform) {
  const path = join(directory, file), original = readFileSync(path, 'utf8');
  const replace = (text, from, to, count = 1) => {
    assert.equal(text.split(from).length - 1, count, file + ': ' + from.slice(0, 90));
    return text.split(from).join(to);
  };
  writeFileSync(path, transform(original, replace));
}
const rootImport = names => `import { ${names} } from '../dnd-root';\n`;
writeFileSync(join(directory, 'src/view/dnd-root.ts'), helper);
change('src/view/drag-drop-context/drag-drop-context.tsx', (s, r) => r(r(s, '  nonce?: string;', '  nonce?: string;\n  getRoot?: () => Document | ShadowRoot;'), '          nonce={props.nonce}', '          getRoot={props.getRoot}\n          nonce={props.nonce}'));
change('src/view/drag-drop-context/app.tsx', (s, r) => rootImport('useDndRoot') + r(r(s, '  nonce?: string;', '  nonce?: string;\n  getRoot?: () => Document | ShadowRoot;'), '  const lazyStoreRef:', '  useDndRoot(contextId, props.getRoot);\n  const lazyStoreRef:'));
for (const file of ['find-draggable', 'find-drag-handle']) change(`src/view/get-elements/${file}.ts`, (s, r) => rootImport('getDndRoot') + r(s, 'querySelectorAll(document, selector)', 'querySelectorAll(getDndRoot(contextId), selector)'));
change('src/view/use-focus-marshal/use-focus-marshal.ts', (s, r) => rootImport('getDndActiveElement') + r(s, 'document.activeElement', 'getDndActiveElement(contextId)', 2));
change('src/view/use-sensor-marshal/find-closest-draggable-id-from-event.ts', (s, r) => rootImport('getDndEventTarget') + r(s, 'const target = event.target;', 'const target = getDndEventTarget(event);'));
change('src/view/use-sensor-marshal/is-event-in-interactive-element.ts', (s, r) => rootImport('getDndEventTarget') + r(r(r(s, "import isHtmlElement from '../is-type-of-element/is-html-element';", "import isElement from '../is-type-of-element/is-element';"), 'const target = event.target;', 'const target = getDndEventTarget(event);'), 'if (!isHtmlElement(target))', 'if (!isElement(target))'));
change('src/view/use-style-marshal/use-style-marshal.ts', (s, r) => {
  s = rootImport('getDndHead, getDndDocument') + s;
  const start = s.indexOf('const getHead ='), end = s.indexOf('const createStyleEl', start);
  assert.ok(end > start); s = s.slice(0, start) + s.slice(end);
  s = r(s, 'const createStyleEl = (nonce?: string)', 'const createStyleEl = (contextId: string, nonce?: string)');
  s = r(s, "document.createElement('style')", "getDndDocument(contextId).createElement('style')");
  s = r(s, 'createStyleEl(nonce)', 'createStyleEl(contextId, nonce)', 2);
  s = r(s, 'getHead().appendChild', 'getDndHead(contextId).appendChild', 2);
  return r(s, 'getHead().removeChild(current);', 'current.remove();');
});
for (const [file, effect] of [['use-announcer/use-announcer.ts', 'announcer'], ['use-hidden-text-element/use-hidden-text-element.ts', 'hidden']]) change('src/view/' + file, (s, r) => {
  s = rootImport('getDndBody, getDndDocument') + r(s, "import getBodyElement from '../get-body-element';\n", '');
  s = r(s, "document.createElement('div')", "getDndDocument(contextId).createElement('div')");
  s = r(s, 'getBodyElement().appendChild(el)', 'getDndBody(contextId).appendChild(el)');
  s = r(s, 'const body: HTMLBodyElement = getBodyElement();\n' + (effect === 'announcer' ? '          ' : '        ') + 'if (body.contains(el)) {\n' + (effect === 'announcer' ? '            ' : '          ') + 'body.removeChild(el);\n' + (effect === 'announcer' ? '          ' : '        ') + '}', 'el.remove();');
  return s;
});
const jsHelper = ts.transpileModule(helper, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace(/^import .*\n/, '').replaceAll('export ', '');
for (const file of ['dist/dnd.esm.js', 'dist/dnd.cjs.js']) change(file, (s, r) => {
  const cjs = file.includes('cjs'), hooks = cjs ? 'React.' : '';
  const inline = cjs ? jsHelper.replaceAll('useRef(', 'React.useRef(').replaceAll('useEffect(', 'React.useEffect(') : jsHelper;
  s = r(s, 'function App(props) {', inline + '\nfunction App(props) {\n  useDndRoot(props.contextId, props.getRoot);');
  s = r(s, '    nonce: props.nonce,', '    getRoot: props.getRoot,\n    nonce: props.nonce,');
  s = r(s, 'querySelectorAll(document, selector)', 'querySelectorAll(getDndRoot(contextId), selector)', 2);
  s = r(s, 'document.activeElement', 'getDndActiveElement(contextId)', 2);
  s = r(s, 'const target = event.target;', 'const target = getDndEventTarget(event);', 2);
  s = r(s, 'function isEventInInteractiveElement(draggable, event) {\n  const target = getDndEventTarget(event);\n  if (!isHtmlElement(target))', 'function isEventInInteractiveElement(draggable, event) {\n  const target = getDndEventTarget(event);\n  if (!isElement(target))');
  const start = s.indexOf('const getHead ='), end = s.indexOf('const createStyleEl', start);
  assert.ok(end > start); s = s.slice(0, start) + s.slice(end);
  s = r(s, 'const createStyleEl = nonce =>', 'const createStyleEl = (contextId, nonce) =>');
  s = r(s, "document.createElement('style')", "getDndDocument(contextId).createElement('style')");
  s = r(s, 'createStyleEl(nonce)', 'createStyleEl(contextId, nonce)', 2);
  s = r(s, 'getHead().appendChild', 'getDndHead(contextId).appendChild', 2);
  s = r(s, 'getHead().removeChild(current);', 'current.remove();');
  s = r(s, "document.createElement('div')", "getDndDocument(contextId).createElement('div')", 2);
  s = r(s, 'getBodyElement().appendChild(el)', 'getDndBody(contextId).appendChild(el)', 2);
  s = r(s, 'const body = getBodyElement();\n        if (body.contains(el)) {\n          body.removeChild(el);\n        }', 'el.remove();');
  s = r(s, 'const body = getBodyElement();\n      if (body.contains(el)) {\n        body.removeChild(el);\n      }', 'el.remove();');
  return s;
});
change('dist/dnd.d.ts', (s, r) => r(s, 'interface DragDropContextProps extends Responders {', 'interface DragDropContextProps extends Responders {\n    getRoot?: () => Document | ShadowRoot;'));
console.log('Patched 18.0.1 source, ESM, CJS and declarations with checked replacements.');
