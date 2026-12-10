import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture() {
  let cursor = 0, effects = [], rows = [{ key: 'proxy_url', value: 'http://proxy.invalid' }];
  const slots = [], submissions = [], callbacks = [];
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react: { useId: () => 'field', useRef: value => slots[cursor++] ??= { current: value },
      useState(value) { const index = cursor++; if (!(index in slots)) slots[index] = value; return [slots[index], value => { slots[index] = value; }]; },
      useEffect(fn, deps) { const index = cursor++; if (!slots[index] || deps.some((value, i) => slots[index][i] !== value)) { slots[index] = deps; effects.push(fn); } } },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'use-intl': { useTranslations: () => key => key },
    'lucide-react': { Monitor: 'icon', Globe: 'globe', Clock: 'clock', Funnel: 'funnel', CircleQuestionMark: 'help' },
    '@/components/ui/input': { Input: 'input' },
    '@/components/ui/tooltip': { Tooltip: 'tooltip', TooltipContent: 'tooltip-content', TooltipTrigger: 'tooltip-trigger' },
    'sonner': { toast: { success() {} } },
    '@/api/setting': { SettingKey: { ProxyURL: 'proxy_url', StatsSaveInterval: 'stats_save_interval', ModelFilter: 'model_filter' }, useSettingList: () => ({ data: rows }),
      useSetSetting: () => ({ isPending: false, mutate(value, cb) { submissions.push(value); callbacks.push(cb); } }) },
  };
  const code = ts.transpileModule(readFileSync(new URL('../src/components/modules/setting/System.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = createContext({}), module = new SourceTextModule(code, { context });
  await module.link(name => { const values = imports[name]; assert.ok(values, name); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  const fields = () => nodes(module.namespace.SettingSystem()).filter(node => typeof node.type === 'function');
  const render = () => { cursor = 0; effects = []; const field = fields()[0], tree = field.type(field.props); effects.splice(0).forEach(fn => fn()); return tree; };
  return { submissions, render, input() { return nodes(render()).find(node => node.type === 'input'); },
    fields, rows(value) { rows = value; }, settle(failed = false) { const cb = callbacks.shift(); failed ? cb.onError(Error('offline')) : cb.onSuccess(); cb.onSettled(); } };
}
function nodes(tree) { return !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)]; }

test('system settings expose proxy, stats interval and model filter in reference order', async () => {
  const f = await fixture();
  assert.deepEqual(f.fields().map(field => field.props.settingKey), ['proxy_url', 'stats_save_interval', 'model_filter']);
  f.render();
  assert.equal(f.input().props.value, 'http://proxy.invalid');
  f.input().props.onChange({ target: { value: 'first' } });
  f.input().props.onKeyDown({ key: 'Enter', preventDefault() {} }); f.input().props.onBlur();
  assert.equal(f.submissions.length, 1);
  f.input().props.onChange({ target: { value: 'second' } }); f.settle();
  f.rows([{ key: 'proxy_url', value: 'first' }]);
  assert.equal(f.input().props.value, 'second');
  f.input().props.onBlur(); f.settle(true);
  assert.equal(f.input().props['aria-invalid'], true);
  assert.equal(f.input().props.value, 'second');
  f.input().props.onBlur(); f.settle();
  assert.equal(f.submissions.length, 3);
  assert.equal(f.input().props['aria-invalid'], false);
});

test('unloaded system fields cannot submit and late errors do not mark a newer draft', async () => {
  const f = await fixture(); f.render();
  f.input().props.onChange({ target: { value: 'first' } }); f.input().props.onBlur();
  f.input().props.onChange({ target: { value: 'second' } }); f.settle(true);
  assert.equal(f.input().props['aria-invalid'], false);
  f.rows(undefined); assert.equal(f.input().props.disabled, true); f.input().props.onBlur();
  assert.equal(f.submissions.length, 1);
});
