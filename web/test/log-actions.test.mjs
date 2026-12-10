import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)];
const plain = value => JSON.parse(JSON.stringify(value));

async function fixture() {
    const context = createContext({});
    const filtersModule = new SourceTextModule(compile('../src/components/modules/log/filters.ts'), { context });
    await filtersModule.link(() => { throw Error('Unexpected filter import'); }); await filtersModule.evaluate();
    const filtersApi = filtersModule.namespace;
    const logs = [{ id: 1, status: 'success', group_id: 2, group_name: 'Group A', target_channel_id: 3, target_channel_name: 'Channel A', target_model: 'Alpha' }];
    let filters = filtersApi.defaultLogFilters, cursor = 0, pending = false, submitted, clearError = false, clearOpen = false;
    const slots = [], effects = [], notifications = [], listeners = new Map(), frames = new Map();
    const clear = { get isPending() { return pending; }, mutate(_data, callbacks) { pending = true; submitted = callbacks; } };
    const surface = { hidden: false, inert: false, overlay: null, querySelector() { return this.overlay; } };
    const field = { isConnected: true, focused: 0, selected: 0, closest: () => surface, focus() { this.focused++; }, select() { this.selected++; } };
    const owner = {
        defaultView: { requestAnimationFrame(fn) { frames.set(1, fn); return 1; }, cancelAnimationFrame(id) { frames.delete(id); } },
        addEventListener(name, fn) { listeners.set(name, fn); }, removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); },
    };
    field.ownerDocument = owner;
    const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; } };
    const react = {
        useEffect: fn => effects.push(fn), useId: () => 'fixture',
        useRef: () => slots[cursor++] ??= { current: null },
        useState(init) { const index = cursor++; if (!(index in slots)) slots[index] = init; return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }]; },
    };
    const jsx = (type, props) => ({ type, props });
    const imports = {
        react, 'react/jsx-runtime': { jsx, jsxs: jsx },
        'lucide-react': Object.fromEntries(['Search', 'SlidersHorizontal', 'Trash2', 'X'].map(name => [name, name])),
        '@/provider/locale': { useLocaleSelection: () => ({ resolvedLocale: 'en' }) },
        '@/components/ui/popover': { Popover: 'Popover', PopoverContent: 'PopoverContent', PopoverTrigger: 'PopoverTrigger' },
        '@/components/ui/tooltip': { Tooltip: 'Tooltip', TooltipTrigger: 'TooltipTrigger', TooltipContent: 'TooltipContent' },
        '@/components/ui/button': { buttonVariants: () => 'ghost-icon' },
        '@/components/common/PageActions': { useToolbarPopover: () => ({ root: { open: false, onOpenChange() {} }, trigger: { onFocus() {} }, content: { onCloseAutoFocus() {} } }) },
        './state': { useLogState: () => ({ filters, setFilters: value => { filters = typeof value === 'function' ? value(filters) : value; }, logs, rows: filtersApi.describeLogs(logs), clear, get clearError() { return clearError; }, get clearOpen() { return clearOpen; }, openClear() { clearError = false; clearOpen = true; }, closeClear() { if (!pending) clearOpen = false; }, confirmClear() { if (pending) return; clearError = false; clear.mutate(undefined, { onSuccess() { clearOpen = false; notifications.push('Completed logs cleared'); }, onError() { clearError = true; } }); } }) },
    };
    const module = new SourceTextModule(compile('../src/components/modules/log/Actions.tsx'), { context });
    await module.link(name => {
        if (name === './filters') return filtersModule;
        const values = imports[name]; assert.ok(values, name);
        return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
    }); await module.evaluate();
    let tree;
    const render = () => {
        cursor = 0; effects.length = 0; tree = module.namespace.LogActions();
        nodes(tree).find(node => node.type === 'input').props.ref.current = field;
        nodes(tree).find(node => node.type === 'dialog').props.ref.current = dialog;
        return tree;
    };
    render();
    return { render, field, surface, dialog, frames, listeners, notifications,
        get filters() { return filters; },
        find(predicate) { const node = nodes(tree).find(predicate); assert.ok(node, 'Node not found'); return node; },
        button(label) { return this.find(node => node.type === 'button' && node.props.children === label); },
        fail() { pending = false; submitted.onError(); }, succeed() { pending = false; submitted.onSuccess(); },
        effects() { return effects.map(fn => fn()).filter(Boolean); },
        press(extra = {}) { const event = { key: 'f', ctrlKey: true, metaKey: false, composedPath: () => [field, surface], preventDefault() { this.prevented = true; }, stopPropagation() {}, ...extra }; listeners.get('keydown')(event); return event; },
        flush() { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); },
    };
}

