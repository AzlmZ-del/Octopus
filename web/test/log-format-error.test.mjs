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
    '@/api/log': { getRetryErrors: log => log.retry_errors ?? [], useLogRequestBody: () => ({}), useLogResponseBody: () => ({}), useStopRequest: () => ({ isPending: false }) },
    '@/api/group': { useGroup: () => ({}), useUpdateGroup: () => ({}) },
    '@/api/channel': { Protocol: { OpenAIChatCompletion: 2, OpenAIResponse: 4, AnthropicMessage: 8 } },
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

const sampleLog = (patch = {}) => ({
  id: 1, model: 'Group A / requested-model / revision', target_model: 'actual-model', target_channel_key: 'Channel · Key',
  target_key_name: 'Key', protocol: 2, target_protocol: 4, status: 'success', round: 1, reasoning_effort: 'xhigh',
  started_at: '2026-12-11T11:22:09.000Z', duration: 13190000000, first_token_duration: 2300000000,
  stream_duration: 10000000000, response_duration: 0, api_key_name: 'DSH', output_chars: 25, cost: .123456,
  usage: { prompt_tokens: 1000, completion_tokens: 25, total_tokens: 1025, prompt_tokens_details: { cached_tokens: 600, write_cached_tokens: 50 } },
  retry_errors: [], ...patch,
});
const cardTree = (f, log) => { const body = f.item.LogCard({ log }).props.children; return body.type(body.props); };
const metricsTree = (f, log, variant = 'card', now = Date.parse(log.started_at) + 20000) => {
  const component = nodes(cardTree(f, log)).find(node => node.type?.name === 'LogMetrics');
  return component.type({ ...component.props, log, now, variant });
};
const descendants = tree => [tree].flat(Infinity).flatMap(nodes);
const renderedText = tree => {
  if (Array.isArray(tree)) return Array.from(tree, renderedText).join('');
  return tree && typeof tree === 'object' ? renderedText(tree.props?.children) : tree == null ? '' : String(tree);
};

test('log card centers its logo and separates requested group/model from the actual route', async () => {
  const f = await displayFixture('zh_hans'), tree = cardTree(f, sampleLog());
  const all = nodes(tree), badge = value => all.find(node => node.type === 'Badge' && renderedText(node) === value);
  assert.ok(all.some(node => node.props.className === 'p-4 grid grid-cols-[auto_1fr] gap-4 items-stretch'));
  const logo = all.find(node => node.props.className === 'hidden self-stretch items-center md:flex');
  assert.equal(logo.props['aria-hidden'], 'true'); assert.equal(logo.props.children.props.width, 40);
  assert.equal(badge('Group A').props.style.backgroundColor, 'light-dark(#dbeafe, #172e50)');
  assert.equal(badge('Group A').props.style.color, 'light-dark(#1e40af, #bfdbfe)');
  assert.ok(nodes(badge('requested-model / revision')).some(node => node.type === 'Sparkles'));
  assert.ok(nodes(badge('xhigh')).some(node => node.type === 'Brain'));
  assert.equal(renderedText(tree).indexOf('actual-model') < renderedText(tree).indexOf('Channel · Key'), true);
  assert.equal(badge('Channel · Key').props.title, 'Channel · Key');
  const fallback = cardTree(f, sampleLog({ model: 'Legacy name', reasoning_effort: '', target_channel_key: '' }));
  assert.equal(renderedText(fallback).split('Legacy name').length - 1, 1);
  assert.equal(nodes(fallback).some(node => node.type === 'Sparkles'), false);
  assert.ok(nodes(fallback).some(node => node.type === 'Badge' && node.props.children === 'Key'));
});

test('log detail preserves the requested title and places actual model before channel with a key fallback', async () => {
  const f = await displayFixture('en');
  for (const target_channel_key of ['Channel · Key', '']) {
    const log = sampleLog({ target_channel_key });
    const component = nodes(cardTree(f, log)).find(node => node.type?.name === 'LogDetail');
    const detail = component.type(component.props);
    const title = nodes(detail).find(node => node.type === 'MorphingDialogTitle');
    const label = target_channel_key || 'Key';
    assert.ok(renderedText(title).includes('Chat'));
    assert.ok(renderedText(title).includes('Response'));
    assert.ok(renderedText(title).includes(log.model));
    assert.ok(renderedText(title).indexOf('actual-model') < renderedText(title).indexOf(label));
    assert.equal(nodes(title).some(node => node.type === 'Sparkles'), false);
    const badge = nodes(title).find(node => node.type === 'Badge' && node.props.children === label);
    assert.equal(badge.props.title, target_channel_key || undefined);
  }
});

test('log metric hints match all locales in cards and details with reference precision', async () => {
  for (const [locale, time, caller, cost] of [
    ['zh_hans', '请求开始时间', '调用方标识', '本次请求成本'],
    ['zh_hant', '請求開始時間', '呼叫方識別', '本次請求成本'],
    ['en', 'Request started at', 'Caller ID', 'Request cost'],
  ]) {
    const f = await displayFixture(locale);
    for (const variant of ['card', 'footer']) {
      const tree = metricsTree(f, sampleLog(), variant), all = descendants(tree);
      const tips = all.filter(node => node.type === 'TooltipContent');
      assert.equal(tips.length, 11);
      const tooltips = all.filter(node => node.type === 'Tooltip');
      assert.equal(tooltips.length, 11);
      assert.ok(tooltips.every(node => node.props.disableHoverableContent === true), 'metric hints must close on trigger leave without waiting for the floating content');
      assert.equal(tips[0].props.children, time); assert.equal(tips[1].props.children, caller); assert.equal(tips[10].props.children, cost);
      assert.ok(tips.every(node => node.props.side === 'top' && node.props.sideOffset === 6));
      assert.ok(all.some(node => node.props.title === 'DSH'));
      assert.ok(all.some(node => node.type === 'span' && node.props.children === '2.5t/s'));
      assert.ok(all.some(node => node.type === 'span' && node.props.children === '0.1235'));
      const triggers = all.filter(node => node.type === 'TooltipTrigger');
      assert.ok(triggers.every(node => node.props.asChild && node.props.children.type === 'div'));
    }
  }
});

