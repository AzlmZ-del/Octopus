import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
const start=client.indexOf('const octoBalanceStatsChecks='),end=client.indexOf('function OctopusChannelCardBody(',start);
const stamp=n=>`2026-12-04T13:00:0${n}.000Z`;
const balance=(n,amount='100',extra={})=>({balance:amount,checked_at:stamp(n),...extra});
function fixture(invalidate=async()=>{}){
  const calls=[];let rows=[{channel_id:4,total_cost:1,request_count:10}];
  const api=runInNewContext(client.slice(start,end)+';({sync:octoSyncChannelStatsAfterBalance,display:octoChannelDisplayStats,clear:()=>octoBalanceStatsChecks.clear()})',{
    on:{async invalidateQueries(filters,behavior){calls.push({filters,behavior});await invalidate()},getQueryData:()=>rows},
    zh:{queryKey:['channels','stats']},dWe:row=>({channel_id:row.channel_id,formatted:{total_cost:{raw:row.total_cost},request_count:{raw:row.request_count}}}),
  });
  return {...api,calls,setRows(value){rows=value},clear(){return api.clear()}};
}

test('statistics and balance are published in one snapshot only after statistics finish',async()=>{
  let release,hold=false;
  const f=fixture(()=>hold?new Promise(resolve=>{release=resolve}):undefined);
  const first=await f.sync({4:balance(1)});assert.equal(first[4].channel_stats.formatted.total_cost.raw,1);
  f.setRows([{channel_id:4,total_cost:2,request_count:11}]);hold=true;
  let resolved=false;const pending=f.sync({4:balance(2,'99')}).then(value=>{resolved=true;return value});
  await Promise.resolve();await Promise.resolve();assert.equal(resolved,false);
  assert.equal(first[4].balance,'100');assert.equal(first[4].channel_stats.formatted.total_cost.raw,1);
  release();const next=await pending;assert.equal(next[4].balance,'99');assert.equal(next[4].channel_stats.formatted.total_cost.raw,2);
  assert.equal(next[4].channel_stats.formatted.request_count.raw,11);
});

test('same successful balance check does not refresh independently changed statistics',async()=>{
  const f=fixture();const first=await f.sync({4:balance(1)});f.setRows([{channel_id:4,total_cost:2,request_count:11}]);
  const same=await f.sync({4:balance(1)});assert.equal(same[4].channel_stats,first[4].channel_stats);assert.equal(f.calls.length,1);
  const next=await f.sync({4:balance(2)});assert.equal(next[4].channel_stats.formatted.total_cost.raw,2);assert.equal(f.calls.length,2);
  for(const call of f.calls){assert.equal(JSON.stringify(call.filters.queryKey),'["channels","stats"]');assert.equal(call.filters.exact,true);assert.equal(call.behavior.throwOnError,true);assert.equal(call.behavior.cancelRefetch,true)}
});

test('explicit stats clear allows the next successful balance snapshot to republish zeroed stats',async()=>{
  const f=fixture();await f.sync({4:balance(1)});f.setRows([{channel_id:4,total_cost:0,request_count:0}]);await f.clear();
  const cleared=await f.sync({4:balance(1)});assert.equal(cleared[4].balance,'100');
  assert.equal(cleared[4].channel_stats.formatted.total_cost.raw,0);assert.equal(cleared[4].channel_stats.formatted.request_count.raw,0);assert.equal(f.calls.length,2);
  assert.ok(client.includes('await octoClearBalanceStatsSnapshots()'));
  assert.ok(client.includes("await on.invalidateQueries({ queryKey: ['channels', 'balance-cache'], exact: true, cancelRefetch: true })"));
});

test('pending or failed balance queries retain all previous displayed metrics',async()=>{
  const f=fixture();const first=await f.sync({4:balance(1)});f.setRows([{channel_id:4,total_cost:3}]);
  for(const extra of [{refreshing:true},{error:'balance_timeout'}]){
    const value=await f.sync({4:balance(1,'97',extra)});assert.equal(value[4].balance,'100');assert.equal(value[4].channel_stats,first[4].channel_stats);
  }
  const failed=await f.sync({4:balance(2,'97',{error:'balance_timeout'})});assert.equal(failed[4].balance,'100');assert.equal(f.calls.length,1);
});

