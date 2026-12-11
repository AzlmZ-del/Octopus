import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

const compile = url => ts.transpileModule(readFileSync(url, 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

async function fixture(kind, upstream = false) {
  const context = createContext({});
  const values = new Map();
  const jsx = (type, props) => ({ type, props });
  const react = { createContext: value => { const ctx = { initial: value }; ctx.Provider = ctx; return ctx; }, useContext: ctx => values.has(ctx) ? values.get(ctx) : ctx.initial };
  const primitive = Object.fromEntries(['Root', 'Provider', 'Trigger', 'Content', 'Portal', 'Arrow', 'Anchor', 'Group', 'Value', 'Icon', 'Viewport', 'Label', 'Item', 'ItemIndicator', 'ItemText', 'Separator', 'ScrollUpButton', 'ScrollDownButton'].map(name => [name, kind + ':' + name]));
  const imports = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'radix-ui': { Tooltip: primitive },
    '@radix-ui/react-popover': primitive,
    '@radix-ui/react-select': primitive,
    'lucide-react': { CheckIcon: 'check', ChevronDownIcon: 'down', ChevronUpIcon: 'up' },
    '@/lib/utils': { cn: (...items) => items.filter(Boolean).join(' ') },
  };
  const portal = new SourceTextModule(compile(new URL('../src/provider/portal.tsx', import.meta.url)), { context });
  async function linker(specifier) {
    if (specifier === '@/provider/portal') return portal;
    assert.ok(Object.hasOwn(imports, specifier), specifier);
    const exports = imports[specifier];
    return new SyntheticModule(Object.keys(exports), function () { for (const [key, value] of Object.entries(exports)) this.setExport(key, value); }, { context });
  }
  await portal.link(linker);
  await portal.evaluate();
  const path = upstream ? '../../reference/upstream-v0.13.13/web/src/components/ui/' : '../src/components/ui/';
  const wrapper = new SourceTextModule(compile(new URL(path + kind + '.tsx', import.meta.url)), { context });
  await wrapper.link(linker);
  await wrapper.evaluate();
  const name = { tooltip: 'TooltipContent', popover: 'PopoverContent', select: 'SelectContent' }[kind];
  const within = (container, render) => {
    const provider = portal.namespace.PortalProvider({ container, children: null });
    const ctx = provider.type;
    const previous = values.get(ctx), existed = values.has(ctx);
    values.set(ctx, provider.props.value);
    try { return render(); } finally { if (existed) values.set(ctx, previous); else values.delete(ctx); }
  };
  return { render: props => wrapper.namespace[name](props), within };
}

// Normalize local wrapper function identities when comparing the unchanged JSX tree.
const shape = node => {
  if (Array.isArray(node)) return Array.from(node, shape);
  if (node === null || typeof node !== 'object') return typeof node === 'function' ? node.name : node;
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, shape(value)]));
};

// The tooltip arrow and surface styling are intentionally aligned to the Octopus
// reference build (card fill, bordered outline) rather than the upstream solid fill.
// Neither is part of the portal-container contract this test guards, so both are
// excluded from the comparison.
const withoutArrow = node => {
  if (Array.isArray(node)) return node.filter(child => child?.type !== 'tooltip:Arrow').map(withoutArrow);
  if (node === null || typeof node !== 'object') return node;
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, withoutArrow(value)]));
};
const withoutTooltipClassName = node => {
  if (Array.isArray(node)) return node.map(withoutTooltipClassName);
  if (node === null || typeof node !== 'object') return node;
  const next = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, withoutTooltipClassName(value)]));
  if (next.type === 'tooltip:Content' && next.props) {
    const { className, ...rest } = next.props;
    return { ...next, props: rest };
  }
  return next;
};

test('popover opening uses short opacity animations without transforms or filters', async () => {
  const f = await fixture('popover');
  const content = f.render({}).props.children.props;
  assert.ok(content.className.includes('octo-popover-surface'));
  assert.equal(/animate-in|animate-out|zoom-in|zoom-out|slide-in/.test(content.className), false);
  const css = readFileSync(new URL('../src/globals.css', import.meta.url), 'utf8');
  for (const name of ['in', 'out']) {
    const keyframes = css.match(new RegExp(`@keyframes octo-popover-${name} \\{([\\s\\S]*?)\\n\\}`));
    assert.ok(keyframes);
    assert.equal(/transform|filter|width|height/.test(keyframes[1]), false);
  }
  assert.ok(css.includes('animation: octo-popover-in 120ms ease-out'));
  assert.ok(css.includes('animation: octo-popover-out 80ms ease-in'));
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.octo-popover-surface \{ animation: none; \}/);
});

