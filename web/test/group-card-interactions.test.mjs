import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture(scoped = true, touch = false) {
  let activeID = 1, cursor, pending;
  const slots = [], effects = [], listeners = new Map(), observed = [], frames = new Map();
  let serial = 0;
  const scope = { addEventListener: (key, fn) => listeners.set('scope:' + key, fn), removeEventListener: key => listeners.delete('scope:' + key) };
  const view = { matchMedia: query => ({ matches: touch && query.includes('coarse'), addEventListener() {}, removeEventListener() {} }),
    innerWidth: 1000, innerHeight: 800, setTimeout: () => 1, clearTimeout() {},
    requestAnimationFrame: fn => { frames.set(++serial, fn); return serial; }, cancelAnimationFrame: id => frames.delete(id),
    addEventListener: (key, fn) => listeners.set('view:' + key, fn), removeEventListener: key => listeners.delete('view:' + key),
    ResizeObserver: class { constructor() {} observe(node) { observed.push(node); } disconnect() {} },
  };
  const owner = { defaultView: view, body: {}, addEventListener: (key, fn) => listeners.set('owner:' + key, fn), removeEventListener: key => listeners.delete('owner:' + key) };
  const portal = { ownerDocument: owner, clientWidth: 1000, clientHeight: 800, getBoundingClientRect: () => ({ left: 64, top: 54, width: 1000, height: 800 }) };
  const cardNode = { ownerDocument: owner, offsetWidth: 240, getRootNode: () => scope, getBoundingClientRect: () => ({ left: 84, top: 154, bottom: 234, width: 240 }) };
  const panelNode = { scrollHeight: 460, offsetHeight: 462, contains: () => false };
  const react = { memo: fn => fn, useMemo: fn => fn(), useCallback(fn, deps) { const i = cursor++, old = slots[i]; if (!old || deps.some((value, j) => value !== old.deps[j])) slots[i] = { fn, deps }; return slots[i].fn; },
    useState(init) { const i = cursor++; if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }]; },
    useRef(init) { const i = cursor++; return slots[i] ??= { current: init }; },
    useEffect(fn, deps) { const i = cursor++, old = effects[i]; if (!old || deps.some((value, j) => value !== old.deps[j])) pending.push(() => { old?.cleanup?.(); effects[i] = { deps, cleanup: fn() }; }); },
  };
  react.useLayoutEffect = react.useEffect;
  const jsx = (type, props) => { if (type === 'article' && props.ref) props.ref.current = cardNode; if (type === 'section' && props.ref) props.ref.current = panelNode; return { type, props }; };
  const setActiveGroup = id => { activeID = id; };
  const hover = selector => selector({ activeGroupID: activeID, setActiveGroup });
  hover.getState = () => ({ activeGroupID: activeID });
  const mutations = [];
  const mutation = () => ({ isPending: false, mutate: (...args) => mutations.push(args) });
  const imports = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-dom': { createPortal: (tree, target) => ({ portal: tree, target }) },
    'motion/react': { motion: { div: 'motion.div', button: 'motion.button' }, AnimatePresence: 'AnimatePresence' },
    '@/api/group': Object.fromEntries(['useDeleteGroup', 'useUpdateGroup', 'useProbeGroup', 'useProbeGroupIQ', 'useProbeGroupItem', 'useProbeGroupItemIQ'].map(name => [name, mutation])),
    '@/api/scheduled-probe': { useMonitorGroup: mutation, useScheduledProbeList: () => ({ data: [] }) },
    'use-intl': { useTranslations: () => key => key }, sonner: { toast: {} }, '@/lib/utils': { cn: (...parts) => parts.filter(Boolean).join(' ') },
    './hover': { useGroupHoverStore: hover }, '@/provider/portal': { usePortalContainer: () => scoped ? portal : undefined },
  };
  const source = readFileSync(new URL('../src/components/modules/group/Card.tsx', import.meta.url), 'utf8');
  const file = ts.createSourceFile('Card.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  for (const statement of file.statements) if (ts.isImportDeclaration(statement)) {
    const name = statement.moduleSpecifier.text;
    if (name === '@/lib/group-panel') continue;
    if (imports[name] && !name.startsWith('./')) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) imports[name] = { ...Object.fromEntries(bindings.elements.filter(item => !item.isTypeOnly).map(item => [item.propertyName?.text ?? item.name.text, item.name.text])), ...imports[name] };
  }
  const context = createContext({ window: view, document: owner, requestAnimationFrame: view.requestAnimationFrame, cancelAnimationFrame: view.cancelAnimationFrame, performance: { now: () => 0 } });
  const compile = text => ts.transpileModule(text, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = new SourceTextModule(compile(source), { context });
  await module.link(async name => {
    if (name === '@/lib/group-panel') { const helper = new SourceTextModule(compile(readFileSync(new URL('../src/lib/group-panel.ts', import.meta.url), 'utf8')), { context }); await helper.link(() => { throw Error('unexpected helper import'); }); return helper; }
    const values = imports[name]; assert.ok(values, name); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  }); await module.evaluate();
  const group = { id: 1, name: 'fixture', mode: 'manual', items: [], runtime: { current_item_id: 0, probes: {}, scores: {}, cooldowns: {} }, relay_config: {} };
  const render = () => { cursor = 0; pending = []; const tree = module.namespace.GroupCard({ group, now: 0 }); pending.forEach(fn => fn()); return tree; };
  return { render, portal, owner, cardNode, panelNode, frames, listeners, observed, mutations, get activeID() { return activeID; }, cleanup() { effects.forEach(effect => effect?.cleanup?.()); } };
}
function find(node, predicate) { if (!node || typeof node !== 'object') return null; if (Array.isArray(node)) { for (const child of node) { const value = find(child, predicate); if (value) return value; } return null; } if (predicate(node)) return node; return find(node.props?.children ?? node.portal, predicate); }
const pointer = path => ({ target: {}, composedPath: () => path });

