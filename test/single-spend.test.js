import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { getChannelBalanceMonitor } from '../lib/balance.js';

test('each successful balance response publishes a new deduction event without confusing deposits or errors',async()=>{
  const channel={base_url:'https://balance.invalid',keys:[{name:'primary',key:'fixture-secret',enabled:true}],balance_config:{url:'/usage',key_source:'saved',key_name:'primary',json_path:'$.balance'}};
  const store={channelDetailGet:()=>channel,settingGet:()=>''};let amount=100,fail=false;
  const monitor=getChannelBalanceMonitor(store,{fetcher:async()=>fail?{ok:false,status:500}:{ok:true,json:async()=>({balance:amount})}});
  await monitor.refreshAfterSuccess(1);let state=monitor.snapshot()[1];assert.equal(state.single_usage,'0');assert.equal(state.usage_event,undefined);const first=0;
  amount=98.75;await monitor.refreshAfterSuccess(1);state=monitor.snapshot()[1];assert.equal(state.single_usage,'1.25');assert.ok(state.usage_event>first);const second=state.usage_event;
  amount=97.5;await monitor.refreshAfterSuccess(1);state=monitor.snapshot()[1];assert.equal(state.single_usage,'1.25');assert.ok(state.usage_event>second);
  const last=state.usage_event;fail=true;await monitor.refreshAfterSuccess(1);assert.equal(monitor.snapshot()[1].usage_event,last);
  fail=false;amount=150;await monitor.refreshAfterSuccess(1);assert.equal(monitor.snapshot()[1].single_usage,'1.25');assert.equal(monitor.snapshot()[1].usage_event,last);
  await monitor.refreshAfterSuccess(1);assert.equal(monitor.snapshot()[1].single_usage,'1.25');assert.equal(monitor.snapshot()[1].usage_event,last);
  amount=149.5;await monitor.refreshAfterSuccess(1);assert.equal(monitor.snapshot()[1].single_usage,'0.5');assert.ok(monitor.snapshot()[1].usage_event>last);
});

test('single spend dissolves old text on replacement and expiry without delaying the new amount',()=>{
  const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');const a=client.indexOf('function OctopusSingleSpend('),b=client.indexOf('function OctopusChannelCardBody(',a);
  let now=1000,cursor=0;const slots=[],pending=[],timers=new Map(),dissolved=[];let timerId=0;
  const render=runInNewContext(client.slice(a,b)+';OctopusSingleSpend',{
    Number,Set,Date:{now:()=>now},octoSpendDissolve:(_host,text)=>{dissolved.push(text);return()=>{}},
    QGe:{useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],v=>slots[i]=v]},useRef(initial){const i=cursor++;return slots[i]??={current:initial}},useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((d,j)=>d!==old.deps[j]))pending.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()}})}},
    window:{setTimeout(fn,ms){timers.set(++timerId,{fn,ms});return timerId},clearTimeout(id){timers.delete(id)}},m0:{jsx:(type,props)=>({type,...props})},
  });
  const tree=balance=>{cursor=0;return render({balance})};const commit=balance=>{tree(balance);while(pending.length)pending.shift()();return tree(balance)};
  let balance={single_usage:'1.25',usage_event:1,usage_at:now};assert.equal(commit(balance).children.children,'-1.25');assert.equal(timers.size,1);
  now+=1000;balance={single_usage:'2.5',usage_event:2,usage_at:now};assert.equal(commit(balance).children.children,'-2.50');assert.deepEqual(dissolved,['-1.25']);assert.equal(timers.size,1);
  commit({...balance});assert.deepEqual(dissolved,['-1.25']);assert.equal(timers.size,1);
  now+=1000;balance={single_usage:'2.5',usage_event:3,usage_at:now};assert.equal(commit(balance).children.children,'-2.50');assert.deepEqual(dissolved,['-1.25','-2.50']);
  const timer=[...timers.values()][0];assert.equal(timer.ms,5000);now+=5000;timer.fn();assert.equal(tree(balance).children.children,null);assert.deepEqual(dissolved,['-1.25','-2.50','-2.50']);
  commit(balance);assert.equal(tree(balance).children.children,null,'cache polling must not resurrect the old event');
  balance={single_usage:'0',usage_event:4,usage_at:now};assert.equal(commit(balance).children.children,null);
});
