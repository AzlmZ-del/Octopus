import { normalizeCapabilities } from './model-capabilities.js';
import { fetchOfficialModelRecords } from './official-models.js';
import { upstreamFetch, fetchUpstreamModels } from './upstream.js';

function modeByFrequency(values) {
  if (!values.length) return undefined;
  const counts = new Map();
  for (const v of values) {
    const k = JSON.stringify(v);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return JSON.parse([...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]);
}

export function extractCatalogModelCapabilities(m = {}) {
  const c = {};
  const limit = m.limit || {};
  if (Number.isSafeInteger(limit.context) && limit.context > 0) c.contextWindow = limit.context;
  if (Number.isSafeInteger(limit.output) && limit.output > 0) c.maxOutputTokens = limit.output;
  if (Number.isSafeInteger(limit.input) && limit.input > 0) c.maxInputTokens = limit.input;
  if (m.reasoning === false) c.reasoningEfforts = [];
  const opts = m.reasoning_options;
  if (Array.isArray(opts)) {
    if (opts.length && opts.every(v => typeof v === 'string')) {
      c.reasoningEfforts = opts;
    } else {
      const hasToggle = opts.some(o => o && typeof o === 'object' && o.type === 'toggle');
      const effortOpt = opts.find(o => o && typeof o === 'object' && o.type === 'effort' && Array.isArray(o.values));
      const budgetOpt = opts.find(o => o && typeof o === 'object' && o.type === 'budget_tokens');
      const family = String(m.family || m.id || '').toLowerCase();
      if (effortOpt) {
        const vals = effortOpt.values.filter(v => typeof v === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(v));
        if (vals.length) {
          c.reasoningEfforts = hasToggle && !vals.includes('off') && !vals.includes('none') ? ['off', ...vals] : vals;
          if (family.startsWith('deepseek') && hasToggle) c.thinkingMode = 'deepseek';
          else if (family.startsWith('claude')) c.thinkingMode = hasToggle ? 'adaptive' : 'effort';
          else c.thinkingMode = 'effort';
        }
      } else if (budgetOpt) {
        const maxOut = c.maxOutputTokens || 64000;
        const levels = ['low', 'medium', 'high'];
        if (maxOut > 32768) levels.push('xhigh');
        if (maxOut > 65536) levels.push('max');
        c.reasoningEfforts = hasToggle ? ['off', ...levels] : levels;
        c.thinkingMode = 'budget';
      }
    }
  }
  return normalizeCapabilities(c);
}

export function extractCatalog(raw) {
  const rows = [];
  const seenKeys = new Set();
  const byCanonical = new Map();
  const now = new Date().toISOString();
  for (const [provider, p] of Object.entries(raw || {})) {
    for (const m of Object.values(p?.models || {})) {
      if (!m?.id || !(m.modalities?.output || []).includes('text')) continue;
      const capabilities = extractCatalogModelCapabilities(m);
      const canonical = typeof m.canonical_model_id === 'string' ? m.canonical_model_id.trim().toLowerCase() : '';
      const aliases = [];
      if (canonical && /^[a-z0-9_-]+\/[a-z0-9][a-z0-9._:-]*$/.test(canonical)) {
        aliases.push(canonical);
        const slash = canonical.indexOf('/');
        if (slash > 0) aliases.push(canonical.slice(slash + 1));
        if (!byCanonical.has(canonical)) byCanonical.set(canonical, []);
        byCanonical.get(canonical).push({ provider, m, capabilities });
      }
      const key = `${provider}/${m.id}`.toLowerCase();
      seenKeys.add(key);
      rows.push({
        provider,
        id: m.id,
        name: m.name || m.id,
        ...(m.family ? { family: String(m.family) } : {}),
        ...(canonical ? { canonical_model_id: canonical } : {}),
        ...(aliases.length ? { aliases: [...new Set(aliases)] } : {}),
        capabilities,
        source: 'https://models.dev/api.json（第三方目录）',
        updated_at: now,
      });
    }
  }
  for (const [canonical, group] of byCanonical.entries()) {
    if (seenKeys.has(canonical)) continue;
    const slash = canonical.indexOf('/');
    if (slash <= 0) continue;
    const vendor = canonical.slice(0, slash);
    const id = canonical.slice(slash + 1);
    if (!vendor || !id) continue;
    const preferred = group.filter(g => g.provider === vendor || g.provider.startsWith(`${vendor}-`));
    const pool = preferred.length ? preferred : group;
    const rawCaps = {};
    for (const field of ['contextWindow', 'maxInputTokens', 'maxOutputTokens', 'reasoningEfforts', 'thinkingMode']) {
      const vals = pool.map(g => g.capabilities[field]).filter(v => v !== undefined);
      const best = modeByFrequency(vals);
      if (best !== undefined) rawCaps[field] = best;
    }
    const cleanNames = pool
      .map(g => String(g.m.name || '').replace(/^[^:]+:\s*/, '').replace(/\s*\([^)]*\)\s*$/, '').trim())
      .filter(Boolean);
    const family = modeByFrequency(pool.map(g => g.m.family).filter(Boolean));
    rows.push({
      provider: vendor,
      id,
      name: modeByFrequency(cleanNames) || id,
      ...(family ? { family: String(family) } : {}),
      canonical_model_id: canonical,
      aliases: [canonical, id],
      capabilities: normalizeCapabilities(rawCaps),
      source: 'https://models.dev/api.json（标准规格聚合）',
      updated_at: now,
    });
    seenKeys.add(canonical);
  }
  return rows;
}

