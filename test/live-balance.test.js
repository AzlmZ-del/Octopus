import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createStore } from '../lib/store.js';
import { getChannelBalanceMonitor } from '../lib/balance.js';
import { createOctopusAdapter, groupProviderId } from '../lib/adapter.js';
import { createRuntimeManager } from '../lib/router.js';
import { createHttpHandler } from '../lib/http.js';
import { PROTOCOL } from '../lib/constants.js';

function fixture() {
  const channel={base_url:'https://balance.invalid',keys:[{name:'primary',key:'fixture-secret',enabled:true}],balance_config:{url:'/v1/usage',json_path:'$.balance',key_source:'saved',key_name:'primary'}};
  const store={channelDetailGet:()=>channel,settingGet:()=>''};
  return {channel,store};
}

test('every queued success refreshes once, resolving saved short paths and preserving the last balance on error', async()=>{
  const {channel,store}=fixture(); let calls=0,resolveResponse;
  const monitor=getChannelBalanceMonitor(store,{fetcher:(url,init)=>{
    calls++;assert.equal(url,'https://balance.invalid/v1/usage');assert.equal(init.headers.Authorization,'Bearer fixture-secret');
    return new Promise(resolve=>{resolveResponse=resolve});
  }});
  const first=monitor.refreshAfterSuccess(1),second=monitor.refreshAfterSuccess(1);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);
  resolveResponse({ok:true,json:async()=>({balance:'12.3456'})});await first;
  await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,2);
  assert.equal(monitor.snapshot()[1].balance,'12.3456');
  resolveResponse({ok:true,json:async()=>({balance:0})});await second;
  assert.equal(monitor.snapshot()[1].balance,'0');
  const failed=monitor.refreshAfterSuccess(1);await new Promise(resolve=>setImmediate(resolve));
  resolveResponse({ok:false,status:500});await failed;
  assert.equal(monitor.snapshot()[1].balance,'0');assert.equal(monitor.snapshot()[1].error,'balance_upstream_error');
  assert.equal(JSON.stringify(monitor.snapshot()).includes('fixture-secret'),false);
  channel.balance_config.json_path='$.credit';assert.deepEqual(monitor.snapshot(),{});
  channel.balance_config.key_source='manual';await monitor.refreshAfterSuccess(1);assert.equal(calls,3);
});

test('startup refresh runs once in the background and skips unavailable balance configurations',async()=>{
  const {channel}=fixture();
  const channels={
    1:channel,
    2:{...channel,balance_config:{...channel.balance_config,url:''}},
    3:{...channel,balance_config:{...channel.balance_config,key_source:'manual'}},
    4:{...channel,base_url:'https://failed.invalid'},
    5:{...channel,keys:[{...channel.keys[0],enabled:false}]},
  };
  const store={channelStatsList:()=>Object.keys(channels).map(id=>({channel_id:Number(id)})),channelDetailGet:id=>channels[id],settingGet:()=>''};
  let calls=0,finish;
  const monitor=getChannelBalanceMonitor(store,{fetcher:async url=>{
    calls++;
    if(url.includes('failed.invalid'))throw Error('unavailable');
    return new Promise(resolve=>{finish=()=>resolve({ok:true,json:async()=>({balance:'12.34'})})});
  }});
  const first=monitor.refreshOnStartup();
  assert.equal(monitor.refreshOnStartup(),first);
  assert.equal(calls,0,'startup caller must not wait for network work');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,2);
  assert.equal(monitor.snapshot()[1].refreshing,true);
  finish();await first;
  assert.equal(monitor.snapshot()[1].balance,'12.34');
  assert.equal(monitor.snapshot()[4].error,'balance_network_error');
  await monitor.refreshOnStartup();assert.equal(calls,2);
  let restartCalls=0;
  const restarted=getChannelBalanceMonitor({...store},{fetcher:async()=>{restartCalls++;return{ok:true,json:async()=>({balance:0})}}});
  await restarted.refreshOnStartup();assert.equal(restartCalls,2);
  assert.equal(restarted.snapshot()[1].balance,'0');
  const entry=readFileSync(new URL('../lib/index.js',import.meta.url),'utf8');
  assert.ok(entry.includes('void channelBalances.refreshOnStartup();'));
});

test('manual refresh of the saved balance configuration updates the card cache',async()=>{
  const {store}=fixture();const monitor=getChannelBalanceMonitor(store,{fetcher:async()=>({ok:true,json:async()=>({balance:'18.25'})})});
  await monitor.query({channel_id:1,url:'https://balance.invalid/v1/usage',json_path:'$.balance',key_source:'saved',key_name:'primary'});
  assert.equal(monitor.snapshot()[1].balance,'18.25');
});

