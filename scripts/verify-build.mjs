import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const client = read('../lib/client-source.js');
const provenance = JSON.parse(read('../lib/client-source.provenance.json'));
assert.equal(provenance.buildType, 'reconstructed-typescript-bundle');
assert.equal(provenance.entry, 'web/src/dsh/release-entry.ts');
assert.equal(provenance.output, 'lib/client-source.js');
assert.ok(provenance.dependencies.length >= 100);
assert.ok(provenance.sourceMap.sha256);
assert.equal((client.match(/__ModuleLoader__\.load\(/g) || []).length, 1);
new Script(client);
console.log('Reconstructed ModuleLoader client parses with one loader registration');
