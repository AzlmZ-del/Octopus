import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';
import dayjs from 'dayjs';

const source = readFileSync(new URL('../src/components/modules/home/activity.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const flatten = node => node == null || typeof node === 'boolean' ? [] : Array.isArray(node) ? node.flatMap(flatten) : typeof node !== 'object' ? [node] : [node, ...flatten(node.props?.children)];

async function fixture(today, stats = [], width = 0, portal = null) {
    let effect, resize, disconnected = false, nextFrame = 0, stateIndex = 0;
    const states = [], frames = new Map(), listeners = new Map(), observed = [];
    const element = { clientWidth: width, scrollWidth: 1000, firstElementChild: {}, left: 0,
        get scrollLeft() { return this.left; },
        set scrollLeft(value) { this.left = Math.max(0, Math.min(value, this.scrollWidth - this.clientWidth)); },
    };
    const jsx = (type, props) => ({ type, props });
    const context = createContext({
        requestAnimationFrame(fn) { frames.set(++nextFrame, fn); return nextFrame; },
        cancelAnimationFrame(id) { frames.delete(id); },
        ResizeObserver: class {
            constructor(fn) { resize = fn; }
            observe(node) { observed.push(node); }
            disconnect() { disconnected = true; }
        },
        window: { innerWidth: 1000, innerHeight: 800, addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: key => listeners.delete(key) },
        document: { body: {} },
    });
    const imports = {
        react: { Fragment: 'Fragment', useMemo: fn => fn(), useRef: () => ({ current: element }), useLayoutEffect: fn => { effect = fn; },
            useState(initial) {
                const index = stateIndex++;
                if (!(index in states)) states[index] = initial;
                return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
            },
        },
        'react/jsx-runtime': { jsx, jsxs: jsx },
        'react-dom': { createPortal: (children, container) => jsx('portal', { children, container }) },
        'use-intl': { useTranslations: () => key => key },
        dayjs: { default: () => dayjs(`${today}T12:00:00`) },
        '@/api/stats': { useStatsDaily: () => ({ data: stats, maxRequestCount: 42 }) },
        '@/provider/portal': { usePortalContainer: () => portal },
    };
    const module = new SourceTextModule(code, { context });
    await module.link(name => {
        const values = imports[name]; assert.ok(values, name);
        return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
    });
    await module.evaluate();
    const render = () => { stateIndex = 0; return module.namespace.Activity(); };
    const tree = render();
    const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn()); };
    return { tree, render, element, states, frames, listeners, observed, flush, mount: () => effect(), resize: () => { resize(); flush(); }, get disconnected() { return disconnected; } };
}

test('activity keeps 378 consecutive dates ending today in the bottom-right cell across weekdays and leap years', async () => {
    for (const today of ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2024-02-29', '2027-01-01']) {
        const metric = { date: today.replaceAll('-', ''), request_count: { raw: 42 } };
        const f = await fixture(today, [metric]);
        const cells = flatten(f.tree).filter(node => node?.props?.['data-date']);
        assert.equal(cells.length, 378);
        assert.equal(cells.at(-1).props['data-date'], metric.date);
        assert.equal(cells.at(-1).props['data-index'], 377);
        assert.equal(cells.at(-1).props.style.opacity, 1);
        assert.equal(cells.at(-1).props.style.backgroundColor, 'var(--primary)');
        assert.equal(377 % 7, 6);
        assert.equal(Math.floor(377 / 7), 53);
        for (let index = 0; index < cells.length; index++) {
            assert.equal(cells[index].props['data-date'], dayjs(`${today}T12:00:00`).subtract(377 - index, 'day').format('YYYYMMDD'));
            if (index < 377) assert.equal(cells[index].props.style.backgroundColor, 'var(--muted)');
        }
        const grid = flatten(f.tree).find(node => node?.props?.style?.gridAutoFlow);
        assert.equal(grid.props.style.gridAutoFlow, 'column');
        assert.equal(grid.props.style.gridTemplateColumns, 'repeat(54, 0.875rem)');
        assert.equal(grid.props.style.gridTemplateRows, 'repeat(7, 0.875rem)');
    }
});

test('activity waits for visible width, aligns after resize and cleans up pending work on hide/reopen', async () => {
    const f = await fixture('2026-12-04');
    const dispose = f.mount(); f.flush();
    assert.equal(f.element.scrollLeft, 0);
    assert.deepEqual(f.observed, [f.element, f.element.firstElementChild]);
    f.element.clientWidth = 732; f.resize();
    assert.equal(f.element.scrollLeft, 268);
    assert.equal(f.states[1].atEnd, true);
    assert.equal(f.states[1].atStart, false);
    f.element.scrollLeft = 0; f.flush();
    assert.equal(f.element.scrollLeft, 0);
    const scroll = flatten(f.tree).find(node => node?.props?.onScroll);
    scroll.props.onScroll();
    const sameEdges = f.states[1]; scroll.props.onScroll();
    assert.equal(f.states[1], sameEdges);
    f.element.clientWidth = 614; f.resize();
    assert.equal(f.element.scrollLeft, 386);
    f.listeners.get('resize')();
    assert.equal(f.frames.size, 1);
    dispose(); f.flush();
    assert.equal(f.disconnected, true);
    assert.equal(f.frames.size, 0);
    assert.equal(f.listeners.size, 0);
    f.element.scrollLeft = 0;
    const reopened = f.mount();
    assert.equal(f.element.scrollLeft, 386);
    reopened();
});

test('activity keeps today metrics and scaled portal coordinates in its hover tooltip', async () => {
    const metric = value => ({ raw: value, formatted: { value: String(value), unit: '' } });
    const stats = { date: '20261204', request_count: metric(42), wait_time: metric(8), total_token: metric(100), total_cost: metric(2) };
    const portal = { clientWidth: 500, clientHeight: 400, getBoundingClientRect: () => ({ left: 100, top: 40, width: 1000, height: 800 }) };
    const f = await fixture('2026-12-04', [stats], 732, portal);
    const grid = flatten(f.tree).find(node => node?.props?.onMouseOver);
    grid.props.onMouseOver({ target: { dataset: { index: '377' }, getBoundingClientRect: () => ({ left: 280, top: 240, width: 40 }) } });
    assert.equal(f.states[0].formatted, stats);
    const nodes = flatten(f.render());
    const tooltip = nodes.find(node => node?.props?.style?.position === 'absolute');
    assert.equal(tooltip.props.style.left, 100);
    assert.equal(tooltip.props.style.top, 100);
    assert.ok(nodes.includes('2026-12-04'));
    assert.ok(nodes.includes('42'));
    assert.equal(nodes.find(node => node?.type === 'portal').props.container, portal);
});
