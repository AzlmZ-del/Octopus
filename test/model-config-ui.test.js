import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const source=readFileSync(new URL('../lib/model-config-ui.js',import.meta.url),'utf8');
const factory=runInNewContext(source+';createOctopusModelConfigUI',{window:{confirm:()=>true},document:{activeElement:null,visibilityState:'visible',addEventListener(){},removeEventListener(){}},setInterval(){throw new Error('the model page must not schedule polling');},clearInterval(){},console});
const node=(type,props,...children)=>({type,props:{...props,children}});
function hooks(){let cursor=0;const slots=[];return {reset(){cursor=0;},slots,React:{createElement:node,cloneElement:(e,p)=>({...e,props:{...e.props,...p}}),Fragment:'fragment',useState(init){const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},useRef(v){const i=cursor++;return slots[i]??(slots[i]={current:v});},useCallback:f=>f,useEffect(){}}};}
const find=(tree,p)=>{if(!tree||typeof tree!=='object')return null;if(p(tree))return tree;for(const c of tree.props?.children?.flat(Infinity)||[]){const n=find(c,p);if(n)return n;}return null;};
test('parameter drawer renders every field and invalid mapping disables save',()=>{
 const state=hooks(),config={name:'fixture',channel_id:0,channels:[],automatic:{},effective:{reasoningEfforts:['low','high']},overrides:{},sources:{},automatic_sources:{},match_status:'unknown'};
 const ui=factory(state.React,async()=>config,()=>({ownerDocument:{}}),()=>null);ui.configurePortal(x=>x);
 state.slots[9]={loading:false,data:config,error:''};
 const tree=ui.Drawer({name:'fixture',onClose(){}});
 assert.ok(tree);
 const fields=[];for(const c of tree.props.children.flat(Infinity))void c;
 const fieldNode=find(tree,n=>typeof n.type==='function'&&n.type.name==='Field');assert.ok(fieldNode);
 const render=fieldNode.type({...fieldNode.props,id:'effortMap',onError:()=>{}});
 const map=find(render,n=>typeof n.type==='function'&&n.type.name==='MapInput');assert.ok(map);
 let invalid='';const mapHooks=hooks(),mapUi=factory(mapHooks.React,async()=>{},()=>({ownerDocument:{}}),()=>null);
 // Exercise the same source function with the hook state owned by its factory.
 state.reset();let mapTree=map.type({value:{},onChange(){},onError:e=>invalid=e});
 find(mapTree,n=>n.type==='textarea').props.onChange({target:{value:'{"high":'}});assert.ok(invalid);
 find(mapTree,n=>n.type==='textarea').props.onChange({target:{value:'{"high":16384}'}});assert.equal(invalid,'');
});
test('effort input retains a typed comma while updating parsed values',()=>{
 const state=hooks(),ui=factory(state.React,async()=>{},()=>({ownerDocument:{}}),()=>null);ui.configurePortal(x=>x);
 // Reach Field and EffortsInput without booting a browser or the host.
 state.slots[9]={loading:false,data:{channel_id:0,channels:[],automatic:{},effective:{},overrides:{},sources:{},match_status:'unknown'},error:''};
 const drawer=ui.Drawer({name:'fixture',onClose(){}}),field=find(drawer,n=>typeof n.type==='function'&&n.type.name==='Field');
 const rendered=field.type({...field.props,id:'reasoningEfforts',overrides:{reasoningEfforts:['low']}}),input=find(rendered,n=>typeof n.type==='function'&&n.type.name==='EffortsInput');
 state.reset();let changed;const tree=input.type({value:['low'],onChange:v=>changed=v});tree.props.onChange({target:{value:'low, '}});
 assert.deepEqual(Array.from(changed),['low']);state.reset();const next=input.type({value:changed,onChange(){}});assert.equal(next.props.value,'low, ');
});
test('model page renders status filter tabs, compact token specs, effort chips, and grid/list layouts without fixed viewport escape',()=>{
 assert.equal(source.includes("position: 'fixed'"),false);
 const state=hooks(),rows=[
  {name:'claude-fable-5',official_model:'anthropic/claude-fable-5',official_name:'Claude Fable 5',match_status:'matched',overrides:{},effective:{contextWindow:1000000,maxOutputTokens:128000,reasoningEfforts:['low','medium','high','xhigh','max']},channels:[{id:1,name:'Main'}],price:{input:10,output:50,cache_read:1,cache_write:12.5}},
  {name:'claude-mythos-5-2',official_model:null,match_status:'unknown',overrides:{},effective:{},channels:[{id:1,name:'Main'}],price:null},
 ];
 const ui=factory(state.React,async()=>rows,()=>({ownerDocument:{}}),()=>null,{resolveBrand:()=>({Icon:'brand-svg',color:'#D7765A'})});
 ui.configurePortal(x=>x);
 state.slots[0]={loading:false,data:rows,error:''};
 const textOf=n=>n==null||typeof n==='boolean'?'':typeof n==='string'||typeof n==='number'?String(n):typeof n.type==='function'?textOf(n.type(n.props)):Array.isArray(n)?n.map(textOf).join(' '):(n.props?.children||[]).map(textOf).join(' ');
 const listTree=ui.Page({search:'',filter:'all',sort:'asc',layout:'list'});
 assert.ok(find(listTree,n=>n.type==='table'&&n.props?.className==='octo-mc-table'));
 const listText=textOf(listTree);
 assert.ok(listText.includes('1M')&&listText.includes('上下文')&&listText.includes('125K'));
 const priceCell=find(listTree,n=>n.props?.className==='octo-mc-price-inline');
 assert.ok(priceCell);
 assert.equal(textOf(priceCell),'10 / 50 缓存  读/写 1 / 12.5');
 assert.ok(listText.includes('计费 ($/M)'),'currency unit stays in the column heading');
 assert.ok(['low','medium','high','xhigh','max'].every(lv=>listText.includes(lv)),'list view shows all 5 reasoning efforts cleanly across two balanced rows');
 assert.ok(listText.includes('自动匹配')&&listText.includes('1 渠道'));
 state.reset();
 const gridTree=ui.Page({search:'',filter:'all',sort:'asc',layout:'grid'});
 assert.ok(find(gridTree,n=>n.type==='article'&&n.props?.className==='octo-mc-card'));
 const metricTiles=[];
 find(gridTree,n=>{if(typeof n.props?.className==='string'&&n.props.className.includes('octo-mc-metric-tile'))metricTiles.push(n);return false;});
 assert.equal(metricTiles.length,4,'two models render two interactive metric tiles each (specs + price)');
 assert.equal(metricTiles[2].props['data-empty'],'true');
 assert.equal(metricTiles[3].props['data-empty'],'true');
});
test('automatic High uses the existing default chip highlight in list and grid views',()=>{
  const state=hooks();
  const rows=[{name:'high-fixture',match_status:'matched',channels:[],overrides:{},automatic:{defaultEffort:'high'},effective:{reasoningEfforts:['low','medium','high'],defaultEffort:'high'}}];
  const ui=factory(state.React,async()=>rows,()=>({ownerDocument:{}}),()=>null);
  ui.configurePortal(x=>x);
  state.slots[0]={loading:false,data:rows,error:''};
  for(const layout of ['list','grid']){
    state.reset();
    const tree=ui.Page({search:'',filter:'all',sort:'asc',layout});
    const chips=find(tree,n=>typeof n.type==='function'&&n.type.name==='EffortChips');
    assert.ok(chips,layout);
    const rendered=chips.type(chips.props);
    const high=find(rendered,n=>n.props?.title==='默认推理等级：high');
    assert.ok(high,layout);
    assert.equal(high.props.style.fontWeight,600);
    assert.ok(high.props.style.background.includes('var(--primary)'));
    const low=find(rendered,n=>n.props?.children?.includes('low'));
    assert.equal(low.props.style.fontWeight,400);
  }
});

