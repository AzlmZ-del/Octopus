import { upstreamFetch } from './upstream.js';
import { normalizeBalanceConfig, balancePathTokens, extractBalanceValue } from './balance-config.js';

export class BalanceQueryError extends Error {
  constructor(code) {
    super(code);
    this.name = 'BalanceQueryError';
  }
}

export function isXingchiChannel(baseUrl) {
  try { return new URL(baseUrl).origin === 'https://api.xingchiapi.com'; } catch { return false; }
}
export function parseXingchiBalance(payload) { return extractBalanceValue(payload, '$.balance'); }

export function validateBalanceUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new BalanceQueryError('balance_invalid_url'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new BalanceQueryError('balance_invalid_url');
  }
  return url;
}

function resolveBalanceUrl(configUrl, baseUrl) {
  if (/^https?:\/\//i.test(configUrl)) return configUrl;
  return String(baseUrl || '').trim().replace(/\/+$/, '') + '/' + configUrl.replace(/^\/+/, '');
}

async function readBalancePayload(response) {
  if (!response.body?.getReader) return response.json();
  const reader = response.body.getReader();
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1024 * 1024) throw new BalanceQueryError('balance_invalid_response');
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally { await reader.cancel().catch(() => {}); }
}

export function createChannelBalanceService({ store, fetcher = upstreamFetch, timeoutMs = 12000, resolveAccessToken } = {}) {
  const pending = new Map();
  return async function queryBalance(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new BalanceQueryError('balance_invalid_request');
    const { channel_id } = input;
    let channel = { keys: [], base_url: '', proxy: false };
    if (channel_id !== undefined && channel_id !== null) {
      if (!Number.isSafeInteger(channel_id) || channel_id <= 0) throw new BalanceQueryError('balance_invalid_request');
      try { channel = store.channelDetailGet(channel_id); } catch { throw new BalanceQueryError('balance_channel_missing'); }
    }
    let config;
    try { config = normalizeBalanceConfig({ ...channel.balance_config, ...input }); }
    catch (error) { throw new BalanceQueryError(error?.message === 'balance_invalid_divisor' ? error.message : 'balance_invalid_request'); }
    if (!config.url || String(input.url ?? config.url).length > 2048) throw new BalanceQueryError('balance_invalid_url');
    config.url = resolveBalanceUrl(config.url, channel.base_url);
    try { validateBalanceUrl(config.url); } catch { throw new BalanceQueryError('balance_invalid_url'); }
    try { balancePathTokens(config.json_path); } catch { throw new BalanceQueryError('balance_invalid_path'); }

    let token;
    if (config.key_source === 'manual') {
      token = typeof input.key === 'string' ? input.key.trim() : '';
    } else if (config.key_source === 'access_token') {
      if (!channel_id) throw new BalanceQueryError('balance_channel_missing');
      if (typeof resolveAccessToken !== 'function') throw new BalanceQueryError('balance_credentials_unavailable');
      try { token = await resolveAccessToken(channel_id, config.url); }
      catch (error) {
        const code = error?.message;
        throw new BalanceQueryError(typeof code === 'string' && /^balance_(?:credentials_unavailable|invalid_url|invalid_request)$/.test(code)
          ? code : 'balance_credentials_unavailable');
      }
      token = typeof token === 'string' ? token.trim() : '';
    } else {
      if (!channel_id) throw new BalanceQueryError('balance_channel_missing');
      const savedKey = channel.keys.find(key => key.name === config.key_name && key.enabled !== false);
      token = savedKey ? String(savedKey.key || '').trim() : '';
    }
    if (!token) throw new BalanceQueryError('balance_key_missing');
    if (token.length > 8192 || /[\r\n]/.test(token) || config.url.includes(token)) throw new BalanceQueryError('balance_invalid_key');
    const fetchOptions = {
      proxy: Boolean(channel.proxy), channelProxy: channel.channel_proxy || '', globalProxy: store?.settingGet('proxy_url') || '',
    };
    const identity = JSON.stringify([channel_id, config, token, fetchOptions]);
    if (pending.has(identity)) return pending.get(identity);
    const task = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const url = validateBalanceUrl(config.url);
        const response = await fetcher(url.href, {
          method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          redirect: 'error', cache: 'no-store', signal: controller.signal,
        }, fetchOptions);
        if (!response.ok) {
          await response.body?.cancel?.().catch(() => {});
          throw new BalanceQueryError(response.status === 401 || response.status === 403 ? 'balance_unauthorized' : response.status === 429 ? 'balance_rate_limited' : 'balance_upstream_error');
        }
        let payload;
        try { payload = await readBalancePayload(response); }
        catch { throw new BalanceQueryError(controller.signal.aborted ? 'balance_timeout' : 'balance_invalid_response'); }
        let rawBalance;
        try { rawBalance = extractBalanceValue(payload, config.json_path); } catch (error) { throw new BalanceQueryError(error.message); }
        const balanceNumber = Number(rawBalance);
        const balance = config.divisor === 1 ? rawBalance : String(balanceNumber / config.divisor);
        if (!Number.isFinite(Number(balance))) throw new BalanceQueryError('balance_invalid_response');
        return { key_name: config.key_source === 'saved' ? config.key_name : '', balance, checked_at: new Date().toISOString() };
      } catch (error) {
        if (error instanceof BalanceQueryError) throw error;
        throw new BalanceQueryError(controller.signal.aborted ? 'balance_timeout' : 'balance_network_error');
      } finally { clearTimeout(timer); }
    })();
    pending.set(identity, task);
    try { return await task; } finally { pending.delete(identity); }
  };
}

