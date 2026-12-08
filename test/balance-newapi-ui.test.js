import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
const node=(type,props)=>({type,...props});
function find(tree,predicate){if(!tree||typeof tree!=='object')return; if(predicate(tree))return tree; for(const child of [].concat(tree.children||[])){const result=find(child,predicate);if(result)return result}}
function fixture(name,props){
 const start=client.indexOf('function '+name+'('),end=client.indexOf('\nfunction ',start+1);const slots=[],effects=[],requests=[];let cursor=0;
 const render=runInNewContext(client.slice(start,end)+';'+name,{
  URL,AbortController,window:{setTimeout,clearTimeout},WGe:()=> 'zh_hans',M1:'input',OctopusXingchiLogin:'xingchi',OctopusBalanceAccessToken:'token-settings',p0:{jsx:node,jsxs:node},
  f0:{useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return[slots[i],v=>slots[i]=v]},useId:()=> 'fixture',useRef(initial){const i=cursor++;return slots[i]??={current:initial}},useEffect(fn){effects.push(fn)}},
  an:async(path,init)=>{requests.push({path,init});return{configured:true,available:true}},
  octoBalanceUrl:(base,path)=>new URL(path,base).href,
 });
 return{render(){cursor=0;return render(props)},effects,requests};
}
test('divisor is user editable with default one and survives source changes without secret in config',()=>{
 let state={base_url:'https://relay.example',keys:[],balance_config:{url:'https://api.shihuiapi.com/api/user/self',json_path:'$.data.quota',key_source:'access_token'}};
 const props={channelId:1,get state(){return state},setState:value=>state=value,balanceTokenDraft:{current:null}};
 const f=fixture('OctopusChannelBalance',props);
 let tree=f.render();assert.equal(find(tree,n=>n.id==='fixture-divisor').value,1);
 assert.equal(find(tree,n=>n.id==='fixture-url').value,'https://api.shihuiapi.com/api/user/self');
 find(tree,n=>n.id==='fixture-divisor').onChange({target:{value:'500000'}});
 assert.equal(state.balance_config.divisor,'500000');
 tree=f.render();assert.equal(find(tree,n=>n.id==='fixture-divisor').value,'500000');
 find(tree,n=>n.id==='fixture-divisor').onChange({target:{value:'100'}});
 assert.equal(state.balance_config.divisor,'100');
 assert.equal(find(f.render(),n=>n.type==='token-settings').draftRef,props.balanceTokenDraft);
 assert.equal(JSON.stringify(state).includes('token'),true,'only source discriminator is present');
 assert.equal(Object.hasOwn(state.balance_config,'token'),false);
 for(const value of ['0','-1','','Infinity']){find(f.render(),n=>n.id==='fixture-divisor').onChange({target:{value}});assert.equal(find(f.render(),n=>n.id==='fixture-divisor')['aria-invalid'],true)}
});
test('access token input is a draft only, status never returns a secret and clearing waits for Save',async()=>{
 const draftRef={current:null},f=fixture('OctopusBalanceAccessToken',{channelId:7,draftRef});
 let tree=f.render();assert.equal(find(tree,n=>n.id==='fixture-token').type,'password');assert.equal(find(tree,n=>n.id==='fixture-token').value,'');
 const cleanup=f.effects[0]();await new Promise(r=>setImmediate(r));tree=f.render();
 assert.equal(f.requests.length,1);assert.equal(f.requests[0].init,undefined);
 assert.equal(find(tree,n=>n.id==='fixture-token').value,'');
 find(tree,n=>n.id==='fixture-token').onChange({target:{value:'nap_fixture_secret'}});
 assert.equal(draftRef.current.token,'nap_fixture_secret');assert.equal(f.requests.length,1);
 find(f.render(),n=>n.type==='button').onClick();assert.deepEqual(JSON.parse(JSON.stringify(draftRef.current)),{remove:true});assert.equal(f.requests.length,1);
 cleanup();
});
test('explicit Save sends token before balance query, passes arbitrary divisor and never sends it in balance body',async()=>{
 const a=client.indexOf('function octoRefreshSavedBalance('),b=client.indexOf('function JGe(',a);const calls=[];
 const api=runInNewContext(client.slice(a,b)+';({octoSaveBalanceAccessToken,octoRefreshSavedBalance})',{WGe:()=> 'zh_hans',an:async(path,init)=>{calls.push({path,init})}});
 const channel={id:4,balance_config:{url:'https://api.shihuiapi.com/api/user/self',json_path:'$.data.quota',divisor:100,key_source:'access_token'}},ref={current:{token:'nap_fixture_secret'}};
 await api.octoSaveBalanceAccessToken(channel,ref);assert.equal(ref.current,null);await api.octoRefreshSavedBalance(channel);
 assert.deepEqual(calls.map(c=>c.path),['/api/v1/channel/balance-token','/api/v1/channel/balance']);
 assert.equal(calls[1].init.body.divisor,100);assert.equal(calls[1].init.body.key_source,'access_token');assert.equal(JSON.stringify(calls[1]).includes('nap_fixture_secret'),false);
 const draft={token:'nap_retry'},retryRef={current:draft};
 const fail=runInNewContext(client.slice(a,b)+';octoSaveBalanceAccessToken',{WGe:()=> 'zh_hans',an:async()=>{throw Error('private error')}});
 await assert.rejects(fail(channel,retryRef),/渠道配置已保存/);assert.equal(retryRef.current,draft);
});
