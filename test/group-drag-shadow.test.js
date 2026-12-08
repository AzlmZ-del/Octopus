import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const span = (start, end) => {
  const from = client.indexOf(start);
  const to = client.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `Missing source: ${start}`);
  return client.slice(from, to);
};
const handleContext = 'data-rfd-drag-handle-context-id';
const handleId = 'data-rfd-drag-handle-draggable-id';
const itemContext = 'data-rfd-draggable-context-id';
const itemId = 'data-rfd-draggable-id';

class Element {
  constructor(tagName = 'DIV', attributes = {}, parentElement = null) {
    Object.assign(this, { tagName, attributes, parentElement });
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  matches(selector) {
    const [, name, value] = selector.match(/^\[([^=]+)="([^"]+)"\]$/);
    return this.getAttribute(name) === value;
  }
  closest(selector) {
    return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null;
  }
}
class HTMLElement extends Element {}

function lookups() {
  const row = new HTMLElement('DIV', { [itemContext]: 'ctx', [itemId]: 'member-1' });
  const handle = new HTMLElement('DIV', { [handleContext]: 'ctx', [handleId]: 'member-1' }, row);
  const grip = new Element('svg', {}, handle);
  const path = new Element('path', {}, grip);
  const host = new HTMLElement();
  const nodes = [row, handle];
  const root = { querySelectorAll: selector => nodes.filter(node => node.matches(selector)) };
  const source = span('function Rqe(', 'function qqe(') + span('function bqe(', 'function xqe(');
  const api = runInNewContext(source + ';({ Wqe, Gqe, Kqe, bqe, zqe })', {
    Xt: () => root,
    n3: { contextId: handleContext, draggableId: handleId },
    r3: { contextId: itemContext, id: itemId },
    yqe: (scope, selector) => Array.from(scope.querySelectorAll(selector)),
    s2: node => node instanceof HTMLElement,
    l3: () => ({ Element, HTMLElement }),
    WXe: ['button', 'input', 'textarea', 'select', 'option', 'optgroup', 'video', 'audio'],
    KXe: 'matches',
    document: { querySelectorAll() { throw Error('Document cannot query the shadow tree'); } },
  });
  return { ...api, row, handle, path, root, host,
    event: target => ({ target: host, composedPath: () => [target, grip, handle, row, root, host] }),
  };
}

test('mouse, touch and keyboard events resolve handles despite Shadow DOM retargeting', () => {
  const h = lookups();
  for (const type of ['mousedown', 'touchstart', 'keydown']) {
    const event = { ...h.event(h.path), type };
    assert.equal(h.Gqe('ctx', event), 'member-1');
    assert.equal(h.Wqe('ctx', event), h.handle);
    assert.equal(h.Gqe('another-context', event), null);
  }
  assert.equal(h.Gqe('ctx', { target: h.handle }), 'member-1');
  assert.equal(h.Gqe('ctx', { target: h.host }), null);
});

test('SVG grips may start dragging while SVG inside buttons remains interactive', () => {
  const h = lookups();
  assert.equal(h.zqe(h.row, h.event(h.path)), false);
  const button = new HTMLElement('BUTTON', {}, h.row);
  const svg = new Element('svg', {}, button);
  const path = new Element('path', {}, svg);
  assert.equal(h.zqe(h.row, h.event(path)), true);
  const input = new HTMLElement('INPUT', {}, h.row);
  assert.equal(h.zqe(h.row, { target: input }), true);
});

test('drag lock and focus restoration query elements in the correct context and shadow root', () => {
  const h = lookups();
  assert.equal(h.Kqe('ctx', 'member-1'), h.row);
  assert.equal(h.bqe('ctx', 'member-1'), h.handle);
  assert.equal(h.Kqe('ctx', 'missing'), null);
  assert.equal(h.bqe('another-context', 'member-1'), null);
  const focus = span('function xqe(', 'function Sqe(');
  assert.ok(focus.includes('n!==Zt()'));
  assert.ok(focus.includes('let t=Zt()'));
});

test('drag styles and accessibility nodes select the shadow root with document fallback', () => {
  const document = { head: {}, body: {} };
  let root = {};
  const expression = (name, end) => client.slice(client.indexOf(name + '=()=>'), client.indexOf(end, client.indexOf(name + '=()=>')));
  const api = runInNewContext(`let ${expression('s3', ',c3=')};let ${expression('d3', ',DXe=')};({s3,d3})`, { Xt: () => root, document });
  assert.equal(api.s3(), root);
  assert.equal(api.d3(), root);
  root = document;
  assert.equal(api.s3(), document.head);
  assert.equal(api.d3(), document.body);
});

test('accessibility and style cleanup remove owned nodes after the root is disposed', () => {
  const effects = [], pending = [], nodes = [];
  let root = { ownerDocument: { createElement: () => {
    const node = { style: {}, setAttribute() {}, remove() { this.removed = true; } };
    nodes.push(node);
    return node;
  } }, appendChild() {} };
  const source = span('function wqe(', 'function Dqe(');
  const api = runInNewContext(source + ';({wqe,Eqe})', {
    m2: { useId: () => 'unique', useRef: value => ({ current: value }), useEffect: effect => effects.push(effect) },
    X0: factory => factory(), Z0: fn => fn,
    OXe: value => `announcement-${value}`,
    d3: () => root, Y: Object.assign, DXe: {},
    setTimeout: callback => pending.push(callback),
  });
  api.wqe('ctx');
  api.Eqe({ contextId: 'ctx', text: 'Use space to drag' });
  const cleanups = effects.map(effect => effect());
  root = null;
  cleanups.forEach(cleanup => cleanup());
  pending.forEach(callback => callback());
  assert.ok(nodes.every(node => node.removed));
  assert.ok(span('function vqe(', 'function yqe(').includes('t.remove()'));
});

function dragStyle(bounds = { left: 64, top: 54, width: 1000, height: 800 }) {
  return runInNewContext(span('function octoShadowDragStyle(', 'function eJe(') + ';octoShadowDragStyle', {
    Yt: () => ({ clientWidth: 1000, clientHeight: 800, getBoundingClientRect: () => bounds }),
  });
}

test('clone preview stays styled inside the plugin portal and uses local coordinates', () => {
  const style = { position: 'fixed', top: 200, left: 250, width: 340, height: 48, transform: 'translate(0px, 65px)', opacity: 1, pointerEvents: 'none', transition: 'transform 0.2s' };
  const result = dragStyle()(style);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { ...style, position: 'absolute', top: 146, left: 186 });
  assert.equal(style.position, 'fixed');
  const members = span('function l8(', 'var u8,d8');
  assert.ok(members.includes('getContainerForClone:Jt'));
  assert.ok(members.includes('style:octoShadowDragStyle(d.draggableProps.style)'));
  const row = span('function uQe(', 'function octoGroupPanelPlacement(');
  assert.equal(row.includes('zIndex:50'), false, 'retain the drag library stacking above edit dialogs');
});

