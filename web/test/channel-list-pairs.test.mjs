import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';
import { createTranslator } from 'use-intl';

const sortValues = ['asc', 'desc', 'countAsc', 'countDesc', 'costAsc', 'costDesc'];

test('sort labels match legacy copy in all shipped languages', () => {
  const expected = {
    zh_hans: ['使用次数升序', '使用次数降序', '本地开销升序', '本地开销降序'],
    zh_hant: ['使用次數升序', '使用次數降序', '本地開銷升序', '本地開銷降序'],
    en: ['Usage: Low to High', 'Usage: High to Low', 'Spend: Low to High', 'Spend: High to Low'],
  };
  for (const [locale, labels] of Object.entries(expected)) {
    const messages = JSON.parse(readFileSync(new URL('../src/locales/' + locale + '.json', import.meta.url), 'utf8'));
    assert.deepEqual(sortValues.slice(2).map(key => messages.toolbar.popover[key]), labels);
  }
});

const metric = value => ({ raw: value, formatted: { value: String(value), unit: '' } });
const metrics = value => ({ request_count: metric(value), request_success: metric(value - 1), request_failed: metric(1), total_cost: metric(value) });
const row = (id, name, value, enabled = true) => ({ channel_id: id, channel_name: name, enabled, models: [], formatted: metrics(value) });

