import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
const source=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
test('open dialog keeps its source outside Motion projection through repeated renders',()=>{
 const start=source.indexOf('function E$({'),end=source.indexOf('function D$(',start);let open=false,toggles=0;
 const motion=()=>{},ref={current:null};
 const render=runInNewContext(source.slice(start,end)+';E$',{w$:()=>({isOpen:open,setIsOpen:()=>toggles++,uniqueId:'fixture',triggerRef:ref}),j$:{useCallback:f=>f},M$:{jsx:(type,props)=>({type,props})},Lh:{div:motion},G:(...s)=>s.filter(Boolean).join(' ')});
 const before=render({children:{type:'card'}});assert.equal(before.type,motion);before.props.onClick();assert.equal(toggles,1);
 open=true;
 for(let update=0;update<5;update++){
  const child={type:'card',update};const hidden=render({children:child});
  assert.equal(hidden.type,'div','Motion must not overwrite source visibility while the dialog remains open');
  assert.equal(hidden.props.layoutId,undefined);assert.equal(hidden.props.children,child);
  assert.equal(hidden.props.style.visibility,'hidden');assert.equal(hidden.props.style.pointerEvents,'none');
  assert.equal(hidden.props['aria-hidden'],true);assert.equal(hidden.props.onClick,undefined);assert.equal(hidden.props.onKeyDown,undefined);assert.equal(hidden.props.tabIndex,undefined);
 }
 open=false;const after=render({children:{type:'card'}});assert.equal(after.type,motion);assert.equal(after.props.layoutId,before.props.layoutId);assert.equal(after.props.tabIndex,0);assert.equal(after.props.role,'button');assert.equal(after.props['aria-haspopup'],'dialog');
});
