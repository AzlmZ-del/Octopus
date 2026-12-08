import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore } from '../lib/store.js';
import { extractModelCapabilities, matchCatalog } from '../lib/model-capabilities.js';
import { extractCatalog } from '../lib/model-catalog.js';
import { groupModelCapabilities, applyModelRequestCapabilities, applyWireCapabilities } from '../lib/model-request.js';
import { buildUpstreamRequest } from '../lib/upstream.js';
const channel=(name='A')=>({name,base_url:'https://relay.invalid',keys:[{name:'k',key:'fixture',enabled:true}],models:['gpt-5.2'],grants:[{model_name:'gpt-5.2',key_name:'k',protocols:4}]});
test('manual channel and global overrides survive discovery refresh and dump round trip',()=>{
 const store=createStore(':memory:');try{
 const a=store.channelCreate(channel()),b=store.channelCreate(channel('B'));
 store.modelDiscoverySave(a.id,[{name:'gpt-5.2',metadata:{contextWindow:100000,maxOutputTokens:12000,reasoningEfforts:['low','high']}}]);
 store.modelConfigSave({name:'gpt-5.2',overrides:{contextWindow:200000,defaultEffort:null}});
 store.modelConfigSave({name:'gpt-5.2',channel_id:a.id,overrides:{contextWindow:50000,reasoningEfforts:['high'],defaultEffort:'high'}});
 store.modelDiscoverySave(a.id,[{name:'gpt-5.2',metadata:{contextWindow:90000,maxOutputTokens:16000}}]);
 assert.equal(store.modelConfigGet('gpt-5.2',a.id).effective.contextWindow,50000);
 assert.equal(store.modelConfigGet('gpt-5.2',a.id).effective.maxOutputTokens,16000);
 assert.equal(store.modelConfigGet('gpt-5.2',b.id).effective.contextWindow,200000);
 assert.equal(store.modelConfigGet('gpt-5.2',b.id).effective.defaultEffort,null);
 const copy=createStore(':memory:');try{copy.importIncremental(store.exportAll());assert.equal(copy.modelConfigGet('gpt-5.2',a.id).effective.contextWindow,50000);}finally{copy.close();}
 store.modelConfigSave({name:'gpt-5.2',channel_id:a.id,overrides:{}});
 assert.equal(store.modelConfigGet('gpt-5.2',a.id).effective.contextWindow,200000);
 assert.throws(()=>store.modelConfigSave({name:'gpt-5.2',overrides:{maxOutputTokens:100,defaultMaxTokens:101}}));
 }finally{store.close();}
});
test('official metadata extraction keeps input/output semantics and exact effort flags',()=>{
 assert.deepEqual(extractModelCapabilities({context_window:1048576,max_output_tokens:393216,effort:{supported_levels:['low','high','max'],default_level:'high'}}),{contextWindow:1048576,maxOutputTokens:393216,reasoningEfforts:['low','high','max'],defaultEffort:'high',thinkingMode:'deepseek'});
 const c=extractModelCapabilities({max_input_tokens:1000,max_tokens:200,capabilities:{effort:{supported:true,low:{supported:true},max:{supported:false}},thinking:{types:{adaptive:{supported:true}}}}});
 assert.equal(c.contextWindow,undefined);assert.equal(c.maxInputTokens,1000);assert.deepEqual(c.reasoningEfforts,['low']);assert.equal(c.thinkingMode,'adaptive');
});
test('ambiguous name matching stays pending; unknown families are not guessed',()=>{
 const catalog=[{provider:'openai',id:'gpt-5.2'},{provider:'another',id:'gpt-5.2'},{provider:'openai',id:'gpt-5'}];
 assert.equal(matchCatalog('gpt-5.2',catalog).status,'pending');
 assert.equal(matchCatalog('openai/gpt-5.2',catalog).record.provider,'openai');
 assert.equal(matchCatalog('gpt-9',catalog).record,null);
});
test('auto group exposes intersection and conservative limits; defaults do not become model maxima',()=>{
 const group={items:[{available:true,channel_id:1},{available:true,channel_id:2}]};
 const store={modelConfigGet:(_,id)=>({effective:id===1?{contextWindow:1000,maxOutputTokens:500,reasoningEfforts:['low','high']}:{contextWindow:2000,maxOutputTokens:1000,reasoningEfforts:['high','max']}})};
 const c=groupModelCapabilities(group,null,store);assert.deepEqual(c.reasoningEfforts,['high']);assert.equal(c.contextWindow,1000);assert.equal(c.maxOutputTokens,500);assert.equal(c.defaultMaxTokens,undefined);
 assert.throws(()=>applyModelRequestCapabilities({reasoningEffort:'low'},c));
 assert.throws(()=>applyModelRequestCapabilities({maxTokens:501},c));
 assert.equal(applyModelRequestCapabilities({},c).maxTokens,undefined);
});
test('wire mapping handles off, adaptive effort and bounded legacy budget',()=>{
 assert.deepEqual(applyWireCapabilities({thinking:{type:'enabled'}},8,{reasoningEffort:'off'},{thinkingMode:'adaptive'}).thinking,{type:'disabled'});
 const c=applyWireCapabilities({max_tokens:2000},8,{reasoningEffort:'high'},{thinkingMode:'adaptive'});assert.equal(c.output_config.effort,'high');assert.equal(c.thinking.type,'adaptive');
 const b=applyWireCapabilities({max_tokens:2000},8,{reasoningEffort:'high'},{thinkingMode:'budget',maxOutputTokens:2000});assert.equal(b.thinking.budget_tokens,1999);assert.equal(b.max_tokens,2000);
 assert.equal(applyWireCapabilities({},4,{reasoningEffort:'off'},{}).reasoning.effort,'none');
 assert.equal(applyWireCapabilities({reasoning_effort:'high'},2,{reasoningEffort:'high'},{},true).reasoning_effort,undefined);
});
test('channel parameter overrides cannot bypass configured maximum output',()=>{
 assert.throws(()=>buildUpstreamRequest({base_url:'https://relay.invalid',param_override:'{"max_output_tokens":1000}'},'fixture',4,{messages:[]},'gpt-5.2',{capability:{maxOutputTokens:500}}));
 const req=buildUpstreamRequest({base_url:'https://relay.invalid'},'fixture',4,{messages:[],reasoningEffort:'high'},'gpt-5.2',{capability:{reasoningEfforts:['high'],thinkingMode:'effort'}});
 assert.equal(req.body.reasoning.effort,'high');
});
test('extractCatalog parses models.dev reasoning_options objects, synthesizes missing canonical entries, and matchCatalog prefers official vendor over aggregators',()=>{
 const raw={
  '302ai':{models:{
   'claude-fable-5':{id:'claude-fable-5',name:'Claude Fable 5',modalities:{output:['text']},limit:{context:1000000,output:128000}},
   'claude-sonnet-4-5-20250929':{id:'claude-sonnet-4-5-20250929',name:'claude-sonnet-4-5-20250929',canonical_model_id:'anthropic/claude-sonnet-4-5-20250929',family:'claude-sonnet',modalities:{output:['text']},limit:{context:200000,output:64000},reasoning:true,reasoning_options:[{type:'toggle'},{type:'budget_tokens',min:1024}]},
  }},
  anthropic:{models:{
   'claude-fable-5':{id:'claude-fable-5',name:'Claude Fable 5',family:'claude-fable',modalities:{output:['text']},limit:{context:1000000,output:128000},reasoning:true,reasoning_options:[{type:'effort',values:['low','medium','high','xhigh','max']}]},
  }},
  deepseek:{models:{
   'deepseek-flash':{id:'deepseek-flash',name:'DeepSeek V4.1 Flash 1017',family:'deepseek-flash',canonical_model_id:'deepseek/deepseek-v4.1-flash-1017',modalities:{output:['text']},limit:{context:1048576,output:393216},reasoning:true,reasoning_options:[{type:'toggle'},{type:'effort',values:['low','high','max']}]},
  }},
  'tencent-tokenhub':{models:{
   'hy4-flash':{id:'hy4-flash',name:'Hy4 flash',family:'hy-flash',canonical_model_id:'tencent/hy4-flash',modalities:{output:['text']},limit:{context:1048576,input:983040,output:65536},reasoning:true,reasoning_options:[{type:'effort',values:['none','high']}]},
  }},
 };
 const catalog=extractCatalog(raw);
 const fable=matchCatalog('claude-fable-5',catalog);
 assert.equal(fable.status,'matched');
 assert.equal(fable.record.provider,'anthropic');
 assert.deepEqual(fable.record.capabilities.reasoningEfforts,['low','medium','high','xhigh','max']);
 assert.equal(fable.record.capabilities.thinkingMode,'effort');

 const sonnet45=matchCatalog('claude-sonnet-4-5-20250929',catalog);
 assert.equal(sonnet45.status,'matched');
 assert.equal(`${sonnet45.record.provider}/${sonnet45.record.id}`,'anthropic/claude-sonnet-4-5-20250929');
 assert.equal(sonnet45.record.capabilities.thinkingMode,'budget');
 assert.ok(sonnet45.record.capabilities.reasoningEfforts.includes('off'));

 const ds1017=matchCatalog('deepseek-v4.1-flash-1017',catalog);
 assert.equal(ds1017.status,'matched');
 assert.equal(`${ds1017.record.provider}/${ds1017.record.id}`,'deepseek/deepseek-v4.1-flash-1017');
 assert.equal(ds1017.record.capabilities.thinkingMode,'deepseek');
 assert.deepEqual(ds1017.record.capabilities.reasoningEfforts,['off','low','high','max']);

 const hy=matchCatalog('hy4-flash',catalog);
 assert.equal(hy.status,'matched');
 assert.equal(hy.record.capabilities.contextWindow,1048576);
 assert.deepEqual(hy.record.capabilities.reasoningEfforts,['none','high']);
});
