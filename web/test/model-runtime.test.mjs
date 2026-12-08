import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';
import ts from 'typescript';

async function fixture() {
  const calls = [];
  const contextValue = { current: null };
  let queries = { id: 'first' }, previous, memo;
  const jsx = (type, props) => ({ type, props });
  const portalFunction = () => {};
  const apiRequest = () => {};
  const resolveBrand = name => ({ Icon: 'fixture-icon', color: '#123456', name });
  const dependencies = {
    react: {
      createContext: () => contextValue,
      useContext: () => contextValue.current,
      useMemo(fn, deps) {
        if (!previous || deps.some((value, index) => previous[index] !== value)) { memo = fn(); previous = deps; }
        return memo;
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-dom': { createPortal: portalFunction },
    '@tanstack/react-query': { useQueryClient: () => queries },
    '../../../api/client': { apiRequest },
    '../../../lib/model-icons': { getModelIcon: resolveBrand },
    './config-ui.js': {
      createOctopusModelConfigUI(react, api, portal, queryClient, extras) {
        const runtime = { Page() {}, OpenButton() {}, Styles() {}, configurePortal(fn) { this.createPortal = fn; } };
        calls.push({ react, api, portal, queryClient, runtime, extras });
        return runtime;
      },
    },
  };
  const source = readFileSync(new URL('../src/components/modules/model/config-runtime.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const context = createContext({ Error });
  const module = new SourceTextModule(code, { context });
  await module.link(name => {
    assert.ok(Object.hasOwn(dependencies, name), name);
    const exports = dependencies[name];
    return new SyntheticModule(Object.keys(exports), function () { for (const [key, value] of Object.entries(exports)) this.setExport(key, value); }, { context });
  });
  await module.evaluate();
  return { api: module.namespace, calls, contextValue, apiRequest, portalFunction, changeQueries(value) { queries = value; } };
}

test('model runtime binds the editable factory to an explicit portal and current query client', async () => {
  const f = await fixture(), portal = { id: 'portal-a' }, child = {};
  const tree = f.api.ModelConfigProvider({ portal, children: child });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].api, f.apiRequest);
  assert.equal(f.calls[0].portal(), portal);
  assert.equal(f.calls[0].queryClient().id, 'first');
  assert.equal(f.calls[0].runtime.createPortal, f.portalFunction);
  assert.equal(f.calls[0].extras.resolveBrand('fixture').Icon, 'fixture-icon');
  assert.equal(f.calls[0].extras.toast, undefined, 'Unhosted toast must not swallow the factory local status');
  assert.equal(tree.props.children, child);
  f.api.ModelConfigProvider({ portal, children: child });
  assert.equal(f.calls.length, 1, 'ordinary render retains factory cache');
  const other = { id: 'portal-b' };
  f.api.ModelConfigProvider({ portal: other, children: child });
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].portal(), portal, 'old factory never switches portal roots');
  assert.equal(f.calls[1].portal(), other);
  f.changeQueries({ id: 'new-client' });
  f.api.ModelConfigProvider({ portal: other, children: child });
  assert.equal(f.calls.length, 3);
  assert.equal(f.calls[2].queryClient().id, 'new-client');
});

test('model page, parameter and shared styles forward their behavioral props without invoking effects', async () => {
  const f = await fixture();
  const tree = f.api.ModelConfigProvider({ portal: {}, children: null });
  f.contextValue.current = tree.props.value;
  const page = { search: 'fixture', filter: 'priced', sort: 'desc', layout: 'grid', active: false };
  const view = f.api.ModelConfigPage(page);
  assert.equal(view.type, f.calls[0].runtime.Page);
  assert.deepEqual(JSON.parse(JSON.stringify(view.props)), page);
  const ensureSaved = async () => 7;
  const parameter = f.api.ModelParameterButton({ name: 'fixture', channelId: 7, ensureSaved, includeStyles: false });
  assert.equal(parameter.type, f.calls[0].runtime.OpenButton);
  assert.equal(parameter.props.ensureSaved, ensureSaved);
  assert.equal(parameter.props.channelId, 7);
  assert.equal(parameter.props.includeStyles, false);
  assert.equal(f.api.ModelParameterStyles().type, f.calls[0].runtime.Styles);
});

test('model adapters fail clearly outside their owning provider', async () => {
  const f = await fixture();
  for (const render of [f.api.ModelConfigPage, f.api.ModelParameterButton, f.api.ModelParameterStyles]) {
    assert.throws(() => render({}), /requires ModelConfigProvider/);
  }
});
