export function groupModelCapabilities(group, member, store) {
  const get=item=>{const c=store.modelConfigGet?.(item.model_name,item.channel_id)?.effective||{};return c.thinkingMode==='none'?{...c,reasoningEfforts:[],defaultEffort:null}:c;};
  if(member)return get(member.item);
  const items=(group.items||[]).filter(i=>i.available);
  const rows=items.map(get),out={};
  for(const key of ['contextWindow','maxInputTokens','maxOutputTokens'])if(rows.length&&rows.every(r=>Number.isSafeInteger(r[key])))out[key]=Math.min(...rows.map(r=>r[key]));
  if(rows.length&&rows.every(r=>Array.isArray(r.reasoningEfforts)))out.reasoningEfforts=rows[0].reasoningEfforts.filter(id=>rows.every(r=>r.reasoningEfforts.includes(id)));
  if(rows.length&&rows[0].defaultEffort&&rows.every(r=>r.defaultEffort===rows[0].defaultEffort)&&out.reasoningEfforts?.includes(rows[0].defaultEffort))out.defaultEffort=rows[0].defaultEffort;
  if(rows.length&&rows.every(r=>r.defaultMaxTokens===rows[0].defaultMaxTokens)&&rows[0].defaultMaxTokens)out.defaultMaxTokens=rows[0].defaultMaxTokens;
  return out;
}
export function capabilitiesForMode(c={},nonStream=false) {
  if(!nonStream||!c.maxOutputTokensNonStreaming)return c;
  const maxOutputTokens=c.maxOutputTokens?Math.min(c.maxOutputTokens,c.maxOutputTokensNonStreaming):c.maxOutputTokensNonStreaming;
  return {...c,maxOutputTokens,...(c.defaultMaxTokens?{defaultMaxTokens:Math.min(c.defaultMaxTokens,maxOutputTokens)}:{})};
}
export function applyModelRequestCapabilities(options,c={}) {
  const out={...options};
  if(out.reasoningEffort===undefined&&c.defaultEffort)out.reasoningEffort=c.defaultEffort;
  if(out.reasoningEffort!==undefined&&Array.isArray(c.reasoningEfforts)&&!c.reasoningEfforts.includes(out.reasoningEffort))throw Object.assign(new Error(`模型不支持推理等级 ${out.reasoningEffort}`),{code:'INVALID_REQUEST'});
  if(c.thinkingMode==='none')delete out.reasoningEffort;
  if(out.maxTokens===undefined&&c.defaultMaxTokens)out.maxTokens=c.defaultMaxTokens;
  if(out.maxTokens!==undefined&&c.maxOutputTokens&&out.maxTokens>c.maxOutputTokens)throw Object.assign(new Error(`输出限制 ${out.maxTokens} 超过模型上限 ${c.maxOutputTokens}`),{code:'INVALID_REQUEST'});
  return out;
}
export function applyWireCapabilities(body,protocol,options,c={},strip=false) {
  const effort=options.reasoningEffort;
  const off=effort==='off'||effort==='none';
  if(strip||c.thinkingMode==='none'){delete body.reasoning;delete body.reasoning_effort;delete body.thinking;if(body.output_config){delete body.output_config.effort;if(!Object.keys(body.output_config).length)delete body.output_config;}return body;}
  const mapped=Object.hasOwn(c.effortMap||{},effort)?c.effortMap[effort]:effort;
  if(mapped===null){delete body.reasoning;delete body.reasoning_effort;delete body.thinking;if(body.output_config)delete body.output_config.effort;return body;}
  if(protocol===8&&effort!==undefined){
    delete body.thinking;
    if(off){body.thinking={type:'disabled'};if(body.output_config)delete body.output_config.effort;}
    else if(c.thinkingMode==='adaptive'||c.thinkingMode==='effort'||c.thinkingMode==='deepseek'){
      if(c.thinkingMode!=='effort')body.thinking={type:c.thinkingMode==='deepseek'?'enabled':'adaptive'};
      if(mapped!==null)body.output_config={...body.output_config,effort:mapped};
    }else{
      const budgets={minimal:1024,low:2048,medium:8192,high:16384,xhigh:32768,max:65536};
      let budget=typeof mapped==='number'?mapped:budgets[effort];
      if(!Number.isSafeInteger(budget)||budget<1024)throw new Error('该等级需要配置至少 1024 tokens 的推理预算');
      if(c.maxOutputTokens)body.max_tokens=Math.min(body.max_tokens,c.maxOutputTokens);
      if(body.max_tokens<=budget)budget=body.max_tokens-1;
      if(budget<1024)throw new Error('输出限制过小，无法容纳推理预算');
      body.thinking={type:'enabled',budget_tokens:budget};
    }
  }else if(effort!==undefined){
    const value=off?'none':mapped;
    if(protocol===4){delete body.reasoning;if(value!==null)body.reasoning={effort:value};}
    else {delete body.reasoning_effort;if(value!==null)body.reasoning_effort=value;if(c.thinkingMode==='deepseek')body.thinking={type:off?'disabled':'enabled'};}
  }
  return body;
}
