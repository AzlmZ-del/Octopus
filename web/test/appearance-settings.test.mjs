import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function render(selection) {
  const calls = [];
  const source = readFileSync(new URL('../src/components/modules/setting/Appearance.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const context = createContext({});
  const jsx = (type, props) => ({ type, props });
  const imports = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/provider/theme': { useTheme: () => ({ theme: 'system', setTheme: value => calls.push(['theme', value]) }) },
    '@/provider/locale': { useLocaleSelection: () => ({ locale: selection, setLocale: value => calls.push(['locale', value]) }) },
    'use-intl': { useTranslations: () => key => key },
    'lucide-react': { Sun: 'Sun', Moon: 'Moon', Monitor: 'Monitor', Languages: 'Languages' },
    '@/components/ui/select': Object.fromEntries(['Select', 'SelectContent', 'SelectItem', 'SelectTrigger', 'SelectValue'].map(key => [key, key])),
  };
  const module = new SourceTextModule(code, { context });
  await module.link(name => {
    assert.ok(Object.hasOwn(imports, name), 'Unexpected dependency: ' + name);
    const values = imports[name];
    return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  return { tree: module.namespace.SettingAppearance(), calls };
}
function all(tree, type) {
  if (!tree || typeof tree !== 'object') return [];
  return [...(tree.type === type ? [tree] : []), ...[tree.props?.children].flat(Infinity).flatMap(child => all(child, type))];
}

test('appearance uses its owning language provider and can restore system without touching a global store', async () => {
  for (const selection of ['system', 'en', 'zh_hans', 'zh_hant']) {
    const f = await render(selection);
    const [theme, locale] = all(f.tree, 'Select');
    assert.equal(locale.props.value, selection);
    assert.deepEqual(all(locale, 'SelectItem').map(item => item.props.value), ['system', 'zh_hans', 'zh_hant', 'en']);
    locale.props.onValueChange('en');
    locale.props.onValueChange('system');
    theme.props.onValueChange('dark');
    assert.deepEqual(f.calls, [['locale', 'en'], ['locale', 'system'], ['theme', 'dark']]);
    assert.deepEqual(all(theme, 'SelectItem').map(item => item.props.value), ['light', 'dark', 'system']);
  }
});
