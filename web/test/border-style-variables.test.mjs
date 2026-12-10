import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// Chromium 158 shipped margin-trim, which flips Tailwind's `@supports (not (margin-trim: inline))`
// guard to false and silently drops every --tw-* default. Without --tw-border-style the border
// utilities compute `border-style: none`, so 1px borders vanish; without --tw-translate-y the
// `translate` shorthand collapses to none, which parks the switch thumb on the left.
test('utility variables are declared without a margin-trim support guard', () => {
  const theme = readFileSync(new URL('../src/styles/octopus-theme.css', import.meta.url), 'utf8');
  const decl = theme.match(/\*,::before,::after,::backdrop\{([^}]*)\}/);
  assert.ok(decl, 'unguarded --tw-* defaults must be present');
  assert.match(decl[1], /--tw-border-style:solid/);
  // Shadow utilities read the same guarded block, so they break together with borders.
  assert.match(decl[1], /--tw-shadow:0 0 #0000/);
  assert.match(decl[1], /--tw-ring-offset-shadow:0 0 #0000/);
  // Transform utilities need both axes: `translate: var(--tw-translate-x) var(--tw-translate-y)`.
  assert.match(decl[1], /--tw-translate-x:0/);
  assert.match(decl[1], /--tw-translate-y:0/);
  const rules = theme.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(rules.includes('@supports (not (margin-trim'), false);
});

test('the defaults live in @layer base so utilities can still override them', () => {
  const theme = readFileSync(new URL('../src/styles/octopus-theme.css', import.meta.url), 'utf8');
  // An unlayered default outranks every @layer utilities rule, which made
  // translate-x-[calc(100%-2px)] resolve to 0 instead of its own value.
  assert.match(theme, /@layer base\{\*,::before,::after,::backdrop\{/, 'defaults must be inside @layer base');
});

test('built stylesheet keeps the defaults and the utilities keep their own values', () => {
  const css = readFileSync(new URL('../plugin-dist/client-styles.css', import.meta.url), 'utf8');
  assert.ok(css.includes('--tw-border-style:solid'), 'build must emit the --tw-border-style default');
  assert.ok(css.includes('--tw-shadow:0 0 #0000;--tw-shadow-color:initial'), 'build must emit the shadow defaults');
  assert.match(css, /\.border\{border-style:var\(--tw-border-style\);border-width:1px\}/);
  assert.match(css, /\.border-input\{border-color:var\(--input\)\}/);
  // The per-utility value must survive: the switch thumb moves right when checked.
  assert.match(css, /--tw-translate-x:calc\(100% - 2px\)/);
  // Defaults must precede the utilities layer so the cascade still lets utilities win.
  assert.ok(css.indexOf('--tw-translate-x:0;--tw-translate-y:0') < css.indexOf('@layer utilities'),
    'defaults must be emitted before @layer utilities');
});

test('tooltip uses the reference card styling instead of the solid foreground fill', () => {
  const tooltip = readFileSync(new URL('../src/components/ui/tooltip.tsx', import.meta.url), 'utf8');
  assert.match(tooltip, /border border-border bg-card/);
  assert.match(tooltip, /text-card-foreground/);
  assert.equal(tooltip.includes('bg-foreground'), false, 'tooltip must not use the solid dark fill');
});
