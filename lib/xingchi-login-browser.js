import { spawn } from 'node:child_process';
import { access, mkdtemp, lstat, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, dirname, basename } from 'node:path';

const ORIGIN = 'https://api.xingchiapi.com';
const PREFIX = 'octopus-xingchi-login-';
const TIMEOUT = 10 * 60 * 1000;
const failure = code => new Error(code);

function candidates() {
  const env = process.env;
  if (process.platform === 'win32') {
    return [...new Set([env.PROGRAMFILES, env['ProgramFiles(x86)'], env.LOCALAPPDATA, 'C:/Program Files', 'C:/Program Files (x86)'].filter(Boolean)
      .flatMap(root => [join(root, 'Google/Chrome/Application/chrome.exe'), join(root, 'Microsoft/Edge/Application/msedge.exe')]))];
  }
  if (process.platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium'];
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'];
}

async function browserPath() {
  for (const candidate of candidates()) {
    try { await access(candidate); if ((await lstat(candidate)).isFile()) return candidate; } catch {}
  }
  throw failure('xingchi_browser_missing');
}

async function removeProfile(root, profile) {
  if (!profile) return;
  const absolute = resolve(profile);
  if (profile !== absolute || dirname(absolute) !== root || !basename(absolute).startsWith(PREFIX)) throw failure('xingchi_browser_error');
  for (const path of [root, absolute]) {
    const info = await lstat(path);
    if (info.isSymbolicLink() || !info.isDirectory() || resolve(await realpath(path)) !== path) throw failure('xingchi_browser_error');
  }
  await rm(absolute, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

function connect(child, onFailure, onEvent) {
  let sequence = 0, buffer = Buffer.alloc(0), ended = false;
  const pending = new Map();
  const input = child.stdio[3], output = child.stdio[4];
  const rejectAll = () => {
    ended = true;
    for (const { reject } of pending.values()) reject(failure('xingchi_browser_error'));
    pending.clear();
  };
  const broken = () => { rejectAll(); onFailure('xingchi_browser_error'); };
  input.on('error', broken);
  output.on('error', broken);
  output.on('data', chunk => {
    if (ended) return;
    buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
    if (buffer.length > 2 * 1024 * 1024) { broken(); return; }
    let end;
    while ((end = buffer.indexOf(0)) >= 0) {
      const raw = buffer.subarray(0, end); buffer = buffer.subarray(end + 1);
      if (!raw.length) continue;
      let message;
      try { message = JSON.parse(raw.toString('utf8')); } catch { broken(); return; }
      const entry = pending.get(message.id);
      if (!entry) { if (message.method) onEvent?.(message); continue; }
      pending.delete(message.id);
      if (message.error) entry.reject(failure('xingchi_browser_error'));
      else entry.resolve(message.result);
    }
  });
  return {
    call(method, params = {}, sessionId) {
      if (ended) return Promise.reject(failure('xingchi_browser_error'));
      return new Promise((resolveCall, reject) => {
        const id = ++sequence;
        pending.set(id, { resolve: resolveCall, reject });
        try { input.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0'); }
        catch { pending.delete(id); reject(failure('xingchi_browser_error')); }
      });
    },
    dispose: rejectAll,
  };
}

export async function openXingchiLogin({ signal, onPhase } = {}) {
  if (signal?.aborted) throw failure('xingchi_login_cancelled');
  let child, cdp, profile, root, timeout, pauseTimer, closed = false, stopping = false;
  let rejectStop;
  const stopped = new Promise((_, reject) => { rejectStop = reject; });
  // Discovery and profile creation are also covered by the deadline.
  const stop = code => rejectStop(failure(code));
  const aborted = () => stop('xingchi_login_cancelled');
  signal?.addEventListener('abort', aborted, { once: true });
  timeout = setTimeout(() => stop('xingchi_login_timeout'), TIMEOUT);
  const phase = value => { try { onPhase?.(value); } catch {} };
  async function login() {
    const executable = await browserPath();
    if (signal?.aborted) throw failure('xingchi_login_cancelled');
    root = resolve(await realpath(tmpdir()));
    profile = await mkdtemp(join(root, PREFIX));
    if (stopping || signal?.aborted) return;
    phase('starting');
    child = spawn(executable, ['--remote-debugging-pipe', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--new-window', 'about:blank'], {
      stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: false,
    });
    child.once('error', () => stop('xingchi_browser_error'));
    child.once('close', () => { closed = true; if (!stopping) stop('xingchi_login_closed'); });
    if (!child.stdio[3] || !child.stdio[4]) throw failure('xingchi_browser_error');
    let loginTarget;
    cdp = connect(child, stop, message => {
      if ((message.method === 'Target.targetDestroyed' && message.params?.targetId === loginTarget) || message.method === 'Inspector.detached') stop('xingchi_login_closed');
    });
    await cdp.call('Target.setDiscoverTargets', { discover: true });
    const target = await cdp.call('Target.createTarget', { url: 'about:blank' });
    loginTarget = target.targetId;
    const attached = await cdp.call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    const session = attached.sessionId;
    await cdp.call('Page.enable', {}, session);
    await cdp.call('Page.navigate', { url: ORIGIN + '/login' }, session);
    phase('waiting');
    while (!stopping) {
      try {
        const tree = await cdp.call('Page.getFrameTree', {}, session);
        const mainFrame = tree.frameTree.frame;
        if (new URL(mainFrame.url).origin === ORIGIN) {
          const world = await cdp.call('Page.createIsolatedWorld', { frameId: mainFrame.id, worldName: 'octopus-xingchi-login' }, session);
          const result = await cdp.call('Runtime.evaluate', {
            contextId: world.executionContextId, returnByValue: true,
            expression: `(()=>{if(location.origin!==${JSON.stringify(ORIGIN)})return null;const access_token=localStorage.getItem('auth_token'),refresh_token=localStorage.getItem('refresh_token');if(!access_token?.trim()||!refresh_token?.trim())return null;const expires_at=localStorage.getItem('token_expires_at');return{access_token,refresh_token,...expires_at?{expires_at}:{}}})()`,
          }, session);
          const value = result?.result?.value;
          if (!result?.exceptionDetails && typeof value?.access_token === 'string' && value.access_token.trim() && typeof value.refresh_token === 'string' && value.refresh_token.trim()) {
            phase('success');
            return { access_token: value.access_token, refresh_token: value.refresh_token, ...(typeof value.expires_at === 'string' && value.expires_at ? { expires_at: value.expires_at } : {}) };
          }
        }
      } catch {
        // A navigation can invalidate a frame or execution context; wait for the next main frame.
        if (closed) throw failure('xingchi_login_closed');
      }
      await new Promise(resolvePause => { pauseTimer = setTimeout(resolvePause, 500); });
    }
  }
  const work = login();
  try { return await Promise.race([work, stopped]); }
  catch (error) {
    const allowed = ['xingchi_browser_missing', 'xingchi_login_closed', 'xingchi_login_timeout', 'xingchi_login_cancelled', 'xingchi_browser_error'];
    throw failure(allowed.includes(error?.message) ? error.message : 'xingchi_browser_error');
  } finally {
    stopping = true;
    clearTimeout(timeout); clearTimeout(pauseTimer);
    signal?.removeEventListener('abort', aborted);
    if (child && !closed) {
      void cdp?.call('Browser.close').catch(() => {});
      child.kill();
      await new Promise(resolveClose => {
        const timer = setTimeout(() => { if (!closed) child.kill('SIGKILL'); resolveClose(); }, 1000);
        child.once('close', () => { clearTimeout(timer); resolveClose(); });
        if (closed) { clearTimeout(timer); resolveClose(); }
      });
    }
    cdp?.dispose();
    // Wait for filesystem discovery to settle before deleting a newly created profile.
    if (!child) await work.catch(() => {});
    try { await removeProfile(root, profile); } catch { throw failure('xingchi_browser_error'); }
  }
}
