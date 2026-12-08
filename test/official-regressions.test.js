import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../lib/store.js';
import { buildUpstreamRequest } from '../lib/upstream.js';
const url='https://aistudio.google.com/docs/long-decode.md';
const id='gemini-4-carbon';
const fallback={provider:'google',id,source:'https://models.dev/api.json',capabilities:{maxOutputTokens:32768}};
const official={provider:'google',id,source:url,sourceType:'official',capabilities:{maxOutputTokens:65536,maxOutputTokensNonStreaming:32768}};
const channel={name:'fixture',base_url:'https://relay.invalid',keys:[{name:'k',key:'fixture',enabled:true}],models:[id],grants:[{model_name:id,key_name:'k',protocols:2}]};
test('legacy OpenAI seed provenance survives third-party refresh and import',()=>{
 const s=createStore(':memory:');try{
  const seed=s.modelCatalogList().find(r=>r.provider==='openai'&&r.id==='gpt-5.2');
  const legacy={...seed};delete legacy.sourceType;delete legacy.capability_sources;
  s.modelCatalogUpsert([legacy]);s.modelCatalogUpsert([{provider:'openai',id:'gpt-5.2',source:'https://models.dev/api.json',capabilities:{maxOutputTokens:12000}}]);
  assert.equal(s.modelConfigGet('gpt-5.2').effective.maxOutputTokens,128000);
  assert.equal(s.modelConfigGet('gpt-5.2').automatic_sources.maxOutputTokens.source_type,'official');
 }finally{s.close();}
});
test('same model official refresh retains channel discovery across save and export/import',()=>{
 const s=createStore(':memory:');try{
  const ch=s.channelCreate(channel);s.modelCatalogUpsert([fallback]);
  s.modelDiscoverySave(ch.id,[{name:id,metadata:{maxOutputTokens:20000},metadata_source:'https://relay.invalid/models'}]);
  s.modelCatalogUpsert([official]);
  assert.equal(s.modelConfigGet(id,ch.id).effective.maxOutputTokens,20000);
  s.modelConfigSave({name:id,channel_id:ch.id,overrides:{}});
  assert.equal(s.modelConfigGet(id,ch.id).effective.maxOutputTokens,20000);
  const copy=createStore(':memory:');try{copy.importIncremental(s.exportAll());assert.equal(copy.modelConfigGet(id,ch.id).effective.maxOutputTokens,20000);}finally{copy.close();}
  s.modelCatalogUpsert([{provider:'google',id:'other-model',capabilities:{maxOutputTokens:10000}}]);
  s.modelConfigSave({name:id,channel_id:ch.id,official_model:'google/other-model',overrides:{}});
  assert.equal(s.modelConfigGet(id,ch.id).effective.maxOutputTokens,10000);
 }finally{s.close();}
});
test('final wire stream overrides cannot bypass non-streaming limit',()=>{
 const cap=official.capabilities;
 assert.throws(()=>buildUpstreamRequest({...channel,param_override:'{"stream":false}'},'fixture',2,{messages:[],maxTokens:65536},id,{capability:cap}),/32768/);
 const req=buildUpstreamRequest({...channel,param_override:'{"stream":false}'},'fixture',2,{messages:[],maxTokens:32768},id,{capability:cap});assert.equal(req.body.stream,false);
});
