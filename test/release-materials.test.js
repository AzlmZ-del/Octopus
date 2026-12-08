import assert from 'node:assert/strict';
import test from 'node:test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyReleaseMaterials } from '../scripts/verify-release-materials.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
test('saved provenance materials validate while unresolved release conditions remain explicit', () => {
  const result = verifyReleaseMaterials(root);
  assert.equal(result.packages, 139);
  assert.equal(result.licenseFiles, 154);
  assert.equal(result.referenceLicenseFiles, 2, 'Candidates must be checked without counting as exact license coverage');
  assert.equal(result.referenceFiles, 144);
  assert.deepEqual(result.missing, ['@schummar/icu-type-parser@1.21.5', 'react-remove-scroll-bar@2.3.8']);
  assert.equal(result.blockers.length, 3);
});

test('material verification rejects altered, missing and escaping files', t => {
  const temporary = mkdtempSync(join(tmpdir(), 'octopus-materials-'));
  t.after(() => rmSync(temporary, { recursive: true, force: true }));
  for (const path of ['LICENSE', 'reference', 'licenses']) cpSync(join(root, path), join(temporary, path), { recursive: true });
  const original = readFileSync(join(temporary, 'LICENSE'));
  writeFileSync(join(temporary, 'LICENSE'), 'modified');
  assert.throws(() => verifyReleaseMaterials(temporary), /LICENSE/);
  writeFileSync(join(temporary, 'LICENSE'), original);
  const snapshot = join(temporary, 'reference/upstream-v0.13.13/SNAPSHOT.json');
  const source = readFileSync(snapshot, 'utf8');
  const manifest = JSON.parse(source);
  manifest.files[0].path = relative(dirname(snapshot), dirname(temporary));
  writeFileSync(snapshot, JSON.stringify(manifest));
  assert.throws(() => verifyReleaseMaterials(temporary), /escapes repository/);
  writeFileSync(snapshot, source);
  const notices = JSON.parse(readFileSync(join(temporary, 'licenses/npm/MANIFEST.json'), 'utf8'));
  const candidate = notices.packages.find(pkg => pkg.referenceFiles?.length);
  const candidatePath = join(temporary, 'licenses/npm', candidate.slug, candidate.referenceFiles[0].path);
  const candidateBytes = readFileSync(candidatePath);
  writeFileSync(candidatePath, 'modified reference');
  assert.throws(() => verifyReleaseMaterials(temporary), /LICENSE.reference/);
  writeFileSync(candidatePath, candidateBytes);
  rmSync(join(temporary, 'reference/upstream-v0.13.13', JSON.parse(source).files[0].path));
  assert.throws(() => verifyReleaseMaterials(temporary), /ENOENT/);
});
