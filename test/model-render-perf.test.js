import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../lib/model-config-ui.js', import.meta.url), 'utf8');
const factory = runInNewContext(source + ';createOctopusModelConfigUI', {
  window: { confirm: () => true },
  document: { activeElement: null, visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
  console,
});
const find = (tree, predicate) => {
  if (!tree || typeof tree !== 'object') return null;
  if (predicate(tree)) return tree;
  for (const child of tree.props?.children?.flat(Infinity) || []) {
    const result = find(child, predicate);
    if (result) return result;
  }
  return null;
};
const rows = () => Array.from({ length: 49 }, (_, index) => ({
  name: 'model-' + String(index).padStart(2, '0'),
  official_model: 'provider/model-' + index,
  match_status: index % 2 ? 'matched' : 'unknown',
  effective: { contextWindow: 128000, maxOutputTokens: 32000, reasoningEfforts: ['low', 'high'] },
  overrides: {}, channels: [{ id: 1, name: 'Main' }],
  price: { input: index + 1, output: 10, cache_read: 1, cache_write: 2 },
}));
function harness(api = async () => []) {
  let cursor = 0, builds = 0;
  const slots = [], setters = [], effects = [];
  const React = {
    createElement(type, props, ...children) {
      if (props?.className === 'octo-mc-card' || props?.className === 'octo-mc-row') builds++;
      return { type, props: { ...props, children } };
    },
    Fragment: 'fragment',
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      setters[index] ||= value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; };
      return [slots[index], setters[index]];
    },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useCallback: fn => fn,
    useEffect(fn, deps) { effects.push({ fn, deps }); },
  };
  const ui = factory(React, api, () => ({ ownerDocument: {} }), () => null);
  ui.configurePortal(value => value);
  slots[0] = { loading: false, data: rows(), error: '' };
  return {
    slots,
    get builds() { return builds; },
    render(props = {}) { cursor = 0; effects.length = 0; return ui.Page(props); },
    park(props = {}) {
      const tree = this.render({ ...props, active: false });
      for (const effect of effects) if (effect.deps.length === 1 && effect.deps[0] === false) effect.fn();
      return tree;
    },
  };
}
const list = tree => find(tree, node => node.props?.className === 'octo-mc-scroll' || node.props?.className === 'octo-mc-scroll octo-mc-table-shell');
const priceButton = tree => find(tree, node => node.props?.title?.startsWith('点击编辑每百万 tokens 价格'));

for (const layout of ['grid', 'list']) {
  test(layout + ' reuses all 49 rows across ordinary renders and active round trips', () => {
    const env = harness(), props = { layout };
    const first = list(env.render(props));
    assert.equal(env.builds, 49);
    assert.strictEqual(list(env.render(props)), first);
    assert.strictEqual(list(env.park(props)), first);
    const returned = env.render(props);
    assert.strictEqual(list(returned), first);
    assert.equal(env.builds, 49, 'unchanged active round trips construct no new row elements');
    find(returned, node => node.props?.className?.startsWith('octo-mc-name-btn')).props.onClick();
    assert.equal(env.slots[4], 'model-00', 'cached parameter button still edits in the new visit');
    priceButton(returned).props.onClick();
    assert.equal(env.slots[8].name, 'model-00', 'cached price button uses a live React setter');
    const editor = env.render(props);
    find(editor, node => node.type === 'input' && node.props.type === 'number').props.onChange({ target: { value: '123' } });
    assert.equal(env.slots[8].input, 123, 'new visit price input keeps its current session setter');
    assert.strictEqual(list(env.render(props)), first, 'editing price does not reconstruct the list');
    find(returned, node => node.props?.['aria-label'] === '选择 model-00').props.onChange({ target: { checked: true } });
    assert.ok(env.slots[2].has('model-00'), 'cached selection handler remains live after reactivation');
    assert.notStrictEqual(list(env.render(props)), first);
  });
}

test('data, layout, selection, search, price filter, status and sort changes invalidate the list', () => {
  const env = harness();
  let props = { layout: 'grid' }, previous = list(env.render(props));
  const changed = () => {
    const next = list(env.render(props));
    assert.ok(next);
    assert.notStrictEqual(next, previous);
    previous = next;
  };
  env.slots[0] = { ...env.slots[0], data: rows().map(row => ({ ...row, price: { ...row.price, input: 99 } })) };
  changed();
  priceButton(env.render(props)).props.onClick();
  assert.equal(env.slots[8].input, 99, 'updated data reaches cached price actions');
  props = { ...props, layout: 'list' }; changed();
  find(env.render(props), node => node.props?.['aria-label'] === '选择当前列表全部模型').props.onChange({ target: { checked: true } });
  changed();
  assert.equal(env.slots[2].size, 49);
  props = { ...props, search: 'model-0' }; changed();
  props = { ...props, filter: 'priced' }; changed();
  env.slots[3] = 'matched'; changed();
  props = { ...props, sort: 'desc' }; changed();
});

test('a previous visit price save cannot close the editor reopened from the cached list', async () => {
  let finish;
  const env = harness(path => path === '/api/v1/model/update' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve([]));
  const first = env.render({ layout: 'grid' });
  priceButton(first).props.onClick();
  const oldEditor = env.render({ layout: 'grid' });
  const pending = find(oldEditor, node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  env.park({ layout: 'grid' });
  const returned = env.render({ layout: 'grid' });
  assert.strictEqual(list(returned), list(first));
  priceButton(returned).props.onClick();
  const newPrice = env.slots[8];
  finish({}); await pending;
  assert.strictEqual(env.slots[8], newPrice, 'late async setter retains its old token guard');
});
