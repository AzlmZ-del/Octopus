import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { EventEmitter } from 'node:events';
import { posix } from 'node:path';

const source = readFileSync(new URL('../lib/xingchi-login-browser.js', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace('export async function openXingchiLogin', 'async function openXingchiLogin');
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture({ missing = false, frameUrl = 'https://api.xingchiapi.com/login', value, evaluateError = false, unsafeProfile = false } = {}) {
  const calls = [], removed = [], timers = new Map(); let timerId = 0, launched, evaluateCount = 0;
  const child = new EventEmitter();
  child.stdio = [null, null, null, new EventEmitter(), new EventEmitter()];
  child.kill = () => { calls.push('kill'); queueMicrotask(() => child.emit('close', 0)); return true; };
  const reply = message => {
    const data = Buffer.from(JSON.stringify(message) + '\0');
    child.stdio[4].emit('data', data.subarray(0, 3)); child.stdio[4].emit('data', data.subarray(3));
  };
  child.stdio[3].write = text => {
    assert.equal(text.at(-1), '\0');
    const request = JSON.parse(text.slice(0, -1)); calls.push(request);
    let result = {};
    if (request.method === 'Target.createTarget') result = { targetId: 'login-target' };
    if (request.method === 'Target.attachToTarget') result = { sessionId: 'login-session' };
    if (request.method === 'Page.getFrameTree') result = { frameTree: { frame: { id: 'main', url: frameUrl }, childFrames: [{ frame: { id: 'iframe', url: 'https://api.xingchiapi.com/login' } }] } };
    if (request.method === 'Page.createIsolatedWorld') { assert.equal(request.params.frameId, 'main'); result = { executionContextId: 42 }; }
    if (request.method === 'Runtime.evaluate') { evaluateCount++; assert.equal(request.params.contextId, 42); result = evaluateError ? { exceptionDetails: { text: 'private upstream detail' } } : { result: { value } }; }
    queueMicrotask(() => reply({ id: request.id, result }));
    return true;
  };
  const profile = '/tmp/octopus-xingchi-login-fixture';
  const api = runInNewContext(source + ';({openXingchiLogin})', {
    Buffer, URL, Error, Promise, process: { platform: 'linux', env: {} },
    resolve: posix.resolve, join: posix.join, dirname: posix.dirname, basename: posix.basename,
    tmpdir: () => '/tmp',
    access: async () => { if (missing) throw Error('not present'); },
    lstat: async path => ({ isFile: () => true, isDirectory: () => true, isSymbolicLink: () => unsafeProfile && path === profile }),
    realpath: async path => path,
    mkdtemp: async prefix => { assert.equal(prefix, '/tmp/octopus-xingchi-login-'); return profile; },
    rm: async (path, options) => { removed.push(path); assert.equal(options.recursive, true); },
    spawn: (path, args, options) => { launched = { path, args, options }; return child; },
    setTimeout: (fn, delay) => { const id = ++timerId; timers.set(id, { fn, delay }); return id; },
    clearTimeout: id => timers.delete(id),
  });
  return { ...api, calls, removed, child, timers, reply, get launched() { return launched; }, get evaluateCount() { return evaluateCount; }, fire(delay) { const entry = [...timers.values()].find(timer => timer.delay === delay); assert.ok(entry, 'timer ' + delay); entry.fn(); } };
}

test('visible isolated browser uses pipe and reads main-frame storage only', async () => {
  const f = fixture({ value: { access_token: 'test-access', refresh_token: 'test-refresh', expires_at: '123' } });
  const phases = [];
  const result = await f.openXingchiLogin({ onPhase: phase => phases.push(phase) });
  assert.deepEqual({ ...result }, { access_token: 'test-access', refresh_token: 'test-refresh', expires_at: '123' });
  assert.ok(f.launched.args.includes('--remote-debugging-pipe'));
  assert.equal(f.launched.args.some(arg => arg.includes('remote-debugging-port') || arg.includes('headless')), false);
  assert.deepEqual(Array.from(f.launched.options.stdio), ['ignore', 'ignore', 'ignore', 'pipe', 'pipe']);
  assert.equal(f.launched.options.windowsHide, false);
  assert.equal(f.calls.find(call => call.method === 'Page.navigate').params.url, 'https://api.xingchiapi.com/login');
  const expression = f.calls.find(call => call.method === 'Runtime.evaluate').params.expression;
  assert.ok(expression.includes('location.origin!=="https://api.xingchiapi.com"'));
  for (const key of ['auth_token', 'refresh_token', 'token_expires_at']) assert.ok(expression.includes(key));
  assert.deepEqual(phases, ['starting', 'waiting', 'success']);
  assert.deepEqual(f.removed, ['/tmp/octopus-xingchi-login-fixture']);
  assert.ok(f.calls.includes('kill'));
});

test('foreign main frame cannot expose matching iframe storage', async () => {
  const f = fixture({ frameUrl: 'https://api.xingchiapi.com.evil.invalid/login', value: { access_token: 'a', refresh_token: 'r' } });
  const controller = new AbortController(), pending = f.openXingchiLogin({ signal: controller.signal });
  await tick(); assert.equal(f.evaluateCount, 0); controller.abort();
  await assert.rejects(pending, error => error.message === 'xingchi_login_cancelled');
  assert.equal(f.removed.length, 1);
});

test('isolated world origin guard returns null on navigation to another origin', () => {
  // Execute the exact storage expression generated by the module in a hostile document.
  const f = fixture({ value: { access_token: 'a', refresh_token: 'r' } });
  return f.openXingchiLogin().then(() => {
    const expression = f.calls.find(call => call.method === 'Runtime.evaluate').params.expression;
    const result = runInNewContext(expression, { location: { origin: 'https://evil.invalid' }, localStorage: { getItem() { throw Error('must not read'); } } });
    assert.equal(result, null);
  });
});

test('missing browser and pre-aborted calls return safe codes without launching', async () => {
  const missing = fixture({ missing: true });
  await assert.rejects(missing.openXingchiLogin(), error => error.message === 'xingchi_browser_missing');
  assert.equal(missing.launched, undefined);
  const f = fixture(), controller = new AbortController(); controller.abort();
  await assert.rejects(f.openXingchiLogin({ signal: controller.signal }), error => error.message === 'xingchi_login_cancelled');
  assert.equal(f.launched, undefined);
});

test('partial tokens do not finish and timeout closes only owned child and removes profile', async () => {
  const f = fixture({ value: { access_token: 'a', refresh_token: ' ' } });
  const pending = f.openXingchiLogin(); await tick(); assert.equal(f.evaluateCount, 1);
  f.fire(600000);
  await assert.rejects(pending, error => error.message === 'xingchi_login_timeout');
  assert.ok(f.calls.includes('kill')); assert.equal(f.removed.length, 1);
});

test('window or target closure ends login safely', async () => {
  for (const targetEvent of [false, true]) {
    const f = fixture(); const pending = f.openXingchiLogin(); await tick();
    if (targetEvent) f.reply({ method: 'Target.targetDestroyed', params: { targetId: 'login-target' } });
    else f.child.emit('close', 0);
    await assert.rejects(pending, error => error.message === 'xingchi_login_closed');
    assert.equal(f.removed.length, 1);
  }
});

test('CDP failure details are not surfaced', async () => {
  const f = fixture(), pending = f.openXingchiLogin(); await tick();
  f.child.stdio[4].emit('data', Buffer.from('not-json\0'));
  await assert.rejects(pending, error => error.message === 'xingchi_browser_error');
  assert.equal(f.removed.length, 1);
});

test('cleanup refuses a linked temporary profile', async () => {
  const f = fixture({ unsafeProfile: true, value: { access_token: 'a', refresh_token: 'r' } });
  await assert.rejects(f.openXingchiLogin(), error => error.message === 'xingchi_browser_error');
  assert.equal(f.removed.length, 0);
});
