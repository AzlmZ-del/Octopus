import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore } from '../lib/store.js';
import { applyModelRequestCapabilities } from '../lib/model-request.js';
import { buildUpstreamRequest } from '../lib/upstream.js';
import { createOctopusAdapter } from '../lib/adapter.js';

const catalog = (id, capabilities) => ({ provider: 'fixture', id, capabilities });
const capabilities = { reasoningEfforts: ['low', 'medium', 'high'], defaultEffort: 'low', thinkingMode: 'effort' };

test('matched models prefer High automatically and explicit request and manual defaults still win', () => {
  const store = createStore(':memory:');
  try {
    store.modelCatalogUpsert([catalog('matched', capabilities)]);
    const config = store.modelConfigGet('matched');
    assert.equal(config.match_status, 'matched');
    assert.equal(config.automatic.defaultEffort, 'high');
    assert.equal(config.effective.defaultEffort, 'high');
    assert.deepEqual(config.overrides, {});
    assert.equal(config.sources.defaultEffort.source_type, 'policy');
    assert.equal(applyModelRequestCapabilities({}, config.effective).reasoningEffort, 'high');
    assert.equal(applyModelRequestCapabilities({ reasoningEffort: 'medium' }, config.effective).reasoningEffort, 'medium');
    const request = buildUpstreamRequest({ base_url: 'https://offline.invalid' }, 'fixture', 4, { messages: [] }, 'matched', { capability: config.effective });
    assert.equal(request.body.reasoning.effort, 'high');
    assert.equal(store.modelConfigSave({ name: 'matched', overrides: { defaultEffort: 'low' } }).effective.defaultEffort, 'low');
    assert.equal(store.modelConfigSave({ name: 'matched', overrides: { defaultEffort: null } }).effective.defaultEffort, null);
    assert.equal(store.modelConfigSave({ name: 'matched', overrides: {} }).effective.defaultEffort, 'high');
  } finally { store.close(); }
});

test('discovered channel support is checked before High policy and channel manual overrides remain strongest', async () => {
  const store = createStore(':memory:');
  try {
    store.modelCatalogUpsert([catalog('matched', capabilities)]);
    const channel = store.channelCreate({ name: 'fixture', base_url: 'https://offline.invalid', keys: [{ name: 'k', key: 'fixture', enabled: true }], models: ['matched'], grants: [{ model_name: 'matched', key_name: 'k', protocols: 4 }] });
    const member = store.channelGrantCandidates().find(g => g.channel_id === channel.id);
    const group = store.groupCreate({ name: 'fixture', mode: 'failover', items: [{ channel_grant_id: member.id }] });
    const adapter = createOctopusAdapter({ store, runtime: {} });
    const models = await adapter.listModels('octopus-g' + group.id);
    const exact = models.find(m => m.id !== 'auto');
    assert.equal((await adapter.resolveModel('octopus-g' + group.id, exact.id)).reasoning.defaultEffort, 'high');
    store.modelDiscoverySave(channel.id, [{ name: 'matched', metadata: { reasoningEfforts: ['low', 'high'], defaultEffort: 'low' } }]);
    assert.equal(store.modelConfigGet('matched', channel.id).effective.defaultEffort, 'high');
    store.modelConfigSave({ name: 'matched', overrides: { defaultEffort: 'low' } });
    assert.equal(store.modelConfigGet('matched', channel.id).effective.defaultEffort, 'low');
    store.modelConfigSave({ name: 'matched', channel_id: channel.id, overrides: { defaultEffort: 'high' } });
    assert.equal(store.modelConfigGet('matched', channel.id).effective.defaultEffort, 'high');
    store.modelConfigSave({ name: 'matched', channel_id: channel.id, overrides: {} });
    store.modelConfigSave({ name: 'matched', overrides: {} });
    store.modelDiscoverySave(channel.id, [{ name: 'matched', metadata: { reasoningEfforts: ['low'], defaultEffort: 'low' } }]);
    assert.equal(store.modelConfigGet('matched', channel.id).effective.defaultEffort, 'low');
  } finally { store.close(); }
});

test('unmatched, unsupported and no-thinking models keep their original defaults', () => {
  const store = createStore(':memory:');
  try {
    store.modelCatalogUpsert([
      catalog('unsupported', { reasoningEfforts: ['low'], defaultEffort: 'low' }),
      catalog('disabled', { ...capabilities, thinkingMode: 'none' }),
    ]);
    assert.equal(store.modelConfigGet('unsupported').effective.defaultEffort, 'low');
    assert.equal(store.modelConfigGet('disabled').effective.defaultEffort, 'low');
    assert.equal(store.modelConfigGet('unknown-unmatched').effective.defaultEffort, undefined);
    store.modelConfigSave({ name: 'alias', official_model: 'fixture/unsupported' });
    assert.equal(store.modelConfigGet('alias').effective.defaultEffort, 'low');
  } finally { store.close(); }
});
