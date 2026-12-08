import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
const node=(type,props)=>({type,...props});

test('virtual list exposes loading, failure/retry and empty state instead of blank output',()=>{
 const start=client.indexOf('function C0('),end=client.indexOf('var w0,T0,E0',start);
 assert.ok(start>0&&end>start);
 let options;const retry=()=>{};
 const render=runInNewContext(client.slice(start,end)+';C0',{
  window:{innerWidth:1000,innerHeight:720},
  w0:{useState:fn=>[fn(),()=>{}],useRef:()=>({current:null}),useEffect(){},useMemo:fn=>fn(),useCallback:fn=>fn},
  octoMeasureVirtualRow:()=>100,CKe:()=>1,bKe:opts=>{options=opts;return{getVirtualItems:()=>[],getTotalSize:()=>0}},
  T0:{jsx:node,jsxs:node},OctopusPageState:'page-state',
 });
 const state=props=>render({items:[],getItemKey:x=>x.id,renderItem:()=>{},estimateItemHeight:100,...props}).children.children;
 assert.equal(state({loading:true}).type,'page-state');
 const failed=state({failed:true,retry});assert.equal(failed.failed,true);assert.equal(failed.retry,retry);
 assert.equal(state({}).empty,true);
 assert.equal(options.initialRect.height,720);assert.equal(options.initialRect.width,1000);
});

test('bundled page initializers render synchronously and preserve props',()=>{
 const start=client.indexOf('function octoPageComponent('),end=client.indexOf('var octoHomeMemo',start);
 let initialized=0;const target=()=>{};
 const make=runInNewContext(client.slice(start,end)+';octoPageComponent',{Q9:{jsx:node}});
 const Page=make(()=>{initialized++;return{Page:target}},'Page');
 const rendered=Page({filter:'test'});assert.equal(initialized,1);assert.equal(rendered.type,target);assert.equal(rendered.filter,'test');
 assert.equal(client.includes('=(0,Z9.lazy)(()=>Y9.channel()'),false);
 assert.equal(client.includes('=(0,Z9.lazy)(()=>Y9.group()'),false);
});

test('startup prefetch shares list keys and contains no mutation requests',()=>{
 const start=client.indexOf('function octoPreloadHome('),end=client.indexOf('return e.mount=p4e',start);
 const code=client.slice(start,end),requests=[];const timers=[];
 const fakeQuery={queryKey:['test']};
 const preload=runInNewContext(code+';octoPreloadHome',{
  AbortController,Gh(){},zh:{queryKey:['channels','stats']},Bh:{queryKey:['groups','list']},Vh:{queryKey:['models','list']},
  on:{prefetchQuery:opts=>{requests.push(opts);return Promise.resolve()}},an(){},
  document:{addEventListener(){},visibilityState:'visible'},
  window:{setTimeout:fn=>{timers.push(fn);return 1},setInterval:()=>2},
 });
 preload({});assert.equal(requests.length,4);
 assert.deepEqual(requests.map(r=>Array.from(r.queryKey)),[['channels','stats'],['groups','list'],['models','list'],['scheduled-probes','list']]);
 assert.ok(requests.every(r=>r.retry===false&&r.staleTime===30000));
 assert.equal(/method:\s*['`"](?:POST|DELETE|PUT)/.test(code),false);
});

test('log stream waiting renders the same visible loading state',()=>{
 const start=client.indexOf('function x2e({ filters,'),end=client.indexOf('var R9,S2e',start);
 const render=runInNewContext(client.slice(start,end)+';x2e',{
  $g:()=>key=>key,useOctoLogActionCopy:()=>({}),i1e:()=>({logs:[],isLoading:true}),
  I9:{useState:()=>[null,()=>{}],useRef:()=>({current:null}),useCallback:fn=>fn,useMemo:fn=>fn(),useEffect(){},useLayoutEffect(){}}, 
  octoDescribeLogs:()=>[],octoFilterLogs:()=>[],R9:{jsx:node},OctopusPageState:'page-state',
 });
 assert.equal(render({filters:{}}).type,'page-state');
});
