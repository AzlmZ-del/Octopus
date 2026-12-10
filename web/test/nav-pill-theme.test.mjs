import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// The navigation pills used to be styled only under .octo-root.dark; light mode
// fell back to flat bg-sidebar-primary / bg-sidebar-accent utility classes, so the
// two themes looked unrelated. Both themes now share the dark pill recipe.
const source = readFileSync(new URL('../src/styles/octopus-reference.css', import.meta.url), 'utf8');

for (const pill of ['octo-nav-active-pill', 'octo-nav-hover-pill']) {
  test(`${pill} is scoped to the root, not to dark mode only`, () => {
    assert.ok(source.includes(`.octo-root .${pill}{`), `${pill} must apply in both themes`);
    assert.equal(source.includes(`.octo-root.dark .${pill}`), false, `${pill} must not be dark-only`);
  });
}

test('the shared pill recipe keeps the reference gradient, border and inset shadow', () => {
  const active = source.match(/\.octo-root \.octo-nav-active-pill\{([^}]*)\}/);
  assert.ok(active, 'active pill rule must exist');
  assert.match(active[1], /linear-gradient\(180deg/);
  assert.match(active[1], /border:1px solid/);
  assert.match(active[1], /box-shadow:/);

  const hover = source.match(/\.octo-root \.octo-nav-hover-pill\{([^}]*)\}/);
  assert.ok(hover, 'hover pill rule must exist');
  assert.match(hover[1], /border:1px solid/);
});

test('the built stylesheet carries the theme-agnostic pill rules', () => {
  const css = readFileSync(new URL('../plugin-dist/client-styles.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.octo-root .octo-nav-active-pill'));
  assert.ok(css.includes('.octo-root .octo-nav-hover-pill'));
  assert.equal(css.includes('.octo-root.dark .octo-nav-active-pill'), false);
});
