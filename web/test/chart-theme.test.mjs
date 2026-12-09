import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/modules/home/chart.tsx', import.meta.url), 'utf8');

test('chart reads its own theme after mount and updates concrete SVG colors for theme and metric changes', async () => {
    let theme = 'dark', metric = 'cost', color = '', effect;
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
        '@/lib/utils': { formatCount: value => ({ formatted: { value, unit: '' } }), formatMoney: value => ({ formatted: { value, unit: '' } }) },
        '@/provider/theme': { useTheme: () => ({ resolvedTheme: theme }) },
        './store': { PERIOD_SEQUENCE: ['1'], periodSinceDate: () => '', useHomeViewStore: selector => selector({ chartMetricType: metric, chartPeriod: '1' }) },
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
});
