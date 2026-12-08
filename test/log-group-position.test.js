import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const start = client.indexOf('function _2e({log:');
const end = client.indexOf('var I9,$,L9', start);
assert.ok(start > 0 && end > start);
const splitterStart = client.indexOf('function octoSplitRequestModel(');
const splitterEnd = client.indexOf('\n}', splitterStart) + 2;
const node = (type, props) => ({ type, ...props });
const render = runInNewContext(client.slice(splitterStart, splitterEnd) + '\n' + client.slice(start, end) + ';_2e', {
  $g: () => key => key, Q6: () => ({ Icon: 'brand', className: '', color: '#000' }),
  I9: { useState: init => [typeof init === 'function' ? init() : init, () => {}], useMemo: fn => fn(), useEffect() {} },
  t1e: () => [], $: { jsx: node, jsxs: node }, r8: 'badge', Cse: 'model-icon', nv: 'reasoning-icon',
  Xv: 'spinner', K_: 'done', h2e: 'metrics', L9: { 2: 'Chat', 4: 'Response' }, G: (...classes) => classes.join(' '),
});
function flatten(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(flatten);
  return [tree, ...flatten(tree.children)];
}
function text(tree) {
  if (tree == null || typeof tree === 'boolean') return '';
  if (typeof tree !== 'object') return String(tree);
  if (Array.isArray(tree)) return tree.map(text).join('');
  return text(tree.children);
}
const log = { id: 1, status: 'success', model: '星驰 / gpt-6.1-sol', target_model: 'gpt-6.1-sol', target_channel_key: '星驰·6.1-sol', protocol: 2, target_protocol: 4, reasoning_effort: 'high' };

test('group badge precedes requested model in the same left header cluster with no right duplicate', () => {
  const nodes = flatten(render({ log, onOpen() {} }));
  const cluster = nodes.find(n => n.className === 'flex min-w-0 items-center gap-2');
  assert.ok(cluster);
  const badges = cluster.children.filter(n => n?.type === 'badge');
  assert.deepEqual(Array.from(badges, text), ['星驰', 'gpt-6.1-sol', 'high']);
  assert.equal(badges[0].style.backgroundColor, 'light-dark(#dbeafe, #172e50)');
  assert.equal(badges[0].style.color, 'light-dark(#1e40af, #bfdbfe)');
  assert.equal(badges[0].className.includes('ml-auto'), false);
  assert.equal(nodes.filter(n => n.type === 'badge' && text(n) === '星驰').length, 1);
  assert.ok(nodes.some(n => n.type === 'badge' && text(n) === '星驰·6.1-sol'), 'channel label unchanged');
});

test('legacy unsplit model remains visible once without a duplicate group badge', () => {
  const tree = render({ log: { ...log, model: 'legacy-model' }, onOpen() {} });
  const nodes = flatten(tree);
  assert.equal(nodes.filter(n => n.type === 'badge' && text(n) === 'legacy-model').length, 0);
  assert.equal(nodes.filter(n => n.type === 'span' && text(n) === 'legacy-model' && n.className?.includes('font-semibold')).length, 1);
});