async function fixture(locale) {
  const messages = locale && JSON.parse(readFileSync(new URL('../src/locales/' + locale + '.json', import.meta.url), 'utf8'));
  let rows, dailyRows, balances, active, cursor;
  let balanceCalls = 0;
  const state = { searchTerms: {}, layouts: {}, sortOrders: {}, channelFilter: 'all' };
  state.setSort = (page, value) => { state.sortOrders[page] = value; };
  const context = createContext({});
  const jsx = (type, props) => ({ type, props });
  const react = {
    useEffect() {},
    useMemo: fn => fn(),
    useRef(value) { const i = cursor++; return active[i] ??= { current: value }; },
    useState(value) { const i = cursor++, owner = active; if (!(i in owner)) owner[i] = value; return [owner[i], next => { owner[i] = next; }]; },
  };
  const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const helper = new SourceTextModule(compile('../src/lib/channel-stats.ts'), { context });
  await helper.link(() => { throw Error('Unexpected helper dependency'); }); await helper.evaluate();
  const ui = Object.fromEntries(['MorphingDialog', 'MorphingDialogTrigger', 'MorphingDialogContainer', 'MorphingDialogContent', 'MorphingDialogDescription'].map(name => [name, name]));
  const icons = Object.fromEntries(['ArrowUpAZ', 'Check', 'CheckCircle2', 'Copy', 'DollarSign', 'Download', 'Eye', 'EyeOff', 'Layers', 'MessageSquare', 'Pencil', 'Share2', 'Trash2', 'X', 'XCircle'].map(name => [name, name]));
  const imports = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-dom': { createPortal: node => node },
    '@zumer/snapdom': { snapdom: {} },
    '@/components/common/IconButton': { IconButton: 'IconButton' },
    '@/components/common/AnimatedNumber': { AnimatedNumber: 'AnimatedNumber' },
    '@/provider/portal': { usePortalContainer: () => ({}) },
    './Spend': { LocalSpend: 'LocalSpend', SingleSpend: 'SingleSpend' },
    'lucide-react': icons,
    'use-intl': { useTranslations: namespace => messages
      ? createTranslator({ locale: locale.replace('_', '-'), messages, namespace, onError: error => { throw error; } })
      : key => key },
    '@/api/channel': { useChannelStats: () => ({ data: rows }), useChannelStatsByPeriod: days => { assert.equal(days, 1); return { data: dailyRows }; }, useChannelBalanceCache: () => { balanceCalls++; return { data: balances }; }, channelDisplayStats: helper.namespace.channelDisplayStats, useDeleteChannel: () => ({ mutate() {}, isPending: false }), useEnableChannel: () => ({ mutate() {}, isPending: false }) },
    '@/components/common/PageActions': { PageActions: 'PageActions', usePageActionsStore: selector => selector(state) },
    '@/components/ui/morphing-dialog': { ...ui, useMorphingDialog: () => ({ setIsOpen() {} }) },
    './Form': { ChannelForm: 'ChannelForm' },
    './Stats': { ChannelStats: 'ChannelStats' },
    '@/components/common/VirtualizedGrid': { VirtualizedGrid: 'VirtualizedGrid' },
    'motion/react': { AnimatePresence: 'AnimatePresence', motion: { div: 'motion.div' } },
    '@/components/ui/tooltip': { Tooltip: 'Tooltip', TooltipTrigger: 'TooltipTrigger', TooltipContent: 'TooltipContent' },
    '@/components/ui/switch': { Switch: 'Switch' },
    sonner: { toast: { success() {}, error() {} } },
  };
  const card = new SourceTextModule(compile('../src/components/modules/channel/Card.tsx'), { context });
  const linker = specifier => {
    if (specifier === './Card') return card;
    const values = imports[specifier]; assert.ok(values, specifier);
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  };
  await card.link(linker); await card.evaluate();
  const page = new SourceTextModule(compile('../src/components/modules/channel/index.tsx'), { context });
  await page.link(linker); await page.evaluate();
  const pageSlots = [], cardSlots = [];
  return { state, setRows(value) { rows = value; }, setDailyRows(value) { dailyRows = value; }, setBalances(value) { balances = value; }, get balanceCalls() { return balanceCalls; },
    page() { active = pageSlots; cursor = 0; return page.namespace.Channel(); },
    actions() { active = []; cursor = 0; return page.namespace.ChannelActions(); },
    card(channel, fresh = false, props = {}) { if (fresh) cardSlots.length = 0; active = cardSlots; cursor = 0; const wrapper = card.namespace.Card({ channel, ...props }); return wrapper.props.children.type(wrapper.props.children.props); },
  };
}
test('channel cards bind daily counters and local cost independently from upstream balance usage', async () => {
  const f = await fixture();
  const daily = row(1, 'Alpha', 12);
  daily.formatted.request_success = metric(10);
  daily.formatted.request_failed = metric(2);
  daily.formatted.total_cost = metric(1.256);
  f.setRows([row(1, 'Alpha', 100)]); f.setDailyRows([row(2, 'Other', 99), daily]); f.setBalances({});
  const page = f.page(), props = page.props.renderItem(page.props.items[0]).props;
  const hints = tree => {
    if (!tree || typeof tree !== 'object') return [];
    if (Array.isArray(tree)) return Array.from(tree).flatMap(hints);
    return [...(tree.props?.label && tree.props?.text ? [[tree.props.label, tree.props.text]] : []), ...hints(tree.props?.children)];
  };
  for (const layout of ['grid', 'list']) {
    f.state.layouts.channel = layout;
    const tree = f.card(props.channel, true, { ...props, balance: { balance: '88.125', today_usage: '9.99' } });
    assert.deepEqual(hints(tree), layout === 'list' ? [
      ['todayRequestCount', '+12'], ['todaySuccessRequests', '+10'], ['todayFailedRequests', '+2'], ['todayLocalSpending', '+1.26'],
    ] : [['todayRequestCount', '+12'], ['todayLocalSpending', '+1.26']]);
    assert.ok(text(tree).includes('88.13'));
  }
  for (const dailyStats of [undefined, row(1, 'Alpha', 0).formatted]) {
    if (dailyStats) { dailyStats.request_success = metric(0); dailyStats.request_failed = metric(0); }
    assert.deepEqual(hints(f.card(props.channel, true, { dailyStats, balance: { today_usage: '9.99' } })), []);
  }
});

const nodes = tree => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree) ? Array.from(tree).flatMap(nodes) : [tree, ...nodes(tree.props?.children)];

