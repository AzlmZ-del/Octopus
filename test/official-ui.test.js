import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const src=readFileSync(new URL('../lib/model-config-ui.js',import.meta.url),'utf8');
const bundle=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
const factory=runInNewContext(src+';createOctopusModelConfigUI',{URL,window:{confirm:()=>true},document:{activeElement:null},console});
const node=(type,props,...children)=>({type,props:{...props,children}});
function hooks(){let cursor=0;const slots=[];return {slots,reset(){cursor=0;},React:{createElement:node,cloneElement:(e,p)=>({...e,props:{...e.props,...p}}),Fragment:'fragment',useState(init){const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},useRef(v){const i=cursor++;return slots[i]??(slots[i]={current:v});},useCallback:f=>f,useEffect(){}}};}
const find=(tree,p)=>{if(!tree||typeof tree!=='object')return null;if(p(tree))return tree;for(const c of tree.props?.children?.flat(Infinity)||[]){const n=find(c,p);if(n)return n;}return null;};
const textOf=n=>n==null||typeof n==='boolean'?'':typeof n==='string'||typeof n==='number'?String(n):Array.isArray(n)?n.map(textOf).join(' '):(n.props?.children||[]).map(textOf).join(' ');
const meta={source:'https://aistudio.google.com/docs/long-decode.md',source_type:'official',updated_at:'2026-12-05T00:00:00Z'};
test('field links exact official source, checked time and distinct non-streaming limit',()=>{
 const state=hooks();const config={name:'fixture',channel_id:0,channels:[],automatic:{maxOutputTokens:65536,maxOutputTokensNonStreaming:32768},effective:{maxOutputTokens:65536,maxOutputTokensNonStreaming:32768},overrides:{},automatic_sources:{maxOutputTokens:meta},sources:{},match_status:'matched'};
 const ui=factory(state.React,async()=>config,()=>({ownerDocument:{}}),()=>null);ui.configurePortal(x=>x);state.slots[9]={loading:false,data:config,error:''};
 const drawer=ui.Drawer({name:'fixture',onClose(){}});const field=find(drawer,n=>typeof n.type==='function'&&n.type.name==='Field');
 const rendered=field.type({...field.props,id:'maxOutputTokens',overrides:{}});const link=find(rendered,n=>n.type==='a');assert.equal(link.props.href,meta.source);assert.ok(textOf(rendered).includes('Google 官方文档'));assert.ok(textOf(rendered).includes('校验于'));
 const other=field.type({...field.props,id:'maxOutputTokensNonStreaming',overrides:{}});assert.ok(textOf(other).includes('非流式单段'));assert.equal(find(other,n=>n.type==='input').props.type,'number');
 const fallback=field.type({...field.props,id:'maxOutputTokens',config:{...config,automatic_sources:{maxOutputTokens:{source:'https://models.dev/api.json（第三方目录）'}}},overrides:{}});assert.ok(textOf(fallback).includes('第三方目录'));
});
test('capacity tile shows mode and source in accessible title and bundled factory matches source',()=>{
 const state=hooks();const row={name:'gemini-4-carbon',overrides:{},effective:{contextWindow:1048576,maxOutputTokens:65536,maxOutputTokensNonStreaming:32768},sources:{maxOutputTokens:meta},channels:[],match_status:'matched'};
 const ui=factory(state.React,async()=>[row],()=>({ownerDocument:{}}),()=>null);ui.configurePortal(x=>x);state.slots[0]={loading:false,data:[row],error:''};const tree=ui.Page({layout:'grid'});const tile=find(tree,n=>n.props?.title?.includes('流式 64K'));assert.ok(tile);assert.ok(tile.props.title.includes('非流式 32K'));assert.ok(tile.props.title.includes('Google 官方文档'));assert.ok(bundle.includes(src.trimEnd()));
});
