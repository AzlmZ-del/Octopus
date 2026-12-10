import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// Light mode used to fall back to flat bg-sidebar-primary / bg-sidebar-accent
// utilities while dark mode had a gradient pill. The fix gives light the same
// pill structure, but it must keep light's own sidebar accent hue — mixing the
// dark recipe's --primary into light turned the selected item green.
const source = readFileSync(new URL('../src/styles/octopus-reference.css', import.meta.url), 'utf8');

test('the dark pill rules stay exactly as the reference shipped them', () => {
  const active = source.match(/\.octo-root\.dark \.octo-nav-active-pill\{([^}]*)\}/);
  assert.ok(active, 'dark active pill must keep its reference selector');
  assert.match(active[1], /var\(--primary\) 24%/);
  assert.match(active[1], /var\(--primary\) 14%/);

  const hover = source.match(/\.octo-root\.dark \.octo-nav-hover-pill\{([^}]*)\}/);
  assert.ok(hover, 'dark hover pill must keep its reference selector');
  assert.match(hover[1], /var\(--primary\) 10%/);
});

test('the light pills reuse the same structure but the sidebar accent hue', () => {
  const active = source.match(/\.octo-root:not\(\.dark\) \.octo-nav-active-pill\{([^}]*)\}/);
  assert.ok(active, 'light active pill must exist');
  assert.match(active[1], /linear-gradient\(180deg/);
  assert.match(active[1], /border:1px solid/);
  assert.match(active[1], /box-shadow:/);
  // Light must not inherit the dark theme's green --primary.
  assert.equal(active[1].includes('var(--primary)'), false);
  assert.match(active[1], /var\(--sidebar-primary\)/);

  const hover = source.match(/\.octo-root:not\(\.dark\) \.octo-nav-hover-pill\{([^}]*)\}/);
  assert.ok(hover, 'light hover pill must exist');
  assert.equal(hover[1].includes('var(--primary)'), false);
  assert.match(hover[1], /var\(--sidebar-primary\)/);
  assert.match(hover[1], /border:1px solid/);
});

test('no rule promotes the dark recipe to both themes', () => {
  // A bare `.octo-root .octo-nav-*-pill` would leak the green --primary into light.
  assert.equal(/\.octo-root \.octo-nav-active-pill\{/.test(source), false);
  assert.equal(/\.octo-root \.octo-nav-hover-pill\{/.test(source), false);
});
