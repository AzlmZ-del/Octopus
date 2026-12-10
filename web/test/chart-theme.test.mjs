import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/modules/home/chart.tsx', import.meta.url), 'utf8');

test('request counts retain integer precision while token and money formatting stay scaled', async () => {
    const context = createContext({});
    const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
    const utils = new SourceTextModule(compile('../src/lib/utils.ts'), { context });
    await utils.link(name => new SyntheticModule([name === 'clsx' ? 'clsx' : 'twMerge'], function () { this.setExport(name === 'clsx' ? 'clsx' : 'twMerge', value => value); }, { context }));
    await utils.evaluate();
    for (const [input, expected] of [[undefined, '0'], [0, '0'], [65, '65'], [6628, '6628'], [1000001, '1000001']]) {
        assert.equal(utils.namespace.formatInteger(input).formatted.value, expected);
        assert.equal(utils.namespace.formatInteger(input).formatted.unit, '');
    }
    const stats = new SourceTextModule(compile('../src/api/stats.ts'), { context });
    await stats.link(name => {
        if (name === '@/lib/utils') return utils;
        const values = name === '@tanstack/react-query' ? { queryOptions: value => value, useQuery() {} }
            : name === './client' ? { apiRequest() { throw Error('No network expected'); } }
            : { statsDailyQueryOptions: {}, statsHourlyQueryOptions: {}, statsTotalQueryOptions: {} };
        return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
    });
    await stats.evaluate();
    const result = stats.namespace.formatStatsMetrics({ input_token: 5600000, cached_token: 0, cache_write_token: 0, output_token: 38550, input_cost: .04, output_cost: .02, wait_time: 1000, request_success: 64, request_failed: 1 });
    assert.equal(result.request_count.formatted.value, '65');
    assert.equal(result.request_success.formatted.value, '64');
    assert.equal(result.request_failed.formatted.value, '1');
    assert.equal(result.input_token.formatted.unit, 'M');
    assert.equal(result.total_cost.formatted.value, '0.06');
});

test('chart reads its own theme after mount and updates concrete SVG colors for theme and metric changes', async () => {
    let theme = 'dark', metric = 'cost', color = '', effect, period = '1';
    const node = {}, ref = { current: null }, reads = [];
    const jsx = (type, props) => ({ type, props });
    const context = createContext({ getComputedStyle(target) {
        assert.equal(target, node);
        return { getPropertyValue(name) { reads.push(name); return `${theme}:${name}`; } };
    } });
    const imports = {
        react: { Fragment: 'Fragment', useId: () => ':fixture:', useMemo: fn => fn(), useRef: () => ref, useState: () => [color, value => { color = value; }], useEffect: fn => { effect = fn; } },
        'react/jsx-runtime': { jsx, jsxs: jsx },
        recharts: Object.fromEntries(['Area', 'AreaChart', 'CartesianGrid', 'XAxis', 'YAxis'].map(name => [name, name])),
        'use-intl': { useTranslations: () => key => key },
        '@/api/stats': { useStatsDaily: () => ({ data: [] }), useStatsHourly: () => ({ data: [] }) },
        '@/components/ui/chart': Object.fromEntries(['ChartContainer', 'ChartTooltip', 'ChartTooltipContent'].map(name => [name, name])),
        '@/components/common/AnimatedNumber': { AnimatedNumber: 'AnimatedNumber' },
        '@/lib/utils': { formatCount: value => ({ formatted: { value, unit: '' } }), formatInteger: value => ({ formatted: { value: Math.round(value).toString(), unit: '' } }), formatMoney: value => ({ formatted: { value, unit: '' } }) },
        '@/provider/theme': { useTheme: () => ({ resolvedTheme: theme }) },
        './store': { PERIOD_SEQUENCE: ['1', '7', '30', 'all'], periodSinceDate: () => '', useHomeViewStore: selector => selector({ chartMetricType: metric, chartPeriod: period, setChartPeriod: value => { period = value; } }) },
        './metric-tabs': { MetricTabs: 'MetricTabs' },
    };
    const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = new SourceTextModule(code, { context });
    await module.link(name => {
        const values = imports[name]; assert.ok(values, name);
        return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
    });
    await module.evaluate();
    const find = (tree, type) => {
        if (!tree || typeof tree !== 'object') return;
        if (tree.type === type) return tree;
        for (const child of [tree.props?.children].flat()) { const found = find(child, type); if (found) return found; }
    };
    const render = () => module.namespace.StatsChart();
    let tree = render();
    assert.equal(reads.length, 0);
    tree.props.ref.current = node;
    effect(); tree = render();
    assert.equal(find(tree, 'Area').props.stroke, 'dark:--chart-1');
    assert.equal(find(tree, 'stop').props.stopColor, 'dark:--chart-1');
    theme = 'light'; render(); effect(); tree = render();
    assert.equal(find(tree, 'stop').props.stopColor, 'light:--chart-1');
    metric = 'tokens'; render(); effect(); tree = render();
    assert.equal(find(tree, 'Area').props.stroke, 'light:--chart-3');
    const periodButton = find(tree, 'button');
    assert.equal(periodButton.props.type, 'button');
    for (const expected of ['7', '30', 'all', '1']) {
        find(render(), 'button').props.onClick();
        assert.equal(period, expected);
    }
    metric = 'count'; tree = render();
    assert.equal(find(tree, 'YAxis').props.tickFormatter(65), '65');
});
