import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
function fixture(){
  let now=1000,cursor=0;
  const slots=[],pending=[];
  const source=client.slice(client.indexOf('function OctopusLocalSpend('),client.indexOf('function OctopusSingleSpend('));
  const render=runInNewContext(source+';OctopusLocalSpend',{
    Number,NaN,Date:{now:()=>now},OctopusSingleSpend:'single',m0:{jsx:(type,props)=>({type,...props})},
    QGe:{useRef(initial){const i=cursor++;return slots[i]??={current:initial}},useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],v=>slots[i]=v]},useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))pending.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()}})}}
  });
  const tree=amount=>{cursor=0;return render({amount})};
  return {commit(amount){tree(amount);while(pending.length)pending.shift()();return tree(amount)},tick(){now+=1000}};
}

test('local spending emits only new increases with independent event ids, reusing balance presentation',()=>{
  const f=fixture();assert.equal(f.commit(1666.42).balance,null);
  f.tick();const first=f.commit(1667.67);assert.equal(first.type,'single');assert.equal(first.prefix,'+');assert.equal(first.balance.single_usage,1.25);
  const event=first.balance;assert.equal(f.commit(1667.67).balance,event,'unchanged polling does not replay');
  f.tick();const next=f.commit(1668.92);assert.equal(next.balance.single_usage,1.25);assert.ok(next.balance.usage_event>event.usage_event);
  assert.equal(f.commit(0).balance,null,'clearing totals does not count as spending');
  assert.equal(f.commit(0.5).balance.single_usage,0.5);
  assert.equal(f.commit(undefined).balance,null);assert.equal(f.commit(500).balance,null,'first valid value is a baseline');
});

test('both channel layouts wire local costs into the shared single spend display',()=>{
  assert.equal(client.split('OctopusLocalSpend,{amount:localSpendingMetric.raw}').length-1,2);
  assert.ok(client.includes("text:prefix+amount.toFixed(2)"));
});

test('positive single spend keeps the shared style, replacement dissolve and five second expiry',()=>{
  const source=client.slice(client.indexOf('function OctopusSingleSpend('),client.indexOf('const octoBalanceStatsChecks='));
  let now=1000,cursor=0,timerId=0;
  const slots=[],pending=[],timers=new Map(),dissolved=[];
  const render=runInNewContext(source+';OctopusSingleSpend',{
    Number,Set,Date:{now:()=>now},octoSpendDissolve:(_host,text)=>{dissolved.push(text);return()=>{}},
    QGe:{useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],v=>slots[i]=v]},useRef(initial){const i=cursor++;return slots[i]??={current:initial}},useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((d,j)=>d!==old.deps[j]))pending.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()}})}},
    window:{setTimeout(fn,ms){timers.set(++timerId,{fn,ms});return timerId},clearTimeout(id){timers.delete(id)}},m0:{jsx:(type,props)=>({type,...props})},
  });
  const tree=balance=>{cursor=0;return render({balance,prefix:'+'})};
  const commit=balance=>{tree(balance);while(pending.length)pending.shift()();return tree(balance)};
  let balance={single_usage:999.99,usage_event:1,usage_at:now};
  let node=commit(balance);assert.equal(node.children.children,'+999.99');assert.equal(node.className,'text-destructive font-bold');assert.equal(node.style.marginLeft,'auto');assert.equal(node.style.fontSize,10);
  now+=1000;balance={single_usage:2.5,usage_event:2,usage_at:now};
  assert.equal(commit(balance).children.children,'+2.50');assert.deepEqual(dissolved,['+999.99']);assert.equal(timers.size,1);
  const timer=[...timers.values()][0];assert.equal(timer.ms,5000);now+=5000;timer.fn();
  assert.equal(tree(balance).children.children,null);assert.deepEqual(dissolved,['+999.99','+2.50']);
  assert.equal(commit({...balance}).children.children,null,'polling cannot resurrect an expired event');
});
