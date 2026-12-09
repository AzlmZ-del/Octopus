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
    assert.ok(['ok', 'ok-source-tag', 'ok-source-githead', 'ok-maintainer-supplement', 'ok-local-frozen-install', 'no-license-file'].includes(pkg.status), 'Unknown status: ' + pkg.slug);
    if (pkg.status === 'ok-local-frozen-install') {
      assert.equal(pkg.source?.type, 'local-frozen-pnpm-install', pkg.slug);
      assert.equal(pkg.files.every(entry => entry.fromTarball === false), true, 'Local install license must not claim tarball origin: ' + pkg.slug);
    }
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
  assert.equal(manifest.summary.fromLocalFrozenInstall, manifest.packages.filter(pkg => pkg.status === 'ok-local-frozen-install').length);
  const blockers = missing.map(name => 'Missing version-specific license: ' + name);
  let releaseClient;
  if (existsSync(resolve(root, 'lib/client-source.provenance.json'))) {
    const provenance = json('lib/client-source.provenance.json');
    const pkg = json('package.json');
    assert.equal(pkg.exports['./client'], './lib/client-source.js', 'Release must load lib/client-source.js');
    assert.equal(provenance.output, 'lib/client-source.js');
    verify(provenance.output, provenance);
    assert.ok(provenance.sources.length > 0, 'Build input records missing');
    for (const entry of provenance.sources) verify(entry.path, entry);
    if (provenance.buildType === 'preserved-client-assembly') {
      assert.equal(provenance.entry, 'src/legacy/client-prefix.js.txt');
      const text = path => read(path).toString('utf8');
      const expected = text('src/legacy/client-prefix.js.txt').replace("id: '@local/local-octopus'", "id: 'dsh-octopus-gateway'")
        + text('lib/model-config-ui.js').trimEnd() + '\n' + text('src/legacy/client-suffix.js.txt')
        + text('src/dsh/adapter-body.js.txt') + text('src/dsh/loader-end.js.txt');
      assert.equal(text(provenance.output), expected, 'Preserved client assembly differs');
      blockers.push('Original unminified frontend sources and exact bundled dependency provenance remain unverified');
    } else if (provenance.buildType === 'reconstructed-typescript-bundle') {
      assert.equal(provenance.entry, 'web/src/dsh/release-entry.ts');
      assert.equal(provenance.lockfile, 'web/pnpm-lock.yaml');
      assert.equal(provenance.sourceMap.path, 'web/plugin-dist/client.js.map');
      verify(provenance.sourceMap.path, provenance.sourceMap);
      assert.equal(provenance.moduleManifest, 'web/plugin-dist/source-inputs.json');
      verify(provenance.moduleManifest, { sha256: provenance.moduleManifestSha256 });
      const buildManifest = json(provenance.moduleManifest);
      assert.deepEqual(provenance.dependencies, buildManifest.packages, 'Recorded dependencies differ from output modules');
      assert.deepEqual(provenance.styles, buildManifest.styles);
      assert.deepEqual(provenance.artifacts, buildManifest.artifacts);
      assert.equal(buildManifest.entry, 'src/dsh/release-entry.ts');
      assert.deepEqual(new Set(buildManifest.external), new Set(pkg.dsh.client.external));
      assert.deepEqual(new Set(provenance.externals), new Set(pkg.dsh.client.external));
      const listedFiles = new Set(pkg.files);
      for (const path of ['web/src', 'web/package.json', 'web/pnpm-lock.yaml', 'web/plugin-dist']) assert.ok(listedFiles.has(path), 'Release files omit reconstructed source: ' + path);
      assert.equal((read(provenance.output).toString('utf8').match(/__ModuleLoader__\.load\(/g) || []).length, 1);
      for (const artifact of provenance.artifacts) verify(artifact.path, artifact);
      for (const style of provenance.styles) verify(style.path, style);
      assert.deepEqual(provenance.stylesheetLicenses.map(style => style.name), ['tailwindcss', 'tw-animate-css']);
      for (const style of provenance.stylesheetLicenses) verify(style.path, style);
      assert.ok(buildManifest.packages.length > 0);
      assert.deepEqual(buildManifest.missingNotices, []);
      const licensesByPackage = new Map(manifest.packages.map(pkg => [`${pkg.name}@${pkg.version}`, pkg.status]));
      for (const dependency of buildManifest.packages) {
        assert.match(dependency.integrity, /^sha512-/);
        assert.ok(dependency.modules > 0);
        assert.equal(dependency.licenseStatus, licensesByPackage.get(`${dependency.name}@${dependency.version}`), `${dependency.name}@${dependency.version} license source`);
      }
      assert.ok(provenance.lockfileSha256);
      assert.ok(provenance.styles.some(style => style.embeddedInClient && style.sonnerSha256));
      assert.ok(provenance.dependencies.length > 0);
      const lockfile = read(provenance.lockfile);
      assert.equal(createHash('sha256').update(lockfile).digest('hex'), provenance.lockfileSha256);
      for (const dependency of provenance.dependencies) {
        assert.match(dependency.integrity, /^sha512-/);
        assert.ok(dependency.modules > 0);
      }
      assert.ok(provenance.limitations.includes('Reconstructed from available repository sources and complete-client behavior; not the original historical unminified source.'));
    } else assert.fail('Unknown client build type: ' + provenance.buildType);
    releaseClient = { entry: provenance.entry, sha256: provenance.sha256, buildType: provenance.buildType };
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
