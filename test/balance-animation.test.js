import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const client=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8');
const start=client.indexOf('function Rbe('),end=client.indexOf('var CA,wA',start);
const source=client.slice(start,end);
function fixture(initialPage){
  const slots=[],element={textContent:''};let cursor=0,effect,animation,page=initialPage,visible=true,animationCount=0,stateUpdates=0,formatters=0;
  const render=runInNewContext(source+';Rbe',{
    octoUseVisible:()=>visible,_y:selector=>selector({currentPage:page}),isNaN,
    Intl:{NumberFormat:function(...args){formatters++;return new Intl.NumberFormat(...args)}}, 
    CA:{useState(initial){const n=cursor++;if(!(n in slots))slots[n]=initial;return[slots[n],v=>{slots[n]=v;stateUpdates++}]},useRef(initial){const n=cursor++;return slots[n]??={current:initial}},useMemo(fn,deps){const n=cursor++,previous=slots[n];if(!previous||deps.some((value,index)=>value!==previous.deps[index]))slots[n]={deps,value:fn()};return slots[n].value},useEffect(fn){effect=fn}},
    wA:{jsx:(type,props)=>{if(props.ref)props.ref.current=element;return{type,...props}}},Xre:(from,to,options)=>{animationCount++;animation={from,to,options};return{stop(){}}},
  });
  return{render(props){cursor=0;return render(props)},effect(){return effect()},setPage(value){page=value},setVisible(value){visible=value},get animation(){return animation},get animationCount(){return animationCount},get element(){return element},get stateUpdates(){return stateUpdates},get formatters(){return formatters}};
}
test('number animation reuses formatting across frames without changing duration or output',()=>{
  const f=fixture('home');
  f.render({value:'5015.20'});f.effect();
  assert.equal(f.animation.options.duration,.8);
  for(const value of [0,1250.25,4000.1]){
    f.animation.options.onUpdate(value);
    assert.equal(f.element.textContent,value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:true}));
  }
  f.render({value:'5016.20'});assert.equal(f.formatters,1);
  f.render({value:'5016.20',grouping:false});assert.equal(f.formatters,2);
  f.render({value:'5016',grouping:false});assert.equal(f.formatters,3);
});
const channelProps={value:'2777.44',page:'channel',grouping:false,updatesOnly:true};
test('balance enters at current value and animates only subsequent in-page updates',()=>{
  const f=fixture('channel'),props={...channelProps};
  assert.equal(f.render(props).children,'2777.44');f.effect();assert.equal(f.animationCount,0);
  props.value='2776.12';f.render(props);f.effect();assert.equal(f.animation.from,2777.44);assert.equal(f.animation.to,2776.12);assert.equal(f.animation.options.duration,.8);
  const updatesBeforeFrame=f.stateUpdates;f.animation.options.onUpdate(2776.8);assert.equal(f.element.textContent,'2776.80');assert.equal(f.stateUpdates,updatesBeforeFrame,'animation frames update the text node without React state updates');
  f.render(props);assert.equal(f.render(props).children,'2777.44','React render state is committed only at animation completion');
  f.animation.options.onUpdate(2776.12);assert.equal(f.stateUpdates,updatesBeforeFrame+1);assert.equal(f.render(props).children,'2776.12');
  f.effect();assert.equal(f.animationCount,1,'unchanged value does not animate');
});
test('switching pages or visibility never replays balance animation, including hidden updates',()=>{
  const f=fixture('channel'),props={...channelProps};f.render(props);f.effect();
  for(const hiddenUpdate of [false,true]){
    f.setPage('home');f.render(props);f.effect();if(hiddenUpdate)props.value='2500.00';
    f.setPage('channel');assert.equal(f.render(props).children,props.value);f.effect();assert.equal(f.animationCount,0);
  }
  f.setVisible(false);f.render(props);f.effect();props.value='2400.00';f.render(props);f.effect();
  f.setVisible(true);assert.equal(f.render(props).children,'2400.00');f.effect();assert.equal(f.animationCount,0);
  props.value='2399.00';f.render(props);f.effect();assert.equal(f.animation.from,2400);assert.equal(f.animation.to,2399);
});
test('first fetched value and remount are static; red spending and home defaults remain formatted',()=>{
  const f=fixture('channel'),props={...channelProps,value:undefined};assert.equal(f.render(props).children,'-');f.effect();
  props.value='-130.17';assert.equal(f.render(props).children,'-130.17');f.effect();assert.equal(f.animationCount,0);
  const remount=fixture('channel');assert.equal(remount.render(props).children,'-130.17');remount.effect();assert.equal(remount.animationCount,0);
  props.value='-131.00';f.render(props);f.effect();f.animation.options.onUpdate(-131);assert.equal(f.render(props).children,'-131.00');
  const home=fixture('home');home.render({value:'5015'});home.effect();assert.equal(home.animation.from,0);home.animation.options.onUpdate(5015);assert.equal(home.render({value:'5015'}).children,'5,015');
});
