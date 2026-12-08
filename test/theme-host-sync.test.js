import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
const mapLocale=client.slice(client.indexOf('function mapLocale('),client.indexOf('function readHost('));
const readHost=client.slice(client.indexOf('function readHost(ctx)'),client.indexOf('function hasInnerOctopusOverlay('));
assert.ok(readHost.includes('function readHost(ctx)'));
const resolve=runInNewContext(mapLocale+readHost+';readHost',{document:{body:{hasAttribute:()=>false}},navigator:{language:'zh-CN'}});

test('Host injects DSH theme service and reads its resolved color scheme',()=>{
  assert.match(client,/inject:\s*\[[^\]]*['"]theme['"]/);
  assert.ok(client.includes("ctx.on('theme/change', sync)"),'host theme changes resync the panel');
  assert.ok(client.includes('OctopusApp.mount(node, { ...readHost(ctx)'));
  assert.ok(client.includes('handle.update({ ...readHost(ctx)'));
  for(const scheme of ['light','dark']){
    const result=resolve({get(name){if(name==='theme')return{getTheme:()=>({active:{colorScheme:scheme}})};if(name==='locale')return{getLocale:()=>({active:'zh-CN'})};}});
    assert.equal(result.scheme,scheme);
  }
});

test('system theme follows the current DSH active scheme rather than fallback light',()=>{
  const current={active:{colorScheme:'light'}};
  const ctx={get(name){if(name==='theme')return{getTheme:()=>current};if(name==='locale')return{getLocale:()=>({active:'zh-CN'})};}};
  assert.equal(resolve(ctx).scheme,'light');
  current.active={colorScheme:'dark'};
  assert.equal(resolve(ctx).scheme,'dark');
});

test('without Theme service, documented DOM marker remains a safe fallback',()=>{
  const resolveDarkDom=runInNewContext(mapLocale+readHost+';readHost',{document:{body:{hasAttribute:()=>true}},navigator:{language:'zh-CN'}});
  assert.equal(resolveDarkDom({get:()=>undefined}).scheme,'dark');
});
