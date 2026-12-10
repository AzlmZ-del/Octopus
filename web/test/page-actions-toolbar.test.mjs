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

test('Ctrl+F expands search only on list pages', () => {
  assert.match(code, /const SEARCH_PAGES = \['channel', 'group', 'log'\]/);
  assert.match(code, /event\.key\.toLowerCase\(\) !== 'f'/);
  assert.match(code, /event\.preventDefault\(\)/);
});
