import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
function fixture(){
 const source=client.slice(client.indexOf('function OctopusNavTooltip('),client.indexOf('function R2e('));
 const slots=[],effects=[],listeners=new Map();let cursor=0,focused=true;
 const target=name=>({addEventListener(type,fn){listeners.set(name+type,fn)},removeEventListener(type){listeners.delete(name+type)}});
 const render=runInNewContext(source+';OctopusNavTooltip',{
  window:target('window'),document:{...target('document'),hasFocus:()=>focused},J1:'trigger',q1:'tooltip',Q9:{jsx:(type,props)=>({type,...props})},
  Z9:{useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],v=>slots[i]=v]},useRef(initial){const i=cursor++;return slots[i]??={current:initial}},useEffect(fn){effects.push(fn)},Children:{map:(items,fn)=>items.map(fn)},isValidElement:child=>!!child?.type,cloneElement:(child,props)=>({...child,props:{...child.props,...props}})}
 });
 const children=[{type:'trigger',props:{}},{type:'content',props:{}}];
 const tree=()=>{cursor=0;return render({children})};tree();const cleanup=effects.shift()();effects.length=0;
 return {tree,event:(name,event={})=>listeners.get(name)?.(event),focus:value=>focused=value,cleanup,listeners};
}
test('restored window focus never opens a navigation tooltip; genuine hover still works',()=>{
 const f=fixture();let prevented=false;
 f.tree().children[0].props.onFocus({preventDefault(){prevented=true}});assert.ok(prevented);
 f.tree().onOpenChange(true);assert.equal(f.tree().open,false);
 f.tree().children[0].props.onPointerMove({pointerType:'mouse'});f.tree().onOpenChange(true);assert.equal(f.tree().open,true);
 f.focus(false);f.event('windowblur');assert.equal(f.tree().open,false);
 f.focus(true);f.tree().onOpenChange(true);assert.equal(f.tree().open,false);
 f.tree().children[0].props.onPointerMove({pointerType:'mouse'});f.tree().onOpenChange(true);assert.equal(f.tree().open,true);
 f.tree().children[0].props.onPointerLeave({});assert.equal(f.tree().open,false);
 f.cleanup();assert.equal(f.listeners.size,0);
});
test('plain Tab allows keyboard hints while Alt+Tab and hidden pages close them',()=>{
 const f=fixture();f.event('documentkeydown',{key:'Tab'});let prevented=false;
 f.tree().children[0].props.onFocus({preventDefault(){prevented=true}});assert.equal(prevented,false);
 f.tree().onOpenChange(true);assert.equal(f.tree().open,true);
 f.event('documentkeydown',{key:'Tab',altKey:true});f.tree().onOpenChange(true);assert.equal(f.tree().open,false);
 f.event('documentkeydown',{key:'Tab',shiftKey:true});f.tree().onOpenChange(true);assert.equal(f.tree().open,true);
 f.event('documentvisibilitychange');assert.equal(f.tree().open,false);
 f.tree().onOpenChange(true);assert.equal(f.tree().open,false);f.cleanup();
});
test('only navigation uses the guarded tooltip',()=>{
 assert.ok(client.includes('hy.map((e,t)=>{let r=n===e.id;return(0,Q9.jsxs)(OctopusNavTooltip,'));
 assert.ok(client.includes('function q1({...e}){return(0,X1.jsx)(Eye,'));
});
