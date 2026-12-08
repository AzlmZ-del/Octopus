import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX } }).outputText;
async function fixture(portal) {
  const context = createContext({ document: { body: {} } });
  const helper = new SourceTextModule(compile('../src/lib/group-drag.ts'), { context });
  await helper.link(() => { throw Error('Unexpected helper runtime import'); }); await helper.evaluate();
  const refs = [], calls = [];
  const jsx = (type, props) => ({ type, props });
  const placeholders = names => Object.fromEntries(names.map(name => [name, name]));
  const imports = {
    react: { useCallback: fn => fn, useEffect() {}, useId: () => 'fixture', useRef: value => { const ref = { current: value }; refs.push(ref); return ref; }, useState: value => [value, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@hello-pangea/dnd': placeholders(['DragDropContext', 'Draggable', 'Droppable']),
    'lucide-react': placeholders(['Candy', 'HeartPulse', 'Layers', 'GripVertical', 'X', 'Trash2', 'ArrowUp', 'ArrowDown']),
    'motion/react': { motion: { div: 'motion.div' }, AnimatePresence: 'AnimatePresence' },
    '@/lib/utils': { cn: (...values) => values.filter(Boolean).join(' ') }, '@/lib/model-icons': { getModelIcon: () => ({ Icon: 'icon' }) },
    '@/provider/portal': { usePortalContainer: () => portal }, '@/lib/group-drag': { groupDragStyle: helper.namespace.groupDragStyle },
    '@/components/ui/tooltip': placeholders(['Tooltip', 'TooltipContent', 'TooltipTrigger']),
    '@/components/common/IconButton': { IconButton: 'IconButton' },
    '@/components/common/ProbeButtons': { ResultIconButton: 'ResultIconButton', describeIQ() {}, describeProbe() {} },
    'use-intl': { useTranslations: () => key => key }, './MemberStatus': { MemberStatus: 'MemberStatus', freshProbe() {} },
  };
  const module = new SourceTextModule(compile('../src/components/modules/group/ItemList.tsx'), { context });
  await module.link(name => { const values = imports[name]; assert.ok(values, name); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  const members = ['a', 'b', 'c'].map((id, index) => ({ id, channel_grant_id: index + 1, name: id, enabled: true }));
  const tree = module.namespace.MemberList({ members, onRemove() {}, onReorder: rows => calls.push(['reorder', rows.map(row => row.id)]), onDrop: rows => calls.push(['save', rows.map(row => row.id)]), onDragFinish: () => calls.push(['finish']) });
  return { helper: helper.namespace.groupDragStyle, tree, calls, refs, members };
}
function find(node, type) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) return node.map(child => find(child, type)).find(Boolean);
  return node.type === type ? node : find(node.props?.children, type);
}
const plain = value => JSON.parse(JSON.stringify(value));

test('clone conversion cancels offset and unequal scale without mutating library style', async () => {
  const sx = .985, sy = .97;
  const root = { clientWidth: 1000, clientHeight: 800, getBoundingClientRect: () => ({ left: 72, top: 62, width: 1000 * sx, height: 800 * sy }) };
  const { helper } = await fixture(root);
  const style = Object.freeze({ position: 'fixed', top: 62 + 100 * sy, left: 72 + 170 * sx, width: 340 * sx, height: 48 * sy, transform: `translate(${10 * sx}px, ${65 * sy}px) scale(0.75)`, zIndex: 5000, transition: 'transform 0.2s', pointerEvents: 'none' });
  const result = helper(style, root);
  for (const [name, expected] of Object.entries({ top: 100, left: 170, width: 340, height: 48 })) assert.ok(Math.abs(result[name] - expected) < 1e-8, name);
  assert.equal(result.position, 'absolute'); assert.equal(result.transform, 'translate(10px, 65px) scale(0.75)');
  assert.equal(result.zIndex, 5000); assert.equal(result.transition, style.transition); assert.equal(style.position, 'fixed');
  assert.equal(helper(undefined, root), undefined); assert.equal(helper(style, undefined), style); assert.equal(helper(style, {}), style);
});

test('member list supplies lazy owning root and clone container, converts only clones and retains library stacking', async () => {
  const portal = { closest: () => null, clientWidth: 1000, clientHeight: 800, getBoundingClientRect: () => ({ left: 64, top: 54, width: 1000, height: 800 }) };
  const f = await fixture(portal), drag = find(f.tree, 'DragDropContext'), drop = find(f.tree, 'Droppable');
  const root = {}, body = {}; f.refs[0].current = { getRootNode: () => root, ownerDocument: { body } };
  assert.equal(drag.props.getRoot(), root); assert.equal(drop.props.getContainerForClone(), portal);
  const provided = { innerRef() {}, draggableProps: { style: { position: 'fixed', top: 200, left: 250, zIndex: 5000 } }, dragHandleProps: {} };
  const clone = drop.props.renderClone(provided, { isDragging: true }, { source: { index: 0 } });
  assert.equal(clone.props.dnd.draggableProps.style.left, 186);
  const cloneTree = clone.type(clone.props); assert.equal(cloneTree.props.style.zIndex, 5000);
  const list = drop.props.children({ innerRef() {}, droppableProps: {} });
  const original = find(list, 'Draggable').props.children(provided, { isDragging: true });
  assert.equal(original.props.dnd.draggableProps, provided.draggableProps);
});

test('fragment portals contribute their host and no portal keeps the owning body', async () => {
  const host = {};
  const fragment = await fixture({ host, clientWidth: 1000, clientHeight: 800, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }) });
  const drop = find(fragment.tree, 'Droppable');
  fragment.refs[0].current = { getRootNode: () => ({}), ownerDocument: { body: {} } };
  assert.equal(drop.props.getContainerForClone(), host);
  const none = await fixture(undefined), noneBody = {};
  const noneDrop = find(none.tree, 'Droppable');
  none.refs[0].current = { getRootNode: () => ({}), ownerDocument: { body: noneBody } };
  assert.equal(noneDrop.props.getContainerForClone(), noneBody);
});


test('drop commits order once and cancellation or unchanged positions only finish', async () => {
  const f = await fixture(), handler = find(f.tree, 'DragDropContext').props.onDragEnd;
  handler({ source: { index: 0 }, destination: { index: 2 } });
  assert.deepEqual(plain(f.calls), [['reorder', ['b', 'c', 'a']], ['save', ['b', 'c', 'a']], ['finish']]);
  assert.deepEqual(f.members.map(row => row.id), ['a', 'b', 'c']); f.calls.length = 0;
  handler({ source: { index: 0 }, destination: null }); handler({ source: { index: 1 }, destination: { index: 1 } });
  assert.deepEqual(plain(f.calls), [['finish'], ['finish']]);
});
