import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore } from '../lib/store.js';
import { buildUpstreamRequest } from '../lib/upstream.js';
import { applyWireCapabilities } from '../lib/model-request.js';
import { createOctopusAdapter } from '../lib/adapter.js';
const channel={name:'fixture',base_url:'https://relay.invalid',keys:[{name:'k',key:'fixture',enabled:true}],models:['alias'],grants:[{model_name:'alias',key_name:'k',protocols:4}]};
test('newly selected catalog controls validation and explicit channel overrides survive refresh',()=>{
 const s=createStore(':memory:');try{
 const ch=s.channelCreate(channel);
 s.modelCatalogUpsert([{provider:'vendor',id:'small',capabilities:{maxOutputTokens:2000,reasoningEfforts:['high']}},{provider:'vendor',id:'large',capabilities:{maxOutputTokens:10000,reasoningEfforts:['low','high']}}]);
 s.modelConfigSave({name:'alias',official_model:'vendor/small'});
 assert.throws(()=>s.modelConfigSave({name:'alias',official_model:'vendor/small',overrides:{defaultMaxTokens:3000}}));
 const c=s.modelConfigSave({name:'alias',official_model:'vendor/large',overrides:{defaultMaxTokens:3000}});
 assert.equal(c.effective.maxOutputTokens,10000);
 s.modelDiscoverySave(ch.id,[{name:'alias',metadata:{maxOutputTokens:2000},updated_at:'2026-12-04T14:00:00Z'}]);
 s.modelConfigSave({name:'alias',channel_id:ch.id,overrides:{contextWindow:1000}});
 s.modelDiscoverySave(ch.id,[{name:'alias',metadata:{maxOutputTokens:4000},updated_at:'2026-12-04T15:00:00Z'}]);
 s.modelDiscoverySave(ch.id,[{name:'alias',metadata:{maxOutputTokens:1000},updated_at:'2026-12-04T14:30:00Z'}]);
 assert.equal(s.modelConfigGet('alias',ch.id).effective.maxOutputTokens,4000);
 assert.equal(s.modelConfigGet('alias',ch.id).effective.contextWindow,1000);
 assert.equal(s.channelDetailGet(ch.id).model_metadata[0].metadata.maxOutputTokens,4000);
 const copy=createStore(':memory:');try{copy.importIncremental(s.exportAll());assert.equal(copy.channelDetailGet(ch.id).model_metadata[0].updated_at,'2026-12-04T15:00:00.000Z');}finally{copy.close();}
 }finally{s.close();}
});
test('small Anthropic output limits bound its default without imposing OpenAI defaults',()=>{
 const cap={maxOutputTokens:2000,reasoningEfforts:['high'],thinkingMode:'budget'};
 const req=buildUpstreamRequest(channel,'fixture',8,{messages:[],reasoningEffort:'high'},'alias',{capability:cap});
 assert.equal(req.body.max_tokens,2000);assert.equal(req.body.thinking.budget_tokens,1999);
 assert.equal(buildUpstreamRequest(channel,'fixture',4,{messages:[]},'alias',{capability:cap}).body.max_output_tokens,undefined);
 assert.throws(()=>buildUpstreamRequest(channel,'fixture',8,{messages:[],maxTokens:2001},'alias',{capability:cap}));
});
test('effort mapping preserves other output config and null omits the parameter',()=>{
 const c=applyWireCapabilities({output_config:{format:{type:'json_schema'}}},8,{reasoningEffort:'high'},{thinkingMode:'effort'});
 assert.equal(c.output_config.effort,'high');assert.equal(c.output_config.format.type,'json_schema');assert.equal(c.thinking,undefined);
 const omitted=applyWireCapabilities({reasoning:{effort:'high'}},4,{reasoningEffort:'high'},{effortMap:{high:null}});
 assert.equal(omitted.reasoning,undefined);
});
test('adapter returns exact configured efforts and auto intersection',async()=>{
 const s=createStore(':memory:');try{
 const ch=s.channelCreate(channel),other=s.channelCreate({...channel,name:'other'});
 const a=s.channelGrantCandidates().find(g=>g.channel_id===ch.id),b=s.channelGrantCandidates().find(g=>g.channel_id===other.id);
 const group=s.groupCreate({name:'test',mode:'failover',items:[{channel_grant_id:a.id},{channel_grant_id:b.id}]});
 s.modelConfigSave({name:'alias',channel_id:ch.id,overrides:{reasoningEfforts:['low','high'],defaultEffort:'high',contextWindow:10000}});
 s.modelConfigSave({name:'alias',channel_id:other.id,overrides:{reasoningEfforts:['high','max'],contextWindow:8000}});
 const adapter=createOctopusAdapter({store:s,runtime:{}}),provider='octopus-g'+group.id;
 const auto=await adapter.resolveModel(provider,'auto');
 assert.deepEqual(auto.reasoning.efforts.map(e=>e.id),['high']);assert.equal(auto.context.contextWindow,8000);
 const models=await adapter.listModels(provider);const exact=models.find(m=>m.id!=='auto');
 assert.ok(exact);assert.equal((await adapter.resolveModel(provider,exact.id)).reasoning.efforts.length,2);
 }finally{s.close();}
});
