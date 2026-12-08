import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const prefix = read('../src/legacy/client-prefix.js.txt');
const model = read('../lib/model-config-ui.js').trimEnd();
const suffix = read('../src/legacy/client-suffix.js.txt');
if (!model.startsWith('function createOctopusModelConfigUI(')) throw Error('Model factory entry missing');
const adapter = read('../src/dsh/adapter-body.js.txt');
const loaderEnd = read('../src/dsh/loader-end.js.txt');
const output = prefix + model + '\n' + suffix + adapter + loaderEnd;
new Script(output, { filename: 'client.js' });
const target = new URL('../lib/client.js', import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== output) throw Error('Client bundle differs; run npm run build');
  console.log('Client bundle matches assembly inputs');
} else {
  writeFileSync(target, output);
  console.log('Built ' + fileURLToPath(target));
}