test('channel action hints resolve from shipped locales in every layout and action state', async () => {
  const expected = {
    zh_hans: ['隐藏名称', '显示名称', '分享', '编辑', '删除', '取消', '确认删除'],
    zh_hant: ['隱藏名稱', '顯示名稱', '分享', '編輯', '刪除', '取消', '確認刪除'],
    en: ['Hide name', 'Show name', 'Share', 'Edit', 'Delete', 'Cancel', 'Confirm Delete'],
  };
  for (const [locale, [hide, show, share, edit, remove, cancel, confirm]] of Object.entries(expected)) {
    const f = await fixture(locale), channel = row(1, 'Alpha', 10);
    const buttons = tree => nodes(tree).filter(node => node.type === 'IconButton');
    for (const layout of ['grid', 'list']) {
      f.state.layouts.channel = layout;
      let tree = f.card(channel, true);
      assert.deepEqual(buttons(tree).map(node => node.props.tip), [hide, share, edit, remove]);
      const detail = nodes(tree).find(node => node.type === 'ChannelStats');
      assert.deepEqual(buttons(detail.props.actions).map(node => node.props.tip), [hide, share, edit, remove]);
      buttons(tree)[0].props.onClick(); tree = f.card(channel);
      assert.equal(buttons(tree)[0].props.tip, show);
      buttons(tree).find(node => node.props.tip === remove).props.onClick(); tree = f.card(channel);
      assert.deepEqual(buttons(tree).map(node => node.props.tip), [show, share, cancel, confirm]);
      buttons(tree).find(node => node.props.tip === cancel).props.onClick(); tree = f.card(channel);
      assert.deepEqual(buttons(tree).map(node => node.props.tip), [show, share, edit, remove]);
    }
  }
});

test('reference tiles preserve layout, colors, header spending and unscaled monetary values', async () => {
  const f = await fixture(), channel = row(1, 'Alpha', 12345);
  channel.formatted.total_cost = metric(1274.567);
  const dailyStats = metrics(12); dailyStats.total_cost = metric(4.03);
  for (const layout of ['list', 'grid']) {
    f.state.layouts.channel = layout;
    const tree = f.card(channel, true, { dailyStats, active: false, balance: { balance: '2895.11381014', today_usage: '3.54' } });
    const tiles = nodes(tree).filter(node => node.props?.['data-channel-metric']);
    assert.deepEqual(tiles.map(node => node.props['data-channel-metric']), layout === 'list' ? ['requests', 'success', 'failed', 'local', 'balance'] : ['requests', 'local', 'balance']);
    const today = nodes(tree).filter(node => node.props?.text?.startsWith('+') && node.props?.label?.startsWith('today'));
    assert.deepEqual(today.filter(node => !node.props.local).map(node => node.props.color), layout === 'list' ? ['#7C3AED', 'var(--color-emerald-500)', 'var(--destructive)'] : ['#7C3AED']);
    const local = tiles.find(node => node.props['data-channel-metric'] === 'local');
    assert.equal(nodes(local).find(node => node.type === 'LocalSpend').props.amount, 1274.567);
    assert.equal(nodes(local).find(node => node.type === 'AnimatedNumber').props.value, '1274.57');
    const balance = tiles.find(node => node.props['data-channel-metric'] === 'balance');
    assert.ok(nodes(balance.props.children[0]).some(node => node.type === 'SingleSpend'));
    assert.deepEqual(nodes(balance).filter(node => node.type === 'AnimatedNumber').map(node => node.props.value), ['-3.54', '2895.11']);
    for (const value of nodes(tree).filter(node => node.type === 'AnimatedNumber')) {
      assert.equal(value.props.grouping, false); assert.equal(value.props.updatesOnly, true); assert.equal(value.props.active, false);
    }
    const name = nodes(tree).find(node => node.type === 'IconButton' && node.props.tip === 'hideName');
    name.props.onClick(); const updated = f.card(channel);
    assert.ok(nodes(updated).find(node => node.type === 'h3').props.className.includes('blur-[3px]'));
    assert.equal(nodes(updated).find(node => node.type === 'ChannelStats').props.hidden, true);
  }
});

test('toolbar accepts all six saved values and rejects unknown sort changes', async () => {
  const f = await fixture();
  assert.deepEqual(Array.from(f.actions().props.sortOptions, option => option.value), sortValues);
  for (const sort of sortValues) {
    f.actions().props.onSortChange(sort);
    assert.equal(f.state.sortOrders.channel, sort);
    assert.equal(f.actions().props.sortValue, sort);
  }
  f.actions().props.onSortChange('invalid');
  assert.equal(f.state.sortOrders.channel, 'costDesc');
});

