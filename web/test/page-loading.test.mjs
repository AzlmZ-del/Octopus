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

test('channel switch notices align with the content header rather than the full plugin width', () => {
  const css = readFileSync(new URL('../src/globals.css', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../src/components/modules/channel/Card.tsx', import.meta.url), 'utf8');
  const shell = readFileSync(new URL('../src/components/app-shell.tsx', import.meta.url), 'utf8');
  assert.match(code, /notice=\{active \? <Toaster id="channel-switch" position="top-center" offset=\{0\} mobileOffset=\{0\}/);
  assert.match(shell, /<header className="octo-page-header relative[^\n]+\n\s*\{notice && <div className="pointer-events-none absolute inset-x-0 top-0 z-60">\{notice\}<\/div>\}/);
  assert.match(css, /\.octo-switch-toaster\[data-sonner-toaster\] \{\s*position: absolute;/);
  assert.match(card, /toast\.success\(checked \? t\('toast.enabled'\) : t\('toast.disabled'\), \{\s*toasterId: 'channel-switch',/);
  assert.ok(code.includes('active && <Toaster />'), 'other messages retain the default toaster');
});

test('channel page keeps the shared completion subscription active for live statistics', () => {
  assert.ok(code.includes("<LogProvider active={active && (page === 'log' || page === 'channel')}>"));
  assert.equal((code.match(/<LogProvider\b/g) ?? []).length, 1, 'channel and log pages share one stream owner');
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
