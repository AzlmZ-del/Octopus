import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const begin = client.indexOf('let octoRequestStatsRefresh=');
const end = client.indexOf('function octoStartLogStream(){', begin);
assert.ok(begin >= 0 && end > begin);
function fixture(invalidate = async () => {}) {
  const calls = [];
  const refresh = runInNewContext(client.slice(begin, end) + ';octoRefreshChannelStatsAfterLog', {
    on: { async invalidateQueries(filters, options) { calls.push({ filters, options }); await invalidate(filters); } },
    zh: { queryKey: ['channels', 'stats'] },
  });
  return { refresh, calls };
}

test('request termination refreshes channel statistics and cached balances without waiting for a poll', async () => {
  for (const status of ['success', 'failed', 'canceled']) {
    const { refresh, calls } = fixture();
    await refresh({ id: 1, status }, { id: 1, status: 'committed' });
    assert.deepEqual(calls.map(call => JSON.stringify(call.filters.queryKey)), ['["channels","stats"]', '["channels","balance-cache"]']);
    for (const call of calls) {
      assert.equal(call.filters.exact, true);
      assert.equal(call.options.cancelRefetch, true);
    }
  }
  assert.ok(client.includes('octoRefreshChannelStatsAfterLog(n,octoLogMap.get(n.id)),octoLogMap.set(n.id,n)'));
});

test('streaming updates and duplicate terminal events do not refresh statistics', async () => {
  const { refresh, calls } = fixture();
  for (const status of ['running', 'committed', undefined]) await refresh({ status });
  for (const status of ['success', 'failed', 'canceled']) await refresh({ status }, { status });
  assert.equal(calls.length, 0);
});

test('concurrent completions share one refresh batch', async () => {
  const { refresh, calls } = fixture();
  const first = refresh({ id: 1, status: 'success' });
  const sameBatch = refresh({ id: 2, status: 'failed' });
  assert.equal(first, sameBatch);
  await first;
  assert.equal(calls.length, 2);
});

test('pending completions are not lost and query failures do not break later updates', async () => {
  const releases = [];
  let blocked = true;
  const { refresh, calls } = fixture(() => blocked ? new Promise(resolve => releases.push(resolve)) : undefined);
  const pending = refresh({ id: 1, status: 'success' });
  await Promise.resolve();
  refresh({ id: 2, status: 'failed' });
  blocked = false;
  releases.forEach(resolve => resolve());
  await pending;
  assert.equal(calls.length, 4);
  await refresh({ id: 3, status: 'success' });
  assert.equal(calls.length, 6);
  const failing = fixture(async () => { throw Error('temporary fetch error'); });
  await failing.refresh({ status: 'success' });
  await failing.refresh({ status: 'failed' });
  assert.equal(failing.calls.length, 4);
});

test('all three request counters use the existing update-only animation in list layout', () => {
  const start = client.indexOf('function OctopusChannelCardBody(');
  const finish = client.indexOf('var QGe,', start);
  const card = client.slice(start, finish);
  const metrics = card.match(/s=(\[\{icon:[\s\S]*?\]),cardMetrics=/)?.[1];
  assert.ok(metrics);
  const jsx = (type, props) => ({ type, ...props });
  const formatted = value => ({ formatted: { value, unit: '' } });
  const values = runInNewContext(metrics, {
    m0: { jsx }, ey: 'requests', Ev: 'success', Av: 'failed', Vv: 'cost',
    t: key => key, cardLocale: 'zh', todayCostText: '', todayLocalText: '', todayRequestCounts: ['+12', '+10', '+2'],
    o: { request_count: formatted('4673'), request_success: formatted('4441'), request_failed: formatted('232') },
    localSpendingMetric: formatted('1.00'), balanceMetric: formatted('18.78'),
  });
  assert.equal(values.length, 5);
  for (const [index, key] of ['requestCount', 'successRequests', 'failedRequests'].entries()) {
    assert.equal(values[index].label, key);
    assert.equal(values[index].animate, true);
  }
  assert.ok(card.includes('label:t(`requestCount`),metric:o.request_count,todayCount:todayRequestCounts[0]'));
  assert.ok(card.includes('(am||tc)&&vu!==`—`?(0,m0.jsx)(Rbe,{value:vu,page:`channel`,grouping:false,updatesOnly:true})'));
});
