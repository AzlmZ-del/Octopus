import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
const s=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
test('channel period selector identity stays stable while fresh results are formatted',()=>{
 const a=s.indexOf('function octoSelectChannelPeriod('),b=s.indexOf('function pWe(',a);let conversions=0;
 const query=runInNewContext(s.slice(a,b)+';fWe',{zt:o=>o,an:p=>p,dWe:r=>{conversions++;return {...r,formatted:r.value}}});
 const first=query(1),next=query(1);assert.equal(first.select,next.select);
 assert.equal(first.select([{value:2}])[0].formatted,2);
 assert.equal(next.select([{value:3}])[0].formatted,3);assert.equal(conversions,2);
});
test('channel and log retain host nodes but hide effects through Activity boundaries',()=>{
 const a=s.indexOf('function Z2e('),b=s.indexOf('my(),l$(),Ix();',a),body=s.slice(a,b);
 for(const page of ['channel','log']){
  assert.ok(body.includes('listVisited.current.'+page+'&&Q9.jsx(Z9.Activity,{mode:s===`'+page+'`?`visible`:`hidden`'));
 }
 assert.ok(body.includes('s!==`home`&&s!==`model`&&s!==`channel`&&s!==`log`'));
 assert.ok(s.includes('I9.useLayoutEffect(() => { setDetailId(null); }, [])'));
 assert.ok(s.includes('(0,QGe.useLayoutEffect)(()=>{d(!1);p(!1);h(null);a(!1);setOpen(!1)},[])'));
});
