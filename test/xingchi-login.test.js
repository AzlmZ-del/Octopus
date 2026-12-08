import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';
import { createXingchiLoginService, isXingchiLoginChannel } from '../lib/xingchi-login.js';
import { createHttpHandler } from '../lib/http.js';

function fixture(openLogin) {
  const records=new Map();
  const store={channelDetailGet(id){if(id!==1)throw Error('missing');return{base_url:'https://api.xingchiapi.com',keys:[]}}};
  const assertCredentialKey=key=>assert.match(key,/^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/);
  const credentials={async describeRecord(key){assertCredentialKey(key);return{configured:records.has(key),writable:true}},async modifyRecord(key,fn){assertCredentialKey(key);const result=await fn(records.get(key));records.set(key,result);return result}};
  const service=createXingchiLoginService({store,credentials,openLogin});
  return{service,store,credentials,records};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('web login stores both tokens only in credentials and returns safe status',async()=>{
  let resolveLogin,calls=0;
  const {service,records}=fixture(()=>{calls++;return new Promise(resolve=>{resolveLogin=resolve})});
  assert.equal((await service.status(1)).configured,false);assert.equal(calls,0);
  await service.start(1);await service.start(1);assert.equal(calls,1);
  resolveLogin({access_token:'fixture-access',refresh_token:'fixture-refresh',expires_at:'2027-01-01'});await flush();
  const status=await service.status(1);assert.equal(status.phase,'complete');assert.equal(status.configured,true);
  const key='octopus/xingchi-login-1';assert.deepEqual([...records.keys()],[key]);
  const record=records.get(key);assert.equal(record.kind,'grant');assert.equal(record.payload.access_token,'fixture-access');assert.equal(record.payload.refresh_token,'fixture-refresh');
  assert.equal(/fixture-access|fixture-refresh/.test(JSON.stringify(status)),false);
  await service.dispose();
});

test('cancelling login preserves prior credentials and does not write new tokens',async()=>{
  const {service,records}=fixture(({signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('xingchi_login_cancelled')))));
  records.set('octopus/xingchi-login-1',{kind:'grant',payload:{access_token:'old'}});
  await service.start(1);const state=await service.cancel(1);assert.equal(state.phase,'cancelled');assert.equal(state.configured,true);assert.equal(records.get('octopus/xingchi-login-1').payload.access_token,'old');
});

test('login requires exact Xingchi origin, usable tokens and durable credential writes',async()=>{
  for(const url of ['https://api.xingchiapi.com.evil.example','http://api.xingchiapi.com','https://user@api.xingchiapi.com','https://api.xingchiapi.com:8443'])assert.equal(isXingchiLoginChannel(url),false);
  let called=false;const {service,credentials}=fixture(async()=>{called=true;return{access_token:'a',refresh_token:''}});
  await assert.rejects(service.start(2),/xingchi_channel_invalid/);assert.equal(called,false);
  await service.start(1);await flush();assert.equal((await service.status(1)).configured,false);
  credentials.modifyRecord=async()=>{throw Error('sensitive secret file path')};
  const second=fixture(async()=>({access_token:'a',refresh_token:'r'}));second.credentials.modifyRecord=credentials.modifyRecord;
  await second.service.start(1);await flush();const failed=await second.service.status(1);assert.equal(failed.error,'xingchi_credentials_save_failed');assert.equal(failed.configured,false);
});

test('login HTTP endpoint rejects foreign origins and only returns safe state',async()=>{
  let starts=0;
  const handler=createHttpHandler({store:{},xingchiLogin:{async status(){return{configured:false,phase:'idle'}},async start(id){assert.equal(id,1);starts++;return{phase:'waiting',configured:false}}}});
  async function request(headers,peer='127.0.0.1'){
    const req=Readable.from([Buffer.from(JSON.stringify({channel_id:1,action:'start'}))]);req.url='/__dsh-octopus/api/v1/channel/xingchi-login';req.method='POST';req.headers=headers;req.socket={remoteAddress:peer};
    let payload;const res={setHeader(){},end(text){payload=JSON.parse(text)}};await handler(req,res);return{status:res.statusCode,payload};
  }
  assert.equal((await request({host:'127.0.0.1:2164',origin:'https://evil.example'})).status,403);
  assert.equal((await request({host:'127.0.0.1:2164'},'192.168.1.2')).status,403);
  assert.equal((await request({host:'127.0.0.1:2164',origin:'http://127.0.0.1:2164'})).status,200);assert.equal(starts,1);
});
