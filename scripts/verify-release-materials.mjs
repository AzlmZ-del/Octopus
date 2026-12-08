import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, existsSync } from 'node:fs';
import { resolve, relative, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export function verifyReleaseMaterials(directory) {
  const root = realpathSync(directory);
  const inside = path => {
    const target = realpathSync(resolve(root, path));
    const rel = relative(root, target);
    assert.ok(rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel), 'Material escapes repository: ' + path);
    return target;
  };
  const read = path => readFileSync(inside(path));
  const json = path => JSON.parse(read(path).toString('utf8'));
  const verify = (path, record) => {
    const data = read(path);
    if (record.bytes !== undefined) assert.equal(data.length, record.bytes, path);
    assert.equal(createHash('sha256').update(data).digest('hex'), record.sha256, path);
  };
  verify('LICENSE', { sha256: '0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0' });
  const snapshotBase = 'reference/upstream-v0.13.13/';
  const snapshot = json(snapshotBase + 'SNAPSHOT.json');
  assert.equal(snapshot.commit, '1a8dfdec8f285409d63bdafa17b67b9777d43063');
  for (const entry of snapshot.files) verify(snapshotBase + entry.path, entry);
  const base = 'licenses/npm/';
  const manifest = json(base + 'MANIFEST.json');
  const missing = [];
  let licenseFiles = 0;
  let referenceLicenseFiles = 0;
  for (const pkg of manifest.packages) {
    assert.equal(pkg.integrityVerified, true, pkg.slug);
    assert.equal(pkg.lockIntegrity, 'sha512-' + pkg.sha512, pkg.slug);
    assert.equal(pkg.packageName, pkg.name, pkg.slug);
    assert.equal(pkg.packageVersion, pkg.version, pkg.slug);
    for (const entry of pkg.files) {
      verify(base + pkg.slug + '/' + entry.path, entry);
      licenseFiles++;
    }
    for (const entry of pkg.referenceFiles || []) {
      verify(base + pkg.slug + '/' + entry.path, entry);
      assert.ok(entry.source?.url && entry.source?.evidenceStrength, 'Missing reference provenance: ' + pkg.slug);
      referenceLicenseFiles++;
    }
    assert.ok(['ok', 'ok-source-tag', 'ok-source-githead', 'ok-maintainer-supplement', 'no-license-file'].includes(pkg.status), 'Unknown status: ' + pkg.slug);
    if (pkg.status === 'ok-source-githead' || pkg.status === 'ok-maintainer-supplement') {
      assert.ok(pkg.source?.metadataUrl && pkg.source?.url && pkg.source?.evidenceStrength, 'Missing source provenance: ' + pkg.slug);
      assert.match(pkg.source.commit, /^[a-f0-9]{40}$/, pkg.slug);
      assert.ok(pkg.files.every(entry => entry.fromTarball === false), 'Supplement must not claim tarball origin: ' + pkg.slug);
      if (pkg.status === 'ok-source-githead') {
        assert.equal(pkg.source.type, 'npm-gitHead', pkg.slug);
        assert.equal(pkg.source.gitHead, pkg.source.commit, pkg.slug);
      } else {
        assert.equal(pkg.source.type, 'maintainer-merged-license-supplement', pkg.slug);
        assert.ok(pkg.source.pullRequest && pkg.source.mergedBy && pkg.source.mergedAt, 'Missing maintainer acceptance: ' + pkg.slug);
        assert.deepEqual(pkg.source.comparison?.repositoryChangedFiles, ['LICENSE'], 'Supplement changed source code: ' + pkg.slug);
        assert.deepEqual(pkg.source.comparison.diffFiles, ['package/package.json'], 'Tarball code differs: ' + pkg.slug);
        assert.equal(pkg.source.comparison.sameFiles, pkg.source.comparison.totalFiles - 1, pkg.slug);
      }
    }
    if (pkg.status === 'no-license-file') missing.push(pkg.name + '@' + pkg.version);
    else assert.ok(pkg.files.length > 0, 'Empty successful record: ' + pkg.slug);
  }
  assert.equal(manifest.summary.total, manifest.packages.length);
  assert.equal(manifest.summary.failed, missing.length);
  assert.equal(manifest.summary.ok, manifest.packages.length - missing.length);
  for (const [field, status] of [['fromTarball', 'ok'], ['fromSourceTag', 'ok-source-tag'], ['fromSourceGitHead', 'ok-source-githead'], ['fromMaintainerSupplement', 'ok-maintainer-supplement']]) {
    assert.equal(manifest.summary[field], manifest.packages.filter(pkg => pkg.status === status).length, field);
  }
  const blockers = missing.map(name => 'Missing version-specific license: ' + name);
  let releaseClient;
  if (existsSync(resolve(root, 'lib/client-source.provenance.json'))) {
    const provenance = json('lib/client-source.provenance.json');
    const pkg = json('package.json');
    assert.equal(pkg.exports['./client'], './lib/client-source.js', 'Release must load the source-built client');
    assert.equal(provenance.entry, 'web/src/dsh/plugin.ts');
    assert.equal(provenance.output, 'lib/client-source.js');
    verify(provenance.output, provenance);
    assert.ok(provenance.sources.length > 0, 'Release source records missing');
    for (const entry of provenance.sources) verify(entry.path, entry);
    const known = new Map(manifest.packages.map(pkg => [pkg.name + '@' + pkg.version, pkg]));
    assert.ok(provenance.dependencies.length > 0, 'Release dependency records missing');
    for (const dependency of provenance.dependencies) {
      const record = known.get(dependency.name + '@' + dependency.version);
      assert.ok(record && record.status !== 'no-license-file' && record.files.length, 'Missing release dependency notice: ' + dependency.name);
    }
    assert.deepEqual(provenance.styles.map(style => style.name), ['tailwindcss', 'tw-animate-css']);
    for (const style of provenance.styles) verify(style.path, style);
    assert.ok(!provenance.modules.inputs.some(path => path.includes('/legacy/')), 'Release includes legacy input');
    releaseClient = { entry: provenance.entry, sha256: provenance.sha256, packages: provenance.dependencies.length };
  } else {
    blockers.push('Source-built release client and verified source records are missing');
  }
  return { referenceFiles: snapshot.files.length, packages: manifest.packages.length, licenseFiles, referenceLicenseFiles, missing, blockers, releaseClient,
    scope: 'Verifies saved file hashes and recorded integrity fields; does not re-download tarballs or prove bundle dependency correspondence' };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = verifyReleaseMaterials(fileURLToPath(new URL('../', import.meta.url)));
  console.log(JSON.stringify(result, null, 2));
  if (process.argv.includes('--strict') && result.blockers.length) process.exitCode = 1;
}
