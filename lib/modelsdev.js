import { upstreamFetch } from './upstream.js';

export const MODELS_DEV_URL = 'https://models.dev/api.json';

// Mirrors the upstream Go service: a cloud host may serve third-party models too,
// so only models whose *family* belongs to the provider's own series are priced.
export const DEVELOPER_FAMILIES = {
  openai: ['gpt', 'o'],
  anthropic: ['claude'],
  google: ['gemini', 'gemma', 'lyria', 'veo'],
  deepseek: ['deepseek'],
  xai: ['grok'],
  alibaba: ['qwen', 'qvq'],
  zhipuai: ['glm'],
  minimax: ['minimax'],
  moonshotai: ['kimi'],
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

const DIRECT_TIMEOUT_MS = 20_000;
const PROXY_TIMEOUT_MS = 30_000;

function pickPrice(cost) {
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    input: num(cost?.input),
    output: num(cost?.output),
    cache_read: num(cost?.cache_read),
    cache_write: num(cost?.cache_write),
  };
}

export function extractPrices(raw) {
  const prices = {};
  if (!raw || typeof raw !== 'object') return prices;
  const aliases = new Map();
  for (const [provider, families] of Object.entries(DEVELOPER_FAMILIES)) {
    const models = raw[provider]?.models;
    if (!models || typeof models !== 'object') continue;
    for (const model of Object.values(models)) {
      const id = String(model?.id || '').trim().toLowerCase();
      const family = String(model?.family || '').trim().toLowerCase();
      const outputs = Array.isArray(model?.modalities?.output) ? model.modalities.output : [];
      if (!id || !outputs.includes('text')) continue;
      if (id.includes('embed') || family.includes('embed')) continue;
      if (!families.some((prefix) => family.startsWith(prefix))) continue;
      const price = pickPrice(model?.cost);
      prices[id] = price;

      // A canonical ID identifies the model version, not the API's billing name.
      // Only use it as an alias for prices from the model's own provider.
      const canonical = String(model?.canonical_model_id || '').trim().toLowerCase();
      const vendorRoot = provider.split('-')[0];
      const prefix = `${vendorRoot}/`;
      if (!canonical.startsWith(prefix)) continue;
      if (!Number.isFinite(model?.cost?.input) || !Number.isFinite(model?.cost?.output)) continue;
      const version = canonical.slice(prefix.length);
      if (!/^[a-z0-9][a-z0-9._:-]*$/.test(version)) continue;
      const baseVersion = version.replace(/-\d{4}(?:\d{4})?$/, '');
      const candidates = baseVersion && baseVersion !== version
        ? [canonical, version, `${vendorRoot}/${baseVersion}`, baseVersion]
        : [canonical, version];
      for (const alias of candidates) {
        if (!aliases.has(alias)) aliases.set(alias, price);
        else if (JSON.stringify(aliases.get(alias)) !== JSON.stringify(price)) aliases.set(alias, null);
      }
    }
  }
  for (const [alias, price] of aliases) {
    if (price && !Object.hasOwn(prices, alias)) prices[alias] = price;
  }
  return prices;
}

async function fetchOnce(url, { headers, globalProxy, timeoutMs }) {
  const signal = AbortSignal.timeout(timeoutMs);
  const init = { method: 'GET', headers: { accept: 'application/json', ...headers }, signal };
  const res = globalProxy ? await upstreamFetch(url, init, { proxy: true, globalProxy }) : await upstreamFetch(url, init);
  if (!res.ok) throw new Error(`models.dev responded ${res.status}`);
  return res.json();
}

export async function fetchModelsDevPrices({ headers = {}, globalProxy = '' } = {}) {
  let raw;
  try {
    raw = await fetchOnce(MODELS_DEV_URL, { headers, timeoutMs: DIRECT_TIMEOUT_MS });
  } catch (directErr) {
    if (!globalProxy) throw directErr;
    // Same fallback order as the Go service: direct first, proxy only after that fails.
    raw = await fetchOnce(MODELS_DEV_URL, { headers, globalProxy, timeoutMs: PROXY_TIMEOUT_MS });
  }
  const prices = extractPrices(raw);
  if (Object.keys(prices).length === 0) throw new Error('models.dev returned no usable model prices');
  return prices;
}
