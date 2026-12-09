import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const packageManifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
test('client declaration uses the shared WebView module system embedded by Web and Desktop shells', () => {
    assert.equal(packageManifest.dsh.client.platform, 'web');
    assert.equal(packageManifest.dsh.client.immediately, true);
    assert.deepEqual(packageManifest.dsh.client.inject, [
        '@deepseek-ai/dsh-client-ui-sidebar',
        '@deepseek-ai/dsh-client-ui-layout',
        '@deepseek-ai/dsh-client-locale',
        '@deepseek-ai/dsh-client-ui-theme',
    ]);
    const client = readFileSync(new URL('../plugin-dist/client.js', import.meta.url), 'utf8');
    const modules = JSON.parse(readFileSync(new URL('../plugin-dist/source-inputs.json', import.meta.url), 'utf8'));
    assert.deepEqual(packageManifest.dsh.client.external, ['react']);
    assert.ok(modules.packages.some(pkg => pkg.name === 'react' && pkg.version === '19.2.8'));
    assert.ok(modules.packages.some(pkg => pkg.name === 'react-dom' && pkg.version === '19.2.8'));
    assert.deepEqual(modules.external, ['react']);
    assert.match(client, /window\.__ModuleLoader__\.load/);
    assert.match(client, /sidebar\.footer\.action/);
    const host = readFileSync(new URL('../../lib/index.js', import.meta.url), 'utf8');
    assert.match(host, /from '\.\/store\.js'/);
    assert.match(host, /ctx\.get\('credentials'\)/);
    const store = readFileSync(new URL('../../lib/store.js', import.meta.url), 'utf8');
    assert.match(store, /node:sqlite/);
});
