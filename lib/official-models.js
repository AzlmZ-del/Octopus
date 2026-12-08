const DOCS_ROOT = 'https://aistudio.google.com/docs';
export const LONG_DECODE_URL = `${DOCS_ROOT}/long-decode.md`;
const MODELS = Object.freeze(['carbon', 'argon', 'neon', 'hydrogen'].map(suffix => Object.freeze({
  id: `gemini-4-${suffix}`,
  name: `Gemini 4 ${suffix[0].toUpperCase()}${suffix.slice(1)}`,
  url: `${DOCS_ROOT}/models/gemini-4-${suffix}.md`,
})));
export const OFFICIAL_MODEL_URLS = Object.freeze([LONG_DECODE_URL, ...MODELS.map(model => model.url)]);

function prose(text) {
  // Examples and agent-context quotes are not specification evidence.
  let fence = null;
  return text.split(/\r?\n/).filter(line => {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      return false;
    }
    return !fence && !/^\s*>/.test(line);
  }).join('\n');
}

function positiveInteger(value) {
  if (!/^(?:[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/.test(value)) return null;
  const n = Number(value.replaceAll(',', ''));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function modelIds(text) {
  const ids = [...text.matchAll(/`(gemini-4-[a-z]+)`/g)].map(match => match[1]);
  const rest = text.replace(/`gemini-4-[a-z]+`/g, '').replace(/\band\b|[,\s]/g, '');
  return !rest && ids.length && new Set(ids).size === ids.length ? ids : [];
}

function parseLongDecode(text, warnings) {
  const source = LONG_DECODE_URL;
  const fail = message => { warnings.push(`${source}: ${message}`); return null; };
  if (!/^# Long decode\s*$/m.test(text)) return fail('未识别官方 long decode 标题，跳过输出规格');
  const flat = text.replace(/\s+/g, ' ');
  const family = flat.match(/By default, Gemini 4 models \(([^)]+)\) generate up to \d+K tokens \([\d,]+\) of thinking and output per response\./);
  const ids = family ? modelIds(family[1]) : [];
  if (ids.length !== MODELS.length || MODELS.some(model => !ids.includes(model.id))) {
    return fail('缺少完整模型身份声明，跳过输出规格');
  }
  // Match the scoped per-hop clause, never the continuation total or code samples.
  const pattern = /long decode splits generation into sequential hops that continue from where the previous hop stopped: up to (\d+)K tokens \(([\d,]+)\) per hop on background calls, streaming calls, and non-streaming calls on ([^.]+?), or up to (\d+)K tokens \(([\d,]+)\) per non-streaming hop on ([^.]+)\./g;
  const matches = [...flat.matchAll(pattern)];
  if (!matches.length) return fail('未识别带明确数字的每段输出规格');
  const parsed = [];
  for (const match of matches) {
    const streaming = positiveInteger(match[2]);
    const lower = positiveInteger(match[5]);
    const fullIds = modelIds(match[3]);
    const lowerIds = modelIds(match[6]);
    const grouped = [...fullIds, ...lowerIds];
    if (!streaming || !lower || streaming !== Number(match[1]) * 1024 || lower !== Number(match[4]) * 1024 ||
        lower > streaming || !fullIds.length || !lowerIds.length || grouped.length !== ids.length ||
        new Set(grouped).size !== ids.length || grouped.some(id => !ids.includes(id))) {
      return fail('每段数字或适用模型不明确，跳过输出规格');
    }
    parsed.push(Object.fromEntries(ids.map(id => [id, {
      maxOutputTokens: streaming,
      maxOutputTokensNonStreaming: lowerIds.includes(id) ? lower : streaming,
    }])));
  }
  if (new Set(parsed.map(value => JSON.stringify(value))).size !== 1) {
    return fail('每段输出规格冲突，跳过输出规格');
  }
  return parsed[0];
}

function parseContext(text, model, warnings) {
  const flat = text.replace(/\s+/g, ' ');
  const matches = [...flat.matchAll(/\*\*Context window \(unified input and output token limit\)\*\*\s+([\d,]+)(?=\s|$)/g)];
  const values = matches.map(match => positiveInteger(match[1]));
  if (!values.length || values.some(value => !value) || new Set(values).size !== 1) {
    warnings.push(`${model.url}: 统一上下文窗口缺失、无效或冲突`);
    return null;
  }
  return values[0];
}

/** Fetch only fixed public documentation URLs; the caller owns transport and timeouts. */
export async function fetchOfficialModelRecords({ fetchText, now = Date.now } = {}) {
  if (typeof fetchText !== 'function') throw new TypeError('fetchText 必须为函数');
  const updatedAt = new Date(typeof now === 'function' ? now() : now).toISOString();
  const warnings = [];
  const results = await Promise.allSettled(OFFICIAL_MODEL_URLS.map(async url => {
    const text = await fetchText(url);
    if (typeof text !== 'string' || !text.trim()) throw new Error('官方正文为空或不是文本');
    return prose(text);
  }));
  const pages = new Map();
  for (const [index, result] of results.entries()) {
    const url = OFFICIAL_MODEL_URLS[index];
    if (result.status === 'fulfilled') pages.set(url, result.value);
    else warnings.push(`${url}: 官方正文读取失败`);
  }
  const outputs = pages.has(LONG_DECODE_URL) ? parseLongDecode(pages.get(LONG_DECODE_URL), warnings) : null;
  const records = [];
  for (const model of MODELS) {
    const text = pages.get(model.url);
    if (text === undefined) continue;
    const title = text.match(/^# ([^\r\n]+)\s*$/m)?.[1].trim();
    const heading = new RegExp(`^## ${model.id}(?:[ \\t]+\\{%[^\\r\\n]*%\\})?[ \\t]*$`, 'm');
    if (title !== model.name || !heading.test(text) || !text.includes(`\`${model.id}\``)) {
      warnings.push(`${model.url}: 模型身份不符，跳过该模型`);
      continue;
    }
    const capabilities = {};
    const capability_sources = {};
    const add = (field, value, source) => {
      capabilities[field] = value;
      capability_sources[field] = { source, source_type: 'official', updated_at: updatedAt };
    };
    const context = parseContext(text, model, warnings);
    if (context) add('contextWindow', context, model.url);
    for (const [field, value] of Object.entries(outputs?.[model.id] || {})) add(field, value, LONG_DECODE_URL);
    if (!Object.keys(capabilities).length) continue;
    records.push({
      provider: 'google', id: model.id, name: model.name, capabilities,
      source: model.url, sourceType: 'official', capability_sources, updated_at: updatedAt,
    });
  }
  return { records, warnings };
}
