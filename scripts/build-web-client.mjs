import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = resolve(root, 'web');
for (const args of [
  ['scripts/check-model-source.mjs'],
  ['node_modules/typescript/bin/tsc', '--noEmit'],
  ['node_modules/vite/bin/vite.js', 'build'],
  ['scripts/build-plugin.mjs'],
]) {
  const result = spawnSync(process.execPath, args, { cwd: web, stdio: 'inherit' });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `Build step failed: ${args.join(' ')}`);
}

const hash = data => createHash('sha256').update(data).digest('hex');
const read = path => readFileSync(resolve(root, path));
const lockBytes = read('web/pnpm-lock.yaml');
const manifestBytes = read('web/plugin-dist/source-inputs.json');
const manifest = JSON.parse(manifestBytes.toString('utf8'));
assert.equal(manifest.entry, 'src/dsh/release-entry.ts');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const external = pkg.dsh.client.external;
assert.deepEqual(external, ['react']);
assert.deepEqual(new Set(manifest.external), new Set(external));
assert.deepEqual(manifest.missingNotices, []);
assert.ok(manifest.packages.length > 0);
assert.ok(manifest.packages.every(pkg => pkg.integrity.startsWith('sha512-') && pkg.licenseStatus));
const sources = [
  'package.json',
  'pnpm-lock.yaml',
  'lib/model-config-ui.js',
  'web/package.json',
  'web/pnpm-lock.yaml',
  'web/pnpm-workspace.yaml',
  'web/.npmrc',
  'web/tsconfig.json',
  'web/vite.config.ts',
  'web/postcss.config.mjs',
  'scripts/build-web-client.mjs',
  'web/scripts/check-model-source.mjs',
  'web/scripts/build-plugin.mjs',
  'web/plugin-dist/source-inputs.json',
  'web/scripts/patch-dnd-shadow.mjs',
  'web/patches/@hello-pangea__dnd@18.0.1.patch',
  'web/src/dsh/plugin.ts',
  'web/src/dsh/release-entry.ts',
  'web/src/globals.css',
  ...manifest.inputs.filter(path => path.startsWith('src/')).map(path => `web/${path.split('?')[0]}`),
  ...manifest.inputs.filter(path => !path.startsWith('node_modules/') && !path.startsWith('src/')).map(path => `web/${path.split('?')[0]}`),
  'web/plugin-dist/client.js',
  'web/plugin-dist/client.js.map',
  'web/plugin-dist/client-styles.css',
];
const sourceRecords = [...new Set(sources)].sort().map(path => ({ path, sha256: hash(read(path)) }));
const client = read('web/plugin-dist/client.js').toString('utf8');
assert.equal((client.match(/__ModuleLoader__\.load\(/g) || []).length, 1);
new Script(client, { filename: 'web/plugin-dist/client.js' });
const stylesheetLicenses = [['tailwindcss', 'licenses/TAILWINDCSS-LICENSE.txt'], ['tw-animate-css', 'licenses/TW-ANIMATE-CSS-LICENSE.txt']].map(([name, path]) => {
  const installed = JSON.parse(read(`web/node_modules/${name}/package.json`));
  assert.ok(read(`web/node_modules/${name}/LICENSE`).equals(read(path)), `Stylesheet license differs: ${name}`);
  return { name, version: installed.version, path, sha256: hash(read(path)) };
});
const provenance = {
  entry: 'web/src/dsh/release-entry.ts',
  output: 'lib/client-source.js',
  buildType: 'reconstructed-typescript-bundle',
  sha256: hash(client),
  sourceMap: { path: 'web/plugin-dist/client.js.map', sha256: hash(read('web/plugin-dist/client.js.map')) },
  lockfile: 'web/pnpm-lock.yaml',
  lockfileSha256: hash(lockBytes),
  moduleManifest: 'web/plugin-dist/source-inputs.json',
  moduleManifestSha256: hash(manifestBytes),
  sources: sourceRecords,
  dependencies: manifest.packages,
  externals: external,
  stylesheetLicenses,
  artifacts: manifest.artifacts,
  styles: manifest.styles,
  limitations: ['Reconstructed from available repository sources and complete-client behavior; not the original historical unminified source.'],
};
const provenanceText = JSON.stringify(provenance, null, 2) + '\n';
if (process.argv.includes('--check')) {
  assert.equal(read('lib/client-source.js').toString('utf8'), client, 'Source-built client differs from Vite output');
  assert.equal(read('lib/client-source.provenance.json').toString('utf8'), provenanceText, 'Source provenance differs from rebuilt artifacts');
  console.log(`Source client matches ${manifest.packages.length} lockfile-pinned packages`);
} else {
  writeFileSync(resolve(root, 'lib/client-source.js'), client);
  writeFileSync(resolve(root, 'lib/client-source.provenance.json'), provenanceText);
  console.log(`Built source client with ${manifest.packages.length} locked packages`);
}
