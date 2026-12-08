import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const config = { url: '/usage', json_path: '$.balance', key_source: 'access_token', key_name: '', divisor: 1 };
const keys = [{ name: 'primary', key: 'saved-private', enabled: true }];
const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const defer = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const settle = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };
function find(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) { for (const item of node) { const result = find(item, predicate); if (result) return result; } return null; }
  if (predicate(node)) return node;
  return find(node.props?.children, predicate);
}
const field = (tree, name) => find(tree, node => node.props?.['data-balance-field'] === name);
const text = node => node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? Array.from(node, text).join(' ') : text(node.props?.children);

async function fixture(parent = false) {
  let active, cursor, pending;
  const calls = [], timers = new Map(); let nextTimer = 0;
  let statusReply = async () => ({ configured: true, available: true });
  let tokenReply = async () => ({ configured: true, available: true });
  let queryReply = async () => ({ balance: '12' });
  let saveReply = async value => ({ id: 7, balance_config: value });
  let updateReply = async detail => detail;
  const react = {
    useState(init) { const index = cursor++, owner = active; if (!(index in owner.slots)) owner.slots[index] = typeof init === 'function' ? init() : init; return [owner.slots[index], value => { owner.slots[index] = typeof value === 'function' ? value(owner.slots[index]) : value; }]; },
    useRef(value) { const index = cursor++; return active.slots[index] ??= { current: value }; },
    useEffect(fn, deps) { const index = cursor++, owner = active, old = owner.effects[index]; if (!old || !deps || deps.some((dep, i) => dep !== old.deps?.[i])) pending.push(() => { old?.cleanup?.(); owner.effects[index] = { fn, deps, cleanup: fn() }; }); },
  };
  const context = createContext({ URL, AbortController, window: { setTimeout(fn, ms) { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; }, clearTimeout: id => timers.delete(id) } });
  const jsx = (type, props) => ({ type, props });
  const api = {
    getBalanceTokenStatus: async (id, signal) => { calls.push(['status', id, signal]); return statusReply(id, signal); },
    saveBalanceToken: async (id, draft, signal) => { calls.push(['token', id, draft, signal]); return tokenReply(id, draft, signal); },
    queryChannelBalance: async input => { calls.push(['query', input]); return queryReply(input); },
    useChannelDetail: () => ({ data: detail }),
    useCreateChannel: () => ({ mutateAsync: async data => { calls.push(['create', data]); return updateReply({ ...data, id: 7 }); } }),
    useUpdateChannel: () => ({ mutateAsync: async data => { calls.push(['update', data]); return updateReply(data); } }),
  };
  const imports = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' }, '@/api/channel': api,
    '@/provider/locale': { useLocaleSelection: () => ({ resolvedLocale: 'en' }) },
    'use-intl': { useTranslations: () => value => value }, sonner: { toast: { error() {} } },
    'lucide-react': { ChevronLeft: 'left', Plus: 'plus', Trash2: 'trash' },
    '@/lib/channel-presets': { CHANNEL_PRESETS: [], IMG_EDIT: '/edit', IMG_GEN: '/gen' },
    '@/components/ui/morphing-dialog': { useMorphingDialog: () => ({ setIsOpen() {} }) },
    '@/components/ui/button': { Button: 'button' }, '@/components/ui/input': { Input: 'input' },
    '@/components/ui/label': { Label: 'label' }, '@/components/ui/switch': { Switch: 'switch' },
    './FormGrants': { FormGrants: 'FormGrants' }, './FormKeys': { FormKeys: 'FormKeys' },
    './FormXingchiLogin': { FormXingchiLogin: 'FormXingchiLogin' },
    '@/components/common/IconButton': { IconButton: 'IconButton' },
  };
  const stateModule = new SourceTextModule(compile('../src/components/modules/channel/state.ts'), { context });
  await stateModule.link(() => { throw Error('unexpected state import'); }); await stateModule.evaluate();
  const detail = { ...stateModule.namespace.toChannelDetail(stateModule.namespace.emptyFormState, 7), name: 'Channel', base_url: 'https://relay.example', keys, balance_config: config };
  const childModule = new SourceTextModule(compile('../src/components/modules/channel/FormBalance.tsx'), { context });
  async function linker(specifier) {
    if (specifier === './state') return stateModule;
    if (specifier === './FormBalance') return childModule;
    const values = imports[specifier]; assert.ok(values, specifier);
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  }
  await childModule.link(linker); await childModule.evaluate();
  const parentModule = parent ? new SourceTextModule(compile('../src/components/modules/channel/Form.tsx'), { context }) : null;
  if (parentModule) { await parentModule.link(linker); await parentModule.evaluate(); }
  const instance = { slots: [], effects: [] };
  let props = { channelId: 7, baseUrl: detail.base_url, keys, config, onSaveConfig: async value => { calls.push(['config', value]); return saveReply(value); } };
  let Component = childModule.namespace.FormBalance;
  if (parentModule) { const wrapper = parentModule.namespace.ChannelForm({ channelId: 7 }); Component = wrapper.type; props = wrapper.props; }
  const render = (patch = {}) => { props = { ...props, ...patch }; active = instance; cursor = 0; pending = []; const tree = Component(props); pending.forEach(fn => fn()); return tree; };
  const cleanup = () => instance.effects.forEach(effect => effect?.cleanup?.());
  return { render, calls, timers, detail, cleanup,
    edit(name, value) { const tree = render(); field(tree, name).props.onChange({ target: { value, checked: value } }); return render(); },
    save() { find(render(), node => node.props?.['data-balance-save'] !== undefined).props.onClick(); },
    status(value) { statusReply = value; }, token(value) { tokenReply = value; }, query(value) { queryReply = value; }, configSave(value) { saveReply = value; }, update(value) { updateReply = value; },
    replay() { cleanup(); instance.effects = []; return render(); },
  };
}

