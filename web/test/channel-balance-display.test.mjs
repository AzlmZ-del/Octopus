import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture() {
  let cursor = 0, effects = [], now = 1000;
  const slots = [], timers = new Map();
  const jsx = (type, props) => ({ type, props });
  const dependencies = {
    react: { Fragment: 'fragment', useMemo: fn => fn(), useRef: value => ({ current: value }),
      useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = value; }]; },
      useEffect(fn, deps) { const i = cursor++; if (!slots[i] || deps.some((value, j) => slots[i].deps[j] !== value)) effects.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); } },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'use-intl': { useTranslations: () => key => key },
    '@/provider/locale': { useLocaleSelection: () => ({ resolvedLocale: 'en' }) },
    'motion/react': { AnimatePresence: 'presence', motion: { span: 'motion.span' } },
    '@/api/channel': { useDeleteChannel() {} },
    '@/components/ui/morphing-dialog': { useMorphingDialog() {} },
    '@zumer/snapdom': { snapdom: {} }, sonner: { toast: {} },
  };
  const source = readFileSync(new URL('../src/components/modules/channel/Stats.tsx', import.meta.url), 'utf8');
  const parsed = ts.createSourceFile('Stats.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  dependencies['lucide-react'] = Object.fromEntries(parsed.statements.filter(ts.isImportDeclaration).filter(node => node.moduleSpecifier.text === 'lucide-react').flatMap(node => node.importClause.namedBindings.elements.map(item => [item.name.text, item.name.text])));
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = createContext({ Date: { now: () => now }, window: { setTimeout(fn, ms) { const id = {}; timers.set(id, { fn, ms }); return id; }, clearTimeout(id) { timers.delete(id); } } });
  const module = new SourceTextModule(code, { context });
  await module.link(name => { const values = dependencies[name]; assert.ok(values, name); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  return { timers, render(balance) { cursor = 0; effects = []; const tree = module.namespace.BalanceMetrics({ balance }); effects.forEach(fn => fn()); return tree; }, time(value) { now = value; } };
}
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const text = tree => nodes(tree).flatMap(node => [node.props?.children].flat(Infinity).filter(value => typeof value === 'string')).join(' ');

test('balance preserves precision internally, shows two decimals without currency and retains last valid result on error', async () => {
  const f = await fixture();
  assert.ok(text(f.render()).includes('—'));
  const balance = { balance: '12.345', today_usage: '1.256', error: 'private upstream error' };
  const output = text(f.render(balance));
  assert.ok(output.includes('12.35')); assert.ok(output.includes('-1.26')); assert.ok(output.includes('Balance query failed'));
  assert.equal(output.includes('private upstream error'), false); assert.equal(output.includes('$'), false);
});

test('single spending expires without cache polling restarting its lifetime', async () => {
  const f = await fixture(); const balance = { balance: '10', single_usage: '1.25', usage_event: 1, usage_at: 1000 };
  f.render(balance); assert.ok(text(f.render(balance)).includes('-1.25'));
  assert.equal(f.timers.size, 1); const timer = [...f.timers.values()][0]; assert.equal(timer.ms, 5000);
  f.time(6000); timer.fn(); assert.equal(text(f.render({ ...balance })).includes('-1.25'), false);
  const next = { ...balance, single_usage: '2.5', usage_event: 2, usage_at: 6000 };
  f.render(next); assert.ok(text(f.render(next)).includes('-2.50'));
});