test('six orders compare displayed raw totals, break ties by name, and leave source intact', async () => {
  const f = await fixture();
  const rows = [row(1, 'Beta', 1000), row(2, 'Alpha', 10), row(3, 'Zero', 0), row(4, 'Delta', 10)];
  rows[0].formatted.total_cost = metric(2.345);
  rows[1].formatted.total_cost = metric(12);
  rows[2].formatted.total_cost = metric(0);
  rows[3].formatted.total_cost = metric(2.344);
  // Deliberately equal displayed rounding; sorting must use raw precision.
  rows[0].formatted.total_cost.formatted.value = '2.34';
  rows[3].formatted.total_cost.formatted.value = '2.34';
  Object.freeze(rows); f.setRows(rows); f.setBalances({});
  const expected = { asc: [2, 1, 4, 3], desc: [3, 4, 1, 2], countAsc: [3, 2, 4, 1], countDesc: [1, 2, 4, 3], costAsc: [3, 4, 1, 2], costDesc: [2, 1, 4, 3] };
  for (const [sort, ids] of Object.entries(expected)) {
    f.state.sortOrders.channel = sort;
    assert.deepEqual(Array.from(f.page().props.items, item => item.channel_id), ids, sort);
  }
  assert.deepEqual(rows.map(item => item.channel_id), [1, 2, 3, 4]);
});

test('metric ordering follows live gateway statistics independently of balance checks', async () => {
  const f = await fixture(); f.state.sortOrders.channel = 'countAsc';
  f.setRows([row(1, 'Alpha', 10), row(2, 'Beta', 20, false)]);
  const ids = () => Array.from(f.page().props.items, item => item.channel_id);
  assert.deepEqual(ids(), [1, 2]);
  f.setRows([row(1, 'Alpha', 100), row(2, 'Beta', 20, false)]); assert.deepEqual(ids(), [2, 1]);
  f.setBalances({ 1: { error: 'timeout' } }); assert.deepEqual(ids(), [2, 1]);
  f.setBalances({ 1: { channel_stats: row(1, 'Alpha', 100) } }); assert.deepEqual(ids(), [2, 1]);
  f.setRows([row(1, 'Alpha', 200), row(2, 'Beta', 300, false)]); assert.deepEqual(ids(), [1, 2]);
  const live = f.page().props.items[0]; assert.equal(live.formatted.request_count.raw, 200);
  assert.ok(text(f.card(live, true)).includes('200'));
  f.state.channelFilter = 'disabled'; assert.deepEqual(ids(), [2]);
  f.state.channelFilter = 'all'; f.state.searchTerms.channel = ' ALPHA '; assert.deepEqual(ids(), [1]);
});

const display = item => (item.displayStats ?? item.formatted).request_count.raw;
const text = tree => {
  if (tree == null || typeof tree === 'boolean') return '';
  if (typeof tree !== 'object') return String(tree);
  if (Array.isArray(tree)) return Array.from(tree, text).join(' ');
  if (tree.type === 'AnimatedNumber') return String(tree.props.value);
  return text(tree.props?.children);
};

test('gateway totals update while the page stays mounted even if balance is stale or failed', async () => {
  const f = await fixture(); const initial = row(1, 'Alpha', 10);
  f.setRows([initial]); assert.equal(display(f.page().props.items[0]), 10);
  for (const balance of [undefined, { error: 'timeout' }, { channel_stats: row(1, 'old', 15), balance: '100' }]) {
    f.setBalances(balance ? { 1: balance } : undefined);
    f.setRows([row(1, 'Alpha', 20)]); assert.equal(display(f.page().props.items[0]), 20);
    f.setRows([row(1, 'Alpha', 30)]); assert.equal(display(f.page().props.items[0]), 30);
  }
  assert.equal(initial.displayStats, undefined, 'do not mutate API rows');
  assert.ok(f.balanceCalls > 0);
});

