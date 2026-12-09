import assert from 'node:assert/strict';
import test from 'node:test';
import { createRuntimeManager } from '../lib/router.js';
import { createStore } from '../lib/store.js';
import { createOctopusAdapter, groupProviderId } from '../lib/adapter.js';

function group() {
  return {
    id: 1,
    mode: 'failover',
    pinned_item_id: 0,
    relay_config: { member_max_attempts: 1, member_affinity_seconds: 300 },
    items: [1, 2].map(id => ({ id, priority: id, available: true })),
  };
}

test('failover skips an unavailable first candidate', () => {
  const g = group();
  g.items[0].available = false;
  assert.equal(createRuntimeManager().pickGroupItem(g).id, 2);
});

test('failover ignores an unavailable pinned member', () => {
  const g = group();
  g.pinned_item_id = 1;
  g.items[0].available = false;
  assert.equal(createRuntimeManager().pickGroupItem(g).id, 2);
});

test('failover clears an unavailable current member even during affinity', () => {
  const runtime = createRuntimeManager();
  const g = group();
  assert.equal(runtime.pickGroupItem(g).id, 1);
  runtime.recordRouteFailure(g, 1, 1);
  assert.equal(runtime.pickGroupItem(g).id, 2);
  runtime.recordRouteSuccess(g, 2);
  assert.ok(runtime.routeStateOf(g).affinity_until > Date.now());
  g.items[1].available = false;
  runtime.recordRouteProbe(g, 1, { ok: true, probed_at: Date.now() });
  assert.equal(runtime.pickGroupItem(g).id, 1);
});

test('failover returns null when every member becomes unavailable', () => {
  const runtime = createRuntimeManager();
  const g = group();
  runtime.pickGroupItem(g);
  for (const item of g.items) item.available = false;
  assert.equal(runtime.pickGroupItem(g), null);
  assert.equal(runtime.routeStateOf(g).current_item_id, 0);
});

test('manual mode keeps the explicitly selected member without falling back', () => {
  const g = group();
  g.mode = 'manual';
  g.active_item_id = 1;
  g.items[0].available = false;
  assert.equal(createRuntimeManager().pickGroupItem(g).id, 1);
});

test('an unavailable higher-scored member cannot displace an available route', () => {
  const runtime = createRuntimeManager();
  const g = group();
  runtime.recordRouteProbe(g, 1, { ok: true, probed_at: Date.now() });
  g.items[0].available = false;
  assert.equal(runtime.pickGroupItem(g).id, 2);
});

test('adapter sends the automatic request only to the enabled failover member', async t => {
  const store = createStore(':memory:');
  t.after(() => store.close());
  for (const [name, enabled] of [['disabled', false], ['enabled', true]]) {
    store.channelCreate({
      name, enabled, base_url: `https://${name}.invalid`,
      keys: [{ name: 'primary', key: 'sample-key' }],
      models: ['sample-model'],
      grants: [{ model_name: 'sample-model', key_name: 'primary', protocols: 2 }],
    });
  }
  const g = store.groupCreate({
    name: 'sample-group', mode: 'failover',
    relay_config: { member_retry_interval_seconds: 1 },
    items: store.channelGrantCandidates().map(({ id }) => ({ channel_grant_id: id })),
  });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    return Response.json({ choices: [{ message: { role: 'assistant', content: 'sample response' }, finish_reason: 'stop' }] });
  });
  const runtime = createRuntimeManager();
  const adapter = createOctopusAdapter({ store, runtime });
  const chunks = [];
  for await (const chunk of adapter.stream({ provider: groupProviderId(g.id), model: 'auto', messages: [{ role: 'user', content: [{ type: 'text', text: 'sample prompt' }] }] })) chunks.push(chunk);
  assert.deepEqual(requests, ['https://enabled.invalid/v1/chat/completions']);
  assert.equal(chunks.at(-1).reason.kind, 'stop');
  assert.equal(runtime.listLogsSnapshot()[0].status, 'success');
});
