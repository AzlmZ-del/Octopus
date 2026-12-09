import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const sources = [
  'src/legacy/client-prefix.js.txt', 'lib/model-config-ui.js',
  'src/legacy/client-suffix.js.txt', 'src/dsh/adapter-body.js.txt',
  'src/dsh/loader-end.js.txt',
];
const prefix = read(sources[0]);
assert.equal(prefix.split("id: '@local/local-octopus'").length, 2);
const bundle = prefix.replace("id: '@local/local-octopus'", "id: 'dsh-octopus-gateway'")
  + read(sources[1]).trimEnd() + '\n' + read(sources[2]) + read(sources[3]) + read(sources[4]);
new Script(bundle, { filename: 'client-source.js' });
const hash = data => createHash('sha256').update(data).digest('hex');
const provenance = {
  entry: 'src/legacy/client-prefix.js.txt', output: 'lib/client-source.js',
  buildType: 'preserved-client-assembly', sha256: hash(bundle),
  sources: sources.map(path => ({ path, sha256: hash(readFileSync(new URL(path, root))) })),
  dependencies: [], styles: [],
  limitations: ['Original unminified frontend sources and exact bundled dependency provenance remain unverified.'],
};
const records = JSON.stringify(provenance, null, 2) + '\n';
if (process.argv.includes('--check')) {
  assert.equal(read('lib/client-source.js'), bundle, 'Client differs from preserved assembly');
  assert.equal(read('lib/client-source.provenance.json'), records, 'Assembly records differ');
  console.log('Preserved client and assembly records match rebuild');
} else {
  writeFileSync(new URL('lib/client-source.js', root), bundle);
  writeFileSync(new URL('lib/client-source.provenance.json', root), records);
  console.log('Restored current plugin client; only ModuleLoader package id changed');
}
