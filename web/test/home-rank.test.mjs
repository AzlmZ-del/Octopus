import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/modules/home/rank.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/components/modules/home/rank.css', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const flatten = node => node == null || typeof node === 'boolean' ? [] : Array.isArray(node) ? node.flatMap(flatten) : typeof node !== 'object' ? [node] : [node, ...flatten(node.props?.children)];
const hasClass = (node, name) => String(node?.props?.className ?? '').split(' ').includes(name);
const byClass = (tree, name) => flatten(tree).filter(node => hasClass(node, name));
const text = node => flatten(node).filter(value => typeof value !== 'object').join('');
const metric = (raw, value = String(raw), unit = '') => ({ raw, formatted: { value, unit } });
const metrics = (success, failed, tokens, cost, cached = 517, input = 1000) => ({
    request_success: metric(success), request_failed: metric(failed), request_count: metric(success + failed),
    input_token: metric(input), cached_token: metric(cached), total_token: metric(tokens), total_cost: metric(cost),
});
const channels = [
    { channel_id: 1, channel_name: '星驰', formatted: metrics(6161, 467, 2.23e9, 2300) },
    { channel_id: 2, channel_name: 'TokenShop', formatted: metrics(510, 0, 128.19e6, 54.89, 901) },
];

async function fixture(channelRows = channels, groupRows = []) {
    const calls = [];
    const state = { chartPeriod: '7', isChannelNameHidden: false, channelRankSort: { key: 'cost', desc: true }, groupRankSort: { key: 'cost', desc: true },
        setChannelRankSort: value => { state.channelRankSort = value; }, setGroupRankSort: value => { state.groupRankSort = value; },
    };
    const jsx = (type, props) => ({ type, props });
    const context = createContext({});
    const imports = {
        'react/jsx-runtime': { jsx, jsxs: jsx },
        'lucide-react': { ArrowDown: 'down', ArrowUp: 'up', TrendingUp: 'empty' },
        'use-intl': { useTranslations: () => key => key },
        '@/api/channel': { useChannelStatsByPeriod: days => { calls.push(['channel', days]); return { data: channelRows }; } },
        '@/api/stats': { cacheRate: (input, cached) => input ? cached / input * 100 : 0, useGroupStatsByPeriod: days => { calls.push(['group', days]); return { data: groupRows }; } },
        './store': { PERIOD_DAYS: { '1': 1, '7': 7, '30': 30, all: 0 }, useHomeViewStore: selector => selector(state) },
        './rank.css': {},
    };
    const module = new SourceTextModule(code, { context });
    await module.link(name => {
        const values = imports[name]; assert.ok(values, name);
        return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
    });
    await module.evaluate();
    const render = () => module.namespace.Rank().props.children.map(node => node.type(node.props));
    return { render, state, calls };
}

test('rank restores total/split counts, cache and success rates, share bars and both responsive sort controls', async () => {
    const f = await fixture();
    const [tree] = f.render();
    const buttons = byClass(tree, 'octo-rank-sort');
    assert.equal(buttons.length, 6);
    assert.equal(buttons.filter(node => node.props['aria-pressed']).length, 2);
    assert.equal(text(byClass(tree, 'octo-rank-total-count')[0]), '2');
    assert.deepEqual(byClass(tree, 'octo-rank-badge').map(text), ['1', '2']);
    assert.deepEqual(byClass(tree, 'octo-rank-cell-count').map(node => text(byClass(node, 'octo-rank-num')[0])), ['6628', '510']);
    assert.deepEqual(byClass(tree, 'octo-rank-ok').map(text), ['6161', '510']);
    assert.deepEqual(byClass(tree, 'octo-rank-err').map(text), ['467']);
    assert.deepEqual(byClass(tree, 'octo-rank-zero').map(text), ['0']);
    assert.equal(text(byClass(tree, 'octo-rank-chip')[0]), 'cacheRate 51.7%');
    assert.equal(text(byClass(tree, 'octo-rank-chip')[1]), 'successRate 93.0%');
    assert.equal(byClass(tree, 'octo-rank-bar-fill')[0].props.style.width, `${2300 / 2354.89 * 100}%`);
    buttons.find(node => node.props['aria-pressed']).props.onClick();
    assert.deepEqual({ ...f.state.channelRankSort }, { key: 'cost', desc: false });
    assert.deepEqual(byClass(f.render()[0], 'octo-rank-name').map(text), ['TokenShop', '星驰']);
    buttons[0].props.onClick();
    assert.deepEqual({ ...f.state.channelRankSort }, { key: 'count', desc: true });
    const countTree = f.render()[0];
    assert.equal(byClass(countTree, 'octo-rank-bar-fill')[0].props.style.width, `${6628 / 7138 * 100}%`);
    assert.ok(byClass(countTree, 'octo-rank-cell-count').every(node => node.props['data-active']));
});