test('explicit save orders configuration, token then query and never persists secrets', async () => {
  const f = await fixture(); f.render(); await settle();
  assert.equal(field(f.render(), 'token').props.value, '');
  f.edit('token', 'post-only-token'); f.calls.length = 0;
  f.save(); await settle();
  assert.deepEqual(f.calls.map(call => call[0]), ['config', 'token', 'query']);
  assert.equal(JSON.stringify(f.calls[0]).includes('post-only-token'), false);
  assert.equal(JSON.stringify(f.calls[2]).includes('post-only-token'), false);
  assert.equal(f.calls[1][2].token, 'post-only-token');
  assert.equal(field(f.render(), 'token').props.value, '');
  assert.ok(text(f.render()).includes('Balance: 12')); f.cleanup();
});

test('token failure keeps draft and stored configuration, retry and removal have explicit stages', async () => {
  const f = await fixture(); f.render(); f.edit('token', 'retry-token'); f.token(async () => { throw Error('private backend'); }); f.calls.length = 0;
  f.save(); await settle();
  assert.deepEqual(f.calls.map(call => call[0]), ['config', 'token']);
  assert.equal(field(f.render(), 'token').props.value, 'retry-token');
  assert.ok(text(f.render()).includes('Configuration saved; token save failed'));
  assert.equal(text(f.render()).includes('private backend'), false);
  f.token(async () => ({ configured: true, available: true })); f.calls.length = 0; f.save(); await settle();
  assert.deepEqual(f.calls.map(call => call[0]), ['config', 'token', 'query']);
  f.edit('remove', true); f.calls.length = 0; f.save(); await settle();
  assert.equal(f.calls[1][2].remove, true); assert.equal(f.calls[1][2].token, undefined); f.cleanup();
});

test('invalid divisor/path never save; manual key only reaches query and query errors name the stage', async () => {
  const f = await fixture(); f.render(); await settle(); f.calls.length = 0;
  for (const value of ['0', '-1', '', 'Infinity']) { f.edit('divisor', value); assert.equal(field(f.render(), 'divisor').props['aria-invalid'], true); f.save(); await settle(); }
  assert.equal(f.calls.length, 0);
  f.edit('divisor', '500000'); f.edit('json_path', '$.__proto__.key'); f.save(); await settle(); assert.equal(f.calls.length, 0);
  f.edit('json_path', '$[0].balance'); f.edit('key_source', 'manual'); f.edit('manual', 'manual-private');
  f.query(async () => { throw Error('unavailable'); }); f.save(); await settle();
  assert.deepEqual(f.calls.map(call => call[0]), ['config', 'query']);
  assert.equal(JSON.stringify(f.calls[0]).includes('manual-private'), false); assert.equal(f.calls[1][1].key, 'manual-private');
  assert.ok(text(f.render()).includes('Configuration saved; balance query failed')); f.cleanup();
});

