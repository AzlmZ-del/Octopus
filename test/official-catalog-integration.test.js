import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../lib/store.js';
import { createModelCatalogService } from '../lib/model-catalog.js';
import { buildUpstreamRequest } from '../lib/upstream.js';
import { mergeCatalogRecord } from '../lib/catalog-provenance.js';

const doc = 'https://aistudio.google.com/docs/long-decode.md';
const name = 'gemini-4-carbon';
const fallback = { provider:'google',id:name,source:'https://models.dev/api.json（第三方目录）',updated_at:'2026-12-01T00:00:00Z',capabilities:{contextWindow:1048576,maxOutputTokens:32768,reasoningEfforts:['low','medium','high']} };
const official = { provider:'google',id:name,source:doc,sourceType:'official',updated_at:'2026-12-05T00:00:00Z',capabilities:{maxOutputTokens:65536,maxOutputTokensNonStreaming:32768},capability_sources:{maxOutputTokens:{source:doc,source_type:'official',updated_at:'2026-12-05T00:00:00Z'},maxOutputTokensNonStreaming:{source:doc,source_type:'official',updated_at:'2026-12-05T00:00:00Z'}} };
const chInput={name:'fixture',base_url:'https://relay.invalid',keys:[{name:'k',key:'fixture',enabled:true}],models:[name],grants:[{model_name:name,key_name:'k',protocols:2}]};

test('official fields win over third-party refresh, channel and manual values remain authoritative',()=>{
 const store=createStore(':memory:');try {
  const ch=store.channelCreate(chInput);
  store.modelCatalogUpsert([fallback]);store.modelCatalogUpsert([official]);
  let config=store.modelConfigGet(name,ch.id);
  assert.equal(config.effective.maxOutputTokens,65536);
  assert.equal(config.automatic_sources.maxOutputTokens.source_type,'official');
  assert.equal(config.automatic_sources.reasoningEfforts.source_type,'third-party');
  store.modelCatalogUpsert([{...fallback,capabilities:{...fallback.capabilities,maxOutputTokens:16000}}]);
  config=store.modelConfigGet(name,ch.id);
  assert.equal(config.effective.maxOutputTokens,65536);
  assert.equal(config.automatic_sources.maxOutputTokens.updated_at,'2026-12-05T00:00:00Z');
  store.modelDiscoverySave(ch.id,[{name,metadata:{maxOutputTokens:20000},metadata_source:'https://relay.invalid/models'}]);
  config=store.modelConfigGet(name,ch.id);
  assert.equal(config.effective.maxOutputTokens,20000);
  assert.equal(config.sources.maxOutputTokens.source_type,'channel');
  store.modelConfigSave({name,channel_id:ch.id,overrides:{maxOutputTokens:18000}});
  store.modelCatalogUpsert([{...official,capabilities:{maxOutputTokens:64000}}]);
  assert.equal(store.modelConfigGet(name,ch.id).effective.maxOutputTokens,18000);
  const copy=createStore(':memory:');try{copy.importIncremental(store.exportAll());assert.equal(copy.modelConfigGet(name,ch.id).effective.maxOutputTokens,18000);assert.equal(copy.modelConfigGet(name,0).automatic_sources.maxOutputTokens.source_type,'official');}finally{copy.close();}
 }finally{store.close();}
});

test('official status requires explicit provenance and official host, not a google vendor label',()=>{
 assert.equal(mergeCatalogRecord(null,fallback).sourceType,'third-party');
 const spoof={...official,source:'https://evil.invalid/doc',capability_sources:{maxOutputTokens:{source:'https://evil.invalid/doc',source_type:'official'}} ,capabilities:{maxOutputTokens:90000}};
 assert.equal(mergeCatalogRecord(official,spoof).capabilities.maxOutputTokens,65536);
});

test('streaming 64K and non-streaming 32K are enforced including wire overrides',()=>{
 const channel={base_url:'https://relay.invalid'};const cap=official.capabilities;
 assert.equal(buildUpstreamRequest(channel,'fixture',2,{messages:[],maxTokens:65536},name,{capability:cap}).body.stream,true);
 assert.throws(()=>buildUpstreamRequest(channel,'fixture',2,{messages:[],maxTokens:65536},name,{capability:cap,nonStream:true}),/32768/);
 assert.equal(buildUpstreamRequest(channel,'fixture',2,{messages:[],maxTokens:32768},name,{capability:cap,nonStream:true}).body.stream,false);
 assert.throws(()=>buildUpstreamRequest({...channel,param_override:'{"max_tokens":40000}'},'fixture',2,{messages:[]},name,{capability:cap,nonStream:true}),/32768/);
});

test('sync writes official records even if fallback fails; requests carry no attribution or credentials',async()=>{
 const s=createStore(':memory:');try {
  let requests=0;
  const service=createModelCatalogService({store:s,getAttributionHeaders:()=>({authorization:'secret'}),fetcher:async(url,init,transport)=>{requests++;assert.equal(init.headers.authorization,undefined);assert.equal(transport.attribution,undefined);throw Error('offline');},officialLoader:async()=>({records:[official],warnings:[]})});
  const result=await service.refresh();assert.equal(requests,1);assert.equal(result.official_count,1);assert.equal(result.warnings.length,1);assert.equal(s.modelConfigGet(name).effective.maxOutputTokens,65536);
 }finally{s.close();}
});

test('official failure retains last verified fields while reporting degraded sync',async()=>{
 const s=createStore(':memory:');try {
  s.modelCatalogUpsert([official]);
  const raw={google:{models:{[name]:{id:name,modalities:{output:['text']},limit:{context:1048576,output:32768}}}}};
  const service=createModelCatalogService({store:s,fetcher:async()=>new Response(JSON.stringify(raw)),officialLoader:async()=>{throw Error('schema changed');}});
  const result=await service.refresh();assert.equal(result.official_count,0);assert.ok(result.warnings.some(w=>w.includes('schema changed')));assert.equal(s.modelConfigGet(name).effective.maxOutputTokens,65536);
 }finally{s.close();}
});
