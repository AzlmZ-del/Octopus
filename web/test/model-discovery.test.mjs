import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';
import { createStore } from '../../lib/store.js';

const plain = value => JSON.parse(JSON.stringify(value));
const discovery = (name, metadata, updated_at = '2026-12-08T10:00:00.000Z') => ({ name, metadata, metadata_source: 'https://relay.invalid/models', updated_at });

async function fixture(replies = []) {
    const context = createContext({ structuredClone });
    const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    const state = new SourceTextModule(compile('../src/components/modules/channel/state.ts'), { context });
    await state.link(() => { throw Error('Unexpected state dependency'); });
    await state.evaluate();
    const calls = [], errors = [];
    const dependencies = {
        react: { useState: value => [value, () => {}] },
        sonner: { toast: { success() {}, warning() {}, error(...args) { errors.push(args); } } },
        'use-intl': { useTranslations: () => key => key },
        '@/api/channel': { useFetchModel: () => ({ mutateAsync: async input => { calls.push(input); return replies.shift(); } }) },
    };
    const probe = new SourceTextModule(compile('../src/components/modules/channel/probe.ts'), { context });
    await probe.link(name => {
        if (name === './state') return state;
        const exports = dependencies[name];
        assert.ok(exports, name);
        return new SyntheticModule(Object.keys(exports), function () { for (const [key, value] of Object.entries(exports)) this.setExport(key, value); }, { context });
    });
    await probe.evaluate();
    return { state: state.namespace, probe: probe.namespace.useModelProbe().probe, calls, errors };
}

function channel(state) {
    return { ...state.toChannelDetail(state.emptyFormState, 0), name: 'Channel', base_url: 'https://relay.invalid', keys: [{ name: 'first', key: 'first-key', enabled: true }, { name: 'second', key: 'second-key', enabled: true }], models: ['fixture-model'], grants: [{ model_name: 'fixture-model', key_name: 'first', protocols: 4 }] };
}

test('channel edit and submit retain independent discovery metadata, source and original timestamp', async () => {
    const f = await fixture();
    const detail = { ...channel(f.state), model_metadata: [discovery('fixture-model', { reasoningEfforts: ['low', 'high'], effortMap: { high: 4096 }, defaultEffort: null })] };
    const original = plain(detail.model_metadata);
    const draft = f.state.fromChannel(detail);
    assert.deepEqual(plain(draft.model_metadata), original);
    draft.model_metadata[0].metadata.reasoningEfforts.push('max');
    assert.deepEqual(plain(detail.model_metadata), original);
    const payload = f.state.toChannelDetail(draft, 7);
    assert.deepEqual(plain(payload.model_metadata), plain(draft.model_metadata));
    payload.model_metadata[0].metadata.effortMap.high = 8192;
    assert.equal(draft.model_metadata[0].metadata.effortMap.high, 4096);
    assert.equal(payload.model_metadata[0].updated_at, original[0].updated_at);
});

test('multi-key fetch merges partial capabilities and grants while stale discovery cannot replace newer values', async () => {
    const f = await fixture([
        [{ ...discovery('fixture-model', { contextWindow: 100000, reasoningEfforts: [] }), protocols: 4 }],
        [{ ...discovery('fixture-model', { maxOutputTokens: 16000 }, '2026-12-08T10:01:00.000Z'), protocols: 8 }],
        [{ ...discovery('fixture-model', { contextWindow: 1 }, '2026-12-08T09:00:00.000Z'), protocols: 4 }],
    ]);
    let draft = f.state.fromChannel(channel(f.state));
    await f.probe(draft, value => { draft = value; }, '');
    assert.equal(f.errors.length, 0);
    assert.deepEqual(f.calls.map(call => call.key), ['first-key', 'second-key']);
    const payload = f.state.toChannelDetail(draft, 7);
    assert.deepEqual(plain(payload.model_metadata), [discovery('fixture-model', { contextWindow: 100000, reasoningEfforts: [], maxOutputTokens: 16000 }, '2026-12-08T10:01:00.000Z')]);
    assert.equal(payload.grants.find(grant => grant.key_name === 'first').protocols, 4);
    assert.equal(payload.grants.find(grant => grant.key_name === 'second').protocols, 8);
    await f.probe(draft, value => { draft = value; }, 'first');
    assert.equal(f.errors.length, 0);
    assert.equal(draft.model_metadata[0].metadata.contextWindow, 100000);
    assert.equal(draft.model_metadata[0].updated_at, '2026-12-08T10:01:00.000Z');
});

test('fetched metadata reaches backend automatic capabilities without overwriting manual mapping or overrides', async () => {
    const f = await fixture([[{ ...discovery('fixture-model', { contextWindow: 100000, maxOutputTokens: 16000 }), protocols: 4 }]]);
    const store = createStore(':memory:');
    try {
        const saved = store.channelCreate(channel(f.state));
        store.modelCatalogUpsert([{ provider: 'fixture', id: 'official-model', name: 'Official model', capabilities: {} }]);
        store.modelConfigSave({ name: 'fixture-model', overrides: { contextWindow: 200000 } });
        store.modelConfigSave({ name: 'fixture-model', channel_id: saved.id, official_model: 'fixture/official-model', overrides: { contextWindow: 50000 } });
        let draft = f.state.fromChannel(store.channelDetailGet(saved.id));
        await f.probe(draft, value => { draft = value; }, 'first');
        assert.equal(f.errors.length, 0);
        const payload = plain(f.state.toChannelDetail(draft, saved.id));
        store.channelUpdate(payload);
        store.modelDiscoverySave(saved.id, payload.model_metadata);
        const config = store.modelConfigGet('fixture-model', saved.id);
        assert.equal(config.automatic.contextWindow, 100000);
        assert.equal(config.effective.contextWindow, 50000);
        assert.equal(config.effective.maxOutputTokens, 16000);
        assert.equal(config.official_model, 'fixture/official-model');
        assert.equal(store.modelConfigGet('fixture-model', 0).effective.contextWindow, 200000);
        const reopened = f.state.fromChannel(store.channelDetailGet(saved.id));
        assert.deepEqual(plain(reopened.model_metadata), payload.model_metadata);
        store.modelDiscoverySave(saved.id, [{ ...payload.model_metadata[0], metadata: { contextWindow: 120000 }, updated_at: '2026-12-08T10:02:00.000Z' }]);
        store.modelDiscoverySave(saved.id, plain(f.state.toChannelDetail(reopened, saved.id)).model_metadata);
        assert.equal(store.modelConfigGet('fixture-model', saved.id).automatic.contextWindow, 120000);
        assert.equal(store.modelConfigGet('fixture-model', saved.id).effective.contextWindow, 50000);
    } finally {
        store.close();
    }
});