test('status reads abort on destination change and unavailable state is not shown as unconfigured', async () => {
  const f = await fixture(), old = defer(); f.status(() => old.promise); f.render();
  const signal = f.calls[0][2]; f.status(async () => ({ configured: false, available: false }));
  f.render({ baseUrl: 'https://new.example' }); assert.equal(signal.aborted, true);
  old.resolve({ configured: true, available: true }); await settle();
  assert.ok(text(f.render()).includes('Could not read token status'));
  f.edit('url', '/other'); assert.ok(text(f.render()).includes('Destination changed') || text(f.render()).includes('Could not read token status'));
  f.cleanup();
});

test('old save cannot clear a newer token draft or revive after lifecycle effect replay', async () => {
  const f = await fixture(), pending = defer(); f.render(); f.edit('token', 'first'); f.token(() => pending.promise); f.save(); await settle();
  // Exercise a callback retained before the disabled input rerender.
  f.edit('token', 'newer'); pending.resolve({ configured: true, available: true }); await settle();
  assert.equal(field(f.render(), 'token').props.value, 'newer'); f.cleanup();
  const g = await fixture(), held = defer(); g.render(); g.configSave(() => held.promise); g.save(); await settle();
  g.replay(); g.calls.length = 0; held.resolve({ id: 7, balance_config: config }); await settle();
  assert.equal(g.calls.some(call => call[0] === 'token' || call[0] === 'query'), false); g.cleanup();
});

test('saving before initial status completes with no token draft rechecks and leaves loading', async () => {
  const f = await fixture(), initial = defer(), fresh = defer();
  f.status(() => initial.promise); f.render();
  assert.ok(text(f.render()).includes('Reading token status'));
  const initialSignal = f.calls[0][2]; f.status(() => fresh.promise);
  f.save(); await settle();
  assert.equal(f.calls.filter(call => call[0] === 'status').length, 2);
  assert.equal(initialSignal.aborted, true);
  initial.resolve({ configured: false, available: true }); await settle();
  assert.ok(text(f.render()).includes('Reading token status'));
  fresh.resolve({ configured: true, available: true }); await settle();
  assert.equal(text(f.render()).includes('Reading token status'), false);
  assert.ok(text(f.render()).includes('Token configured')); f.cleanup();
});

test('saved base URL destination is rechecked and status failures terminate loading', async () => {
  const f = await fixture(); f.render(); await settle();
  f.status(async () => ({ configured: false, available: true, destinationChanged: true }));
  f.render({ baseUrl: 'https://changed.example' }); await settle();
  f.calls.length = 0; f.save(); await settle();
  assert.ok(f.calls.some(call => call[0] === 'status'));
  assert.ok(text(f.render()).includes('Destination changed'));
  f.status(async () => { throw Error('status unavailable'); }); f.save(); await settle();
  assert.equal(text(f.render()).includes('Reading token status'), false);
  assert.ok(text(f.render()).includes('Could not read token status')); f.cleanup();
});

test('initial and post-config status reads cannot override a later explicit token save', async () => {
  const f = await fixture(), initial = defer(), postConfig = defer();
  f.status(() => initial.promise); f.render();
  f.status(() => postConfig.promise); f.save(); await settle();
  f.edit('token', 'new-token'); f.save(); await settle();
  assert.ok(text(f.render()).includes('Token configured'));
  initial.resolve({ configured: false, available: true }); postConfig.resolve({ configured: false, available: true, destinationChanged: true }); await settle();
  assert.ok(text(f.render()).includes('Token configured'));
  assert.equal(text(f.render()).includes('Destination changed'), false); f.cleanup();
});

test('parent serial save uses latest state and a late balance response never overwrites other edits', async () => {
  const f = await fixture(true), held = defer(); let tree = f.render();
  const child = () => find(f.render(), node => node.type?.name === 'FormBalance');
  assert.ok(child());
  const parent = find(tree, node => node.type === 'input' && String(node.props.id).endsWith('-name'));
  parent.props.onChange({ target: { value: 'Before' } }); f.render();
  f.update(() => held.promise);
  const saved = child().props.onSaveConfig({ ...config, divisor: 2 }); await settle();
  tree = f.render(); find(tree, node => node.type === 'input' && String(node.props.id).endsWith('-name')).props.onChange({ target: { value: 'After' } }); f.render();
  held.resolve({ ...f.detail, name: 'Before', balance_config: { ...config, divisor: 2 } }); await saved;
  tree = f.render(); assert.equal(find(tree, node => node.type === 'input' && String(node.props.id).endsWith('-name')).props.value, 'After');
  assert.equal(child().props.config.divisor, 2);
  assert.equal(f.calls[0][1].name, 'Before'); assert.equal(f.calls[0][1].balance_config.divisor, 2);
  f.cleanup();
});
