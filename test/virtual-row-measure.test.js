import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
const start=source.indexOf('function octoMeasureVirtualRow('),end=source.indexOf('function C0(',start);
class HTMLElement {}
const measure=runInNewContext(source.slice(start,end)+';octoMeasureVirtualRow',{HTMLElement});
test('observer border-box measurements avoid synchronous layout and preserve integer heights',()=>{
 const row=new HTMLElement();Object.defineProperty(row,'offsetHeight',{get(){throw Error('unexpected layout read')}});
 for(const height of [0,88.2,104.6,250.475]){
  assert.equal(measure(row,{borderBoxSize:[{blockSize:height}]}),Math.round(height));
  assert.equal(measure(row,{borderBoxSize:{blockSize:height}}),Math.round(height));
 }
});
test('initial or unsupported observer entries retain DOM measurement fallback',()=>{
 const row=new HTMLElement();row.offsetHeight=137;
 for(const entry of [undefined,{}, {borderBoxSize:[]},{borderBoxSize:[{blockSize:NaN}]}])assert.equal(measure(row,entry),137);
 assert.equal(measure({getBoundingClientRect:()=>({height:42.5})}),42.5);
});
