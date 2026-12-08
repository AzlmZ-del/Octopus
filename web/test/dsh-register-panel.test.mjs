import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture({ declared = true, missing = false, failRegister = false, failInjectAfter = false, failCleanup = false } = {}) {
    const calls = [], registrations = new Set();
    const hostReact = {}, ctx = { get(name) { assert.equal(this, ctx); assert.equal(name, 'slots'); return missing ? undefined : slots; } };
    const component = () => {};
    let callback, contribution, injected = false, injectDisposals = 0, releases = 0;
    const slots = {
        register(options, value) {
            assert.equal(this, slots); assert.equal(value, component);
            calls.push(['register', options]);
            if (failRegister) throw Error('register failed');
            const record = {}; registrations.add(record);
            return () => { releases++; registrations.delete(record); if (failCleanup) throw Error('registration cleanup failed'); };
        },
        inject(key, fn) {
            assert.equal(this, slots); assert.equal(key, 'main'); callback = fn; injected = true;
            if (declared) contribution = fn();
            if (failInjectAfter) throw Error('inject failed after contribution');
            return () => { injectDisposals++; injected = false; contribution?.(); contribution = undefined; };
        },
    };
    const context = createContext({});
    const code = ts.transpileModule(readFileSync(new URL('../src/dsh/register-panel.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    const module = new SourceTextModule(code, { context });
    await module.link(specifier => {
        assert.equal(specifier, './panel');
        return new SyntheticModule(['createHostPanel'], function () {
            this.setExport('createHostPanel', (passed, react, css) => { assert.equal(passed, ctx); assert.equal(react, hostReact); assert.equal(css, 'candidate-css'); calls.push(['factory']); return component; });
        }, { context });
    });
    await module.evaluate();
    return {
        register: () => module.namespace.registerHostPanel(ctx, hostReact, 'candidate-css'), calls, registrations,
        declare() { assert.ok(injected); contribution = callback(); },
        withdraw() { contribution?.(); contribution = undefined; },
        late() { return callback(); },
        get releases() { return releases; }, get injectDisposals() { return injectDisposals; },
    };
}

test('import is inert and explicit registration preserves receivers and exact main key', async () => {
    const f = await fixture(); assert.deepEqual(f.calls, []);
    const dispose = f.register();
    assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [['factory'], ['register', { name: 'main', key: 'octopus' }]]);
    assert.equal(f.registrations.size, 1);
    dispose(); dispose(); assert.equal(f.registrations.size, 0); assert.equal(f.releases, 1); assert.equal(f.injectDisposals, 1);
});

test('undeclared main waits, withdrawal removes contribution and redeclaration creates a fresh one', async () => {
    const f = await fixture({ declared: false }); const dispose = f.register();
    assert.equal(f.registrations.size, 0);
    f.declare(); assert.equal(f.registrations.size, 1);
    f.withdraw(); assert.equal(f.registrations.size, 0); assert.equal(f.releases, 1);
    f.declare(); assert.equal(f.registrations.size, 1);
    dispose(); assert.equal(f.releases, 2); assert.equal(f.registrations.size, 0);
    f.late()?.(); assert.equal(f.releases, 2); assert.equal(f.registrations.size, 0);
});

test('dispose before declaration prevents any late registration', async () => {
    const f = await fixture({ declared: false }); const dispose = f.register(); dispose();
    f.late()?.(); assert.equal(f.calls.filter(call => call[0] === 'register').length, 0);
});

test('missing slots fails clearly before creating a panel', async () => {
    const f = await fixture({ missing: true }); assert.throws(f.register, /slots.*unavailable/i); assert.deepEqual(f.calls, []);
});

test('registration failure and injection failure release acquired contributions and disable callbacks', async () => {
    const failed = await fixture({ failRegister: true }); assert.throws(failed.register, /register failed/); failed.late()?.(); assert.equal(failed.registrations.size, 0);
    const partial = await fixture({ failInjectAfter: true, failCleanup: true });
    assert.throws(partial.register, /inject failed after contribution/); assert.equal(partial.registrations.size, 0); assert.equal(partial.releases, 1);
    partial.late()?.(); assert.equal(partial.releases, 1);
});

test('registration failure on a delayed declaration disposes the injection and blocks later callbacks', async () => {
    const f = await fixture({ declared: false, failRegister: true }); const dispose = f.register();
    assert.throws(() => f.declare(), /register failed/);
    assert.equal(f.injectDisposals, 1);
    const attempts = f.calls.length; f.late()?.(); dispose();
    assert.equal(f.calls.length, attempts); assert.equal(f.injectDisposals, 1);
});

test('cleanup failures do not repeat contribution release or allow late contributions', async () => {
    const f = await fixture({ failCleanup: true }); const dispose = f.register();
    assert.throws(dispose, /cleanup/i); assert.equal(f.registrations.size, 0); assert.equal(f.releases, 1);
    dispose(); f.late()?.(); assert.equal(f.releases, 1); assert.equal(f.injectDisposals, 1);
});