test('popover uses its own element portal as the collision boundary with safe size limits', async () => {
  const f = await fixture('popover');
  const first = { nodeType: 1 }, second = { nodeType: 1 }, explicit = { nodeType: 1 };
  f.within(first, () => {
    const tree = f.render({ className: 'w-64', style: { opacity: .8 } });
    const content = tree.props.children.props;
    assert.equal(content.collisionBoundary, first);
    assert.equal(content.collisionPadding, 8);
    assert.equal(content.style.maxWidth, 'var(--radix-popover-content-available-width)');
    assert.equal(content.style.maxHeight, 'var(--radix-popover-content-available-height)');
    assert.equal(content.style.overflowY, 'auto');
    assert.equal(content.style.opacity, .8);
    f.within(second, () => assert.equal(f.render({}).props.children.props.collisionBoundary, second));
    assert.equal(f.render({}).props.children.props.collisionBoundary, first);
    assert.equal(f.render({ container: explicit }).props.children.props.collisionBoundary, explicit);
    assert.equal(f.render({ container: null }).props.children.props.collisionBoundary, undefined);
    const override = f.render({ collisionBoundary: [explicit], collisionPadding: 12 }).props.children.props;
    assert.equal(override.collisionBoundary[0], explicit);
    assert.equal(override.collisionPadding, 12);
    assert.equal(f.render({ collisionBoundary: null }).props.children.props.collisionBoundary, null);
  });
  f.within({ nodeType: 11 }, () => assert.equal(f.render({}).props.children.props.collisionBoundary, undefined));
});

for (const kind of ['tooltip', 'popover', 'select']) {
  test(kind + ': absent provider retains default portal and all upstream content props', async () => {
    const f = await fixture(kind), original = await fixture(kind, true);
    const callback = () => {};
    const props = { className: 'custom', children: 'content', side: 'bottom', align: 'end', sideOffset: 11, style: { opacity: 0.8 }, onEscapeKeyDown: callback };
    const actual = f.render(props), expected = original.render(props);
    assert.equal(actual.props.container, undefined);
    const { container, ...actualPortal } = actual.props;
    const normalize = kind === 'tooltip' ? node => withoutTooltipClassName(shape(withoutArrow(node))) : shape;
    const upstreamShape = normalize(expected.props);
    if (kind !== 'tooltip') upstreamShape.children.props.className = upstreamShape.children.props.className.replace('z-50', 'z-80');
    if (kind === 'popover') upstreamShape.children.props.className = 'octo-popover-surface ' + upstreamShape.children.props.className.replace(/data-\[state=open\]:animate-in[\s\S]*? z-80/, 'z-80');
    assert.deepEqual(normalize(actualPortal), upstreamShape);
    assert.equal(actual.props.children.props.onEscapeKeyDown, callback);
    assert.equal(actual.props.children.props.style, props.style);
  });

  test(kind + ': two provider roots and nested overrides remain independent', async () => {
    const f = await fixture(kind);
    const first = { root: 'first' }, second = { root: 'second' }, nested = { root: 'nested' };
    f.within(first, () => {
      const tree = f.render({});
      assert.equal(tree.props.container, first);
      if (kind !== 'tooltip') assert.ok(tree.props.children.props.className.split(' ').includes('z-80'));
      f.within(second, () => assert.equal(f.render({}).props.container, second));
      assert.equal(f.render({}).props.container, first);
      f.within(nested, () => assert.equal(f.render({}).props.container, nested));
      assert.equal(f.render({}).props.container, first);
    });
    assert.equal(f.render({}).props.container, undefined);
    f.within(second, () => assert.equal(f.render({}).props.container, second));
  });

  test(kind + ': explicit Content container overrides context and never leaks onto Content', async () => {
    const f = await fixture(kind);
    const shared = { root: 'shared' }, explicit = { root: 'explicit' };
    f.within(shared, () => {
      const tree = f.render({ container: explicit, className: 'kept' });
      assert.equal(tree.props.container, explicit);
      assert.equal(Object.hasOwn(tree.props.children.props, 'container'), false);
      assert.equal(f.render({ container: null }).props.container, null);
      assert.equal(f.render({ container: undefined }).props.container, shared);
      assert.ok(tree.props.children.props.className.includes('kept'));
    });
  });
}
