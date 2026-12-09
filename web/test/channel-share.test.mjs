import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/modules/channel/Stats.tsx', import.meta.url), 'utf8');
const start = source.indexOf('    const handleShare = async () => {');
const end = source.indexOf('    const handleCopyImage', start);
assert.ok(start >= 0 && end > start);

for (const fails of [false, true]) {
    test(`channel snapshot stays in its owning theme and removes its stage on ${fails ? 'failure' : 'success'}`, async () => {
        const children = [], busy = [], errors = [], previews = [];
        const owner = { appendChild(node) { children.push(node); } };
        const stage = { style: {}, appendChild(node) { this.child = node; }, remove() { children.splice(children.indexOf(this), 1); } };
        const clone = {};
        const content = {
            ownerDocument: { createElement(tag) { assert.equal(tag, 'div'); return stage; } },
            closest(selector) { assert.equal(selector, '[data-octopus-candidate]'); return owner; },
            cloneNode(deep) { assert.equal(deep, true); return clone; },
        };
        const code = ts.transpileModule(source.slice(start, end) + ';handleShare', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
        const share = runInNewContext(code, {
            contentRef: { current: content },
            document: { body: { appendChild() { throw Error('Snapshot escaped the shadow root'); } } },
            setIsSharing: value => busy.push(value), setPreview: value => previews.push(value),
            snapdom: { async toBlob(node) {
                assert.equal(node, stage); assert.deepEqual(children, [stage]); assert.equal(stage.child, clone);
                assert.equal(stage.style.width, '768px');
                if (fails) throw new Error('snapshot failed');
                return 'fixture-blob';
            } },
            URL: { createObjectURL: () => 'blob:fixture' }, toast: { error: value => errors.push(value) }, Error,
        });
        await share();
        assert.deepEqual(children, []);
        assert.deepEqual(busy, [true, false]);
        assert.equal(previews.length, fails ? 0 : 1);
        assert.deepEqual(errors, fails ? ['snapshot failed'] : []);
    });
}
