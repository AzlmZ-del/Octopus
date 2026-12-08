import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const temporary = resolve(process.env.DSH_OCTOPUS_TMP ?? resolve(root, '../../tmp/octopus-release-source'));
mkdirSync(temporary, { recursive: true });
const profile = mkdtempSync(resolve(temporary, 'react-browser-'));
const independentRuntime = process.argv.includes('--independent-runtime');
if (independentRuntime && process.argv.includes('--negative-control')) throw Error('Choose one browser test mode');
let negativeApplied = false;
let server, browser, socket, closeBrowser;
try {
  const built = await build({ configFile: false, root, mode: 'development', plugins: [react(), {
    name: 'pause-negative-control', enforce: 'pre',
    transform(code, id) {
      if (process.argv.includes('--negative-control') && id === resolve(root, 'src/client.tsx').replaceAll('\\', '/')) {
        const marker = 'if (!visible) instance.pause = {};';
        if (!code.includes(marker)) throw Error('Negative control pause marker not found');
        negativeApplied = true;
        return code.replace(marker, '');
      }
    },
  }],
    define: { 'process.env.NODE_ENV': JSON.stringify('development'), 'import.meta.env.VITE_APP_VERSION': JSON.stringify('test'), 'import.meta.env.VITE_GITHUB_REPO': JSON.stringify('') },
    resolve: { alias: { '@': resolve(root, 'src') } },
    build: { write: false, minify: false, lib: { entry: resolve(root, independentRuntime ? 'test/host-panel-runtime.browser.ts' : 'test/retained-react.browser.ts'), formats: ['es'], fileName: () => 'test.js' } },
  });
  if (process.argv.includes('--negative-control') && !negativeApplied) throw Error('Negative control was not applied');
  const output = (Array.isArray(built) ? built[0] : built).output;
  const testFiles = new Map(output.map(item => ['/' + item.fileName, item.type === 'chunk' ? item.code : item.source]));
  server = createServer((req, res) => {
    const candidate = /^\/candidate\/([A-Za-z0-9_-]+\.(?:js|css))$/.exec(req.url ?? '');
    if (independentRuntime && candidate) {
      try { res.setHeader('Content-Type', candidate[1].endsWith('.css') ? 'text/css' : 'text/javascript'); res.end(readFileSync(resolve(root, 'dist', candidate[1]))); }
      catch { res.writeHead(404); res.end(); }
    }
    else if (testFiles.has(req.url)) { res.setHeader('Content-Type', req.url.endsWith('.css') ? 'text/css' : 'text/javascript'); res.end(testFiles.get(req.url)); }
    else if (req.url === '/') { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><body><script type="module" src="/test.js"></script></body></html>'); }
    else { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
  const until = Date.now() + 20000;
  let port;
  while (!port && Date.now() < until) {
    try { port = Number(readFileSync(resolve(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch {}
    if (!port) await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!port) throw Error('Headless Chrome did not expose debugging port');
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = event => { const message = JSON.parse(event.data); if (message.id) { const promise = pending.get(message.id); pending.delete(message.id); message.error ? promise.reject(Error(JSON.stringify(message.error))) : promise.resolve(message.result); } };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method)); }, 20000);
    pending.set(id, { resolve: result => { clearTimeout(timeout); resolve(result); }, reject: error => { clearTimeout(timeout); reject(error); } });
    socket.send(JSON.stringify({ id, method, params }));
  });
  closeBrowser = () => call('Browser.close');
  await call('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port });
  let ready = false;
  while (!ready && Date.now() < until + 20000) {
    ready = (await call('Runtime.evaluate', { expression: 'typeof runRetainedTest === "function"', returnByValue: true })).result.value;
    if (!ready) await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!ready) throw Error('Browser test module did not initialize');
  const result = await call('Runtime.evaluate', { expression: 'runRetainedTest()', awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
  console.log(JSON.stringify(result.result.value));
} finally {
  if (socket?.readyState === WebSocket.OPEN) { try { await closeBrowser?.(); } catch {} }
  socket?.close(); browser?.kill(); server?.closeAllConnections(); server?.close();
}
