export const PRESET_PRICES = {
  'gpt-4o': { input: 2.5, output: 10, cache_read: 1.25, cache_write: 0 },
  'gpt-image-1.5': { input: 0, output: 0, cache_read: 0, cache_write: 0 },
  'gpt-5.3-chat-latest': { input: 1.75, output: 14, cache_read: 0.175, cache_write: 0 },
  'gpt-5-nano': { input: 0.05, output: 0.4, cache_read: 0.005, cache_write: 0 },
  'gpt-4o-mini': { input: 0.15, output: 0.6, cache_read: 0.075, cache_write: 0 },
  'gpt-3.5-turbo': { input: 0.5, output: 1.5, cache_read: 0, cache_write: 0 },
  'o1-pro': { input: 150, output: 600, cache_read: 0, cache_write: 0 },
  'gpt-5.5-pro': { input: 30, output: 180, cache_read: 0, cache_write: 0 },
  'gpt-4-turbo': { input: 10, output: 30, cache_read: 0, cache_write: 0 },
  'gpt-image-1-mini': { input: 0, output: 0, cache_read: 0, cache_write: 0 },
  'gpt-4': { input: 30, output: 60, cache_read: 0, cache_write: 0 },
  'gpt-5.6-sol': { input: 5, output: 30, cache_read: 0.5, cache_write: 6.25 },
  'o3-pro': { input: 20, output: 80, cache_read: 0, cache_write: 0 },
  'gpt-5.4-pro': { input: 30, output: 180, cache_read: 0, cache_write: 0 },
  'gpt-5': { input: 1.25, output: 10, cache_read: 0.125, cache_write: 0 },
  'gpt-5.6': { input: 5, output: 30, cache_read: 0.5, cache_write: 6.25 },
  'gpt-5-mini': { input: 0.25, output: 2, cache_read: 0.025, cache_write: 0 },
  'gpt-5.6-luna': { input: 0.2, output: 1.2, cache_read: 0.02, cache_write: 0.25 },
  'gpt-5.3-codex': { input: 1.75, output: 14, cache_read: 0.175, cache_write: 0 },
  'gpt-5.3-codex-spark': { input: 1.75, output: 14, cache_read: 0.175, cache_write: 0 },
  'gpt-4.1-nano': { input: 0.1, output: 0.4, cache_read: 0.025, cache_write: 0 },
  'o1': { input: 15, output: 60, cache_read: 7.5, cache_write: 0 },
  'gpt-5.2': { input: 1.75, output: 14, cache_read: 0.175, cache_write: 0 },
  'gpt-realtime-2.1': { input: 4, output: 24, cache_read: 0.4, cache_write: 0 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5, cache_read: 0.075, cache_write: 0 },
  'gpt-4o-2024-05-13': { input: 5, output: 15, cache_read: 0, cache_write: 0 },
  'o3': { input: 2, output: 8, cache_read: 0.5, cache_write: 0 },
  'chatgpt-image-latest': { input: 0, output: 0, cache_read: 0, cache_write: 0 },
  'gpt-5-pro': { input: 15, output: 120, cache_read: 0, cache_write: 0 },
  'gpt-5.5': { input: 5, output: 30, cache_read: 0.5, cache_write: 0 },
  'gpt-4.1': { input: 2, output: 8, cache_read: 0.5, cache_write: 0 },
  'gpt-4o-2024-08-06': { input: 2.5, output: 10, cache_read: 1.25, cache_write: 0 },
  'gpt-5.6-terra': { input: 2, output: 12, cache_read: 0.2, cache_write: 2.5 },
  'o4-mini': { input: 1.1, output: 4.4, cache_read: 0.275, cache_write: 0 },
  'gpt-5.4': { input: 2.5, output: 15, cache_read: 0.25, cache_write: 0 },
  'o3-mini': { input: 1.1, output: 4.4, cache_read: 0.55, cache_write: 0 },
  'gpt-4o-2024-11-20': { input: 2.5, output: 10, cache_read: 1.25, cache_write: 0 },
  'gpt-5.2-chat-latest': { input: 1.75, output: 14, cache_read: 0.175, cache_write: 0 },
  'gpt-5.2-pro': { input: 21, output: 168, cache_read: 0, cache_write: 0 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6, cache_read: 0.1, cache_write: 0 },
  'gpt-5.4-nano': { input: 0.2, output: 1.25, cache_read: 0.02, cache_write: 0 },
  'gpt-5.1': { input: 1.25, output: 10, cache_read: 0.125, cache_write: 0 },
  'claude-opus-4-7': { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
  'claude-sonnet-5': { input: 2, output: 10, cache_read: 0.2, cache_write: 2.5 },
  'claude-sonnet-4-5-20250929': { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 },
  'claude-opus-4-5': { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
  'claude-sonnet-4-6': { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 },
  'claude-haiku-4-5-20251001': { input: 1, output: 5, cache_read: 0.1, cache_write: 1.25 },
  'claude-sonnet-4-5': { input: 3, output: 15, cache_read: 0.3, cache_write: 3.75 },
  'claude-opus-4-5-20251101': { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
  'claude-fable-5': { input: 10, output: 50, cache_read: 1, cache_write: 12.5 },
  'claude-haiku-4-5': { input: 1, output: 5, cache_read: 0.1, cache_write: 1.25 },
  'claude-opus-4-6': { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
  'claude-opus-5': { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
  'gemini-3-pro-image': { input: 2, output: 120, cache_read: 0, cache_write: 0 },
  'gemini-3-pro-image-preview': { input: 2, output: 120, cache_read: 0, cache_write: 0 },
  'gemini-flash-lite-latest': { input: 0.25, output: 1.5, cache_read: 0.025, cache_write: 0 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5, cache_read: 0.03, cache_write: 0 },
  'gemini-3.1-flash-lite-image': { input: 0.25, output: 30, cache_read: 0, cache_write: 0 },
  'gemini-3.1-pro-preview': { input: 2, output: 12, cache_read: 0.2, cache_write: 0 },
  'gemini-3.1-pro-preview-customtools': { input: 2, output: 12, cache_read: 0.2, cache_write: 0 },
  'gemini-2.5-flash-lite': { input: 0.1, output: 0.4, cache_read: 0.01, cache_write: 0 },
  'gemini-flash-latest': { input: 1.5, output: 9, cache_read: 0.15, cache_write: 0 },
  'gemini-3.5-flash': { input: 1.5, output: 9, cache_read: 0.15, cache_write: 0 },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.5, cache_read: 0.025, cache_write: 0 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5, cache_read: 0.03, cache_write: 0 },
  'gemini-3.6-flash': { input: 1.5, output: 7.5, cache_read: 0.15, cache_write: 0 },
  'gemini-3.1-flash-image': { input: 0.5, output: 60, cache_read: 0, cache_write: 0 },
  'gemini-3-flash-preview': { input: 0.5, output: 3, cache_read: 0.05, cache_write: 0 },
  'gemini-2.5-pro': { input: 1.25, output: 10, cache_read: 0.125, cache_write: 0 },
  'gemini-3.7-flash': { input: 0.75, output: 3.75, cache_read: 0.075, cache_write: 0 },
  'deepseek-v4-flash': { input: 0.14, output: 0.28, cache_read: 0.0028, cache_write: 0 },
  'deepseek-v4-pro': { input: 0.435, output: 0.87, cache_read: 0.003625, cache_write: 0 },
  'deepseek-chat': { input: 0.14, output: 0.28, cache_read: 0.0028, cache_write: 0 },
  'deepseek-reasoner': { input: 0.14, output: 0.28, cache_read: 0.0028, cache_write: 0 },
  'grok-4.6': { input: 2, output: 6, cache_read: 0.5, cache_write: 0 },
  'grok-4.5': { input: 2, output: 6, cache_read: 0.3, cache_write: 0 },
  'grok-4.3': { input: 1.25, output: 2.5, cache_read: 0.2, cache_write: 0 },
  'qwen3.7-max': { input: 2.5, output: 7.5, cache_read: 0.5, cache_write: 3.125 },
  'qwen-turbo': { input: 0.05, output: 0.2, cache_read: 0, cache_write: 0 },
  'qwen-max': { input: 1.6, output: 6.4, cache_read: 0, cache_write: 0 },
  'qwen-plus': { input: 0.4, output: 1.2, cache_read: 0, cache_write: 0 },
  'qwen3.5-plus': { input: 0.4, output: 2.4, cache_read: 0, cache_write: 0 },
  'qwen3-coder-flash': { input: 0.3, output: 1.5, cache_read: 0, cache_write: 0 },
  'qwen3.8-max': { input: 2, output: 6, cache_read: 0.25, cache_write: 2.5 },
  'qwen3.7-plus': { input: 0.5, output: 3, cache_read: 0.05, cache_write: 0.625 },
  'qwen3-max': { input: 1.2, output: 6, cache_read: 0, cache_write: 0 },
  'qwen3.6-plus': { input: 0.5, output: 3, cache_read: 0.05, cache_write: 0.625 },
  'qwen3-coder-plus': { input: 1, output: 5, cache_read: 0, cache_write: 0 },
  'qwen3.6-flash': { input: 0.1875, output: 1.125, cache_read: 0, cache_write: 0.234375 },
  'glm-5': { input: 1, output: 3.2, cache_read: 0.2, cache_write: 0 },
  'glm-5.2': { input: 1.4, output: 4.4, cache_read: 0.26, cache_write: 0 },
  'glm-5.1': { input: 1.4, output: 4.4, cache_read: 0.26, cache_write: 0 },
  'glm-4.5': { input: 0.6, output: 2.2, cache_read: 0.11, cache_write: 0 },
  'glm-4.7-flash': { input: 0, output: 0, cache_read: 0, cache_write: 0 },
  'glm-4.7': { input: 0.6, output: 2.2, cache_read: 0.11, cache_write: 0 },
  'glm-4.6': { input: 0.6, output: 2.2, cache_read: 0.11, cache_write: 0 },
  'minimax-m2.7': { input: 0.3, output: 1.2, cache_read: 0.06, cache_write: 0.375 },
  'minimax-m2.5': { input: 0.3, output: 1.2, cache_read: 0.03, cache_write: 0.375 },
  'kimi-k2.7-code': { input: 0.95, output: 4, cache_read: 0.19, cache_write: 0 },
  'kimi-k3': { input: 3, output: 15, cache_read: 0.3, cache_write: 0 },
  'kimi-k2.5': { input: 0.6, output: 3, cache_read: 0.1, cache_write: 0 },
  'kimi-k2-thinking': { input: 0.6, output: 2.5, cache_read: 0.15, cache_write: 0 },
  'kimi-k2.6': { input: 0.95, output: 4, cache_read: 0.16, cache_write: 0 },
  'mimo-v2.5-pro': { input: 0.435, output: 0.87, cache_read: 0.0036, cache_write: 0 },
  'mimo-v2.5': { input: 0.14, output: 0.28, cache_read: 0.0028, cache_write: 0 },
  'mimo-v2-flash': { input: 0.14, output: 0.28, cache_read: 0.0028, cache_write: 0 },
};

const SEGMENT_SPLIT = /[^a-z0-9.]+/;

/**
 * Port of the upstream matcher: the canonical model id must appear as complete,
 * contiguous segments inside the model name, and the longest match wins. A name
 * that fits two equally long ids with different prices is treated as unpriced
 * rather than guessed, so `gpt-5.4-sol` no longer inherits the `gpt-5` row.
 */
export function matchSegmentPrice(table, modelName) {
  const lower = String(modelName || '').trim().toLowerCase();
  if (!lower || !table) return null;
  const exact = table.get ? table.get(lower) : table[lower];
  if (exact) return { ...exact };

  const nameSegments = lower.split(SEGMENT_SPLIT).filter(Boolean);
  if (nameSegments.length === 0) return null;
  const entries = table instanceof Map ? [...table.entries()] : Object.entries(table);

  let matchedKey = null;
  let matchedCount = 0;
  let ambiguous = false;
  for (const [key, price] of entries) {
    const keySegments = String(key).split('-');
    for (let start = 0; start + keySegments.length <= nameSegments.length; start += 1) {
      let matched = true;
      for (let i = 0; i < keySegments.length; i += 1) {
        if (nameSegments[start + i] !== keySegments[i]) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;
      if (keySegments.length > matchedCount) {
        matchedKey = key;
        matchedCount = keySegments.length;
        ambiguous = false;
      } else if (keySegments.length === matchedCount) {
        const prev = table.get ? table.get(matchedKey) : table[matchedKey];
        if (JSON.stringify(prev) !== JSON.stringify(price)) ambiguous = true;
      }
      break;
    }
  }
  if (matchedKey === null || ambiguous) return null;
  const found = table.get ? table.get(matchedKey) : table[matchedKey];
  return found ? { ...found } : null;
}

export function getPresetPrice(modelName) {
  return matchSegmentPrice(PRESET_PRICES, modelName);
}

export function calculateTokenCost(price, usage) {
  if (!price || !usage) return { input_cost: 0, output_cost: 0 };
  const prompt = Math.max(0, Number(usage.prompt_tokens) || 0);
  const cached = Math.max(0, Number(usage.cached_tokens) || 0);
  const cacheWrite = Math.max(0, Number(usage.write_cached_tokens) || 0);
  const completion = Math.max(0, Number(usage.completion_tokens) || 0);
  const uncachedPrompt = Math.max(0, prompt - cached - cacheWrite);
  const perMillion = 1e6;
  const input_cost =
    (uncachedPrompt * (Number(price.input) || 0) +
      cached * (Number(price.cache_read) || 0) +
      cacheWrite * (Number(price.cache_write) || 0)) /
    perMillion;
  const output_cost = (completion * (Number(price.output) || 0)) / perMillion;
  return { input_cost, output_cost };
}
