import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture() {
  let cursor = 0, pending = [], rows = [{ key: 'log_retention_limit', value: '250' }, { key: 'failure_archive_retention_days', value: '30' }], fail = false;
  const slots = [], saved = [], callbacks = [];
  let renderingPage = false;
  const jsx = (type, props) => ({ type, props });
  const imports = {
    react: { useId: () => 'fixture', useRef: value => slots[cursor++] ??= { current: value },
      useState(init) { if (renderingPage) return [init, () => {}]; const i = cursor++; if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init; return [slots[i], value => { slots[i] = value; }]; },
      useEffect(fn, deps) { const i = cursor++; if (!slots[i] || deps.some((dep, j) => slots[i][j] !== dep)) { slots[i] = deps; pending.push(fn); } } },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'lucide-react': { ScrollText: 'icon', Trash2: 'icon' },
    'use-intl': { useTranslations: () => key => key },
    '@/api/log': { useClearLogs: () => ({ mutate() {}, isPending: false }) },
    '@/api/setting': { SettingKey: { LogRetentionLimit: 'log_retention_limit', FailureArchiveRetentionDays: 'failure_archive_retention_days' }, useSettingList: () => ({ data: rows }), useSetSetting: () => ({ isPending: false, mutate(value, cb) { saved.push(value); callbacks.push(cb); } }) },
    '@/provider/locale': { useLocaleSelection: () => ({ resolvedLocale: 'en' }) },
    '@/components/ui/button': { Button: 'button' }, '@/components/ui/input': { Input: 'input' },
    sonner: { toast: { success() {}, error() {} } },
  };
  const code = ts.transpileModule(readFileSync(new URL('../src/components/modules/setting/Log.tsx', import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = createContext({}); const module = new SourceTextModule(code, { context });
  await module.link(name => { const values = imports[name]; assert.ok(values, name); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
  await module.evaluate();
  const field = (which, active = true) => {
    renderingPage = true;
    const page = which === 0 ? module.namespace.SettingLog({ active }) : module.namespace.SettingFailureArchive({ active });
    renderingPage = false;
    const item = all(page, node => typeof node.type === 'function' && node.type.name === 'RetentionField')[0];
    cursor = 0; pending = []; const tree = item.type(item.props); pending.splice(0).forEach(fn => fn()); return tree;
  };
  return { field, saved, input(which = 0, active = true) { return all(field(which, active), node => node.type === 'input')[0]; },
    settle() { const cb = callbacks.shift(); fail ? cb.onError(Error('offline')) : cb.onSuccess(); cb.onSettled(); },
    failure(value) { fail = value; }, rows(value) { rows = value; } };
}
function all(tree, matches) { if (!tree || typeof tree !== 'object') return []; return [...(matches(tree) ? [tree] : []), ...[tree.props?.children].flat(Infinity).flatMap(child => all(child, matches))]; }
const plain = value => JSON.parse(JSON.stringify(value));

test('retention fields enforce exact ranges, deduplicate Enter/blur and retain failed draft for retry', async () => {
  for (const [which, key, maximum, valid] of [[0, 'log_retention_limit', 10000, '500'], [1, 'failure_archive_retention_days', 365, '45']]) {
    const f = await fixture(); f.field(which);
    assert.equal(f.input(which).props.max, maximum);
    for (const value of ['0', String(maximum + 1), '1.5', 'bad']) { f.input(which).props.onChange({ target: { value } }); f.input(which).props.onBlur(); assert.equal(f.saved.length, 0); assert.equal(f.input(which).props['aria-invalid'], true); }
    f.input(which).props.onChange({ target: { value: valid } });
    let prevented = false; f.input(which).props.onKeyDown({ key: 'Enter', preventDefault() { prevented = true; } }); f.input(which).props.onBlur();
    assert.equal(prevented, true); assert.equal(f.saved.length, 1);
    f.failure(true); f.settle(); assert.equal(f.input(which).props.value, valid);
    assert.equal(f.input(which).props['aria-invalid'], true);
    f.failure(false); f.input(which).props.onBlur(); f.settle(); f.input(which).props.onBlur();
    assert.equal(f.saved.length, 2); assert.deepEqual(plain(f.saved[0]), { key, value: valid });
    assert.equal(f.input(which).props['aria-invalid'], false);
  }
});

test('late success and failure preserve a newer draft and allow its later submission', async () => {
  for (const failure of [false, true]) {
    const f = await fixture(); f.field(0);
    f.input().props.onChange({ target: { value: '500' } }); f.input().props.onBlur();
    f.input().props.onChange({ target: { value: '600' } });
    f.failure(failure); f.settle();
    assert.equal(f.input().props.value, '600');
    assert.equal(f.input().props['aria-invalid'], false);
    f.failure(false); f.input().props.onBlur(); f.settle();
    assert.deepEqual(plain(f.saved), [{ key: 'log_retention_limit', value: '500' }, { key: 'log_retention_limit', value: '600' }]);
  }
});

test('blank values restore defaults, drafts survive refetch, and unloaded or inactive fields cannot save', async () => {
  for (const [which, key, fallback] of [[0, 'log_retention_limit', 100], [1, 'failure_archive_retention_days', 7]]) {
    const f = await fixture(); f.field(which);
    f.input(which).props.onChange({ target: { value: '' } });
    f.rows([{ key, value: '300' }]); f.field(which);
    assert.equal(f.input(which).props.value, '');
    f.input(which).props.onBlur(); f.settle(); f.input(which).props.onBlur();
    assert.deepEqual(plain(f.saved), [{ key, value: String(fallback) }]);
    f.rows(undefined); assert.equal(f.input(which).props.disabled, true); f.input(which).props.onBlur();
    assert.equal(f.saved.length, 1);
    f.rows([{ key, value: '300' }]); f.input(which).props.onChange({ target: { value: '20' } });
    assert.equal(f.input(which, false).props.disabled, true); f.input(which, false).props.onBlur();
    assert.equal(f.saved.length, 1);
  }
});
