import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture() {
  const jsx = (type, props) => typeof type === 'function' ? type(props) : { type, props };
  const dependencies = {
    react: { Fragment: 'fragment', useMemo: fn => fn(), useState: initial => [initial, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'use-intl': { useTranslations: () => key => key },
    'lucide-react': Object.fromEntries(['Activity', 'CheckCircle2', 'Clock', 'DollarSign', 'FileText', 'MessageSquare'].map(name => [name, name])),
  };
  const source = readFileSync(new URL('../src/components/modules/channel/Stats.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = createContext({});
  const module = new SourceTextModule(code, { context });
  await module.link(name => {
    const values = dependencies[name];
    assert.ok(values, name);
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  return module.namespace;
}

const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = tree => !tree || typeof tree !== 'object' ? String(tree ?? '') : [tree.props?.children].flat(Infinity).map(text).join(' ');
const metric = (raw, value = String(raw), unit = '') => ({ raw, formatted: { value, unit } });
const metrics = {
  request_count: metric(10), request_success: metric(8), request_failed: metric(2),
  total_token: metric(1500, '1.50', 'K'), input_token: metric(1000, '1.00', 'K'), output_token: metric(500),
  total_cost: metric(12.34, '12.34', '$'), input_cost: metric(10, '10.00', '$'), output_cost: metric(2.34, '2.34', '$'),
  wait_time: metric(300, '300', 'ms'),
};
const channel = { channel_id: 7, channel_name: 'Channel A', enabled: true, models: [], formatted: metrics };

test('channel details keep four reference summary metrics as plain text without a balance module', async () => {
  const api = await fixture();
  assert.equal('BalanceMetrics' in api, false);
  const tree = api.ChannelStats({ channel });
  const summary = nodes(tree).find(node => node.type === 'dl');
  assert.equal(summary.props.children.length, 4);
  assert.ok(summary.props.className.includes('@2xl/stats:grid-rows-4'));
  assert.deepEqual(Array.from(summary.props.children, tile => text(nodes(tile).find(node => node.type === 'dt')).trim()), [
    'totalRequests', 'totalToken', 'totalCost', 'avgWaitTime',
  ]);
  assert.deepEqual(Array.from(summary.props.children, tile => text(nodes(tile).find(node => node.type === 'dd')).replace(/\s+/g, ' ').trim()), [
    '10 8 / 2 · 80.0 %', '1.50 K ↓ 1.00 K ↑ 500', '12.34 $ ↓ 10.00 $ ↑ 2.34 $', '300 ms',
  ]);
  assert.equal(nodes(tree).some(node => node.props?.['data-channel-balance'] !== undefined), false);
  assert.ok(nodes(tree).every(node => typeof node.type === 'string'));
});

test('channel details accept shared title actions, name visibility and snapshot ref while keeping coordinated metrics', async () => {
  const api = await fixture(), contentRef = { current: null };
  const actions = { type: 'button', props: { 'data-share-exclude': true, children: 'Shared actions' } };
  const tree = api.ChannelStats({ channel: { ...channel, displayStats: { ...metrics, request_count: metric(20) } }, hidden: true, actions, contentRef });
  assert.equal(tree.props.ref, contentRef);
  assert.ok(tree.props.className.includes('w-full'));
  const title = nodes(tree).find(node => node.type === 'h3');
  assert.ok(title.props.className.includes('min-w-0'));
  assert.ok(title.props.className.includes('select-none blur-[3px]'));
  const header = nodes(tree).find(node => node.props?.className === 'flex min-h-7 items-center gap-2');
  assert.equal(header.props.children[1], actions);
  const summary = nodes(tree).find(node => node.type === 'dl');
  assert.ok(text(summary.props.children[0]).includes('20'));
  const visibleTitle = nodes(api.ChannelStats({ channel })).find(node => node.type === 'h3');
  assert.equal(visibleTitle.props.className.includes('blur-[3px]'), false);
});
