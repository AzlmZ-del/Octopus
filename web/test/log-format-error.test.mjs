import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function load() {
  const code = ts.transpileModule(readFileSync(new URL('../src/components/modules/log/format-error.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = createContext({});
  const module = new SourceTextModule(code, { context });
  await module.link(() => new SyntheticModule([], function () { }, { context }));
  await module.evaluate();
  return module.namespace.formatOctopusError;
}

test('error formatting keeps the reference wording for HTTP failures', async () => {
  const format = await load();
  const unauthorized = format('HTTP 401: {"error":{"message":"invalid_api_key"}}', 'zh_hans');
  assert.match(unauthorized.title, /密钥无效或未授权 \(401\)/);
  assert.equal(unauthorized.detail, '请检查渠道 API Key 是否填写正确或已失效');
  assert.equal(unauthorized.raw, 'HTTP 401: {"error":{"message":"invalid_api_key"}}');

  const traditional = format('HTTP 429: too many requests', 'zh_hant');
  assert.match(traditional.title, /請求過於頻繁或觸發限流 \(429\)/);
});

test('error formatting covers timeouts, groups and network failures', async () => {
  const format = await load();
  assert.match(format('upstream first event timeout after 30000ms', 'zh_hans').title, /首字响应超时（超过 30 秒未返回数据）/);
  assert.match(format('no available member in group "默认"', 'zh_hans').title, /分组「默认」暂无可用成员/);
  assert.match(format('group 7 not found', 'zh_hans').title, /未找到对应分组 \(ID: 7\)/);
  assert.match(format('connect ECONNREFUSED 127.0.0.1:8080', 'zh_hans').title, /连接被拒绝/);
  assert.match(format('request canceled by user', 'zh_hans').title, /请求已由用户手动取消/);
});

test('temporary upstream unavailability is localized without inventing an HTTP status', async () => {
  const format = await load(), raw = 'Upstream service temporarily unavailable';
  assert.equal(format(raw, 'zh_hans').title, '上游服务暂不可用');
  assert.equal(format(raw, 'zh_hant').title, '上游服務暫不可用');
  assert.equal(format(raw, 'en').title, raw);
  assert.equal(format(raw, 'zh_hans').raw, raw);
  assert.equal(format(raw, 'zh_hans').title.includes('503'), false);
});

const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
async function displayFixture(locale) {
  const context = createContext({}), jsx = (type, props) => ({ type, props });
  const compile = source => ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const formatter = new SourceTextModule(compile(readFileSync(new URL('../src/components/modules/log/format-error.ts', import.meta.url), 'utf8')), { context });
  await formatter.link(() => { throw Error('Unexpected formatter import'); }); await formatter.evaluate();
  const dependencies = {
    react: { memo: fn => fn, useEffect() {}, useMemo: fn => fn(), useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'use-intl': { useTranslations: () => (key, values) => key + (values ? ':' + JSON.stringify(values) : '') },
    '@/provider/locale': { useLocaleSelection: () => ({ resolvedLocale: locale }) },
    '@/api/log': { getRetryErrors: log => log.retry_errors ?? [] },
    '@/lib/utils': { cn: (...items) => items.filter(Boolean).join(' ') },
    '@/lib/model-icons': { getModelIcon: () => ({ Icon: 'ModelIcon', className: '', color: 'green' }) },
    '@/components/ui/morphing-dialog': { useMorphingDialog: () => ({ isOpen: false }) },
  };
  const loadDisplay = async file => {
    const source = readFileSync(new URL('../src/components/modules/log/' + file, import.meta.url), 'utf8');
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const imports = new Map(ast.statements.filter(ts.isImportDeclaration).map(node => [node.moduleSpecifier.text, node.importClause]));
    const module = new SourceTextModule(compile(source), { context });
    await module.link(name => {
      if (name === './format-error') return formatter;
      const clause = imports.get(name), bindings = clause?.namedBindings;
      const names = [...new Set([...Object.keys(dependencies[name] ?? {}), 'default', ...(bindings && ts.isNamedImports(bindings) ? bindings.elements.map(item => item.propertyName?.text ?? item.name.text) : [])])];
      const values = Object.fromEntries(names.map(key => [key, dependencies[name]?.[key] ?? key]));
      return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
    });
    await module.evaluate(); return module.namespace;
  };
  return { item: await loadDisplay('Item.tsx'), history: await loadDisplay('RetryHistory.tsx') };
}

test('card and retry history share formatted summaries while raw errors remain available for copying', async () => {
  const raw = 'Upstream service temporarily unavailable';
  for (const [locale, title] of [['zh_hans', '上游服务暂不可用'], ['zh_hant', '上游服務暫不可用'], ['en', raw]]) {
    const f = await displayFixture(locale);
    const log = { error: raw, status: 'failed', retry_errors: [{ round: 1, error: raw }] };
    const wrapper = f.item.LogCard({ log }).props.children;
    const card = wrapper.type(wrapper.props), summary = nodes(card).find(node => node.props.className === 'octo-err-title line-clamp-2');
    assert.ok(summary); assert.ok(summary.props.children.includes(title));
    const history = f.history.RetryHistory({ errors: log.retry_errors, active: false });
    assert.equal(nodes(history).find(node => node.type === 'CopyIconButton').props.text, raw);
    const original = nodes(history).find(node => node.type === 'pre');
    assert.equal(original?.props.children, locale === 'en' ? undefined : raw);
    const pending = f.history.RetryHistoryPending({ round: 2, error: raw });
    assert.ok(nodes(pending).some(node => node.props.children === title));
    const success = f.item.LogCard({ log: { ...log, status: 'success' } }).props.children;
    assert.equal(nodes(success.type(success.props)).some(node => node.props.className === 'octo-err-title line-clamp-2'), false);
  }
});

test('english and empty input pass through untouched', async () => {
  const format = await load();
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(format('HTTP 500: boom', 'en')), { title: 'HTTP 500: boom', detail: '', raw: 'HTTP 500: boom' });
  assert.deepEqual(plain(format('', 'zh_hans')), { title: '', detail: '', raw: '' });
  assert.equal(format('unmapped failure', 'zh_hans').title, 'unmapped failure');
});