test('toolbar search, multiple filter groups, sort and resets update the same instance state', async () => {
    const f = await fixture();
    f.find(node => node.type === 'input').props.onChange({ target: { value: 'Alpha' } }); f.render();
    f.button('Channel A').props.onClick(); f.render();
    f.button('Group A').props.onClick(); f.render();
    f.button('In progress').props.onClick(); f.render();
    f.button('Failed').props.onClick(); f.render();
    f.button('Oldest first').props.onClick(); f.render();
    assert.deepEqual(plain(f.filters), { query: 'Alpha', channels: ['3'], groups: ['2'], statuses: ['inProgress', 'failed'], order: 'oldest', labels: { channel: { 3: 'Channel A' }, group: { 2: 'Group A' } } });
    f.button('All channels').props.onClick(); f.render(); assert.deepEqual(plain(f.filters.channels), []);
    f.button('Reset filters and sort').props.onClick(); f.render();
    assert.equal(f.filters.query, 'Alpha'); assert.equal(f.filters.order, 'newest'); assert.equal(f.filters.statuses.length, 0);
    f.find(node => node.type === 'button' && node.props?.['aria-label'] === 'Clear search').props.onClick(); f.render(); assert.equal(f.filters.query, '');
});

test('log toolbar matches reference search states and anchors all three hints below their buttons', async () => {
    const f = await fixture();
    const searchButton = () => f.find(node => node.type === 'button' && node.props['aria-label'] === 'Search logs');
    const field = () => f.find(node => node.type === 'input');
    const frame = () => f.find(node => node.type === 'div' && node.props.className?.includes('absolute right-0'));
    assert.ok(frame().props.className.includes('w-9 border-transparent px-0'));
    assert.equal(frame().props.className.includes('bg-card'), false);
    assert.ok(frame().props.className.includes('transition-[width,padding,border-color]'));
    assert.ok(searchButton().props.className.endsWith('w-9'));
    assert.equal(field().props.tabIndex, -1);
    const tips = nodes(f.render()).filter(node => node.type === 'TooltipContent');
    assert.deepEqual(tips.map(node => node.props.children), ['Search logs', 'Filter and sort', 'Clear logs']);
    for (const tip of tips) {
        assert.equal(tip.props.side, 'bottom'); assert.equal(tip.props.align, 'end'); assert.equal(tip.props.sideOffset, 8);
    }
    assert.equal(typeof f.find(node => node.type === 'PopoverContent').props.onCloseAutoFocus, 'function');
    searchButton().props.onClick();
    assert.equal(f.field.focused, 0, 'wait for expanded render before focusing');
    f.render(); f.flush();
    assert.ok(frame().props.className.includes('w-72 border-border px-3'));
    assert.ok(searchButton().props.className.endsWith('w-4 cursor-default'));
    assert.equal(field().props.tabIndex, 0); assert.equal(f.field.focused, 1);
    searchButton().props.onClick(); assert.equal(f.frames.size, 0, 'already expanded does not refocus');
    field().props.onChange({ target: { value: 'Alpha' } }); f.render();
    f.find(node => node.type === 'button' && node.props['aria-label'] === 'Clear search').props.onClick(); f.render();
    assert.equal(f.filters.query, ''); assert.equal(field().props.tabIndex, -1);
    assert.ok(frame().props.className.includes('w-9 border-transparent px-0'));
});

test('clear requires confirmation, retains an accessible error for retry and closes only on success', async () => {
    const f = await fixture();
    f.find(node => node.type === 'button' && node.props?.['aria-label'] === 'Clear logs').props.onClick(); assert.equal(f.dialog.open, true);
    f.button('Clear logs').props.onClick(); f.render();
    assert.equal(f.button('Clearing…').props.disabled, true);
    const event = { preventDefault() { this.prevented = true; } };
    f.find(node => node.type === 'dialog').props.onCancel(event); assert.equal(event.prevented, true);
    f.fail(); f.render(); assert.equal(f.dialog.open, true);
    assert.equal(f.find(node => node.props?.role === 'alert').props.children, 'Could not clear logs. Try again.');
    f.button('Clear logs').props.onClick(); f.succeed(); f.render(); f.effects();
    assert.equal(f.dialog.open, false); assert.deepEqual(f.notifications, ['Completed logs cleared']);
});

test('log body consumes shared filtered rows without activating another stream and exposes reset for no matches', async () => {
    const context = createContext({});
    const filtersModule = new SourceTextModule(compile('../src/components/modules/log/filters.ts'), { context });
    await filtersModule.link(() => { throw Error('Unexpected filter import'); }); await filtersModule.evaluate();
    const shared = { logs: [{ id: 1 }, { id: 2 }], filtered: [{ id: 2 }], isLoading: false, error: null, setFilters(value) { this.filters = value; } };
    const activations = [], jsx = (type, props) => ({ type, props });
    const imports = {
        'react/jsx-runtime': { jsx, jsxs: jsx },
        'lucide-react': { Loader2: 'Loader2', Logs: 'Logs' },
        'use-intl': { useTranslations: () => key => key },
        '@/api/log': { useLogs: enabled => { activations.push(enabled); return {}; } },
        '@/components/common/VirtualizedGrid': { VirtualizedGrid: 'Grid' },
        './Item': { LogCard: 'LogCard' }, './state': { useLogState: () => shared },
        '@/provider/locale': { useLocaleSelection: () => ({ resolvedLocale: 'en' }) },
    };
    const module = new SourceTextModule(compile('../src/components/modules/log/index.tsx'), { context });
    await module.link(name => {
        if (name === './filters') return filtersModule;
        const values = imports[name]; assert.ok(values, name);
        return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
    }); await module.evaluate();
    let tree = module.namespace.Log({ active: true });
    assert.equal(nodes(tree).find(node => node.type === 'Grid').props.items, shared.filtered);
    assert.deepEqual(activations, [false]);
    shared.filtered = []; tree = module.namespace.Log({ active: true });
    assert.equal(nodes(tree).find(node => node.type === 'span').props.children, 'No matching logs');
    nodes(tree).find(node => node.type === 'button').props.onClick();
    assert.equal(shared.filters, filtersModule.namespace.defaultLogFilters);
});

