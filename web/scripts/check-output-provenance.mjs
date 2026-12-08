import assert from 'node:assert/strict';
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export function checkOutputProvenance(directory, notices, manifestPath = 'dist/source-inputs.json') {
  const root = realpathSync(directory);
  const manifest = JSON.parse(readFileSync(resolve(root, manifestPath), 'utf8'));
  assert.ok(Array.isArray(manifest.chunks) && Array.isArray(manifest.outputModules), 'Rebuild candidate with output module records');
  const listed = [...new Set(manifest.chunks.flatMap(chunk => chunk.modules))].sort();
  assert.deepEqual(manifest.outputModules, listed, 'Output module union differs from chunk records');
  const known = new Map(notices.packages.map(pkg => [pkg.name + '@' + pkg.version, pkg.status]));
  const packages = new Map();
  for (const input of manifest.outputModules) {
    assert.ok(!isAbsolute(input) && !input.split('/').includes('..') && !input.includes('/legacy/'), 'Invalid output input: ' + input);
    assert.ok(manifest.inputs.includes(input), 'Output module missing from processed inputs: ' + input);
    if (!input.startsWith('node_modules/')) continue;
    let directory = dirname(resolve(root, input)), owner;
    while (directory !== root) {
      const rel = relative(root, directory);
      assert.ok(rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel));
      const filename = resolve(directory, 'package.json');
      if (existsSync(filename)) {
        const value = JSON.parse(readFileSync(filename, 'utf8'));
        if (value.name && value.version) { owner = value; break; }
      }
      directory = dirname(directory);
    }
    assert.ok(owner, 'No owning package for ' + input);
    const key = owner.name + '@' + owner.version;
    const record = packages.get(key) ?? { name: owner.name, version: owner.version, modules: 0, licenseStatus: known.get(key) ?? 'not-in-reference-notices' };
    record.modules++;
    packages.set(key, record);
  }
  const result = [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { processedInputs: manifest.inputs.length, outputModuleRecords: listed.length, chunks: manifest.chunks.length, packages: result,
    missingNotices: result.filter(pkg => !['ok', 'ok-source-tag', 'ok-source-githead', 'ok-maintainer-supplement'].includes(pkg.licenseStatus)),
    scope: 'Candidate output chunk membership and installed package metadata; not byte-level attribution or legacy provenance' };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const notices = JSON.parse(readFileSync(new URL('../../licenses/npm/MANIFEST.json', import.meta.url), 'utf8'));
  console.log(JSON.stringify(checkOutputProvenance(root, notices), null, 2));
}