test('expanded desktop panel mounts hidden before immediate measure, uses owned portal and caps member height', async () => {
  const f = await fixture(); const first = find(f.render(), node => node.portal);
  assert.ok(first); assert.equal(first.target, f.portal); assert.equal(first.portal.props.style.visibility, 'hidden');
  assert.ok(first.portal.props.className.includes('absolute'));
  const placed = find(f.render(), node => node.portal).portal;
  assert.equal(placed.props.style.left, 20); assert.equal(placed.props.style.top, 180); assert.equal(placed.props.style.maxHeight, 608);
  assert.equal(f.frames.size, 0); assert.equal(f.observed.length, 3); f.cleanup(); assert.equal(f.listeners.size, 0);
});

test('retargeted card and panel pointer events preserve expansion, second title click closes, actions stay protected', async () => {
  const f = await fixture(); f.render();
  const outside = f.listeners.get('owner:pointerdown'); assert.ok(outside);
  outside(pointer([{}, f.cardNode])); assert.equal(f.activeID, 1);
  outside(pointer([{}, f.panelNode])); assert.equal(f.activeID, 1);
  const header = find(f.render(), node => node.type === 'header');
  const action = { closest: () => ({}) };
  header.props.onClick({ nativeEvent: pointer([action, header]), currentTarget: header, stopPropagation() {} }); assert.equal(f.activeID, 1);
  header.props.onClick({ nativeEvent: pointer([{}, header]), currentTarget: header, stopPropagation() {} }); assert.equal(f.activeID, null);
  f.cleanup();
});

test('desktop and touch titles expose expanded state and handle only their own Enter or Space keys', async () => {
  for (const touch of [false, true]) {
    const f = await fixture(true, touch);
    let header = find(f.render(), node => node.type === 'header');
    assert.equal(header.props.role, 'button'); assert.equal(header.props.tabIndex, 0);
    assert.equal(header.props['aria-expanded'], true);
    const key = (value, origin = header, extra = {}) => ({ key: value, nativeEvent: pointer([origin, header]), currentTarget: header, defaultPrevented: false, repeat: false, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...extra });
    const inside = key('Enter', {}); header.props.onKeyDown(inside);
    assert.equal(f.activeID, 1); assert.equal(inside.prevented, false);
    header.props.onKeyDown(key('Tab')); assert.equal(f.activeID, 1);
    header.props.onKeyDown(key('Enter', header, { defaultPrevented: true })); assert.equal(f.activeID, 1);
    header.props.onKeyDown(key('Enter', header, { repeat: true })); assert.equal(f.activeID, 1);
    const enter = key('Enter'); header.props.onKeyDown(enter);
    assert.equal(f.activeID, null); assert.equal(enter.prevented, true);
    header = find(f.render(), node => node.type === 'header');
    assert.equal(header.props['aria-expanded'], false);
    const space = key(' '); header.props.onKeyDown(space);
    assert.equal(f.activeID, 1); assert.equal(space.prevented, true);
    f.cleanup();
  }
});

test('outside pointer closes the active card and standalone rendering retains fixed/body fallback', async () => {
  const f = await fixture(false); f.render();
  const tree = find(f.render(), node => node.portal); assert.equal(tree.target, f.owner.body); assert.ok(tree.portal.props.className.includes('fixed'));
  f.listeners.get('owner:pointerdown')(pointer([{}])); assert.equal(f.activeID, null); assert.equal(f.mutations.length, 0); f.cleanup();
});
