import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

function metric(raw, value, unit = '') {
  return { raw, formatted: { value, unit } };
}

function flatten(node) {
  if (node == null || typeof node === 'boolean') return [];
  if (Array.isArray(node)) return node.flatMap(flatten);
  if (typeof node !== 'object') return [node];
  return [node, ...flatten(node.props?.children)];
}

test('home ranking card renders structured entity meta, share bar, total/split counts, and sort controls', () => {
  const start = client.indexOf('function xWe(');
  const end = client.indexOf('function SWe()', start);
  assert.ok(start > 0 && end > start);

  const jsx = (tag, props, key) => ({ tag, key, props: props ?? {} });
  const renderRank = runInNewContext(client.slice(start, end) + ';xWe', {
    $g: (ns) => (key) => ({
      'home.rank.cacheRate': '缓存命中率',
      'home.rank.successRate': '成功率',
      'home.rank.noData': '暂无排行数据',
      'home.metric.count': '次数',
      'home.metric.tokens': '词元',
      'home.metric.cost': '金额',
    })[`${ns}.${key}`] || key,
    Dbe: (input, cached) => (input ? (cached / input) * 100 : 0),
    x$: { jsx, jsxs: jsx },
    CWe: ['count', 'tokens', 'cost'],
    W_: 'svg-down',
    Q_: 'svg-up',
    Mse: 'svg-empty',
  });

  const items = [
    {
      id: 'channel-1',
      name: '星驰',
      blurName: true,
      formatted: {
        request_success: metric(6161, '6161'),
        request_failed: metric(467, '467'),
        request_count: metric(6628, '6628'),
        input_token: metric(1000, '1.00', 'K'),
        cached_token: metric(517, '517'),
        total_token: metric(2.23e9, '2.23', 'B'),
        total_cost: metric(2300, '2.30', 'K$'),
      },
    },
    {
      id: 'channel-2',
      name: 'TokenShop',
      blurName: true,
      formatted: {
        request_success: metric(510, '510'),
        request_failed: metric(0, '0'),
        request_count: metric(510, '510'),
        input_token: metric(1000, '1.00', 'K'),
        cached_token: metric(901, '901'),
        total_token: metric(128.19e6, '128.19', 'M'),
        total_cost: metric(54.89, '54.89', '$'),
      },
    },
  ];

  let nextSort = null;
  const tree = renderRank({
    title: '渠道',
    items,
    sort: { key: 'cost', desc: true },
    onSortChange: (val) => { nextSort = val; },
    hideChannelName: false,
  });

  const nodes = flatten(tree);
  const sortButtons = nodes.filter((n) => n?.tag === 'button' && String(n.props.className || '').includes('octo-rank-sort'));
  // 3 in compact segmented bar + 3 in wide table header
  assert.equal(sortButtons.length, 6);
  const activeCostButtons = sortButtons.filter((b) => b.props['aria-pressed'] === true);
  assert.equal(activeCostButtons.length, 2);

  // Clicking active sort toggles desc -> false
  activeCostButtons[0].props.onClick();
  assert.deepEqual({ ...nextSort }, { key: 'cost', desc: false });

  // Clicking inactive sort selects count with desc: true
  sortButtons[0].props.onClick();
  assert.deepEqual({ ...nextSort }, { key: 'count', desc: true });

  // Verify rank badge, share bar, total count + ok/err breakdown, zero-error muted styling
  const badges = nodes.filter((n) => String(n?.props?.className || '').includes('octo-rank-badge'));
  assert.deepEqual(badges.map((b) => b.props.children), [1, 2]);

  const bars = nodes.filter((n) => n?.props?.className === 'octo-rank-bar-fill');
  assert.equal(bars.length, 2);
  assert.ok(parseFloat(bars[0].props.style.width) > 95);

  const errSpans = nodes.filter((n) => n?.props?.className === 'octo-rank-err');
  const zeroSpans = nodes.filter((n) => n?.props?.className === 'octo-rank-zero');
  assert.equal(errSpans.length, 1);
  assert.equal(zeroSpans.length, 1);

  // Verify privacy blur still applies when hideChannelName is true
  const blurredTree = renderRank({
    title: '渠道',
    items,
    sort: { key: 'cost', desc: true },
    onSortChange: () => {},
    hideChannelName: true,
  });
  const blurredNames = flatten(blurredTree).filter((n) => n?.tag === 'p' && String(n?.props?.className || '').includes('octo-rank-name'));
  assert.equal(blurredNames.length, 2);
  for (const nameNode of blurredNames) {
    assert.ok(nameNode.props.className.includes('blur-[3px]'));
    assert.equal(nameNode.props.title, undefined);
  }
});

test('home total cards and trend header use horizontal headers, responsive container rules, and accessible period button', () => {
  const vbeStart = client.indexOf('function Vbe()');
  const vbeEnd = client.indexOf('var Hbe,kA,Ube,Wbe=s(', vbeStart);
  assert.ok(vbeStart > 0 && vbeEnd > vbeStart);
  const vbeCode = client.slice(vbeStart, vbeEnd);
  assert.equal(vbeCode.includes('writing-mode:vertical-lr'), false, 'vertical-lr title removed from total cards');
  assert.ok(vbeCode.includes('octo-total-heading'));
  assert.ok(vbeCode.includes('octo-total-value tabular-nums'));

  const aweStart = client.indexOf('function aWe()');
  const aweEnd = client.indexOf('var g$,_$,oWe=s(', aweStart);
  assert.ok(aweStart > 0 && aweEnd > aweStart);
  const aweCode = client.slice(aweStart, aweEnd);
  assert.ok(aweCode.includes('octo-trend-period'));
  assert.ok(aweCode.includes('octo-trend-kpis'));

  assert.ok(client.includes('@container octo-rank (width<30rem)'));
  assert.ok(client.includes('@container octo-rank (width<22rem)'));
  assert.ok(client.includes('@container home (width<56rem)'));
  assert.ok(client.includes('@container home (width<30rem)'));
});
