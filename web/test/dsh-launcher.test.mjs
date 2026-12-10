import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture({ subscribeFails = false, createFails = false, renderFails = false, disposeFails = false, disconnectFails = false } = {}) {
    const tasks = [], roots = [], publications = [], effects = [], slots = [];
    let cursor, pending, current, hostPhase = false, subscriptions = 0, disconnects = 0;
    const makeNode = tag => ({ tag, children: [], parent: null, attrs: {}, style: {}, ownerDocument: owner,
        setAttribute(key, value) { this.attrs[key] = value; },
        appendChild(child) { child.parent = this; this.children.push(child); },
        append(...children) { children.forEach(child => this.appendChild(child)); },
        attachShadow() { return this.shadowRoot = makeNode('shadow'); },
        remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; },
    });
    const owner = {};
    owner.body = makeNode('body'); owner.head = makeNode('head'); owner.createElement = makeNode;
    const trigger = makeNode('button');
    const candidate = (type, props) => ({ runtime: 'candidate', type, props });
    const Floating = () => { throw Error('Floating must not be called by host renderer'); };
    const hostReact = {
        useState(init) { assert.equal(hostPhase, true); const i = cursor++; if (!(i in slots)) slots[i] = init; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }]; },
        useRef(init) { assert.equal(hostPhase, true); const i = cursor++; return slots[i] ??= { current: init }; },
        useLayoutEffect(fn, deps) { assert.equal(hostPhase, true); const i = cursor++, old = effects[i]; if (!old || deps.some((value, j) => value !== old.deps[j])) pending.push(() => { old?.cleanup?.(); effects[i] = { fn, deps, cleanup: fn() }; }); },
        createElement(type, props, ...children) { assert.equal(hostPhase, true); assert.equal(typeof type, 'string'); if (type === 'button') props.ref.current = trigger; return { runtime: 'host', type, props: { ...props, children } }; },
    };
    const imports = {
        react: { createElement: candidate },
        'react-dom/client': { createRoot(container) { if (createFails) throw Error('create failed'); const root = { container, trees: [], unmounts: 0, render(tree) { assert.equal(tree.runtime, 'candidate'); if (renderFails) throw Error('render failed'); this.trees.push(tree); }, unmount() { this.unmounts++; tasks.push(() => publications.push('nested-dispose')); if (disposeFails) throw Error('dispose failed'); } }; roots.push(root); return root; } },
        '../components/floating-modal': { CandidateFloatingModal: Floating },
        './host-state': { connectHostState(ctx, publish) { subscriptions++; if (subscribeFails) throw Error('subscribe failed'); current = publish; publish({ scheme: 'dark', locale: 'en' }); let active = true; return () => { if (!active) return; active = false; disconnects++; current = null; if (disconnectFails) throw Error('disconnect failed'); }; } },
        '../provider/host': { defaultHost: Object.freeze({ scheme: 'light', locale: 'zh_hans' }) },
    };
    const code = ts.transpileModule(readFileSync(new URL('../src/dsh/launcher.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    const context = createContext({ queueMicrotask: fn => tasks.push(fn) });
    const module = new SourceTextModule(code, { context });
    await module.link(specifier => { const values = imports[specifier]; assert.ok(values, specifier); return new SyntheticModule(Object.keys(values), function () { for (const [key, value] of Object.entries(values)) this.setExport(key, value); }, { context }); });
    await module.evaluate();
    const Launcher = module.namespace.createHostLauncher({}, hostReact, 'candidate-css');
    const render = (props = {}) => { cursor = 0; pending = []; hostPhase = true; let tree; try { tree = Launcher(props); } finally { hostPhase = false; } pending.forEach(fn => fn()); return tree; };
    const cleanup = () => { for (const effect of effects) effect?.cleanup?.(); };
    return { render, roots, owner, trigger, publications, tasks, cleanup,
        flush() { while (tasks.length) tasks.shift()(); },
        replay(between = () => {}) { cleanup(); between(); const callbacks = effects.filter(Boolean).map(effect => effect.fn); callbacks.forEach(fn => { const effect = effects.find(effect => effect?.fn === fn); effect.cleanup = fn(); }); },
        capturePublisher() { return current; },
        publish(state) { current?.(state); },
        get subscriptions() { return subscriptions; }, get disconnects() { return disconnects; },
    };
}
const click = tree => tree.props.onClick({ stopPropagation() {} });

test('host-only hooks and native SVG stay in host renderer; closed first render allocates no candidate root', async () => {
    const f = await fixture(); let tree = f.render(); tree = f.render();
    assert.equal(tree.runtime, 'host'); assert.equal(tree.type, 'button'); assert.equal(tree.props['aria-haspopup'], 'dialog');
    assert.equal(tree.props['aria-expanded'], false); assert.ok(tree.props.className.includes('rail'));
    assert.equal(tree.props.children[0].type, 'svg'); assert.equal(tree.props.children[1], null);
    assert.equal(tree.props.title, 'Octopus Gateway'); assert.equal(f.roots.length, 0); assert.equal(f.owner.body.children.length, 0);
    tree = f.render({ wide: true }); assert.equal(tree.props.children[1].type, 'span'); assert.equal(tree.props.className.includes('rail'), false);
    assert.equal(f.subscriptions, 1); f.cleanup(); f.flush(); assert.equal(f.disconnects, 1); assert.equal(f.owner.head.children.length, 0);
});

test('first open owns shadow CSS and candidate root; close/reopen and host changes reuse them', async () => {
    const f = await fixture(); click(f.render()); let tree = f.render();
    assert.equal(tree.props['aria-expanded'], true); assert.equal(f.roots.length, 1);
    const root = f.roots[0], host = f.owner.body.children[0];
    assert.equal(host.shadowRoot.children[0].textContent, 'candidate-css');
    assert.equal(root.container, host.shadowRoot.children[1]);
    const first = root.trees.at(-1); assert.equal(first.props.open, true); assert.equal(first.props.options.page, 'app'); assert.equal(first.props.triggerRef.current, f.trigger);
    first.props.onClose(); f.render(); assert.equal(root.trees.at(-1).props.open, false); assert.equal(root.unmounts, 0);
    f.publish({ scheme: 'light', locale: 'zh_hant' }); tree = f.render();
    assert.equal(root.trees.at(-1).props.open, false); assert.equal(root.trees.at(-1).props.host.locale, 'zh_hant');
    click(tree); f.render(); assert.equal(root.trees.at(-1).props.open, true); assert.equal(f.roots.length, 1); assert.equal(f.subscriptions, 1);
    f.cleanup(); f.flush(); assert.equal(root.unmounts, 1); assert.equal(f.disconnects, 1); assert.equal(f.owner.body.children.length, 0); assert.deepEqual(f.publications, ['nested-dispose']);
});

test('retained floating host stays outside document flow with no layout or hit-test area', async () => {
    const f = await fixture();
    const append = f.owner.body.appendChild;
    f.owner.body.appendChild = function (host) {
        assert.equal(host.style.position, 'fixed', 'leave document flow before insertion');
        assert.equal(host.style.inset, '0');
        assert.equal(host.style.width, '0');
        assert.equal(host.style.height, '0');
        assert.equal(host.style.overflow, 'visible');
        append.call(this, host);
    };
    click(f.render()); f.render();
    const host = f.owner.body.children[0], root = f.roots[0];
    root.trees.at(-1).props.onClose();
    const closed = f.render();
    assert.equal(root.trees.at(-1).props.open, false);
    assert.equal(host.style.position, 'fixed');
    assert.equal(host.style.width, '0');
    assert.equal(host.style.height, '0');
    click(closed); f.render();
    assert.equal(f.owner.body.children[0], host);
    assert.equal(root.trees.at(-1).props.open, true);
    f.cleanup(); f.flush();
    assert.equal(f.owner.body.children.length, 0);
});

test('StrictMode replay cancels final release, closes then restores current open state', async () => {
    const f = await fixture(); click(f.render()); f.render(); const root = f.roots[0];
    f.replay(); f.flush(); assert.equal(root.unmounts, 0); assert.equal(f.disconnects, 0); assert.equal(f.subscriptions, 1);
    assert.equal(root.trees.at(-1).props.open, true); f.cleanup(); f.flush(); assert.equal(root.unmounts, 1); assert.equal(f.disconnects, 1);
    const trees = root.trees.length; root.trees[0].props.onClose(); f.publish({ scheme: 'dark', locale: 'en' }); assert.equal(root.trees.length, trees);
});

test('setup or first-open failure removes acquired nodes and subscription cleanup survives root errors', async () => {
    const failed = await fixture({ subscribeFails: true }); assert.throws(() => failed.render(), /subscribe failed/); assert.equal(failed.owner.head.children.length, 0); assert.equal(failed.owner.body.children.length, 0);
    for (const option of [{ createFails: true }, { renderFails: true }]) {
        const f = await fixture(option); click(f.render()); assert.throws(() => f.render(), /failed/);
        assert.equal(f.owner.body.children.length, 0); f.cleanup(); f.flush(); assert.equal(f.disconnects, 1);
    }
    const f = await fixture({ disposeFails: true, disconnectFails: true }); click(f.render()); f.render(); f.cleanup();
    assert.throws(() => f.flush(), /cleanup failed/); f.flush(); assert.equal(f.owner.body.children.length, 0); assert.equal(f.owner.head.children.length, 0); assert.equal(f.disconnects, 1); assert.equal(f.roots[0].unmounts, 1);
});

test('notifications during effect replay retain latest host and callbacks after final release are inert', async () => {
    const f = await fixture(); click(f.render()); f.render(); const publisher = f.capturePublisher();
    f.replay(() => publisher({ scheme: 'light', locale: 'zh_hant' })); f.flush();
    assert.equal(f.roots[0].trees.at(-1).props.host.locale, 'zh_hant');
    assert.equal(f.render({ wide: true }).props.title, 'Octopus 网关');
    f.cleanup(); f.flush(); const trees = f.roots[0].trees.length;
    publisher({ scheme: 'dark', locale: 'en' }); assert.equal(f.roots[0].trees.length, trees);
});

test('two launcher instances never share candidate nodes or subscriptions', async () => {
    const a = await fixture(), b = await fixture(); click(a.render()); click(b.render()); a.render(); b.render();
    assert.notEqual(a.roots[0], b.roots[0]); a.cleanup(); a.flush(); assert.equal(b.roots[0].unmounts, 0); assert.equal(b.owner.body.children.length, 1);
    b.cleanup(); b.flush(); assert.equal(b.owner.body.children.length, 0);
});