test('waiting, retry, streaming and completed logs retain their status indicators and metric sources', async () => {
  const f = await displayFixture('en');
  for (const [status, round, color] of [['running', 1, 'text-muted-foreground/50'], ['running', 2, 'text-red-500'], ['committed', 2, 'text-green-500']]) {
    const log = sampleLog({ status, round, output_chars: 37 });
    const spinner = nodes(cardTree(f, log)).find(node => node.type === 'Loader2');
    assert.ok(spinner.props.className.includes(color));
    const all = descendants(metricsTree(f, log));
    assert.ok(all.some(node => node.type === 'span' && node.props.children === '20.00s'));
    assert.ok(all.some(node => node.type === 'span' && node.props.children === '3.7c/s'));
  }
  for (const status of ['success', 'failed', 'canceled']) {
    const tree = cardTree(f, sampleLog({ status }));
    assert.ok(nodes(tree).some(node => node.type === 'ArrowRight'));
    assert.equal(nodes(tree).some(node => node.type === 'Loader2'), false);
  }
  const waiting = descendants(metricsTree(f, sampleLog({ status: 'running', first_token_duration: 0, stream_duration: 0, output_chars: 0, cost: 0 })));
  assert.equal(waiting.filter(node => node.type === 'span' && node.props.children === '-').length, 2);
  assert.ok(waiting.some(node => node.type === 'span' && node.props.children === '0.0000'));
});

test('cache hit rate keeps one decimal without rounding to an integer first', async () => {
  const f = await displayFixture('en');
  for (const variant of ['card', 'footer']) {
    for (const [prompt, cached, expected] of [[1000, 997, '99.7%'], [3, 2, '66.7%'], [1000, 1000, '100.0%'], [1000, 0, '0.0%'], [0, 0, '0.0%']]) {
      const log = sampleLog({ usage: { ...sampleLog().usage, prompt_tokens: prompt, prompt_tokens_details: { cached_tokens: cached } } });
      const cell = descendants(metricsTree(f, log, variant)).find(node => node.type === 'div' && nodes(node).some(child => child.type === 'Percent'));
      assert.equal(nodes(cell).find(node => node.type === 'span').props.children, expected);
    }
  }
});

test('latency colors use raw timings at each threshold in both cards and details', async () => {
  const f = await displayFixture('en');
  const green = 'text-[#059669] dark:text-[#34d399]';
  const amber = 'text-[#d97706] dark:text-[#fbbf24]';
  const orange = 'text-[#ea580c] dark:text-[#fb923c]';
  const red = 'text-[#dc2626] dark:text-[#f87171]';
  const checkMetric = (tree, icon, expected, iconColor) => {
    const cell = descendants(tree).find(node => node.type === 'div' && nodes(node).some(child => child.type === icon));
    const symbol = nodes(cell).find(node => node.type === icon);
    const value = nodes(cell).find(node => node.type === 'span');
    assert.equal(value.props.className || '', expected);
    assert.equal(symbol.props.className, `size-3.5 shrink-0 ${iconColor}`);
  };
  for (const variant of ['card', 'footer']) {
    for (const [ms, expected] of [[1, green], [9999, green], [10000, amber], [29999, amber], [30000, orange], [59999, orange], [60000, red], [180000, red]]) {
      checkMetric(metricsTree(f, sampleLog({ first_token_duration: ms * 1e6 }), variant), 'Zap', expected, 'text-amber-500');
    }
    for (const [ms, expected] of [[0, green], [59999, green], [60000, amber], [179999, amber], [180000, orange], [299999, orange], [300000, red], [600000, red]]) {
      for (const status of ['success', 'failed', 'canceled', 'running', 'committed']) {
        const log = sampleLog({ status, duration: ms * 1e6 });
        checkMetric(metricsTree(f, log, variant, Date.parse(log.started_at) + ms), 'Cpu', expected, 'text-blue-500');
      }
    }
    const waiting = metricsTree(f, sampleLog({ status: 'running', first_token_duration: 0 }), variant);
    checkMetric(waiting, 'Zap', '', 'text-amber-500');
    const firstToken = descendants(waiting).find(node => node.type === 'div' && nodes(node).some(child => child.type === 'Zap'));
    assert.equal(nodes(firstToken).find(node => node.type === 'span').props.children, '-');
    assert.equal(nodes(firstToken).find(node => node.type === 'Zap').props.className, 'size-3.5 shrink-0 text-amber-500');
  }
});

test('english and empty input pass through untouched', async () => {
  const format = await load();
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(format('HTTP 500: boom', 'en')), { title: 'HTTP 500: boom', detail: '', raw: 'HTTP 500: boom' });
  assert.deepEqual(plain(format('', 'zh_hans')), { title: '', detail: '', raw: '' });
  assert.equal(format('unmapped failure', 'zh_hans').title, 'unmapped failure');
});
