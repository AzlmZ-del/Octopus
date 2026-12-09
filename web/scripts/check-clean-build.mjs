import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { delimiter, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.argv.includes('--help')) {
    console.log('node scripts/check-clean-build.mjs <pnpm.mjs> <offline-store-directory>');
    process.exit(0);
}
assert.equal(process.argv.length, 4, 'Provide the pnpm script and offline store directory; use --help');
const pnpm = realpathSync(resolve(process.argv[2]));
const store = realpathSync(resolve(process.argv[3]));
assert.ok(statSync(pnpm).isFile(), 'pnpm must be an existing script');
assert.ok(statSync(store).isDirectory(), 'Offline store must be an existing directory');
const web = fileURLToPath(new URL('../', import.meta.url));
const repo = resolve(web, '..');
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
function hashes(base, directory = '') {
    return readdirSync(join(base, directory), { withFileTypes: true }).flatMap(entry => {
        const name = directory + entry.name;
        assert.ok(!entry.isSymbolicLink(), 'Unexpected symlink: ' + name);
        return entry.isDirectory() ? hashes(base, name + '/') : [[name, sha(join(base, name))]];
    }).sort(([a], [b]) => a.localeCompare(b));
}
const outputHashes = base => ['dist', 'plugin-dist'].flatMap(folder => hashes(join(base, folder)).map(([name, hash]) => [folder + '/' + name, hash]));
const original = outputHashes(web);
assert.ok(original.some(([name]) => name === 'plugin-dist/client.js'), 'Build the plugin before checking relocation');
const temporary = resolve(process.env.DSH_OCTOPUS_TMP ?? resolve(repo, 'tmp/octopus-release-source'));
mkdirSync(temporary, { recursive: true });
const work = mkdtempSync(join(temporary, 'clean-build-'));
const copied = [];
cpSync(web, join(work, 'web'), { recursive: true, filter: path => {
    const parts = relative(web, path).split(/[\\/]/);
    return !parts.some(name => ['node_modules', 'dist', 'plugin-dist', '.git'].includes(name));
} });
for (const [name, hash] of hashes(join(work, 'web'))) copied.push(['web/' + name, hash]);
for (const name of [
    'package.json', 'lib/index.js', 'lib/model-config-ui.js', 'lib/store.js', 'lib/model-capabilities.js', 'lib/constants.js',
    'lib/prices.js', 'lib/balance-config.js', 'lib/catalog-provenance.js', 'licenses/npm/MANIFEST.json',
    ...['tooltip', 'popover', 'select'].map(name => 'reference/upstream-v0.13.13/web/src/components/ui/' + name + '.tsx'),
]) {
    mkdirSync(dirname(join(work, name)), { recursive: true });
    cpSync(join(repo, name), join(work, name));
    copied.push([name, sha(join(work, name))]);
}
const pathKey = Object.keys(process.env).find(key => key.toLowerCase() === 'path') ?? 'PATH';
const env = { ...process.env, [pathKey]: dirname(process.execPath) + delimiter + (process.env[pathKey] ?? '') };
function run(args) {
    const result = spawnSync(process.execPath, args, { cwd: join(work, 'web'), env, stdio: 'inherit' });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, 'Clean build command failed: ' + args.join(' '));
}
const report = { work, node: process.version, originalFiles: original.length, sameLock: false, testsAndBuild: false, changed: [], missing: [] };
try {
    run([pnpm, 'install', '--offline', '--frozen-lockfile', '--ignore-scripts', '--store-dir', store]);
    assert.equal(sha(join(web, 'pnpm-lock.yaml')), sha(join(work, 'web/pnpm-lock.yaml')), 'Frozen install changed the lock');
    report.sameLock = true;
    run([pnpm, 'run', 'build']);
    run(['--experimental-vm-modules', '--test', 'test/*.test.mjs']);
    report.testsAndBuild = true;
    const clean = outputHashes(join(work, 'web'));
    const originalMap = new Map(original), cleanMap = new Map(clean);
    report.cleanFiles = clean.length;
    report.changed = clean.filter(([name, hash]) => originalMap.get(name) !== hash).map(([name]) => name);
    report.missing = original.filter(([name]) => !cleanMap.has(name)).map(([name]) => name);
    // Reject a moving source or baseline instead of attributing concurrent edits to reproducibility.
    for (const [name, hash] of copied) assert.equal(sha(join(repo, name)), hash, 'Source changed during verification: ' + name);
    assert.deepEqual(outputHashes(web), original, 'Baseline outputs changed during verification');
    assert.equal(report.changed.length + report.missing.length, 0, 'Relocated build differs');
    report.passed = true;
} catch (error) {
    report.passed = false;
    report.error = error.message;
    throw error;
} finally {
    writeFileSync(join(work, 'result.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
}
