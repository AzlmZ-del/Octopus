import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// The reference toolbar wraps every icon button in a tooltip, expands search to
// w-72, honours Ctrl+F on list pages, and lets each page override the create
// dialog width. These are the parts that silently regressed before.
const code = readFileSync(new URL('../src/components/common/PageActions.tsx', import.meta.url), 'utf8');

test('toolbar buttons are wrapped in tooltips like the reference', () => {
  const tooltips = code.match(/<TooltipContent/g) ?? [];
  assert.equal(tooltips.length, 3, 'search, view options and create each need a tooltip');
  for (const label of ["t('search')", "t('popover.ariaLabel')", "t('create')"]) {
    assert.ok(code.includes(label), `${label} must be used`);
  }
});

test('monitor settings and create expose matching tooltips below their dialog triggers', () => {
  for (const [file, label] of [['IQSettings.tsx', 'iqSettings.open'], ['index.tsx', 'createTitle']]) {
    const source = readFileSync(new URL('../src/components/modules/scheduled-probe/' + file, import.meta.url), 'utf8');
    assert.match(source, /<TooltipTrigger asChild>\s*<span className="inline-flex">\s*<MorphingDialogTrigger/);
    assert.ok(source.includes(`aria-label={t('${label}')}`));
    assert.ok(source.includes(`<TooltipContent side="bottom" align="end" sideOffset={8}>{t('${label}')}</TooltipContent>`));
  }
});

test('toolbar keeps the reference search width and dialog width override', () => {
  assert.match(code, /searchExpanded \? 'w-72 border-border px-3'/, 'expanded search uses the reference w-72');
  assert.match(code, /dialogClassName = 'w-full md:max-w-3xl'/, 'create dialog defaults to the reference width');
  assert.equal(code.includes("'w-39 "), false, 'the old w-39 width must be gone');
  assert.equal(code.includes('w-fit max-w-full flex-col'), false, 'the old w-fit dialog width must be gone');
});

test('toolbar highlights follow theme tokens for hover, keyboard focus and active states', () => {
  const css = readFileSync(new URL('../src/globals.css', import.meta.url), 'utf8');
  const highlight = css.match(/\.octo-toolbar-action:not\(:disabled\):not\(\[aria-disabled="true"\]\):is\(([^\n]+)\) \{([^}]+)\}/);
  assert.ok(highlight);
  for (const state of [':hover', ':focus-visible', '[data-state="open"]', '[aria-expanded="true"]', '[aria-pressed="true"]', '[data-active="true"]']) {
    assert.ok(highlight[1].includes(state), state);
  }
  assert.match(highlight[2], /background: var\(--octo-toolbar-fill\)/);
  assert.match(highlight[2], /inset 0 0 0 1px var\(--octo-toolbar-edge\)/);
  assert.equal(highlight[2].includes('color-mix(in oklab, var(--sidebar-primary-foreground)'), false);
  assert.match(highlight[2], /color: var\(--sidebar-primary-foreground\)/);
  assert.match(css, /\.octo-toolbar-action:focus-visible \{\s*outline: 2px solid var\(--ring\)/);
  assert.match(css, /\.octo-toolbar-search\[data-expanded="true"\]:focus-within/);
});

test('light and dark toolbar fills, edges and shadows match the original navigation pills', () => {
  const css = readFileSync(new URL('../src/globals.css', import.meta.url), 'utf8');
  const reference = readFileSync(new URL('../src/styles/octopus-reference.css', import.meta.url), 'utf8');
  const compact = text => text.replace(/\s+/g, '');
  for (const theme of ['not(.dark)', 'dark']) {
    const selector = theme === 'dark' ? '.octo-root.dark' : '.octo-root:not(.dark)';
    const declarations = text => Object.fromEntries(text.split(';').filter(Boolean).map(item => { const at = item.indexOf(':'); return [item.slice(0, at), item.slice(at + 1)]; }));
    const toolbar = declarations(compact(css.slice(css.indexOf(selector + ' {')).split('{')[1].split('}')[0]));
    const pill = declarations(compact(reference.slice(reference.indexOf(selector + ' .octo-nav-active-pill{')).split('{')[1].split('}')[0]));
    assert.equal(toolbar['--octo-toolbar-fill'], pill.background, theme);
    assert.equal(toolbar['--octo-toolbar-edge'], pill.border.replace('1pxsolid', ''), theme);
    assert.equal(toolbar['--octo-toolbar-shadow'], pill['box-shadow'], theme);
  }
});

test('all page toolbar entry points share highlight styling without transparent hover overrides', () => {
  for (const file of ['common/PageActions.tsx', 'modules/log/Actions.tsx', 'modules/home/index.tsx', 'modules/scheduled-probe/IQSettings.tsx', 'modules/scheduled-probe/index.tsx']) {
    const source = readFileSync(new URL('../src/components/' + file, import.meta.url), 'utf8');
    assert.ok(source.includes('octo-toolbar-action'), file);
    assert.equal(source.includes('hover:bg-transparent'), false, file);
  }
  assert.ok(code.includes('data-expanded={searchExpanded}'));
});

test('Ctrl+F expands search only on list pages', () => {
  assert.match(code, /const SEARCH_PAGES = \['channel', 'group', 'log'\]/);
  assert.match(code, /event\.key\.toLowerCase\(\) !== 'f'/);
  assert.match(code, /event\.preventDefault\(\)/);
});