test('a failed statistics read does not commit balance and retries the same successful check',async()=>{
  let fail=false;const f=fixture(()=>{if(fail)throw Error('stats unavailable')});
  await f.sync({4:balance(1)});fail=true;
  const failed=await f.sync({4:balance(2,'99')});assert.equal(failed[4].balance,'100');
  fail=false;const retry=await f.sync({4:balance(2,'99')});assert.equal(retry[4].balance,'99');assert.equal(f.calls.length,3);
});

test('concurrent consumers serialize snapshots, share duplicate checks and reject older checks',async()=>{
  const f=fixture();const same={4:balance(1)};
  const values=await Promise.all([f.sync(same),f.sync(same)]);assert.equal(f.calls.length,1);assert.equal(values[0][4].channel_stats,values[1][4].channel_stats);
  await f.sync({4:balance(3,'97')});const older=await f.sync({4:balance(2,'99')});assert.equal(older[4].balance,'97');assert.equal(f.calls.length,2);
});

test('channels commit independently and disappeared channels release their snapshots',async()=>{
  const f=fixture();f.setRows([{channel_id:4,total_cost:1},{channel_id:5,total_cost:5}]);
  const first=await f.sync({4:balance(1),5:balance(1,'50')});
  f.setRows([{channel_id:4,total_cost:2},{channel_id:5,total_cost:6}]);
  const next=await f.sync({4:balance(2,'99'),5:balance(1,'50',{error:'balance_timeout'})});
  assert.equal(next[4].channel_stats.formatted.total_cost.raw,2);assert.equal(next[5].channel_stats,first[5].channel_stats);
  await f.sync({});const invalid=await f.sync({4:{error:'balance_timeout'}});assert.equal(invalid[4].channel_stats,undefined);assert.equal(invalid[4].balance,undefined);
});

test('first failures and missing statistics never publish a partially paired balance',async()=>{
  const f=fixture();assert.equal(await f.sync(undefined),undefined);
  for(const value of [{refreshing:true},{balance:'100'},{checked_at:stamp(1)},balance(1,'bad'),balance(1,'100',{error:'failed'})]){
    const result=await f.sync({4:value});assert.equal(result[4].balance,undefined);
  }
  assert.equal(f.calls.length,0);f.setRows([]);assert.equal((await f.sync({4:balance(1)}))[4].balance,undefined);
  f.setRows([{channel_id:4,total_cost:2}]);assert.equal((await f.sync({4:balance(1)}))[4].balance,'100');
});

test('display selection freezes initial values until a pair exists while unconfigured channels remain live',()=>{
  const f=fixture(),initial={formatted:{cost:1}},live={formatted:{cost:2}},paired={channel_stats:{formatted:{cost:3}}};
  assert.equal(f.display(live,undefined,false,initial),initial.formatted);
  assert.equal(f.display(live,{error:'failed'},true,initial),initial.formatted);
  assert.equal(f.display(live,paired,true,initial),paired.channel_stats.formatted);
  assert.equal(f.display(live,undefined,true,initial),live.formatted);
  assert.ok(client.includes('o=octoChannelDisplayStats(e,channelBalance,balanceQuery.data!==undefined,initialChannel.current)'));
});

test('single spend timing starts at paired publication and unchanged polls never restart it',async()=>{
  const f=fixture();const first=await f.sync({4:balance(1,'99',{single_usage:'1',usage_event:1,usage_at:1})});
  assert.ok(first[4].usage_at>1);const next=await f.sync({4:balance(1,'99',{single_usage:'1',usage_event:1,usage_at:1})});
  assert.equal(next[4].usage_at,first[4].usage_at);
  assert.ok(client.includes('queryFn:async()=>octoSyncChannelStatsAfterBalance(await an(`/api/v1/channel/balance-cache`)),refetchInterval:1000'));
});
