import assert from 'node:assert/strict';
import test from 'node:test';
import { PROTOCOL } from '../lib/constants.js';
import { createStore } from '../lib/store.js';

test('group updates persist member edits and preserve real model prices', () => {
  const store = createStore(':memory:');
  try {
    const models = ['test-model-a', 'test-model-b', 'test-model-c'];
    store.channelCreate({
      name: 'test-channel',
      base_url: 'https://example.invalid',
      keys: [{ name: 'test-key', key: 'unused' }],
      models,
      grants: models.map((model_name) => ({
        model_name,
        key_name: 'test-key',
        protocols: PROTOCOL.OpenAIChatCompletion,
      })),
    });
    const item = (channel_grant_id) => ({ channel_grant_id });
    const candidates = store.channelGrantCandidates();
    assert.equal(candidates.length, 3);
    const [a, b, c] = candidates.map(({ id }) => id);
    const price = store.llmUpdate({ name: models[0], input: 1.25 });
    const { id } = store.groupCreate({ name: 'test-group', items: [item(a), item(b)] });
    const memberIds = () => store.groupGet(id).items.map(({ channel_grant_id }) => channel_grant_id);
    assert.deepEqual(memberIds(), [a, b]);

    const { group } = store.groupUpdate(id, { name: models[0], items: [item(c), item(b)] });
    assert.equal(group.name, models[0]);
    assert.deepEqual(memberIds(), [c, b]);
    store.groupUpdate(id, { items: [item(b), item(c)] });
    assert.deepEqual(memberIds(), [b, c]);
    store.groupUpdate(id, { name: 'renamed-group' });
    assert.deepEqual(memberIds(), [b, c]);
    assert.equal(store.llmGet('renamed-group'), null);
    assert.deepEqual({ ...store.llmGet(models[0]) }, { ...price });

    store.groupUpdate(id, { items: [] });
    assert.deepEqual(memberIds(), []);
  } finally {
    store.close();
  }
});
