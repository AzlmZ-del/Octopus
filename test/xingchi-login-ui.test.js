import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
const begin=client.indexOf('function OctopusXingchiLogin('),end=client.indexOf('function OctopusChannelBalance(',begin);
const source=client.slice(begin,end);

test('login UI opens only on explicit click and contains no token input or check-in action',async()=>{
  const slots=[],effects=[],requests=[];let cursor=0;
  const node=(type,props)=>({type,...props});
  const render=runInNewContext(source+';OctopusXingchiLogin',{
    URL,WGe:()=> 'zh_hans',p0:{jsx:node,jsxs:node},window:{setTimeout,clearTimeout},
    f0:{useState(value){const n=cursor++;if(!(n in slots))slots[n]=value;return[slots[n],v=>slots[n]=typeof v==='function'?v(slots[n]):v]},useRef(value){const n=cursor++;return slots[n]??={current:value}},useEffect(fn){effects.push(fn)}},
    async an(path,options){requests.push({path,options});return{available:true,configured:false,phase:options?'waiting':'idle'}},
  });
  function tree(props={channelId:1,baseUrl:'https://api.xingchiapi.com'}){cursor=0;return render(props)}
  function find(n,type){if(!n||typeof n!=='object')return;if(n.type===type)return n;for(const child of Array.isArray(n.children)?n.children:[n.children]){const result=find(child,type);if(result)return result}}
  assert.equal(tree({channelId:1,baseUrl:'https://other.invalid'}),null);
  assert.equal(requests.length,0);const initial=tree();assert.equal(find(initial,'input'),undefined);
  await find(initial,'button').onClick();assert.equal(requests.length,1);assert.equal(requests[0].options.body.action,'start');
  assert.equal(find(tree(),'button').children,'取消登录');
  await find(tree(),'button').onClick();assert.equal(requests[1].options.body.action,'cancel');
  assert.equal(source.includes('/checkin'),false);assert.equal(source.includes('localStorage'),false);
});
