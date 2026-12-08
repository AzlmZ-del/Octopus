import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const canonical = readFileSync(new URL('../../lib/model-config-ui.js', import.meta.url), 'utf8');
const mirror = readFileSync(new URL('../src/components/modules/model/config-ui.js', import.meta.url), 'utf8');
const expected = '// Generated mirror of Octopus/lib/model-config-ui.js; that file remains the canonical source.\n' + canonical.replace('function createOctopusModelConfigUI(', 'export function createOctopusModelConfigUI(');
assert.equal(mirror, expected, 'Refresh the model factory mirror from Octopus/lib/model-config-ui.js; do not edit two sources independently');
console.log('Model factory mirror matches its canonical editable source');
