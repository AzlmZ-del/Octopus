import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { build } from 'vite';
import config from '../vite.config.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const hash = data => createHash('sha256').update(data).digest('hex');
const sonnerStyles = readFileSync(new URL('../node_modules/sonner/dist/styles.css', import.meta.url));
const sonnerStyleImport = {
  name: 'sonner-shadow-root-styles',
  transform(code, id) {
    if (!id.endsWith('/sonner/dist/index.mjs')) return null;
    const call = code.indexOf('__insertCSS("');
    assert.notEqual(call, -1, 'Pinned Sonner style injection call changed');
    let end = call + '__insertCSS("'.length;
    while (end < code.length) {
      if (code[end] === '"') {
        let slashes = 0;
        for (let cursor = end - 1; cursor >= call + '__insertCSS("'.length && code[cursor] === '\\'; cursor--) slashes++;
        if (slashes % 2 === 0) break;
      }
      end++;
    }
    assert.ok(code.startsWith('");', end), 'Pinned Sonner style injection boundary changed');
    return { code: code.slice(0, call) + code.slice(end + 3), map: null };
  },
};
const result = await build({
  ...config,
  plugins: [...config.plugins, sonnerStyleImport],
  configFile: false,
  root,
  build: {
    ...config.build,
    write: false,
    sourcemap: true,
    lib: { entry: fileURLToPath(new URL('../src/dsh/release-entry.ts', import.meta.url)), formats: ['iife'], name: 'OctopusPlugin', fileName: () => 'client.js' },
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
const output = (Array.isArray(result) ? result[0] : result).output;
const modulesManifest = output.find(item => item.type === 'asset' && item.fileName === 'source-inputs.json');
assert.ok(modulesManifest, 'Plugin module provenance missing');
const emittedManifest = JSON.parse(String(modulesManifest.source));
const provenance = { ...emittedManifest };
const lockLines = readFileSync(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8').split(/\r?\n/);
const lockStart = lockLines.indexOf('packages:') + 1;
const lockEnd = lockLines.indexOf('snapshots:');
assert.ok(lockStart > 0 && lockEnd > lockStart, 'Unsupported pnpm lockfile structure');
const lockPackages = new Map();
for (let index = lockStart; index < lockEnd; index++) {
  const match = lockLines[index].match(/^  (?:'((?:[^']|'')+)'|([^:]+)):\s*$/);
  if (!match) continue;
  const key = (match[1] ?? match[2]).replaceAll("''", "'");
  let integrity = null;
  for (let next = index + 1; next < lockEnd && !/^  (?:'((?:[^']|'')+)'|([^:]+)):\s*$/.test(lockLines[next]); next++) {
    const resolution = lockLines[next].match(/^\s+resolution:\s+\{integrity:\s*([^, }]+)(?:,|\s*})/);
    if (resolution) integrity = resolution[1];
  }
  lockPackages.set(key, integrity);
}
const packages = new Map();
for (const input of provenance.outputModules) {
  const marker = 'node_modules/.pnpm/';
  const at = input.indexOf(marker);
  if (at < 0) continue;
  const rest = input.slice(at + marker.length);
  const packageAt = rest.indexOf('/node_modules/');
  assert.ok(packageAt > 0, `Cannot locate pnpm package root for ${input}`);
  const locator = rest.slice(0, packageAt);
  const relativePackagePath = rest.slice(packageAt + '/node_modules/'.length);
  const parts = relativePackagePath.split('/');
  const name = parts[0].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  const packageJson = JSON.parse(readFileSync(new URL(`../node_modules/.pnpm/${locator}/node_modules/${name}/package.json`, import.meta.url), 'utf8'));
  assert.equal(packageJson.name, name, `Package name mismatch for ${input}`);
  const version = packageJson.version;
  const key = `${name}@${version}`;
  const integrity = lockPackages.get(key);
  assert.ok(integrity?.startsWith('sha512-'), `Lockfile integrity missing for ${key}`);
  const item = packages.get(key) ?? { name, version, integrity, modules: 0 };
  item.modules++;
  packages.set(key, item);
}
provenance.external = ['react'];
provenance.externalRuntime = { hostReact: 'react', candidateRootReact: `bundled react@${JSON.parse(readFileSync(new URL('../node_modules/react/package.json', import.meta.url))).version}` };
provenance.lockfile = 'pnpm-lock.yaml';
provenance.lockfileSha256 = createHash('sha256').update(readFileSync(new URL('../pnpm-lock.yaml', import.meta.url))).digest('hex');
const licenseManifest = JSON.parse(readFileSync(new URL('../../licenses/npm/MANIFEST.json', import.meta.url), 'utf8'));
const licenseStatuses = new Map(licenseManifest.packages.map(pkg => [`${pkg.name}@${pkg.version}`, pkg.status]));
provenance.packages = [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
for (const pkg of provenance.packages) pkg.licenseStatus = licenseStatuses.get(`${pkg.name}@${pkg.version}`) ?? 'not-in-reference-notices';
provenance.missingNotices = provenance.packages.filter(pkg => !['ok', 'ok-source-tag', 'ok-source-githead', 'ok-maintainer-supplement'].includes(pkg.licenseStatus)).map(pkg => `${pkg.name}@${pkg.version}`);
assert.deepEqual(provenance.missingNotices, [], 'Runtime packages lack versioned license-source records');
assert.ok(provenance.packages.length > 0, 'No versioned runtime packages were recorded');
const chunks = output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1, 'Plugin must contain one self-contained runtime');
assert.deepEqual(chunks[0].imports, [], 'Business UI must bundle its own React runtime');
assert.ok(chunks[0].dynamicImports.every(name => name === chunks[0].fileName), 'Plugin must not load external chunks');
provenance.entry = 'src/dsh/release-entry.ts';
provenance.runtimeOutput = 'client.js';
const clientCss = output.filter(item => item.type === 'asset' && item.fileName.endsWith('.css')).map(item => String(item.source)).join('\n');
assert.ok(clientCss.length, 'Compiled plugin CSS missing');
provenance.styles = [{ path: 'web/plugin-dist/client-styles.css', sha256: hash(clientCss), sonnerSha256: hash(sonnerStyles), embeddedInClient: true }];
const prefix = `window.__ModuleLoader__.load({\n  id: 'dsh-octopus-gateway',\n  factory(require) {\n`;
const suffix = `\n    return { inject: ['slots', 'locale', 'theme'], apply(ctx) { OctopusPlugin.apply(ctx, require('react'), ${JSON.stringify(clientCss)}); } };\n  }\n});\n`;
const code = `${prefix}${chunks[0].code}${suffix}`;

