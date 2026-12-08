import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checkOutputProvenance } from '../web/scripts/check-output-provenance.mjs';

const root = new URL('../', import.meta.url);
const web = fileURLToPath(new URL('web/', root));
for (const args of [
  ['scripts/check-model-source.mjs'],
  ['node_modules/typescript/bin/tsc', '--noEmit'],
  ['scripts/build-plugin.mjs'],
]) {
  const result = spawnSync(process.execPath, args, { cwd: web, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const bundle = readFileSync(new URL('web/plugin-dist/client.js', root));
const inputs = JSON.parse(readFileSync(new URL('web/plugin-dist/source-inputs.json', root), 'utf8'));
const dependencies = checkOutputProvenance(web, JSON.parse(readFileSync(new URL('licenses/npm/MANIFEST.json', root))), 'plugin-dist/source-inputs.json');
assert.deepEqual(dependencies.missingNotices, [], 'Release output has missing license notices');
const sources = [...new Set([
  ...inputs.inputs.filter(name => !name.startsWith('node_modules/')).map(name => 'web/' + name),
  'web/package.json', 'web/pnpm-lock.yaml', 'web/pnpm-workspace.yaml', 'web/vite.config.ts',
  'web/postcss.config.mjs', 'web/tsconfig.json', 'web/.npmrc', 'web/scripts/check-model-source.mjs',
  'web/scripts/build-plugin.mjs', 'web/scripts/check-output-provenance.mjs', 'scripts/build-release-client.mjs',
  'lib/model-config-ui.js', 'web/patches/@hello-pangea__dnd@18.0.1.patch',
])].sort();
const hash = data => createHash('sha256').update(data).digest('hex');
const styles = [['tailwindcss', '4.3.3', 'licenses/TAILWINDCSS-LICENSE.txt'], ['tw-animate-css', '1.4.0', 'licenses/TW-ANIMATE-CSS-LICENSE.txt']].map(([name, version, path]) => {
  const directory = new URL('node_modules/' + name + '/', new URL('web/', root));
  assert.equal(JSON.parse(readFileSync(new URL('package.json', directory))).version, version);
  const license = readFileSync(new URL('LICENSE', directory));
  assert.ok(license.equals(readFileSync(new URL(path, root))), 'Stylesheet license differs: ' + name);
  return { name, version, path, sha256: hash(license) };
});
const provenance = { entry: 'web/src/dsh/plugin.ts', output: 'lib/client-source.js', sha256: hash(bundle), sources: sources.map(path => {
  assert.ok(!path.includes('..') && !path.includes(':') && !path.includes('legacy/'), 'Invalid build input');
  return { path, sha256: hash(readFileSync(new URL(path, root))) };
}), dependencies: dependencies.packages, styles, modules: inputs };
const records = JSON.stringify(provenance, null, 2) + '\n';
if (process.argv.includes('--check')) {
  assert.ok(bundle.equals(readFileSync(new URL('lib/client-source.js', root))), 'Release client differs from source build');
  assert.equal(readFileSync(new URL('lib/client-source.provenance.json', root), 'utf8'), records, 'Release provenance differs from source build');
  console.log('Release client and source records match rebuild');
} else {
  writeFileSync(new URL('lib/client-source.js', root), bundle);
  writeFileSync(new URL('lib/client-source.provenance.json', root), records);
  console.log('Built release client from maintained source');
}
