import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture() {
  let cursor = 0, effects = [], reply = async () => ({ available: true, configured: false, phase: 'idle', error: '' });
  const slots = [], installed = [], calls = [], timers = new Map();
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react: {
      useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }]; },
      useRef(value) { return slots[cursor++] ??= { current: value }; },
      useEffect(fn, deps) { const i = cursor++; if (!slots[i] || deps.some((value, j) => slots[i][j] !== value)) { slots[i] = deps; effects.push(() => { installed[i]?.(); installed[i] = fn(); }); } },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/provider/locale': { useLocaleSelection: () => ({ resolvedLocale: 'en' }) },
    '@/api/client': { apiRequest: async (path, options) => { calls.push({ path, options }); return reply(path, options); } },
  };
  const context = createContext({ URL, AbortController, setTimeout(fn) { const id = timers.size + 1; timers.set(id, fn); return id; }, clearTimeout(id) { timers.delete(id); } });
  const code = ts.transpileModule(readFileSync(new URL('../src/components/modules/channel/FormXingchiLogin.tsx', import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const module = new SourceTextModule(code, { context });
  await module.link(name => { const values = imports[name]; assert.ok(values, name); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  let props = { channelId: 7, baseUrl: 'https://api.xingchiapi.com', active: true };
  return { calls, timers, reply(fn) { reply = fn; }, render(patch = {}) { props = { ...props, ...patch }; cursor = 0; effects = []; const tree = module.namespace.FormXingchiLogin(props); effects.splice(0).forEach(fn => fn()); return tree; }, cleanup() { installed.forEach(fn => fn?.()); } };
}
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

test('login is origin-restricted and only explicit actions start or cancel the browser login', async () => {
  const f = await fixture();
  assert.equal(f.render({ baseUrl: 'https://api.xingchiapi.com.evil.invalid' }), null);
  assert.equal(f.calls.length, 0);
  f.render({ baseUrl: 'https://api.xingchiapi.com' }); await settle();
  assert.equal(f.calls[0].options.method, undefined);
  assert.equal(nodes(f.render()).some(node => node.type === 'input'), false);
  f.reply(async (_path, options) => ({ available: true, configured: false, phase: options?.body?.action === 'start' ? 'waiting' : 'idle', error: '' }));
  nodes(f.render()).find(node => node.type === 'button').props.onClick(); await settle();
  assert.equal(f.calls.at(-1).options.body.action, 'start');
  nodes(f.render()).find(node => node.type === 'button').props.onClick(); await settle();
  assert.equal(f.calls.at(-1).options.body.action, 'cancel');
  f.cleanup();
});

test('hidden login stops polling and rejects responses belonging to an old channel', async () => {
  const f = await fixture(); let finish;
  f.reply(() => new Promise(resolve => { finish = resolve; }));
  f.render(); const signal = f.calls[0].options.signal;
  f.render({ active: false });
  assert.equal(signal.aborted, true);
  finish({ available: true, configured: true, phase: 'waiting', error: '' }); await settle();
  assert.equal(f.timers.size, 0);
  assert.equal(nodes(f.render()).find(node => node.type === 'button').props.disabled, true);
  f.cleanup();
});