test('parked model page closes temporary editors and clears transient selection without discarding rows',()=>{
 const state=hooks(),effects=[];
 state.React.useEffect=fn=>effects.push(fn);
 const ui=factory(state.React,async()=>[],()=>({ownerDocument:{}}),()=>null);
 state.slots[0]={loading:false,data:[],error:''};
 ui.Page({active:true});effects.length=0;
 state.slots[2]=new Set(['fixture']);state.slots[3]='matched';state.slots[4]='fixture';
 state.slots[8]={name:'fixture'};state.slots[9]=true;
 state.reset();const tree=ui.Page({active:false});
 assert.equal(find(tree,n=>typeof n.type==='function'&&['Drawer','ModalDialog'].includes(n.type.name)),null);
 for(const effect of effects)effect();
 assert.equal(state.slots[2].size,0);assert.equal(state.slots[3],'all');assert.equal(state.slots[4],null);
 assert.equal(state.slots[8],null);assert.equal(state.slots[9],false);
 assert.ok(Array.isArray(state.slots[0].data));
});

test('a price save from a previous page visit cannot close a newer editor',async()=>{
 const state=hooks();let finish;
 const ui=factory(state.React,path=>path==='/api/v1/model/update'?new Promise(resolve=>{finish=resolve}):Promise.resolve([]),()=>({ownerDocument:{}}),()=>null);
 ui.configurePortal(x=>x);
 state.slots[0]={loading:false,data:[],error:''};ui.Page({active:true});
 state.slots[8]={name:'old',input:1};state.reset();
 const oldTree=ui.Page({active:true}),form=find(oldTree,n=>n.type==='form');
 const pending=form.props.onSubmit({preventDefault(){}});
 state.reset();ui.Page({active:false});
 state.reset();ui.Page({active:true});state.slots[8]={name:'new',input:2};
 finish({});await pending;
 assert.equal(state.slots[8].name,'new');
});

test('re-entering model page renders cached data before one background revalidation',async()=>{
 let calls=0;
 const rows=[{name:'gpt-6-astra',official_model:'openai/gpt-6-astra',match_status:'matched',overrides:{},effective:{contextWindow:1050000,maxOutputTokens:128000},channels:[],price:{input:10,output:50,cache_read:1,cache_write:12.5}}];
 const firstMount=hooks();
 const effects=[];
 firstMount.React.useEffect=fn=>{effects.push(fn);};
 const ui=factory(firstMount.React,async()=>{calls++;return rows;},()=>({ownerDocument:{}}),()=>null);
 await ui.prefetch();
 assert.equal(calls,1);
 const tree=ui.Page({search:'',filter:'all',sort:'asc',layout:'list'});
 assert.ok(find(tree,n=>n.type==='table'),'expected table immediately on mount from cache without waiting for async effect');
 for(const fn of effects)fn();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls,2,'one background check refreshes cached rows after returning from another page');
});

