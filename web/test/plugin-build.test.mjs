import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const output = new URL('../plugin-dist/client.js', import.meta.url);
test('standalone plugin registers through ModuleLoader with only host React and releases slots', () => {
  const source = readFileSync(output, 'utf8');
  let plugin;
  const required = [];
  runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { plugin = value; } } },
    console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    URL, URLSearchParams, TextEncoder, TextDecoder, AbortController,
  });
  assert.equal(plugin.id, 'dsh-octopus-gateway');
  const hostModules = new Map([
    ['react', { createElement() {}, useState() {}, useRef() {}, useLayoutEffect() {} }],
    ['react-dom', { createPortal() {} }],
    ['react-dom/client', { createRoot() {} }],
  ]);
  const exported = plugin.factory(name => { required.push(name); assert.ok(hostModules.has(name), name); return hostModules.get(name); });
  assert.deepEqual(Array.from(exported.inject), ['slots', 'locale', 'theme']);
  const registrations = [], releases = [], effects = [];
  const slots = {
    inject(name, setup) { releases.push(setup()); return () => { releases.pop()(); }; },
    register(options, component) { registrations.push(options.name); assert.equal(typeof component, 'function'); return () => registrations.splice(registrations.indexOf(options.name), 1); },
  };
  exported.apply({ get(name) { return name === 'slots' ? slots : undefined; }, effect(setup) { effects.push(setup()); } });
  assert.deepEqual(new Set(required), new Set(['react']));
  assert.deepEqual(registrations, ['main', 'sidebar.footer.action']);
  for (const release of effects.reverse()) release();
  assert.deepEqual(registrations, []);
});
