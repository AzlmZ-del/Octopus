import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture(file, resolvedLocale) {
  const calls = [];
  const source = readFileSync(new URL('../src/components/modules/' + file, import.meta.url), 'utf8');
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const jsx = (type, props) => ({ type, props });
  const icons = new Proxy({}, { get: (_, name) => String(name) });
  const metric = { raw: 0, formatted: { value: '0', unit: '' } };
  const stats = Object.fromEntries(['total_cost','request_success','request_failed','request_count','wait_time','total_token','input_token','output_token','input_cost','output_cost'].map(key => [key, metric]));
  const known = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react': { useCallback: fn => fn, useRef: value => ({ current: value }), useState: value => [typeof value === 'function' ? value() : value, () => {}], useEffect() {} },
    'use-intl': { useTranslations: () => key => key },
    '@/provider/locale': { useLocaleSelection: () => ({ locale: 'system', resolvedLocale, setLocale: value => calls.push(value) }) },
    '@/provider/theme': { useTheme: () => ({ theme: 'system', setTheme() {} }) },
    '@/api/apikey': { useAPIKeyDashboardStats: () => ({ data: { stats, info: { api_key: 'offline-fixture', supported_models: [] } } }) },
    '@/api/user': { useAuthStore: () => ({ logout() {} }) },
    '@/api/channel': { useChannelDetail: () => ({}), useCreateChannel: () => ({}), useUpdateChannel: () => ({}) },
    '@/lib/channel-presets': { CHANNEL_PRESETS: [{ id: 'fixture', label: 'Fixture', Icon: 'FixtureIcon', description: { en: 'English fixture', zh_hans: '简体样本', zh_hant: '繁體樣本' } }], IMG_GEN: '', IMG_EDIT: '' },
    '@/components/ui/morphing-dialog': { useMorphingDialog: () => ({ setIsOpen() {} }) },
    '@uidotdev/usehooks': { useCopyToClipboard: () => [null, () => {}] },
  };
  const imports = {};
  for (const statement of parsed.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue;
    const specifier = statement.moduleSpecifier.text;
    assert.notEqual(specifier, '@/stores/setting', 'Page must read its owning language provider');
    const clause = statement.importClause;
    const values = { ...(known[specifier] ?? {}) };
    if (clause?.name && !Object.hasOwn(values, 'default')) values.default = () => {};
    for (const item of clause?.namedBindings?.elements ?? []) {
      if (item.isTypeOnly) continue;
      const name = item.propertyName?.text ?? item.name.text;
      if (!Object.hasOwn(values, name)) values[name] = specifier === 'lucide-react' ? icons[name] : name;
    }
    imports[specifier] = values;
  }
  imports['react/jsx-runtime'] = known['react/jsx-runtime'];
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const context = createContext({});
  const module = new SourceTextModule(code, { context });
  await module.link(name => {
    if (name === './state') {
      const state = readFileSync(new URL('../src/components/modules/channel/state.ts', import.meta.url), 'utf8');
      return new SourceTextModule(ts.transpileModule(state, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText, { context });
    }
    assert.ok(imports[name], name);
    const values = imports[name];
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  return { api: module.namespace, calls };
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
}
const text = tree => nodes(tree).flatMap(node => [node.props?.children].flat(Infinity).filter(value => typeof value === 'string')).join(' ');

test('channel preset descriptions use resolved instance language rather than the system selection string', async () => {
  for (const [locale, description] of [['en', 'English fixture'], ['zh_hans', '简体样本'], ['zh_hant', '繁體樣本']]) {
    const f = await fixture('channel/Form.tsx', locale);
    const fields = f.api.ChannelForm({});
    assert.ok(text(fields.type(fields.props)).includes(description));
  }
});

test('dashboard cycles language from the resolved host language through its owning provider', async () => {
  for (const [locale, next] of [['zh_hans', 'zh_hant'], ['zh_hant', 'en'], ['en', 'zh_hans']]) {
    const f = await fixture('apikey-dashboard/index.tsx', locale);
    const button = nodes(f.api.APIKeyDashboard()).find(node => node.type === 'Button' && nodes(node).some(child => child.type === 'Languages'));
    assert.ok(button);
    button.props.onClick();
    assert.deepEqual(f.calls, [next]);
  }
});
