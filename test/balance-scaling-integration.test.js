import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';
import { createStore } from '../lib/store.js';
import { getChannelBalanceMonitor } from '../lib/balance.js';
import { createBalanceTokenStore } from '../lib/balance-token.js';
import { createHttpHandler } from '../lib/http.js';

test('token save, quota conversion, usage and export/import work together without exporting secrets', async t => {
  const store=createStore(':memory:'), restored=createStore(':memory:');
  t.after(()=>{store.close();restored.close()});
  const channel=store.channelCreate({name:'quota fixture',base_url:'https://relay.example',keys:[],models:[],grants:[],balance_config:{url:'https://wallet.example/api/user/self',json_path:'$.data.quota',divisor:500000,key_source:'access_token'}});
  const records=new Map();
  const credentials={async readRecord(k){return records.get(k)},async modifyRecord(k,fn){const record=await fn(records.get(k));records.set(k,record);return record},async deleteRecord(k){records.delete(k)}};
  const tokens=createBalanceTokenStore({credentials});
  let quota=5065609,calls=0;
  const monitor=getChannelBalanceMonitor(store,{resolveAccessToken:(id,url)=>tokens.resolve(id,url),fetcher:async(url,init)=>{
    calls++;assert.equal(url,'https://wallet.example/api/user/self');assert.equal(init.headers.Authorization,'Bearer nap_integration_fixture');
    return{ok:true,json:async()=>({data:{quota}})};
  }});
  const handler=createHttpHandler({store,balanceTokens:tokens});
  async function post(path,body){
    const req=Readable.from([Buffer.from(JSON.stringify(body))]);
    req.url='/__dsh-octopus/api/v1/channel/'+path;req.method='POST';req.headers={host:'127.0.0.1:2164',origin:'http://127.0.0.1:2164'};req.socket={remoteAddress:'127.0.0.1'};
    let payload;const res={setHeader(){},end(text){payload=JSON.parse(text)}};
    await handler(req,res);assert.equal(res.statusCode,200);return payload.data;
  }
  assert.equal((await post('balance-token',{channel_id:channel.id,token:'nap_integration_fixture'})).configured,true);
  const first=await post('balance',{channel_id:channel.id,key_source:'access_token',divisor:500000});
  assert.equal(first.balance,'10.131218');assert.equal(monitor.snapshot()[channel.id].balance,'10.131218');
  quota=5015609;await monitor.refreshAfterSuccess(channel.id);
  const state=monitor.snapshot()[channel.id];
  assert.equal(state.balance,'10.031218');assert.equal(state.single_usage,'0.1');assert.ok(Math.abs(Number(state.today_usage)-0.1)<1e-9);assert.equal(calls,2);
  const dump=store.exportAll();assert.equal(JSON.stringify(dump).includes('nap_integration_fixture'),false);
  restored.importIncremental(dump);
  const config=restored.channelDetailGet(channel.id).balance_config;
  assert.equal(config.divisor,500000);assert.equal(config.key_source,'access_token');assert.equal(config.url,'https://wallet.example/api/user/self');assert.equal(config.json_path,'$.data.quota');
  store.channelUpdate({...store.channelDetailGet(channel.id),balance_config:{...config,divisor:1000000}});
  await monitor.refreshAfterSuccess(channel.id);
  assert.equal(monitor.snapshot()[channel.id].balance,'5.015609');assert.equal(monitor.snapshot()[channel.id].single_usage,'0');assert.equal(monitor.snapshot()[channel.id].today_usage,'0');
});
