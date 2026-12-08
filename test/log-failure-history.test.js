import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
const a=client.indexOf('function g2e('),b=client.indexOf('function OctopusLogModal(',a);
const node=(type,props)=>({type,...props});
const render=runInNewContext(client.slice(a,b)+';g2e',{
 $g:()=>key=>key,I9:{useState:v=>[v===false?true:v,()=>{}],useEffect(){}},
 a1e:()=>({data:''}),o1e:()=>({data:'response'}),gGe:()=>({data:null}),B1:()=>({}),r1e:()=>({}),Q6:()=>({Icon:'icon',className:'',color:'#000'}),
 t1e:log=>log.retry_errors||[],formatOctopusError:error=>({title:error,raw:error}),G:(...v)=>v.join(' '),WGe:()=> 'zh_hans',
 $:{jsx:node,jsxs:node},D$:'dialog',FWe:'close',k$:'heading',A$:'content',u$:'tabs',d$:'tab-list',f$:'tab',r8:'badge',L9:{},Xv:'spinner',ly:'cancel-icon',K_:'done',h2e:'footer',l2e:'history',F9:'body',u2e:'attempt',m2e:()=>'',window:{setTimeout,clearTimeout,matchMedia:()=>({matches:true})},
});
function find(tree,predicate){if(!tree||typeof tree!=='object')return; if(predicate(tree))return tree;for(const child of [].concat(tree.children||[])){const value=find(child,predicate);if(value)return value}}
test('failure history follows error content inside one scroll region without a short bottom viewport',()=>{
 const failures=[{round:1,error:'timeout'}];
 for(const status of ['failed','canceled','success','running']){
  const tree=render({log:{id:1,status,error:'timeout',model:'test',round:2,usage:{completion_tokens:0,prompt_tokens:0},retry_errors:failures},now:0});
  const scroll=find(tree,n=>n['data-octo-log-response-scroll']);assert.ok(scroll,status);
  assert.equal(scroll.children.length,2);assert.equal(scroll.children[1].type,'history');assert.equal(scroll.children[1].errors,failures);
  assert.equal(scroll.children[1].active,status==='running');
  assert.ok(!find(tree,n=>n.className?.includes('max-h-40')),'history must not have its own 160px viewport');
  assert.ok(find(tree,n=>n.type==='footer'),'request footer retained');
 }
});