export function createModelCatalogService({ store, getAttributionHeaders, fetcher = upstreamFetch, officialLoader = fetchOfficialModelRecords }) {
  let updating = null;
  async function refresh() {
    if (updating) return updating;
    updating = (async () => {
      const globalProxy = store.settingGet('proxy_url');
      const warnings = [];
      async function get(url) {
        const init = () => ({ headers: { accept: 'application/json, text/markdown, text/plain' }, signal: AbortSignal.timeout(20000) });
        let response;
        try {
          response = await fetcher(url, init(), {});
          if (!response.ok) throw new Error('HTTP ' + response.status);
        } catch (error) {
          if (!globalProxy) throw error;
          response = await fetcher(url, init(), { globalProxy, proxy: true });
          if (!response.ok) throw new Error('HTTP ' + response.status);
        }
        return response;
      }
      async function text(url) {
        const response = await get(url);
        const limit = 1024 * 1024;
        if (Number(response.headers?.get?.('content-length')) > limit) throw new Error('官方文档超过 1 MiB');
        if (!response.body?.getReader) {
          const result = await response.text();
          if (Buffer.byteLength(result) > limit) throw new Error('官方文档超过 1 MiB');
          return result;
        }
        const reader = response.body.getReader();
        const chunks = [];
        let bytes = 0;
        try {
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            bytes += part.value.byteLength;
            if (bytes > limit) throw new Error('官方文档超过 1 MiB');
            chunks.push(Buffer.from(part.value));
          }
        } finally { await reader.cancel().catch(() => {}); }
        return Buffer.concat(chunks).toString('utf8');
      }
      const [fallback, official] = await Promise.allSettled([
        (async () => {
          const rows = extractCatalog(await (await get('https://models.dev/api.json')).json());
          if (!rows.length) throw new Error('目录未返回有效模型');
          return rows;
        })(),
        officialLoader({ fetchText: text, now: new Date().toISOString() }),
      ]);
      const rows = fallback.status === 'fulfilled' ? fallback.value : [];
      if (fallback.status === 'rejected') warnings.push('第三方目录同步失败：' + fallback.reason.message);
      const officialRows = official.status === 'fulfilled' ? official.value.records : [];
      if (official.status === 'fulfilled') warnings.push(...official.value.warnings);
      else warnings.push('官方规格同步失败：' + official.reason.message);
      if (!rows.length && !officialRows.length) throw new Error(warnings.join('；') || '没有可用规格');
      // Write fallback first; the store protects previously verified official fields.
      if (rows.length) store.modelCatalogUpsert(rows);
      if (officialRows.length) store.modelCatalogUpsert(officialRows);
      return { count: new Set([...rows,...officialRows].map(r=>r.provider+'/'+r.id)).size, official_count: officialRows.length, fallback_count: rows.length, warnings, updated_at: new Date().toISOString() };
    })().finally(() => {
      updating = null;
    });
    return updating;
  }
  async function discover(channelId) {
    const ch = store.channelDetailGet(Number(channelId));
    const key = ch.keys.find(k => k.enabled && k.key);
    if (!key) throw new Error('渠道没有可用密钥');
    const models = await fetchUpstreamModels(
      ch,
      key.key,
      store.settingGet('model_filter'),
      store.settingGet('proxy_url'),
      getAttributionHeaders?.() || {},
    );
    store.modelDiscoverySave(ch.id, models);
    return { count: models.length };
  }
  return { refresh, discover };
}
