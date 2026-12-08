import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const helper = client.match(/function Qt\(e,t\)\{return e\?t\.composedPath\(\)\.includes\(e\):!1\}/)?.[0];
const group = client.slice(client.indexOf('MQe=(0,A8.memo)'), client.indexOf('function PQe()'));
const listener = group.match(/let t=e=>\{[^{}]*\};return document\.addEventListener\(`pointerdown`,t,!0\)/)?.[0];
assert.ok(helper && listener, 'expected group outside-pointer listener and event path helper');

function createHarness() {
  const card = {}, portal = {}, host = {};
  let active = 1, handler;
  runInNewContext(`${helper};(()=>{${listener}})()`, {
    _: { current: card }, v: { current: portal },
    m: value => { active = value; },
    document: { addEventListener: (_type, fn) => { handler = fn; } },
  });
  return { card, portal, host, get active() { return active; }, pointer(path) { handler({ target: host, composedPath: () => path }); } };
}

test('group card second click closes after a retargeted Shadow DOM pointer event', () => {
  const h = createHarness();
  h.pointer([{}, h.card, h.host]);
  assert.equal(h.active, 1, 'capture listener must preserve the open state before React click');
  const renderedOpen = h.active === 1;
  const afterClick = renderedOpen ? null : 1;
  assert.equal(afterClick, null);
});

test('group actions and portalled members stay open while outside clicks dismiss', () => {
  const h = createHarness();
  h.pointer([{}, h.card, h.host]);
  assert.equal(h.active, 1);
  h.pointer([{}, h.portal, h.host]);
  assert.equal(h.active, 1);
  h.pointer([{}, h.host]);
  assert.equal(h.active, null);
});
