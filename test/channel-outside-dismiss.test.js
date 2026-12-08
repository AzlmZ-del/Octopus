import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
function fixture(editing){
 const start=source.indexOf('function D$('),end=source.indexOf('function O$(',start);
 const call=source.match(/\(0,m0\.jsx\)\(D\$,\{dismissOnClickOutside:([^,]+),className:`relative w-full max-w-/);
 assert.ok(call,'channel dialog callsite found');
 const enabled=runInNewContext(call[1],{i:editing});let outside,ignore,closed=0;const refs=[];
 const root={querySelector:()=>null};
 const render=runInNewContext(source.slice(start,end)+';D$',{
  w$:()=>({isOpen:true,setIsOpen:value=>{assert.equal(value,false);closed++},uniqueId:'fixture'}),
  j$:{useRef(value){const ref={current:value};refs.push(ref);return ref},useCallback:f=>f,useEffect(){}},ym:()=>[true],
  jWe:(ref,handler,guard)=>{outside=handler;ignore=guard},nee:event=>event.target,Xt:()=>root,
  M$:{jsx:(type,props)=>({type,props})},Lh:{div:'motion'},G:(...s)=>s.filter(Boolean).join(' '),
 });
 render({dismissOnClickOutside:enabled});return{outside,ignore,get closed(){return closed}};
}
test('channel statistics and editor both allow outside dismissal',()=>{
 for(const editing of [false,true]){const env=fixture(editing);env.outside();assert.equal(env.closed,1,`editing=${editing}`)}
});
test('ported selects and popovers remain protected by the dialog outside guard',()=>{
 const env=fixture(true);
 for(const selector of ['[data-slot="select-content"]','[data-slot="popover-content"]']){
  assert.equal(env.ignore({target:{closest:value=>value===selector?{}:null}}),true);
 }
 assert.equal(env.ignore({target:{closest:()=>null}}),false);
});