test('adapter triggers balance refresh only for successfully completed requests',async(t)=>{
  const store=createStore(':memory:');t.after(()=>store.close());
  const channel=store.channelCreate({name:'test',base_url:'https://upstream.invalid',keys:[{name:'key',key:'fixture-secret'}],models:['test-model'],grants:[{model_name:'test-model',key_name:'key',protocols:PROTOCOL.OpenAIResponse}]});
  let group=store.groupCreate({name:'group',mode:'manual',relay_config:{member_max_attempts:1},items:store.channelGrantCandidates().map(g=>({channel_grant_id:g.id}))});
  ({group}=store.groupUpdate(group.id,{active_item_id:group.items[0].id}));
  const monitor=getChannelBalanceMonitor(store),ids=[];
  t.mock.method(monitor,'refreshAfterSuccess',id=>{ids.push(id);return Promise.resolve()});
  let fail=false;t.mock.method(globalThis,'fetch',async()=>fail?new Response('error',{status:500}):new Response('data: '+JSON.stringify({type:'response.output_text.delta',delta:'ok'})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}}));
  const adapter=createOctopusAdapter({store,runtime:createRuntimeManager()});
  const run=async()=>{for await(const chunk of adapter.stream({provider:groupProviderId(group.id),model:'auto',messages:[{role:'user',content:[{type:'text',text:'hello'}]}]})){} };
  await run();assert.deepEqual(ids,[channel.id]);
  fail=true;await run();assert.deepEqual(ids,[channel.id]);
});

test('card cache endpoint reads the shared result without another upstream request',async()=>{
  const {store}=fixture();let calls=0;
  const monitor=getChannelBalanceMonitor(store,{fetcher:async()=>{calls++;return{ok:true,json:async()=>({balance:5})}}});
  await monitor.refreshAfterSuccess(1);
  const handler=createHttpHandler({store}),headers={};let payload;
  await handler({url:'/__dsh-octopus/api/v1/channel/balance-cache',method:'GET'},{setHeader(k,v){headers[k]=v},end(text){payload=JSON.parse(text)}});
  assert.equal(payload.data[1].balance,'5');assert.equal(calls,1);assert.equal(headers['cache-control'],'no-store');
  assert.equal(JSON.stringify(payload).includes('fixture-secret'),false);
});

