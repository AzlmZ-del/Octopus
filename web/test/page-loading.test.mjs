import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// The plugin builds to a single self-contained chunk (asserted in web/scripts/build-plugin.mjs),
// so React.lazy cannot split anything — it only adds a Suspense round-trip that shows the
// "Loading…" fallback on the first visit to each page. Pages must stay statically imported.
const raw = readFileSync(new URL('../src/components/candidate-application.tsx', import.meta.url), 'utf8');
const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('candidate application imports pages statically instead of lazily', () => {
  assert.equal(/\blazy\s*\(/.test(code), false, 'lazy() must not be used in the bundled application');
  assert.equal(/\bSuspense\b/.test(code), false, 'no Suspense boundary means no Loading fallback');
  assert.equal(code.includes('Loading…'), false, 'the loading placeholder must be gone');
});

test('every page module the application renders is imported statically', () => {
  for (const specifier of [
    './modules/home',
    './modules/channel',
    './modules/group',
    './modules/scheduled-probe',
    './modules/log',
    './modules/setting',
  ]) {
    assert.match(code, new RegExp(`import \\{[^}]*\\} from '${specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`));
  }
});
