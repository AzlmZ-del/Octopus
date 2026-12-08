import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

test('channel summary and model ranking are sibling columns with summary below the header', () => {
  const start = client.indexOf('return(0,q.jsxs)(`div`,{ref:g');
  const end = client.indexOf('var H$,q,U$', start);
  assert.ok(start > 0 && end > start);
  const render = client.slice(start, end).replace(/}\s*$/, '');
  const node = (type, props) => ({ type, ...props });
  const stub = new Proxy(() => {}, { get: () => stub });
  const root = runInNewContext(`(()=>{${render}})()`, {
    q: { jsx: node, jsxs: node, Fragment: 'fragment' },
    g: {}, e: { channel_name: 'Test channel', models: [] },
    c: false, u: false, m: null, f: false, y: [], v: [], b: [], actions: {type:"actions"},
    n: (value) => value, r: (value) => value, t: stub, a: stub,
    Q1: 'button', Wv: 'svg', Gv: 'svg', cy: 'svg', fy: 'svg',
    uv: 'svg', ry: 'svg', dy: 'svg',
  });
  const grid = root.children[0];
  assert.equal(grid.type, 'div');
  assert.equal(grid.children.length, 2);
  const [summary, models] = grid.children;
  assert.equal(summary.type, 'section');
  assert.equal(models.type, 'section');
  assert.deepEqual(Array.from(summary.children, (child) => child.type), ['div', 'dl']);
  assert.equal(summary.children[0].children.length, 2);
  assert.equal(summary.children[0].children[1].type, "actions");
  assert.equal(models.children[0].children[0].type, 'h4');
  assert.equal(client.includes('octo-probe'), false);
});


test('stats header restores card actions with shared callbacks and delete confirmation', () => {
  const start=client.indexOf('actions:(0,q.jsxs)(`div`,{"data-share-exclude":!0');
  const end=client.indexOf('})},`stats`)',start);
  assert.ok(start>0&&end>start);
  const expression=client.slice(start+'actions:'.length,end);
  const node=(type,props)=>({type,...props});
  const make=(confirm=false,hidden=false)=>{const calls=[];const root=runInNewContext('('+expression+')',{
    q:{jsx:node,jsxs:node,Fragment:'fragment'},Q1:'button',Wv:'hidden',Gv:'eye',cy:'share',fy:'cancel',uv:'confirm',ry:'edit',dy:'delete',
    c:hidden,u:confirm,f:false,statsText:k=>k,e:{channel_id:7},
    l:v=>calls.push(['hidden',v]),p:v=>calls.push(['share',v]),d:v=>calls.push(['confirm',v]),a:v=>calls.push(['edit',v]),setOpen:v=>calls.push(['open',v]),
    channelDelete:{isPending:false,mutate:(id,options)=>{calls.push(['delete',id]);options.onSuccess()}},
  });return{root,calls}};
  function buttons(n){if(!n||typeof n!=='object')return[];if(n.type==='button')return[n];return(Array.isArray(n.children)?n.children:[n.children]).flatMap(buttons)}
  const normal=make();const controls=buttons(normal.root);
  assert.deepEqual(Array.from(controls,b=>b['aria-label']),['hideName','share','edit','delete']);
  controls.forEach(b=>b.onClick());assert.deepEqual(normal.calls,[['hidden',true],['share',true],['edit',true],['open',true],['confirm',true]]);
  const pending=make(true,true),confirmButtons=buttons(pending.root);
  assert.deepEqual(Array.from(confirmButtons,b=>b['aria-label']),['showName','share','cancel','confirmDelete']);
  confirmButtons[3].onClick();assert.deepEqual(pending.calls,[['delete',7],['confirm',false],['open',false]]);
  assert.ok(client.includes('children:(0,m0.jsx)(VWe,{channel:e,hidden:c})}),Jt())'),'share snapshot keeps controls omitted');
});