assert.equal(code.match(/__ModuleLoader__\.load\(/g)?.length, 1, 'Client must register exactly one ModuleLoader entry');
new Script(code, { filename: 'client.js' });
const directory = new URL('../plugin-dist/', import.meta.url);
mkdirSync(directory, { recursive: true });
writeFileSync(new URL('client.js', directory), code);
writeFileSync(new URL('client-styles.css', directory), clientCss);
const clientMap = output.find(item => item.type === 'asset' && item.fileName === 'client.js.map');
assert.ok(clientMap, 'Standalone client source map missing');
const map = JSON.parse(String(clientMap.source));
map.file = 'client.js';
map.sourceRoot = '';
map.mappings = ';'.repeat(prefix.split('\n').length - 1) + map.mappings;
const mapBytes = JSON.stringify(map);
writeFileSync(new URL('client.js.map', directory), mapBytes);
provenance.sourceMap = { path: 'client.js.map', sha256: createHash('sha256').update(mapBytes).digest('hex') };
provenance.artifacts = [{ path: 'web/plugin-dist/client.js.map', sha256: hash(mapBytes) }];
provenance.wrapper = 'ModuleLoader registration is authored in web/scripts/build-plugin.mjs';
writeFileSync(new URL('source-inputs.json', directory), JSON.stringify(provenance, null, 2) + '\n');
console.log('Built standalone ModuleLoader plugin in web/plugin-dist');
