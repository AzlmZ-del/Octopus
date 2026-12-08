import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture({ declared = true, missing = false, noLocale = false, failRegister = false, failInjectAfter = false, failCleanup = false, failInjectCleanup = false } = {}) {
    const calls = [], registrations = new Set();
    let language = 'en-US';
    const locale = { getSnapshot() { assert.equal(this, locale); return { active: language }; } };
    const hostReact = {}, ctx = { get(name) { assert.equal(this, ctx); if (name === 'slots') return missing ? undefined : slots; assert.equal(name, 'locale'); return noLocale ? undefined : locale; } };
    const component = props => props;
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
            assert.equal(this, slots); assert.equal(key, 'sidebar.footer.action'); callback = fn; injected = true;
            if (declared) contribution = fn();
            if (failInjectAfter) throw Error('inject failed after contribution');
            return () => { injectDisposals++; injected = false; if (failInjectCleanup) throw Error('injection cleanup failed'); contribution?.(); contribution = undefined; };
        },
    };
    const context = createContext({});
    const compile = path => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
    const hostState = new SourceTextModule(compile('../src/dsh/host-state.ts'), { context });
    await hostState.link(() => { throw Error('Unexpected host-state runtime import'); }); await hostState.evaluate();
    const module = new SourceTextModule(compile('../src/dsh/register-launcher.ts'), { context });
    await module.link(specifier => {
        if (specifier === './host-state') return hostState;
        assert.equal(specifier, './launcher');
        return new SyntheticModule(['createHostLauncher'], function () {
            this.setExport('createHostLauncher', (passed, react, css) => { assert.equal(passed, ctx); assert.equal(react, hostReact); assert.equal(css, 'candidate-css'); calls.push(['factory']); return component; });
        }, { context });
    });
    await module.evaluate();
    return {
        register: () => module.namespace.registerHostLauncher(ctx, hostReact, 'candidate-css'), calls, registrations,
        declare() { assert.ok(injected); contribution = callback(); },
        withdraw() { contribution?.(); contribution = undefined; }, late() { return callback(); },
        setLocale(value) { language = value; },
        get releases() { return releases; }, get injectDisposals() { return injectDisposals; },
    };
}

test('import is inert; explicit footer registration preserves receiver and exact list options', async () => {
    const f = await fixture(); assert.deepEqual(f.calls, []); const dispose = f.register();
    const options = f.calls[1][1];
    assert.deepEqual(Object.keys(options).sort(), ['id', 'label', 'name', 'order']);
    assert.equal(options.name, 'sidebar.footer.action'); assert.equal(options.id, 'octopus'); assert.equal(options.order, 8);
    assert.equal(options.label(), 'Octopus Gateway'); f.setLocale('zh-HK'); assert.equal(options.label(), 'Octopus 网关');
    f.setLocale('fr-FR'); assert.equal(options.label(), 'Octopus Gateway');
    assert.equal(f.registrations.size, 1); dispose(); dispose();
    assert.equal(f.releases, 1); assert.equal(f.injectDisposals, 1); assert.equal(f.registrations.size, 0);
    const noLocale = await fixture({ noLocale: true }); const release = noLocale.register(); assert.equal(noLocale.calls[1][1].label(), 'Octopus 网关'); release();
});

test('delayed declaration and redeclaration own fresh contributions, withdrawal releases only once', async () => {
    const f = await fixture({ declared: false }); const dispose = f.register(); assert.equal(f.registrations.size, 0);
    f.declare(); assert.equal(f.registrations.size, 1); f.withdraw(); assert.equal(f.releases, 1);
    f.declare(); assert.equal(f.registrations.size, 1); dispose(); assert.equal(f.releases, 2);
    f.late()?.(); assert.equal(f.releases, 2); assert.equal(f.registrations.size, 0);
});

test('dispose before declaration prevents late callbacks from registering', async () => {
    const f = await fixture({ declared: false }); const dispose = f.register(); dispose(); f.late()?.();
    assert.equal(f.calls.filter(call => call[0] === 'register').length, 0); assert.equal(f.injectDisposals, 1);
});

test('missing slots fails before factory creation', async () => {
    const f = await fixture({ missing: true }); assert.throws(f.register, /slots.*unavailable/i); assert.deepEqual(f.calls, []);
});

test('synchronous register and post-contribution injection errors reclaim resources and disable callbacks', async () => {
    const failed = await fixture({ failRegister: true }); assert.throws(failed.register, /register failed/); const count = failed.calls.length; failed.late()?.(); assert.equal(failed.calls.length, count);
    const partial = await fixture({ failInjectAfter: true, failCleanup: true }); assert.throws(partial.register, /inject failed after contribution/);
    assert.equal(partial.registrations.size, 0); assert.equal(partial.releases, 1); partial.late()?.(); assert.equal(partial.releases, 1);
});

test('registration failure after delayed declaration disposes injection and cannot contribute again', async () => {
    const f = await fixture({ declared: false, failRegister: true }); const dispose = f.register(); assert.throws(() => f.declare(), /register failed/);
    assert.equal(f.injectDisposals, 1); const count = f.calls.length; f.late()?.(); dispose(); assert.equal(f.calls.length, count); assert.equal(f.injectDisposals, 1);
});

test('cleanup attempts retained contributions even if injection cleanup throws and never repeats release', async () => {
    for (const options of [{ failCleanup: true }, { failInjectCleanup: true, failCleanup: true }]) {
        const f = await fixture(options); const dispose = f.register(); assert.throws(dispose, /cleanup/i);
        assert.equal(f.releases, 1); assert.equal(f.registrations.size, 0); dispose(); f.late()?.(); assert.equal(f.releases, 1); assert.equal(f.injectDisposals, 1);
    }
});
