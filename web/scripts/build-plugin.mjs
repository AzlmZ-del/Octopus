import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { build } from 'vite';
import config from '../vite.config.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const result = await build({
  ...config,
  configFile: false,
  root,
  build: {
    ...config.build,
    write: false,
    sourcemap: false,
    lib: { entry: fileURLToPath(new URL('../src/dsh/plugin.ts', import.meta.url)), formats: ['iife'], name: 'OctopusPlugin', fileName: () => 'client.js' },
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
const output = (Array.isArray(result) ? result[0] : result).output;
const chunks = output.filter(item => item.type === 'chunk');
assert.equal(chunks.length, 1, 'Plugin must contain one self-contained runtime');
assert.equal(chunks[0].imports.length, 0, 'Plugin must not load external modules');
assert.ok(chunks[0].dynamicImports.every(name => name === chunks[0].fileName), 'Plugin must not load external chunks');
const css = output.filter(item => item.type === 'asset' && item.fileName.endsWith('.css')).map(item => String(item.source)).join('\n');
assert.ok(css.length, 'Plugin CSS missing');
const code = `window.__ModuleLoader__.load({\n  id: '@local/local-octopus',\n  factory(require) {\n${chunks[0].code}\n    return { inject: ['slots', 'locale', 'theme'], apply(ctx) { OctopusPlugin.apply(ctx, require('react'), ${JSON.stringify(css)}); } };\n  }\n});\n`;
new Script(code, { filename: 'client.js' });
const directory = new URL('../plugin-dist/', import.meta.url);
mkdirSync(directory, { recursive: true });
writeFileSync(new URL('client.js', directory), code);
const manifest = output.find(item => item.type === 'asset' && item.fileName === 'source-inputs.json');
assert.ok(manifest, 'Plugin module provenance missing');
const provenance = JSON.parse(String(manifest.source));
provenance.entry = 'src/dsh/plugin.ts';
writeFileSync(new URL('source-inputs.json', directory), JSON.stringify(provenance, null, 2) + '\n');
console.log('Built standalone ModuleLoader plugin in web/plugin-dist');