test('clone conversion cancels parent scale for size, position and movement', () => {
  const scaleX = 0.985, scaleY = 0.97;
  const convert = dragStyle({ left: 72, top: 62, width: 1000 * scaleX, height: 800 * scaleY });
  const style = { top: 62 + 100 * scaleY, left: 72 + 170 * scaleX, width: 340 * scaleX, height: 48 * scaleY, transform: `translate(${10 * scaleX}px, ${65 * scaleY}px) scale(0.75)` };
  const result = convert(style);
  for (const [key, expected] of Object.entries({ top: 100, left: 170, width: 340, height: 48 })) {
    assert.ok(Math.abs(result[key] - expected) < 1e-8, key);
  }
  assert.equal(result.transform, 'translate(10px, 65px) scale(0.75)');
  assert.equal(convert(undefined), undefined);
  assert.equal(convert({ ...style, transform: undefined }).transform, undefined);
});

test('successful drops reorder and submit once; cancellation and unchanged positions do not', () => {
  const members = span('function l8(', 'var u8,d8');
  const start = members.indexOf('onDragEnd:') + 'onDragEnd:'.length;
  const end = members.indexOf(',children:', start);
  const calls = [];
  const e = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const handler = runInNewContext('(' + members.slice(start, end) + ')', {
    e, c8: (items, from, to) => { const next = [...items]; next.splice(to, 0, next.splice(from, 1)[0]); return next; },
    t: items => calls.push(['reorder', items.map(item => item.id)]),
    p: items => calls.push(['save', items.map(item => item.id)]),
    m: () => calls.push(['finish']),
  });
  handler({ source: { index: 0 }, destination: { index: 2 } });
  assert.deepEqual(calls, [['reorder', ['b', 'c', 'a']], ['save', ['b', 'c', 'a']], ['finish']]);
  calls.length = 0;
  handler({ source: { index: 0 }, destination: null });
  handler({ source: { index: 1 }, destination: { index: 1 } });
  assert.deepEqual(calls, [['finish'], ['finish']]);
});
