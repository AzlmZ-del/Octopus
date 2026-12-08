import { fieldSource, mergeCatalogRecord } from './catalog-provenance.js';

export const CAPABILITY_FIELDS = ['contextWindow','maxInputTokens','maxOutputTokens','maxOutputTokensNonStreaming','defaultMaxTokens','reasoningEfforts','defaultEffort','thinkingMode','effortMap'];
export function normalizeCapabilities(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('模型参数必须是对象');
  const out = {};
  for (const key of CAPABILITY_FIELDS) {
    const v = value[key];
    if (v === undefined || (v === null && key !== 'defaultEffort')) continue;
    if (['contextWindow','maxInputTokens','maxOutputTokens','maxOutputTokensNonStreaming','defaultMaxTokens'].includes(key)) {
      if (!Number.isSafeInteger(v) || v <= 0) throw new Error(`${key} 必须为正整数`);
      out[key] = v;
    } else if (key === 'reasoningEfforts') {
      if (!Array.isArray(v) || v.some(x => typeof x !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(x))) throw new Error('推理等级格式无效');
      out[key] = [...new Set(v)];
    } else if (key === 'defaultEffort') {
      if (v !== null && (typeof v !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(v))) throw new Error('默认推理等级格式无效');
      out[key] = v;
    } else if (key === 'thinkingMode') {
      if (!['effort','budget','adaptive','none','deepseek'].includes(v)) throw new Error('推理参数模式无效');
      out[key] = v;
    } else {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('等级映射必须为对象');
      out[key] = {};
      for (const [id, target] of Object.entries(v)) {
        if (!/^[a-z][a-z0-9_-]{0,39}$/.test(id) || !(target === null || typeof target === 'string' || (Number.isSafeInteger(target) && target >= 0))) throw new Error('等级映射值必须为字符串、非负整数或 null');
        Object.defineProperty(out[key], id, {value:target,enumerable:true,configurable:true,writable:true});
      }
    }
  }
  return out;
}
export function validateEffective(c) {
  if (c.defaultEffort && c.reasoningEfforts && !c.reasoningEfforts.includes(c.defaultEffort)) throw new Error('默认推理等级不在支持的等级中');
  if (c.defaultMaxTokens && c.maxOutputTokens && c.defaultMaxTokens > c.maxOutputTokens) throw new Error('默认输出限制不能超过最大输出上限');
  return c;
}
export function extractModelCapabilities(m = {}) {
  const c = {};
  const positive = (key, ...values) => { const n=values.find(v => Number.isSafeInteger(v) && v>0); if(n)c[key]=n; };
  positive('contextWindow',m.context_window,m.context_length,m.contextWindow);
  positive('maxInputTokens',m.max_input_tokens,m.inputTokenLimit);
  positive('maxOutputTokens',m.max_output_tokens,m.max_tokens,m.outputTokenLimit,m.top_provider?.max_completion_tokens);
  const levels = m.effort?.supported_levels ?? m.reasoning?.supported_levels ?? m.reasoningEfforts;
  if (Array.isArray(levels)) c.reasoningEfforts=levels;
  if(m.effort?.default_level)c.defaultEffort=m.effort.default_level;
  const caps=m.capabilities;
  if(caps?.effort){ c.reasoningEfforts=Object.entries(caps.effort).filter(([k,v])=>k!=='supported'&&v?.supported===true).map(([k])=>k);c.thinkingMode='effort'; }
  if(caps?.thinking?.supported===false || m.thinking===false)c.reasoningEfforts=[];
  if(caps?.thinking?.types?.adaptive?.supported)c.thinkingMode='adaptive';
  else if(caps?.thinking?.types?.enabled?.supported&&!c.thinkingMode)c.thinkingMode='budget';
  if(m.effort?.supported_levels)c.thinkingMode='deepseek';
  return normalizeCapabilities(c);
}
const OFFICIAL_VENDOR_FAMILIES = {
  openai: ['gpt', 'o1', 'o3', 'o4', 'chatgpt'],
  anthropic: ['claude'],
  google: ['gemini', 'gemma', 'lyria', 'veo'],
  deepseek: ['deepseek'],
  xai: ['grok'],
  alibaba: ['qwen', 'qvq'],
  zhipuai: ['glm'],
  minimax: ['minimax'],
  moonshotai: ['kimi', 'moonshot'],
  v0: ['v0'],
  xiaomi: ['mimo'],
  tencent: ['hy', 'hunyuan'],
  'tencent-tokenhub': ['hy', 'hunyuan'],
  'tencent-token-plan': ['hy', 'hunyuan'],
  mistral: ['mistral', 'ministral', 'codestral', 'pixtral', 'magistral'],
  meta: ['llama', 'muse'],
  cohere: ['command'],
  stepfun: ['step'],
};
function normalizeModelSlug(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^([a-z0-9_-]+\/)+/, '')
    .replace(/[@:][a-z0-9._-]+$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
export function isOfficialCatalogEntry(record) {
  if (!record || typeof record !== 'object') return false;
  const provider = String(record.provider || '').toLowerCase();
  const id = String(record.id || '').toLowerCase();
  const canonical = String(record.canonical_model_id || '').toLowerCase();
  if (canonical && canonical === `${provider}/${id}`) return true;
  if (!record.capabilities || Object.keys(record.capabilities).length === 0) return false;
  const families = OFFICIAL_VENDOR_FAMILIES[provider];
  if (!families) return false;
  const check = String(record.family || id).toLowerCase();
  return families.some(prefix => check.startsWith(prefix));
}
function pickOfficialMatch(records, bare, bareSlug) {
  const official = records.filter(isOfficialCatalogEntry);
  if (!official.length) return null;
  if (official.length === 1) return official[0];
  const exactId = official.filter(r => {
    const rid = String(r.id || '').toLowerCase();
    return rid === bare || (bareSlug && normalizeModelSlug(rid) === bareSlug);
  });
  if (exactId.length === 1) return exactId[0];
  const pool = exactId.length ? exactId : official;
  const signatures = new Set(pool.map(r => JSON.stringify(r.capabilities || {})));
  return signatures.size === 1 ? pool[0] : null;
}
function sortCandidates(records) {
  return [...records].sort((a, b) =>
    Number(isOfficialCatalogEntry(b)) - Number(isOfficialCatalogEntry(a)) ||
    `${a.provider}/${a.id}`.localeCompare(`${b.provider}/${b.id}`),
  );
}
const catalogIndexCache = new WeakMap();
function getCatalogIndex(catalog) {
  let idx = catalogIndexCache.get(catalog);
  if (idx) return idx;
  const byQualified = new Map();
  const byExactId = new Map();
  const bySlug = new Map();
  const push = (map, k, r) => {
    if (!k) return;
    let list = map.get(k);
    if (!list) {
      list = [];
      map.set(k, list);
    }
    list.push(r);
  };
  for (const r of catalog) {
    const provider = String(r.provider || '').toLowerCase();
    const rid = String(r.id || '').toLowerCase();
    const qk = `${provider}/${rid}`;
    if (!byQualified.has(qk)) byQualified.set(qk, r);
    push(byExactId, rid, r);
    const seen = new Set();
    const addKey = (k) => {
      if (!k || seen.has(k)) return;
      seen.add(k);
      push(bySlug, k, r);
    };
    addKey(rid);
    addKey(normalizeModelSlug(rid));
    if (Array.isArray(r.aliases)) {
      for (const a of r.aliases) {
        const al = String(a || '').toLowerCase();
        addKey(al);
        addKey(normalizeModelSlug(al));
      }
    }
  }
  idx = { byQualified, byExactId, bySlug };
  catalogIndexCache.set(catalog, idx);
  return idx;
}
export function matchCatalog(name, catalog) {
  const key=String(name).trim().toLowerCase();
  const idx=getCatalogIndex(catalog);
  const qualified=idx.byQualified.get(key);
  if(qualified)return {record:qualified,status:'matched',candidates:[qualified]};
  const bare=key.slice(key.lastIndexOf('/')+1);
  const bareSlug=normalizeModelSlug(bare);
  const exact=idx.byExactId.get(key)||[];
  if(exact.length===1)return {record:exact[0],status:'matched',candidates:exact};
  const exactOfficial=pickOfficialMatch(exact,bare,bareSlug);
  if(exactOfficial)return {record:exactOfficial,status:'matched',candidates:sortCandidates(exact)};
  const aliasSet=new Set([...(idx.bySlug.get(key)||[]),...(idx.bySlug.get(bare)||[]),...(bareSlug?idx.bySlug.get(bareSlug)||[]:[])]);
  const alias=[...aliasSet];
  if(alias.length===1)return {record:alias[0],status:'matched',candidates:alias};
  const aliasOfficial=pickOfficialMatch(alias,bare,bareSlug);
  if(aliasOfficial)return {record:aliasOfficial,status:'matched',candidates:sortCandidates(alias)};
  const candidates=sortCandidates(alias.length?alias:catalog.filter(r=>bare.includes(r.id.toLowerCase())||r.id.toLowerCase().includes(bare)));
  return {record:null,status:candidates.length?'pending':'unknown',candidates:candidates.slice(0,30)};
}
export function createModelCapabilitiesStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS model_capability_configs (name TEXT NOT NULL, channel_id INTEGER NOT NULL DEFAULT 0, official_model TEXT, overrides TEXT NOT NULL DEFAULT '{}', automatic TEXT NOT NULL DEFAULT '{}', source TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '', PRIMARY KEY(name,channel_id));
    CREATE TABLE IF NOT EXISTS model_capability_catalog (key TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS delete_channel_capabilities AFTER DELETE ON channels BEGIN DELETE FROM model_capability_configs WHERE channel_id=OLD.id; END;`);
  const columns=db.prepare('PRAGMA table_info(model_capability_configs)').all();
  for(const [column,sql] of [['automatic_updated_at',"ALTER TABLE model_capability_configs ADD COLUMN automatic_updated_at TEXT NOT NULL DEFAULT ''"],['automatic_source',"ALTER TABLE model_capability_configs ADD COLUMN automatic_source TEXT NOT NULL DEFAULT ''"],['automatic_model',"ALTER TABLE model_capability_configs ADD COLUMN automatic_model TEXT NOT NULL DEFAULT ''"],['automatic_signature',"ALTER TABLE model_capability_configs ADD COLUMN automatic_signature TEXT NOT NULL DEFAULT ''"]])if(!columns.some(c=>c.name===column))db.exec(sql);
  const parse=s=>JSON.parse(s||'{}');
  const cleanName=n=>{n=String(n||'').trim().toLowerCase();if(!n||n.length>300)throw new Error('模型名称无效');return n;};
  const scope=id=>{id=Number(id||0);if(!Number.isSafeInteger(id)||id<0)throw new Error('渠道编号无效');return id;};
  let cachedCatalog=null;
  function getFullCatalog(){
    if(!cachedCatalog)cachedCatalog=db.prepare('SELECT data FROM model_capability_catalog ORDER BY key').all().map(r=>parse(r.data));
    return cachedCatalog;
  }
  function modelCatalogList(query=''){const all=getFullCatalog(),q=String(query).toLowerCase();return q?all.filter(r=>`${r.provider}/${r.id} ${r.name||''}`.toLowerCase().includes(q)):all;}
  function modelCatalogUpsert(records){
    const sql=db.prepare('INSERT INTO model_capability_catalog(key,data) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data');
    const inTransaction=db.isTransaction;
    if(!inTransaction)db.exec('BEGIN IMMEDIATE');
    try{for(const r of records){
      if(typeof r.id!=='string'||!r.id||typeof r.provider!=='string'||!r.provider)throw new Error('目录模型缺少标识');
      const previous=db.prepare('SELECT data FROM model_capability_catalog WHERE key=?').get(r.provider+'/'+r.id);
      const row=mergeCatalogRecord(previous?parse(previous.data):null,{...r,capabilities:normalizeCapabilities(r.capabilities),updated_at:r.updated_at||new Date().toISOString()});
      sql.run(r.provider+'/'+r.id,JSON.stringify(row));
    }if(!inTransaction)db.exec('COMMIT');}catch(error){if(!inTransaction)db.exec('ROLLBACK');throw error;}
    cachedCatalog=null;
    return records.length;
  }
  function raw(name,id){return db.prepare('SELECT * FROM model_capability_configs WHERE name=? AND channel_id=?').get(name,id);}
  function globalMapping(name){return raw(name,0)?.official_model||null;}
  function modelConfigGetFromCatalog(name,channelId,catalog){
    name=cleanName(name);channelId=scope(channelId);
    const local=channelId?raw(name,channelId):null;
    const global=raw(name,0);
    const mapping=(local&&local.official_model!==null?local.official_model:global?.official_model)||null;
    const official=mapping||null;
    const matched=official?{record:catalog.find(r=>`${r.provider}/${r.id}`===official)||null,status:'manual',candidates:[]}:matchCatalog(name,catalog);
    const effective={},automatic={},sources={},automaticSources={};
    const apply=(target,sourceMap,values,label,at)=>{for(const [k,v]of Object.entries(values)){target[k]=v;sourceMap[k]={source:label,updated_at:at||null};}};
    if(matched.record)for(const [key,value]of Object.entries(matched.record.capabilities)){automatic[key]=value;automaticSources[key]=fieldSource(matched.record,key);}
    const matchedId=matched.record?`${matched.record.provider}/${matched.record.id}`:'';
    const automaticSignature=matchedId+'|'+JSON.stringify(matched.record?.capabilities||{});
    const discoveryMatches=Boolean(local?.automatic_signature&&local?.automatic_model===matchedId);
    if(discoveryMatches){
      const discovered=normalizeCapabilities(parse(local?.automatic));
      for(const [key,value]of Object.entries(discovered)){
        automatic[key]=value;automaticSources[key]={source:local?.automatic_source||'渠道发现',source_type:'channel',updated_at:local?.automatic_updated_at||local?.updated_at||null};
      }
    }
    if(matched.record && automatic.thinkingMode!=='none' && automatic.reasoningEfforts?.includes('high')){
      automatic.defaultEffort='high';
      automaticSources.defaultEffort={source:'已匹配模型默认使用 High',source_type:'policy',updated_at:null};
    }
    Object.assign(effective,automatic);Object.assign(sources,automaticSources);
    if(global)apply(effective,sources,normalizeCapabilities(parse(global.overrides)),'模型通用手动设置',global.updated_at);
    if(channelId&&local)apply(effective,sources,normalizeCapabilities(parse(local.overrides)),'当前渠道手动覆盖',local.updated_at);
    const warnings=[];
    if(effective.defaultEffort&&effective.reasoningEfforts&&!effective.reasoningEfforts.includes(effective.defaultEffort)){warnings.push('原默认推理等级不再受支持，已改为跟随服务端');delete effective.defaultEffort;}
    if(effective.defaultMaxTokens&&effective.maxOutputTokens&&effective.defaultMaxTokens>effective.maxOutputTokens){warnings.push('默认输出超过渠道上限，已按上限限制');effective.defaultMaxTokens=effective.maxOutputTokens;}
    return {name,channel_id:channelId,official_model:official??(matched.record?`${matched.record.provider}/${matched.record.id}`:null),official_name:matched.record?.name||null,match_status:matched.record?matched.status:matched.status==='manual'?'pending':matched.status,automatic,automatic_sources:automaticSources,overrides:normalizeCapabilities(parse(local?.overrides)),effective,sources,warnings,updated_at:local?.updated_at||matched.record?.updated_at||null,candidates:matched.candidates.map(r=>({key:`${r.provider}/${r.id}`,name:r.name||r.id,official:isOfficialCatalogEntry(r)})),channels:db.prepare('SELECT DISTINCT c.id,c.name FROM channel_models m JOIN channels c ON c.id=m.channel_id WHERE LOWER(m.name)=? ORDER BY c.name').all(name)};
  }
  function modelConfigGet(name,channelId=0){return modelConfigGetFromCatalog(name,channelId,modelCatalogList());}
  function modelConfigSave(input){
    const name=cleanName(input.name),id=scope(input.channel_id);
    if(id&&!db.prepare('SELECT id FROM channels WHERE id=?').get(id))throw new Error('渠道不存在');
    const prev=raw(name,id);
    const overrides=normalizeCapabilities(input.overrides??parse(prev?.overrides));
    const official=input.official_model===undefined?(prev?.official_model??null):(input.official_model||null);
    if(official&&!modelCatalogList().some(r=>`${r.provider}/${r.id}`===official))throw new Error('请选择目录中的模型');
    const selected=official??(id?globalMapping(name):null);
    const catalog=modelCatalogList();
    const record=official?catalog.find(r=>r.provider+'/'+r.id===official):matchCatalog(name,catalog).record;
    const incomingAutomaticModel=record?`${record.provider}/${record.id}`:'';
    const incomingAutomaticSignature=incomingAutomaticModel+'|'+JSON.stringify(record?.capabilities||{});
    const keepDiscovery=Boolean(prev?.automatic_signature&&prev.automatic_model===incomingAutomaticModel);
    const inherited={...(record?.capabilities||{}),...(keepDiscovery?normalizeCapabilities(parse(prev.automatic)):{})};
    const common=id?modelConfigGet(name,0).overrides:{};
    const prospective={...inherited,...common,...overrides};
    const officialChanged=input.official_model!==undefined&&official!==(prev?.official_model??null);
    const changesConstraints=Object.keys(overrides).some(key=>['defaultEffort','defaultMaxTokens','reasoningEfforts','maxOutputTokens'].includes(key));
    if(changesConstraints)validateEffective(prospective);
    const existingAutomatic=prev?.automatic?normalizeCapabilities(parse(prev.automatic)):{};
    const storedAutomatic=keepDiscovery?existingAutomatic:{};
    const discoverySource=keepDiscovery?prev?.automatic_source||'':'';
    const discoveryTime=keepDiscovery?prev?.automatic_updated_at||'':'';
    db.prepare('INSERT INTO model_capability_configs(name,channel_id,official_model,overrides,automatic,automatic_source,automatic_model,automatic_signature,updated_at,automatic_updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(name,channel_id) DO UPDATE SET official_model=excluded.official_model,overrides=excluded.overrides,automatic=excluded.automatic,automatic_source=excluded.automatic_source,automatic_model=excluded.automatic_model,automatic_signature=excluded.automatic_signature,updated_at=excluded.updated_at,automatic_updated_at=excluded.automatic_updated_at').run(name,id,selected,JSON.stringify(overrides),JSON.stringify(storedAutomatic),discoverySource,keepDiscovery?prev?.automatic_model||incomingAutomaticModel:incomingAutomaticModel,incomingAutomaticSignature,new Date().toISOString(),discoveryTime);
    return modelConfigGet(name,id);
  }
  function modelDiscoveryList(channelId){const id=scope(channelId);return db.prepare('SELECT name,automatic,automatic_source,automatic_updated_at FROM model_capability_configs WHERE channel_id=? ORDER BY name').all(id).map(r=>({name:r.name,metadata:normalizeCapabilities(parse(r.automatic)),metadata_source:r.automatic_source,updated_at:r.automatic_updated_at}));}
  function modelDiscoverySave(channelId,models){
    const id=scope(channelId);if(!id)return;
    if(!db.prepare('SELECT id FROM channels WHERE id=?').get(id))throw new Error('渠道不存在');
    const catalog=modelCatalogList();
    const sql=db.prepare('INSERT INTO model_capability_configs(name,channel_id,automatic,automatic_source,automatic_model,automatic_signature,updated_at,automatic_updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(name,channel_id) DO UPDATE SET automatic=excluded.automatic,automatic_source=excluded.automatic_source,automatic_model=excluded.automatic_model,automatic_signature=excluded.automatic_signature,automatic_updated_at=excluded.automatic_updated_at');
    for(const m of models){
      const modelName=cleanName(m.name),incomingCaps=normalizeCapabilities(m.metadata||{}),prev=raw(modelName,id);
      const incoming=Date.parse(m.updated_at||''),at=Number.isFinite(incoming)?new Date(incoming).toISOString():new Date().toISOString();
      if(Number.isFinite(incoming)&&prev?.automatic_updated_at&&at<=prev.automatic_updated_at)continue;
      const mapping=(prev&&prev.official_model!==null?prev.official_model:raw(modelName,0)?.official_model)||null;
      const record=mapping?catalog.find(r=>`${r.provider}/${r.id}`===mapping):matchCatalog(modelName,catalog).record;
      const automaticModel=record?`${record.provider}/${record.id}`:'';
      const automaticSignature=automaticModel+'|'+JSON.stringify(record?.capabilities||{});
      const sameTarget=Boolean(prev?.automatic_signature&&prev.automatic_model===automaticModel);
      const previousCaps=sameTarget?normalizeCapabilities(parse(prev.automatic)):{};
      const caps={...previousCaps,...incomingCaps};
      sql.run(modelName,id,JSON.stringify(caps),m.metadata_source||prev?.automatic_source||'渠道模型接口',automaticModel,automaticSignature,prev?.updated_at||at,at);
    }
  }
  function modelConfigList(){
    const catalog=modelCatalogList();
    const prices=new Map(db.prepare('SELECT LOWER(name) AS key, input, output, cache_read, cache_write FROM llm_infos').all().map(r=>[r.key,{input:r.input,output:r.output,cache_read:r.cache_read,cache_write:r.cache_write}]));
    const names=db.prepare('SELECT LOWER(name) AS name FROM channel_models UNION SELECT LOWER(name) FROM llm_infos UNION SELECT name FROM model_capability_configs ORDER BY name').all();
    return names.map(r=>({...modelConfigGetFromCatalog(r.name,0,catalog),price:prices.get(r.name)||null}));
  }
  function modelCapabilitiesExport(){return {configs:db.prepare('SELECT * FROM model_capability_configs').all(),catalog:modelCatalogList()};}
  function modelCapabilitiesImport(data){if(!data)return;modelCatalogUpsert(data.catalog||[]);for(const r of data.configs||[]){const name=cleanName(r.name),id=scope(r.channel_id);if(id&&!db.prepare('SELECT id FROM channels WHERE id=?').get(id))continue;db.prepare('INSERT INTO model_capability_configs(name,channel_id,official_model,overrides,automatic,source,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(name,channel_id) DO UPDATE SET official_model=excluded.official_model,overrides=excluded.overrides,automatic=excluded.automatic,source=excluded.source,updated_at=excluded.updated_at').run(name,id,r.official_model||null,JSON.stringify(normalizeCapabilities(parse(r.overrides))),JSON.stringify(normalizeCapabilities(parse(r.automatic))),String(r.source||''),String(r.updated_at||''));db.prepare('UPDATE model_capability_configs SET automatic_updated_at=?, automatic_source=?, automatic_model=?, automatic_signature=? WHERE name=? AND channel_id=?').run(String(r.automatic_updated_at||r.updated_at||''),String(r.automatic_source||''),String(r.automatic_model||''),String(r.automatic_signature||''),name,id);}}
  if(!modelCatalogList().length)modelCatalogUpsert([{provider:'openai',id:'gpt-5.2',name:'GPT-5.2',capabilities:{contextWindow:400000,maxOutputTokens:128000,reasoningEfforts:['none','low','medium','high','xhigh'],defaultEffort:'none',thinkingMode:'effort'},sourceType:'official',source:'https://developers.openai.com/api/docs/models/gpt-5.2'}]);
  return {modelConfigGet,modelConfigSave,modelConfigList,modelDiscoverySave,modelDiscoveryList,modelCatalogList,modelCatalogUpsert,modelCapabilitiesExport,modelCapabilitiesImport};
}
