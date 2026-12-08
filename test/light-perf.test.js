import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');

test('home group statistics keep a stable selector and format fresh results',()=>{
  const start=client.indexOf('function octoSelectGroupPeriod('),end=client.indexOf('var jbe,Mbe',start);
  assert.ok(start>0&&end>start);
  let conversions=0;
  const query=runInNewContext(client.slice(start,end)+';Abe',{
    zt:options=>options,an:()=>{},vA:row=>{conversions++;return {count:row.count}},
  });
  const a=query(1),b=query(7,false);
  assert.equal(a.select,b.select);
  assert.equal(b.enabled,false);
  assert.deepEqual(Array.from(a.queryKey),['stats','group','period',1]);
  const first=a.select([{group_id:1,group_name:'A',count:3}]);
  const fresh=a.select([{group_id:1,group_name:'A',count:5}]);
  assert.equal(first[0].formatted.count,3);
  assert.equal(fresh[0].formatted.count,5);
  assert.equal(conversions,2);
});

test('heatmap scrolling reuses edge state until the visible edges change',()=>{
  const start=client.indexOf('function Pbe('),end=client.indexOf(';(0,xA.useLayoutEffect)',start);
  const fragment=client.slice(start,end);
  const a=fragment.indexOf('l=()=>'),source=fragment.slice(a+2);
  assert.ok(a>0&&source.startsWith('()=>'));
  const element={scrollLeft:0,scrollWidth:1000,clientWidth:700};
  let state={atStart:true,atEnd:false};
  const scroll=runInNewContext('('+source+')', {r:{current:element},s:update=>{state=update(state)}});
  const initial=state;scroll();assert.equal(state,initial);
  element.scrollLeft=150;scroll();assert.equal(state.atStart,false);assert.equal(state.atEnd,false);
  const middle=state;scroll();assert.equal(state,middle);
  element.scrollLeft=300;scroll();assert.equal(state.atEnd,true);
});