test('rank keeps independent period-based group stats and hides channel title without blurring group names', async () => {
    const f = await fixture(channels, [{ group_id: 8, group_name: '真实分组', formatted: metrics(9, 1, 30, 7, 200, 1000) }]);
    f.state.isChannelNameHidden = true;
    const [channel, group] = f.render();
    assert.deepEqual(f.calls, [['channel', 7], ['group', 7]]);
    for (const name of byClass(channel, 'octo-rank-name')) {
        assert.ok(name.props.className.includes('blur-[3px]'));
        assert.equal(name.props.title, undefined);
    }
    const groupName = byClass(group, 'octo-rank-name')[0];
    assert.equal(text(groupName), '真实分组');
    assert.equal(groupName.props.title, '真实分组');
    assert.equal(groupName.props.className.includes('blur-[3px]'), false);
    assert.equal(text(byClass(group, 'octo-rank-count-main')[0]), '109/1');
    assert.equal(text(byClass(group, 'octo-rank-chip')[0]), 'cacheRate 20.0%');
    byClass(group, 'octo-rank-sort')[1].props.onClick();
    assert.deepEqual({ ...f.state.groupRankSort }, { key: 'tokens', desc: true });
    assert.deepEqual({ ...f.state.channelRankSort }, { key: 'cost', desc: true });
    f.state.chartPeriod = 'all'; f.render();
    assert.deepEqual(f.calls.slice(-2), [['channel', 0], ['group', 0]]);
});

test('rank handles empty and zero totals without invalid shares or redundant success rates', async () => {
    const empty = await fixture([]);
    const tree = empty.render()[0];
    assert.ok(flatten(tree).includes('noData'));
    assert.equal(byClass(tree, 'octo-rank-sort').length, 0);
    const zero = await fixture([{ channel_id: 3, channel_name: 'Zero', formatted: metrics(0, 0, 0, 0, 0, 0) }]);
    const zeroTree = zero.render()[0];
    assert.equal(byClass(zeroTree, 'octo-rank-bar-fill')[0].props.style.width, '0%');
    assert.equal(text(byClass(zeroTree, 'octo-rank-share')[0]), '0%');
    assert.deepEqual(byClass(zeroTree, 'octo-rank-chip').map(text), ['cacheRate 0.0%']);
});

test('rank CSS preserves the local reference container breakpoints and scoped theme colors', () => {
    assert.match(source, /import '\.\/rank\.css'/);
    assert.match(css, /container:\s*octo-rank\s*\/\s*inline-size/);
    assert.match(css, /grid-template-columns:\s*subgrid/);
    assert.match(css, /@container octo-rank \(width < 30rem\)/);
    assert.match(css, /@container octo-rank \(width < 22rem\)/);
    assert.match(css, /\.octo-rank-header\s*\{\s*display:\s*none/);
    assert.match(css, /\.octo-rank-compact-sorts\s*\{\s*display:\s*inline-flex/);
    assert.match(css, /\.dark \.octo-rank-card\s*\{/);
    assert.equal(css.includes('.octo-root'), false);
});