test('channel card appends the same styled balance module as column five, with two decimal places',()=>{
  const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
  const localSpendStart=client.indexOf('function OctopusLocalSpend('),localSpendEnd=client.indexOf('function OctopusChannelCardBody(',localSpendStart);const localSpendHelper=client.slice(localSpendStart,localSpendEnd);assert.ok(localSpendStart>=0&&localSpendEnd>localSpendStart);
  const displayStart=client.indexOf('function octoChannelDisplayStats('),displayEnd=client.indexOf('function OctopusChannelCardBody(',displayStart);const displayHelper=client.slice(displayStart,displayEnd);assert.ok(displayStart>=0&&displayEnd>displayStart);
  const start=client.indexOf('function OctopusChannelCardBody('),end=client.indexOf('var QGe,m0',start);
  const source=localSpendHelper+displayHelper+client.slice(start,end);
  const node=(type,props)=>({type,...props});
  const metric={raw:1,formatted:{value:'1',unit:''}};
  const localCost={raw:1274.567,formatted:{value:'1.27',unit:'K$'}};
  const formatted=new Proxy({},{get:(_target,key)=>key==='total_cost'?localCost:metric});
  let balanceState={balance:'2895.11381014',today_usage:'3.54'};
  let dailyRows=[{channel_id:7,formatted:{total_cost:{raw:4.03}}}];
  const dailyQueries=[],dailyIntervals=[];
  const queries=[];
  let layout='list';
  const render=runInNewContext(source+';OctopusChannelCardBody',{
    WGe:()=> 'zh_hans',w$:()=>({setIsOpen(){}}),$g:()=>key=>key,_We:()=>({isPending:false}),z$:selector=>selector({layouts:{channel:layout}}),vWe:()=>({}),
    fWe:days=>{dailyQueries.push(days);dailyIntervals.push(30000);return{data:dailyRows,refetchInterval:30000,queryKey:['channels','stats','period',days]}},
    zt:options=>{queries.push(options);return{data:{7:balanceState}}},an(){throw Error('render must not fetch balance upstream')},
    QGe:{useState:value=>[value,()=>{}],useRef:value=>({current:value??null}),useEffect(){},useLayoutEffect(){}}, 
    m0:{jsx:node,jsxs:node,Fragment:'fragment'},q:{jsx:node,jsxs:node,Fragment:'fragment'},
    OctopusSingleSpend:'single-spend',Rbe:'animated-number',E$:'trigger',O$:'portal',D$:'dialog',A$:'content',Em:'animate',Lh:{div:'motion'},JGe:'form',VWe:'stats',
    ey:'svg',Ev:'svg',Av:'svg',Vv:'svg',Wv:'svg',Gv:'svg',cy:'svg',fy:'svg',uv:'svg',ry:'svg',dy:'svg',Q1:'button',F1:'switch',
  });
  const tree=render({channel:{channel_id:7,channel_name:'test',enabled:true,models:[],formatted}});
  const article=tree.children[0].children,metrics=article.children[1];
  assert.equal(metrics.style.gridTemplateColumns,'repeat(5,minmax(0,1fr))');assert.equal(metrics.children.length,5);
  assert.equal(metrics.children[4].className,metrics.children[0].className);
  assert.equal(metrics.children[4].children[0].children[1].children,'账户余额');
  const cost=metrics.children[4].children[1].children[0];
  assert.equal(cost.children.type,'animated-number');
  assert.equal(cost.children.value,'-3.54');
  assert.equal(cost.children.page,'channel');
  assert.equal(cost.children.grouping,false);
  assert.ok(cost.className.includes('text-destructive'));
  assert.equal(cost.style.fontSize,10);
  assert.equal(cost.style.marginRight,8);
  const balanceValue=metrics.children[4].children[1];
  assert.equal(balanceValue.className,'text-right text-xl font-bold');
  assert.equal(balanceValue.style.whiteSpace,'nowrap');
  assert.equal(balanceValue.style.display,undefined);
  assert.equal(metrics.children[4].children[1].children[2].type,'animated-number');
  assert.equal(metrics.children[4].children[1].children[2].value,'2895.11');
  assert.equal(metrics.children[0].children[1].style,undefined);
  const localListTile=metrics.children[3];
  assert.equal(localListTile.children[1].children[1].children,'+4.03');
  assert.equal(localListTile.children[1].children[1].className,'text-destructive font-bold tabular-nums octo-today-local-spend');
  assert.equal(dailyQueries.at(-1),1);
  assert.equal(dailyIntervals.at(-1),30000);
  assert.equal(queries[0].refetchInterval,1000);
  assert.ok(queries[0].queryFn.toString().includes('/api/v1/channel/balance-cache'));
  assert.equal(source.includes('/api/v1/channel/stats?days=1'),false);
  assert.ok(dailyQueries.includes(1),'query the day aggregate once per card render');
  assert.equal(dailyRows[0].formatted.total_cost.raw,4.03,'daily cue does not replace cumulative spend');
  const statsQuery=client.slice(client.indexOf('function octoSelectChannelPeriod('),client.indexOf('function pWe(',client.indexOf('function fWe(')));
  const dailyOptions=runInNewContext(statsQuery+';fWe(1)',{zt:options=>options,an:path=>path,dWe:row=>row});
  assert.equal(dailyOptions.queryFn(),'/api/v1/channel/stats?days=1');
  assert.equal(dailyOptions.refetchInterval,30000);
  assert.equal(JSON.stringify(dailyOptions.queryKey),'["channels","stats","period",1]');
  const countFields=['request_count','request_success','request_failed'];
  const countLabels=['requestCount','successRequests','failedRequests'];
  const countColors=['#7C3AED','var(--color-emerald-500)','var(--destructive)'];
  const countValues=[251,230,21];
  balanceState=undefined;
  dailyRows=[{channel_id:8,formatted:Object.fromEntries(countFields.map(key=>[key,{raw:999}]))},{channel_id:7,formatted:{total_cost:{raw:4.03},...Object.fromEntries(countFields.map((key,index)=>[key,{raw:countValues[index]}]))}}];
  for(layout of ['list','grid']){
    const before=dailyQueries.length;
    const result=render({channel:{channel_id:7,channel_name:'test',enabled:true,models:[],formatted}});
    const tiles=result.children[0].children.children[1].children;
    assert.equal(tiles.length,layout==='list'?5:3,'preserve the existing metric layout');
    assert.equal(dailyQueries.length,before+1,'reuse the existing daily query once per render');
    for(const index of layout==='list'?[0,1,2]:[0]){
      const values=tiles[index].children[1].children,badge=values[1];
      assert.equal(badge.children,`+${countValues[index]}`);
      assert.equal(badge.className,'font-bold tabular-nums octo-today-request-count');
      assert.equal(badge.style.color,countColors[index]);
      assert.equal(badge.style.fontSize,10);
      assert.equal(badge.style.marginRight,8);
      assert.equal(badge.style.whiteSpace,'nowrap');
      assert.equal(badge.title,`今日${countLabels[index]}`);
      assert.equal(values[2].type,'animated-number');
      assert.equal(values[2].value,'1','daily counts do not replace cumulative values');
    }
  }
  for(const raw of [undefined,null,NaN,Infinity,-1,0,0.5,'12',Number.MAX_SAFE_INTEGER+1,1000001]){
    dailyRows=[{channel_id:7,formatted:Object.fromEntries(countFields.map(key=>[key,{raw}]))}];
    for(layout of ['list','grid']){
      const result=render({channel:{channel_id:7,channel_name:'test',enabled:true,models:[],formatted}});
      const tiles=result.children[0].children.children[1].children;
      for(const index of layout==='list'?[0,1,2]:[0]){
        const badge=tiles[index].children[1].children[1];
        if(raw===1000001)assert.equal(badge.children,'+1000001','daily counts remain exact integers');
        else assert.ok(!badge,'zero, missing and invalid counts are hidden');
      }
    }
  }
  for(const rows of [undefined,[],[{channel_id:8,formatted:{request_count:{raw:999}}}]]){
    dailyRows=rows;
    layout='list';
    const result=render({channel:{channel_id:7,channel_name:'test',enabled:true,models:[],formatted}});
    const tiles=result.children[0].children.children[1].children;
    for(const index of [0,1,2])assert.ok(!tiles[index].children[1].children[1]);
  }
  dailyRows=[{channel_id:7,formatted:{total_cost:{raw:4.03}}}];
  layout='list';
  balanceState={balance:'2895.11381014',today_usage:'0'};
  const zero=render({channel:{channel_id:7,channel_name:'test',enabled:true,models:[],formatted}});
  assert.ok(!zero.children[0].children.children[1].children[4].children[1].children[0],'zero usage has no red label');
  for(layout of ['list','grid'])for(const [amount,expected] of [[1274.567,'1274.57'],[0,'0.00'],[1000000.125,'1000000.13']]){
    localCost.raw=amount;
    dailyRows=[{channel_id:7,formatted:{total_cost:{raw:amount/2}}}];
    const result=render({channel:{channel_id:7,channel_name:'test',enabled:true,models:[],formatted}});
    const local=result.children[0].children.children[1].children[layout==='list'?3:1];
    assert.equal(local.children[0].children[1].children,'本地开销');
    const dailyBadge=local.children[1].children[1];
    if(amount>0){
      assert.equal(dailyBadge.className,'text-destructive font-bold tabular-nums octo-today-local-spend');
      assert.equal(dailyBadge.children,`+${(amount/2).toFixed(2)}`);
    }else assert.ok(!dailyBadge,'zero daily spending is hidden');
    assert.ok(dailyQueries.includes(1),'today comes from the one-day channel stats query');
    assert.equal(dailyQueries.at(-1),1);
    const values=local.children[1].children;
    assert.equal(values[2].type,'animated-number');
    assert.equal(values[2].value,expected);
    assert.equal(values[2].grouping,false);
    assert.equal(values[2].updatesOnly,true);
    assert.equal(values[2].page,'channel');
    assert.ok(!values.slice(2).some(value=>value&&value.type==='span'&&value.children),'no currency or compact unit');
  }
  for(layout of ['list','grid'])for(const raw of [undefined,null,NaN,Infinity,-1,0,0.001,4.03,12.345]){
    dailyRows=[{channel_id:8,formatted:{total_cost:{raw:999}}},{channel_id:7,formatted:{total_cost:{raw}}}];
    const result=render({channel:{channel_id:7,channel_name:'test',enabled:true,models:[],formatted}});
    const local=result.children[0].children.children[1].children[layout==='list'?3:1];
    const badge=local.children[1].children[1];
    if(raw===4.03||raw===12.345){assert.equal(badge.children,`+${raw.toFixed(2)}`);assert.equal(badge.style.marginRight,8)}
    else assert.ok(!badge,'missing, invalid or rounded-zero daily amounts are hidden');
  }
  for(layout of ['list','grid'])for(const state of [undefined,{refreshing:true},{error:'balance_network_error'},{balance:'12.34'}]){
    balanceState=state;
    const empty=render({channel:{channel_id:7,channel_name:'test',enabled:true,models:[],formatted}});
    const metric=empty.children[0].children.children[1].children[layout==='list'?4:2];
    assert.ok(!metric.children[1].children[0],`${layout}: missing usage must not render a red placeholder`);
  }
});
