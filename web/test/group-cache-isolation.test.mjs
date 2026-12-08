import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import { QueryClient } from '@tanstack/react-query';
import ts from 'typescript';

const listKey = ['groups', 'list'];
const detailKey = id => ['groups', 'detail', id];
const group = (id, name) => ({ id, name, runtime: { group_id: id, current_item_id: 0 }, items: [] });

async function fixture() {
  let current;
  const effects = [], sources = [], calls = [];
  class Stream {
    constructor(url) { this.url = url; this.listeners = new Map(); this.closed = 0; sources.push(this); }
    addEventListener(name, fn) { this.listeners.set(name, fn); }
    emit(name, data) { this.listeners.get(name)({ data: JSON.stringify(data) }); }
    close() { this.closed++; }
  }
  const context = createContext({ EventSource: Stream });
  const globalClient = new QueryClient();
  const imports = {
    '@tanstack/react-query': { useQueryClient: () => current, useQuery: options => options, useMutation: options => options },
    react: { useEffect: (effect, deps) => effects.push({ cleanup: effect(), deps }) },
    './client': { queryClient: globalClient, apiUrl: path => '/__dsh-octopus' + path, apiRequest: async (path, options) => { calls.push({ path, options }); return null; } },
    './queries': { groupListQueryOptions: { queryKey: listKey } },
  };
  const source = readFileSync(new URL('../src/api/group.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(specifier => {
    const values = imports[specifier];
    assert.ok(values, specifier);
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  const clients = [globalClient];
  const client = () => {
    const value = new QueryClient();
    value.invalidations = [];
    value.invalidateQueries = options => { value.invalidations.push(options.queryKey); return Promise.resolve(); };
    value.setQueryData(listKey, [group(1, 'Zulu')]);
    value.setQueryData(detailKey(1), group(1, 'Zulu'));
    clients.push(value); return value;
  };
  return { api: module.namespace, client, sources, calls, effects, globalClient,
    within(owner, action) { current = owner; return action(module.namespace); },
    cleanup() { effects.forEach(effect => effect.cleanup?.()); clients.forEach(value => value.clear()); },
  };
}
const plain = value => JSON.parse(JSON.stringify(value));

test('same QueryClient shares one stream while different clients have independent connections and refs', async () => {
  const f = await fixture(), a = f.client(), b = f.client();
  f.within(a, api => api.useGroupList(true, true));
  f.within(a, api => api.useGroup(1, true, true));
  f.within(b, api => api.useGroupList(true, true));
  assert.equal(f.sources.length, 2);
  assert.equal(f.sources[0].url, '/__dsh-octopus/api/v1/group/events');
  f.effects[0].cleanup(); f.effects[0].cleanup = undefined;
  assert.equal(f.sources[0].closed, 0);
  f.effects[1].cleanup(); f.effects[1].cleanup = undefined;
  assert.equal(f.sources[0].closed, 1);
  assert.equal(f.sources[1].closed, 0);
  f.within(a, api => api.useGroup(1, true, true));
  assert.equal(f.sources.length, 3);
  f.cleanup();
  assert.equal(f.sources[1].closed, 1);
  assert.equal(f.sources[2].closed, 1);
});

test('changed runtime and deleted events write only the owning list/detail cache', async () => {
  const f = await fixture(), a = f.client(), b = f.client();
  f.within(a, api => api.useGroupList(true, true));
  f.within(b, api => api.useGroupList(true, true));
  const changed = group(2, 'Alpha');
  f.sources[0].emit('changed', changed);
  assert.deepEqual(a.getQueryData(listKey).map(row => row.name), ['Alpha', 'Zulu']);
  assert.deepEqual(plain(a.getQueryData(detailKey(2))), changed);
  assert.equal(b.getQueryData(detailKey(2)), undefined);
  f.sources[0].emit('runtime', { group_id: 2, current_item_id: 9 });
  assert.equal(a.getQueryData(detailKey(2)).runtime.current_item_id, 9);
  assert.equal(a.getQueryData(listKey)[0].runtime.current_item_id, 9);
  f.sources[0].emit('deleted', 2);
  assert.equal(a.getQueryData(detailKey(2)), undefined);
  assert.equal(a.getQueryData(listKey).length, 1);
  assert.equal(b.getQueryData(listKey)[0].name, 'Zulu');
  assert.equal(f.globalClient.getQueryData(listKey), undefined);
  f.cleanup();
});

test('each open/reconnect invalidates only its client and closed source callbacks cannot touch a new subscription', async () => {
  const f = await fixture(), a = f.client(), b = f.client();
  f.within(a, api => api.useGroup(1, true, true));
  f.within(b, api => api.useGroup(1, true, true));
  const old = f.sources[0];
  old.onopen(); old.onopen();
  assert.equal(a.invalidations.length, 4);
  assert.equal(b.invalidations.length, 0);
  f.effects[0].cleanup(); f.effects[0].cleanup = undefined;
  f.within(a, api => api.useGroup(1, true, true));
  old.emit('changed', group(3, 'stale'));
  old.onopen();
  assert.equal(a.getQueryData(detailKey(3)), undefined);
  assert.equal(a.invalidations.length, 4);
  f.sources[2].onopen();
  assert.equal(a.invalidations.length, 6);
  assert.equal(b.invalidations.length, 0);
  f.cleanup();
});

test('create update and delete mutation responses retain their captured QueryClient', async () => {
  const f = await fixture(), a = f.client(), b = f.client();
  const create = f.within(a, api => api.useCreateGroup());
  const update = f.within(b, api => api.useUpdateGroup());
  const remove = f.within(a, api => api.useDeleteGroup());
  create.onSuccess(group(2, 'Alpha'));
  update.onSuccess(group(1, 'Beta'));
  assert.deepEqual(a.getQueryData(listKey).map(row => row.name), ['Alpha', 'Zulu']);
  assert.deepEqual(b.getQueryData(listKey).map(row => row.name), ['Beta']);
  assert.equal(a.getQueryData(detailKey(1)).name, 'Zulu');
  remove.onSuccess(null, 1);
  assert.equal(a.getQueryData(detailKey(1)), undefined);
  assert.equal(b.getQueryData(detailKey(1)).name, 'Beta');
  await create.mutationFn({ name: 'Alpha' });
  await update.mutationFn({ id: 1, name: 'Beta' });
  await remove.mutationFn(2);
  assert.deepEqual(plain(f.calls), [
    { path: '/api/v1/group/create', options: { method: 'POST', body: { name: 'Alpha' } } },
    { path: '/api/v1/group/update/1', options: { method: 'POST', body: { name: 'Beta' } } },
    { path: '/api/v1/group/delete/2', options: { method: 'DELETE' } },
  ]);
  assert.equal(f.globalClient.getQueryData(listKey), undefined);
  f.cleanup();
});

test('disabled subscriptions allocate nothing and effects track QueryClient changes', async () => {
  const f = await fixture(), a = f.client(), b = f.client();
  f.within(a, api => api.useGroupList(false, true));
  assert.equal(f.sources.length, 0);
  f.within(a, api => api.useGroupList(true, true));
  assert.ok(f.effects[1].deps.includes(a));
  f.effects[1].cleanup(); f.effects[1].cleanup = undefined;
  f.within(b, api => api.useGroupList(true, true));
  assert.ok(f.effects[2].deps.includes(b));
  assert.equal(f.sources[0].closed, 1);
  assert.equal(f.sources[1].closed, 0);
  f.cleanup();
});
