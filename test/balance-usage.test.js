import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../lib/store.js';
import { getChannelBalanceMonitor } from '../lib/balance.js';

const config={url:'/usage',json_path:'$.balance',key_source:'saved',key_name:'primary'};
function addChannel(store){return store.channelCreate({name:'balance-test',base_url:'https://balance.invalid',keys:[{name:'primary',key:'fixture-secret',enabled:true}],models:[],grants:[],balance_config:config})}

test('daily usage counts only observed decreases and retains sub-cent precision',()=>{
  const store=createStore(':memory:');
  try{
    const {id}=addChannel(store),signature='account-a',day=new Date(2026,11,4,12);
    assert.equal(store.channelBalanceUsageRecord(id,signature,'100',day),'0');
    assert.equal(store.channelBalanceUsageRecord(id,signature,'99.995',day),'0.005');
    assert.equal(store.channelBalanceUsageRecord(id,signature,'99.99',day),'0.01');
    assert.equal(store.channelBalanceUsageRecord(id,signature,'149.99',day),'0.01');
    assert.equal(store.channelBalanceUsageRecord(id,signature,'147.99',day),'2.01');
    assert.equal(store.channelBalanceUsageRecord(id,signature,'147.99',day),'2.01');
    const tomorrow=new Date(2026,11,5,0,1);
    assert.equal(store.channelBalanceUsageGet(id,signature,tomorrow),'0');
    assert.equal(store.channelBalanceUsageRecord(id,signature,'140',tomorrow),'0');
    assert.equal(store.channelBalanceUsageRecord(id,signature,'139',tomorrow),'1');
    assert.equal(store.channelBalanceUsageRecord(id,'account-b','50',tomorrow),'0');
  }finally{store.close()}
});

test('daily balance baseline and usage survive reopening the database',()=>{
  const folder=mkdtempSync(join(tmpdir(),'octopus-balance-usage-')),file=join(folder,'test.db');
  let store=createStore(file);
  try{
    const {id}=addChannel(store),day=new Date(2026,11,4,12);
    store.channelBalanceUsageRecord(id,'account','100',day);
    store.channelBalanceUsageRecord(id,'account','98',day);
    store.close();store=createStore(file);
    assert.equal(store.channelBalanceUsageGet(id,'account',day),'2');
    assert.equal(store.channelBalanceUsageRecord(id,'account','97',day),'3');
  }finally{store.close();rmSync(folder,{recursive:true,force:true})}
});

test('balance monitor publishes usage from balances and leaves token cost statistics untouched',async()=>{
  const store=createStore(':memory:');
  try{
    const {id}=addChannel(store);let amount='100',fail=false;
    const fetcher=async()=>fail?{ok:false,status:500}:{ok:true,json:async()=>({balance:amount})};
    const monitor=getChannelBalanceMonitor(store,{fetcher});
    await monitor.refreshAfterSuccess(id);assert.equal(monitor.snapshot()[id].today_usage,'0');
    amount='98.7654';await monitor.refreshAfterSuccess(id);assert.equal(monitor.snapshot()[id].today_usage,'1.2346');
    fail=true;await monitor.refreshAfterSuccess(id);assert.equal(monitor.snapshot()[id].today_usage,'1.2346');
    fail=false;amount='150';await monitor.refreshAfterSuccess(id);assert.equal(monitor.snapshot()[id].today_usage,'1.2346');
    const restarted=getChannelBalanceMonitor(new Proxy(store,{}),{fetcher});
    amount='149';await restarted.refreshAfterSuccess(id);assert.equal(restarted.snapshot()[id].today_usage,'2.2346');
    assert.equal(store.channelStatsList()[0].input_cost,0);assert.equal(store.channelStatsList()[0].output_cost,0);
    assert.equal(JSON.stringify(restarted.snapshot()).includes('fixture-secret'),false);
  }finally{store.close()}
});