test('configured channels publish cumulative, daily and model statistics only with their balance snapshot', async () => {
  const f = await fixture();
  const configured = value => ({ ...row(1, 'Synced', value), balance_sync_enabled: true });
  f.setRows([configured(10), row(2, 'Independent', 5)]); f.setDailyRows([row(1, '', 2), row(2, '', 1)]);
  let items = f.page().props.items;
  assert.equal(display(items.find(item => item.channel_id === 1)), 10);
  f.setRows([configured(20), row(2, 'Independent', 15)]); f.setDailyRows([row(1, '', 4), row(2, '', 3)]);
  f.setBalances({ 1: { error: 'timeout' } }); items = f.page().props.items;
  assert.equal(display(items.find(item => item.channel_id === 1)), 10);
  assert.equal(display(items.find(item => item.channel_id === 2)), 15);
  assert.equal(items.find(item => item.channel_id === 1).dailyStats.request_count.raw, 2);
  const paired = configured(18); paired.models = [{ model_id: 9 }];
  f.setBalances({ 1: { balance: '99', channel_stats: paired, daily_stats: row(1, '', 3) } });
  items = f.page().props.items;
  assert.equal(display(items.find(item => item.channel_id === 1)), 18);
  assert.equal(items.find(item => item.channel_id === 1).dailyStats.request_count.raw, 3);
  assert.equal(items.find(item => item.channel_id === 1).models, paired.models);
  f.setRows([row(1, 'Synced', 25)]); items = f.page().props.items;
  assert.equal(display(items[0]), 25, 'removing the balance interface resumes independent updates');
  f.setRows([configured(30)]); f.setBalances({});
  assert.equal(display(f.page().props.items[0]), 30, 'adding the interface establishes a fresh baseline');
});

test('live totals track source IDs independent of search and recreated channels', async () => {
  const f = await fixture(); f.setRows([row(1, 'Alpha', 10), row(2, 'Beta', 20)]); f.page();
  f.state.searchTerms.channel = ' beta '; f.setRows([row(1, 'Alpha', 40), row(2, 'Beta', 50)]); f.page();
  f.state.searchTerms.channel = ''; assert.equal(display(f.page().props.items[0]), 40);
  f.setRows([row(2, 'Beta', 60), row(3, 'New', 70)]); let items = f.page().props.items; assert.equal(display(items.find(item => item.channel_id === 3)), 70);
  f.setRows([row(1, 'Recreated', 99)]); assert.equal(display(f.page().props.items[0]), 99);
  f.setRows(undefined); assert.equal(f.page().props.items.length, 0);
  f.setRows([row(1, 'Recreated again', 100)]); assert.equal(display(f.page().props.items[0]), 100);
});

test('search filter name sorting and grid/list keep existing semantics without mutating input', async () => {
  const f = await fixture(); const rows = [row(1, 'Beta', 10), row(2, 'Alpha', 20, false)]; f.setRows(rows); f.setBalances({});
  assert.deepEqual(Array.from(f.page().props.items, item => item.channel_id), [2, 1]);
  f.state.sortOrders.channel = 'desc'; assert.deepEqual(Array.from(f.page().props.items, item => item.channel_id), [1, 2]);
  f.state.channelFilter = 'enabled'; assert.deepEqual(Array.from(f.page().props.items, item => item.channel_id), [1]);
  f.state.channelFilter = 'disabled'; assert.deepEqual(Array.from(f.page().props.items, item => item.channel_id), [2]);
  f.state.channelFilter = 'all'; f.state.searchTerms.channel = ' BETA '; assert.deepEqual(Array.from(f.page().props.items, item => item.channel_id), [1]);
  for (const layout of ['grid', 'list']) { f.state.layouts.channel = layout; assert.equal(f.page().props.layout, layout); }
  assert.deepEqual(rows.map(item => item.channel_id), [1, 2]);
});

test('actual Card renders live gateway totals despite older paired balance statistics in both layouts', async () => {
  const f = await fixture(); f.setRows([row(1, 'Alpha', 901)]); f.setBalances({ 1: { channel_stats: row(1, 'pair', 123) } });
  const page = f.page(), item = page.props.items[0]; assert.equal(page.props.renderItem(item).props.channel, item);
  for (const layout of ['grid', 'list']) {
    f.state.layouts.channel = layout;
    const tree = f.card(item, true); const output = text(tree);
    assert.ok(output.includes('901')); assert.equal(output.includes('123'), false);
  }
  assert.ok(text(f.card(row(2, 'Direct', 456), true)).includes('456'));
});