const balanceMonitors = new WeakMap();

export function getChannelBalanceMonitor(store = {}, options = {}) {
  if (balanceMonitors.has(store)) return balanceMonitors.get(store);
  const queryBalance = createChannelBalanceService({ store, ...options });
  const states = new Map(), queues = new Map();
  let startupRefresh, usageEvent = 0;
  function savedInput(id) {
    const channel = store.channelDetailGet(id);
    const config = normalizeBalanceConfig(channel.balance_config);
    if (!config.url || config.key_source === 'manual') return null;
    if (config.key_source === 'access_token') config.key_name = '';
    if (config.key_source === 'saved') {
      const keys = Array.isArray(channel.keys) ? channel.keys : [];
      const key = keys.find(k => k.enabled !== false && String(k.key || '').trim() && (!config.key_name || k.name === config.key_name));
      if (!key) return null;
      config.key_name = key.name;
    }
    const url = resolveBalanceUrl(config.url, channel.base_url);
    return { channel_id: id, ...config, url };
  }
  function identity(input) {
    const config = normalizeBalanceConfig(input);
    if (config.key_source === 'saved' && config.divisor === 1) {
      return JSON.stringify([input.url, input.json_path, input.key_name]);
    }
    return JSON.stringify([input.url, input.json_path, input.key_name, config.key_source, config.divisor]);
  }
  function remember(id, signature, value) {
    const today_usage = store.channelBalanceUsageRecord?.(id, signature, value.balance) ?? '0';
    const previous = states.get(id);
    const decrease = previous?.signature === signature && previous.balance != null
      ? Math.max(0, Number(previous.balance) - Number(value.balance)) : 0;
    const deduction = decrease > 0
      ? { single_usage: String(Number(decrease.toFixed(10))), usage_event: ++usageEvent, usage_at: Date.now() }
      : previous?.signature === signature && previous.single_usage != null
        ? { single_usage: previous.single_usage, usage_event: previous.usage_event, usage_at: previous.usage_at }
        : { single_usage: '0' };
    states.set(id, { ...value, signature, today_usage, ...deduction, refreshing: false, error: '' });
  }
  async function refresh(id) {
    let input;
    try { input = savedInput(id); } catch { states.delete(id); return null; }
    if (!input) { states.delete(id); return null; }
    const signature = identity(input), previous = states.get(id);
    states.set(id, { ...(previous?.signature === signature ? previous : {}), signature, refreshing: true });
    try {
      const value = await queryBalance(input);
      if (identity(savedInput(id) || {}) === signature) remember(id, signature, value);
      return value;
    } catch (error) {
      if (identity(savedInput(id) || {}) === signature) states.set(id, { ...states.get(id), refreshing: false, error: error instanceof BalanceQueryError ? error.message : 'balance_network_error' });
      return null;
    }
  }
  const monitor = {
    refreshOnStartup() {
      startupRefresh ??= Promise.resolve().then(() => Promise.allSettled(
        store.channelStatsList().map(channel => monitor.refreshAfterSuccess(channel.channel_id)),
      )).catch(() => []);
      return startupRefresh;
    },
    refreshAfterSuccess(id) {
      // Serialize successes so every completion refreshes once, in order.
      const task = (queues.get(id) || Promise.resolve()).then(() => refresh(id)).catch(() => null);
      queues.set(id, task);
      void task.finally(() => { if (queues.get(id) === task) queues.delete(id); });
      return task;
    },
    async query(input) {
      const value = await queryBalance(input);
      try {
        const saved = savedInput(input.channel_id);
        const resolved = /^https?:\/\//i.test(input.url || '') ? input.url : saved?.url;
        if (saved && input.key_source !== 'manual' && identity({ ...saved, ...input, url: resolved }) === identity(saved)) {
          remember(input.channel_id, identity(saved), value);
        }
      } catch {}
      return value;
    },
    snapshot() {
      const result = {};
      for (const [id, state] of states) {
        try {
          const input = savedInput(id);
          if (input && identity(input) === state.signature) {
            const { signature, ...safe } = state;
            result[id] = { ...safe, today_usage: store.channelBalanceUsageGet?.(id, state.signature) ?? safe.today_usage };
          }
        } catch {}
      }
      return result;
    },
  };
  balanceMonitors.set(store, monitor);
  return monitor;
}
