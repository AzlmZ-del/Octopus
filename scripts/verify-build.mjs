import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const model = read('../lib/model-config-ui.js').trimEnd();
const client = read('../lib/client.js');
const adapter = read('../src/dsh/adapter-body.js.txt');
assert.equal(client, read('../src/legacy/client-prefix.js.txt') + model + '\n' + read('../src/legacy/client-suffix.js.txt') + adapter + read('../src/dsh/loader-end.js.txt'));
assert.ok(adapter.startsWith("const React = require('react');"));
assert.ok(adapter.includes('function createFloatingModal('));
assert.equal(client.split(model).length, 2, 'Model factory must occur exactly once');
new Script(client);
const attributes = read('../.gitattributes');
assert.ok(attributes.includes('src/legacy/*.js.txt -text'), 'Preserve legacy input bytes on checkout');
console.log('Assembly, single canonical factory and checkout byte policy verified');
