import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkOutputProvenance } from '../scripts/check-output-provenance.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'octopus-output-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'dist'));
  mkdirSync(join(root, 'node_modules/fixture/lib'), { recursive: true });
  writeFileSync(join(root, 'node_modules/fixture/package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0' }));
  const module = 'node_modules/fixture/lib/index.js';
  const manifest = { inputs: ['src/client.tsx', module, 'node_modules/unused/index.js'], outputModules: [module, 'src/client.tsx'], chunks: [{ fileName: 'client.js', modules: ['src/client.tsx', module] }] };
  const save = () => writeFileSync(join(root, 'dist/source-inputs.json'), JSON.stringify(manifest));
  save();
  return { root, module, manifest, save };
}

test('output provenance excludes processed but absent modules and matches exact owner versions', t => {
  const f = fixture(t);
  const result = checkOutputProvenance(f.root, { packages: [{ name: 'fixture', version: '1.0.0', status: 'ok' }] });
  assert.equal(result.processedInputs, 3);
  assert.equal(result.outputModuleRecords, 2);
  assert.deepEqual(result.packages, [{ name: 'fixture', version: '1.0.0', modules: 1, licenseStatus: 'ok' }]);
  assert.deepEqual(result.missingNotices, []);
  const wrongVersion = checkOutputProvenance(f.root, { packages: [{ name: 'fixture', version: '2.0.0', status: 'ok' }] });
  assert.equal(wrongVersion.missingNotices[0].licenseStatus, 'not-in-reference-notices');
});

test('output provenance accepts verified supplemental notices and rejects unresolved licenses', t => {
  const f = fixture(t);
  for (const status of ['ok-source-tag', 'ok-source-githead', 'ok-maintainer-supplement']) {
    const result = checkOutputProvenance(f.root, { packages: [{ name: 'fixture', version: '1.0.0', status }] });
    assert.deepEqual(result.missingNotices, []);
  }
  const unresolved = checkOutputProvenance(f.root, { packages: [{ name: 'fixture', version: '1.0.0', status: 'no-license-file' }] });
  assert.equal(unresolved.missingNotices.length, 1);
});

test('output provenance rejects inconsistent records and paths outside candidate', t => {
  const f = fixture(t);
  f.manifest.outputModules.push('src/not-in-chunk.ts'); f.save();
  assert.throws(() => checkOutputProvenance(f.root, { packages: [] }), /union/);
  f.manifest.outputModules = ['../outside.js'];
  f.manifest.chunks[0].modules = ['../outside.js']; f.save();
  assert.throws(() => checkOutputProvenance(f.root, { packages: [] }), /Invalid output input/);
});
