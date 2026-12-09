import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore } from '../lib/store.js';

function fixture(t) {
  const store = createStore(':memory:');
  t.after(() => store.close());
  for (const name of ['alpha', 'beta']) {
    store.channelCreate({
      name,
      base_url: `https://${name}.invalid`,
      keys: [{ name: 'primary', key: `sample-${name}` }],
      models: [`model-${name}`],
      grants: [{ model_name: `model-${name}`, key_name: 'primary', protocols: 2 }],
    });
  }
  for (const grant of store.channelGrantCandidates()) {
    store.groupCreate({ name: `group-${grant.id}`, mode: 'failover', items: [{ channel_grant_id: grant.id }] });
  }
  return store;
}

function data(store) {
  const { exported_at, ...dump } = store.exportAll();
  return dump;
}

for (const [label, mutate] of [
  ['channel name', dump => { dump.channels[0].name = 'other-channel'; }],
  ['channel destination', dump => { dump.channels[0].base_url = 'https://other.invalid'; }],
  ['channel name with another id', dump => { dump.channels[0].id = 100; }],
  ['group name', dump => { dump.groups[0].name = 'other-group'; }],
  ['group name with another id', dump => { dump.groups[0].id = 100; }],
  ['key channel', dump => { dump.channel_keys[0].channel_id = 2; }],
  ['key name', dump => { dump.channel_keys[0].name = 'other-key'; }],
  ['model channel', dump => { dump.channel_models[0].channel_id = 2; }],
  ['model name', dump => { dump.channel_models[0].name = 'other-model'; }],
  ['grant model', dump => { dump.channel_grants[0].channel_model_id = 2; }],
  ['grant key', dump => { dump.channel_grants[0].channel_key_id = 2; }],
  ['member group', dump => { dump.group_items[0].group_id = 2; }],
  ['member grant', dump => { dump.group_items[0].channel_grant_id = 2; }],
]) {
  test(`import rejects a conflicting ${label} and rolls back every write`, t => {
    const store = fixture(t);
    const before = data(store);
    const dump = structuredClone(before);
    dump.channel_keys[0].key = 'sample-rotated';
    mutate(dump);
    dump.channels.unshift({ ...before.channels[0], id: 99, name: 'new-channel', base_url: 'https://new.invalid' });
    assert.throws(() => store.importIncremental(dump), /conflict/);
    assert.deepEqual(data(store), before);
  });
}

test('independent databases cannot replace a local channel credential through an id collision', t => {
  const local = fixture(t);
  const other = createStore(':memory:');
  t.after(() => other.close());
  other.channelCreate({ name: 'unrelated', base_url: 'https://unrelated.invalid', keys: [{ name: 'primary', key: 'sample-unrelated' }], models: [], grants: [] });
  const before = data(local);
  assert.throws(() => local.importIncremental(other.exportAll()), /conflict/);
  assert.deepEqual(data(local), before);
});

for (const parent of ['channels', 'groups', 'channel_models', 'channel_keys', 'channel_grants']) {
  test(`import rejects children without their ${parent} definitions`, t => {
    const store = fixture(t);
    const before = data(store);
    const dump = structuredClone(before);
    delete dump[parent];
    dump.channel_keys?.forEach(key => { key.key = 'sample-rotated'; });
    assert.throws(() => store.importIncremental(dump), /import conflict/);
    assert.deepEqual(data(store), before);
  });
}

for (const patch of [
  { proxy: true },
  { channel_proxy: 'http://other.invalid:8080' },
  { custom_header: [{ header_key: 'Authorization', header_value: 'sample-header' }] },
  { openai_response_path: '/different/responses' },
]) {
  test(`import rejects changed channel request configuration: ${Object.keys(patch)[0]}`, t => {
    const store = fixture(t);
    const before = data(store);
    const dump = structuredClone(before);
    Object.assign(dump.channels[0], patch);
    dump.channel_keys[0].key = 'sample-rotated';
    assert.throws(() => store.importIncremental(dump), /import conflict/);
    assert.deepEqual(data(store), before);
  });
}

test('same-identity imports still rotate keys and update protocols', t => {
  const store = fixture(t);
  const dump = store.exportAll();
  dump.channel_keys[0].key = 'sample-rotated';
  dump.channel_keys[0].enabled = false;
  dump.channel_grants[0].protocols = 4;
  store.importIncremental(dump);
  const detail = store.channelDetailGet(1);
  assert.equal(detail.keys[0].key, 'sample-rotated');
  assert.equal(detail.keys[0].enabled, false);
  assert.equal(detail.grants[0].protocols, 4);
});

const statisticTables = ['stats_total', 'stats_daily', 'stats_hourly', 'stats_channel_daily', 'stats_channel_model_daily', 'stats_group', 'stats_group_daily'];

function recordSample(store, inputTokens = 17) {
  const grant = store.channelGrantGet(store.channelGrantCandidates()[0].id);
  store.recordRequestStats({ groupId: store.groupList()[0].id, channelId: grant.channel.id, channelModelId: grant.model.id, channelKeyId: grant.key.id, success: true, inputTokens, inputCost: 0.17 });
}

test('an empty database restores every exported statistic and replay is idempotent', t => {
  const source = fixture(t);
  recordSample(source);
  const dump = source.exportAll();
  const restored = createStore(':memory:');
  t.after(() => restored.close());
  restored.importIncremental(dump);
  restored.importIncremental(dump);
  const actual = restored.exportAll();
  for (const table of statisticTables) assert.deepEqual(actual[table], dump[table], table);
  assert.equal(restored.statsTotalGet().request_success, restored.channelStatsList()[0].request_success);
});

test('existing statistics keep their values and missing dates are imported only once', t => {
  const source = fixture(t);
  recordSample(source);
  const dump = source.exportAll();
  dump.stats_daily.push({ ...dump.stats_daily[0], date: '20200101', input_token: 41 });
  const local = fixture(t);
  recordSample(local, 99);
  const before = local.exportAll();
  local.importIncremental(dump);
  local.importIncremental(dump);
  const actual = local.exportAll();
  for (const table of statisticTables.filter(name => name !== 'stats_daily')) assert.deepEqual(actual[table], before[table], table);
  assert.equal(actual.stats_daily.length, 2);
  assert.equal(actual.stats_daily.find(row => row.date === '20200101').input_token, 41);
  assert.deepEqual(actual.stats_daily.find(row => row.date === before.stats_daily[0].date), before.stats_daily[0]);
});

test('an empty database imports all channel and group identities and accepts replay', t => {
  const original = fixture(t);
  const restored = createStore(':memory:');
  t.after(() => restored.close());
  const dump = original.exportAll();
  restored.importIncremental(dump);
  restored.importIncremental(dump);
  for (const key of ['channels', 'channel_keys', 'channel_models', 'channel_grants', 'groups', 'group_items']) {
    assert.deepEqual(restored.exportAll()[key], dump[key]);
  }
});
