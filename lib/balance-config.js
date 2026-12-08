export function normalizeBalanceConfig(config = {}) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) config = {};
  const keySource = ['saved', 'manual', 'access_token'].includes(config.key_source) ? config.key_source : 'saved';
  const divisor = config.divisor === undefined ? 1 : config.divisor;
  if (typeof divisor !== 'number' || !Number.isFinite(divisor) || divisor <= 0) throw new Error('balance_invalid_divisor');
  return {
    url: String(config.url ?? '').trim().slice(0, 2048),
    json_path: String(config.json_path ?? '$.balance').trim().slice(0, 256),
    key_source: keySource,
    key_name: String(config.key_name ?? '').trim().slice(0, 256),
    divisor,
  };
}

export function balancePathTokens(path) {
  if (typeof path !== 'string' || path.length > 256 || !path.startsWith('$')) throw new Error('balance_invalid_path');
  const tokens = [];
  let rest = path.slice(1);
  while (rest) {
    const match = /^(?:\.([A-Za-z_$][\w$]*)|\[(0|[1-9]\d*)\])/.exec(rest);
    if (!match) throw new Error('balance_invalid_path');
    const token = match[1] ?? match[2];
    if (['__proto__', 'prototype', 'constructor'].includes(token)) throw new Error('balance_invalid_path');
    tokens.push(token);
    rest = rest.slice(match[0].length);
  }
  if (!tokens.length || tokens.length > 32) throw new Error('balance_invalid_path');
  return tokens;
}

export function extractBalanceValue(payload, path) {
  let value = payload;
  for (const key of balancePathTokens(path)) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) throw new Error('balance_field_missing');
    value = value[key];
  }
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(String(value).trim()) || !Number.isFinite(Number(value))) {
    throw new Error('balance_invalid_response');
  }
  return String(value).trim();
}