test('provider owns one stream per instance and preserves filters while its stream pauses', async () => {
    const context = createContext({});
    const filtersModule = new SourceTextModule(compile('../src/components/modules/log/filters.ts'), { context });
    await filtersModule.link(() => { throw Error('Unexpected filter import'); }); await filtersModule.evaluate();
    const owners = [{}, {}], calls = [];
    let current;
    const jsx = (type, props) => ({ type, props });
    const imports = {
        react: { createContext: () => ({ Provider: 'Provider' }), useContext() {}, useMemo: fn => fn(),
            useState(initial) { const owner = current; owner.filters ??= initial; return [owner.filters, value => { owner.filters = typeof value === 'function' ? value(owner.filters) : value; }]; } },
        'react/jsx-runtime': { jsx },
        '@/api/log': { useLogs: active => { calls.push({ owner: current, active }); return { logs: [], isLoading: false, error: null }; }, useClearLogs: () => ({ isPending: false, mutate() {} }) },
        '@/provider/locale': { useLocaleSelection: () => ({ resolvedLocale: 'en' }) },
        '@/api/channel': { useChannelStats: active => { assert.equal(active, calls.at(-1).active); return { data: [] }; } },
        '@/api/group': { useGroupList: active => { assert.equal(active, calls.at(-1).active); return { data: [] }; } },
        sonner: { toast: { success() {} } },
    };
    const module = new SourceTextModule(compile('../src/components/modules/log/state.tsx'), { context });
    await module.link(name => {
        if (name === './filters') return filtersModule;
        const values = imports[name]; assert.ok(values, name);
        return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context });
    }); await module.evaluate();
    const render = (owner, active) => { current = owner; return module.namespace.LogProvider({ active, children: null }).props.value; };
    const first = render(owners[0], true); render(owners[1], true);
    assert.equal(calls.length, 2);
    first.setFilters(old => ({ ...old, query: 'private' }));
    assert.equal(render(owners[0], false).filters.query, 'private'); assert.equal(calls.at(-1).active, false);
    assert.equal(render(owners[0], true).filters.query, 'private'); assert.equal(calls.at(-1).active, true);
    assert.equal(render(owners[1], true).filters.query, '');
});

test('clear state survives action remount while the request completes', async () => {
    const f = await fixture();
    f.find(node => node.type === 'button' && node.props?.['aria-label'] === 'Clear logs').props.onClick();
    f.button('Clear logs').props.onClick(); f.render();
    assert.equal(f.button('Clearing…').props.disabled, true);
    f.dialog.open = false;
    f.render();
    f.effects();
    assert.equal(f.dialog.open, true);
    assert.equal(f.button('Clearing…').props.disabled, true);
    f.fail();
    f.render();
    assert.equal(f.find(node => node.props?.role === 'alert').props.children, 'Could not clear logs. Try again.');
});

test('Ctrl/Cmd+F follows the plugin surface visibility and releases queued focus on disposal', async () => {
    const f = await fixture(), cleanups = f.effects();
    assert.equal(f.press().prevented, true); f.flush(); assert.equal(f.field.focused, 1); assert.equal(f.field.selected, 1);
    assert.equal(f.press({ ctrlKey: false, metaKey: true }).prevented, true); f.flush(); assert.equal(f.field.focused, 2);
    // Clicking empty space moves focus to <body>; the reference gates on surface
    // visibility rather than event origin, so the shortcut must still fire.
    assert.equal(f.press({ composedPath: () => [{}] }).prevented, true); f.flush(); assert.equal(f.field.focused, 3);
    for (const extra of [{ altKey: true }, { shiftKey: true }, { isComposing: true }, { defaultPrevented: true }, { metaKey: true }]) assert.equal(f.press(extra).prevented, undefined);
    f.surface.hidden = true; assert.equal(f.press().prevented, undefined); f.surface.hidden = false;
    f.surface.overlay = {}; assert.equal(f.press().prevented, undefined); f.surface.overlay = null;
    f.press(); f.surface.inert = true; f.flush(); assert.equal(f.field.focused, 3); f.surface.inert = false;
    f.press(); cleanups.forEach(fn => fn()); assert.equal(f.frames.size, 0); assert.equal(f.listeners.size, 0);
});
