export class BalanceTokenError extends Error {
  constructor(code) {
    super(code);
    this.name = 'BalanceTokenError';
    this.code = code;
  }
}

function channelId(value) {
  if (!Number.isSafeInteger(value) || value <= 0) throw new BalanceTokenError('balance_invalid_request');
  return value;
}

export function balanceTokenOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new BalanceTokenError('balance_invalid_url'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new BalanceTokenError('balance_invalid_url');
  }
  return url.origin;
}

function credentialKey(id) {
  return `octopus/balance-token-${channelId(id)}`;
}

function payloadOf(record) {
  if (record?.kind !== 'grant' || !record.payload || typeof record.payload !== 'object') return null;
  const { origin, token } = record.payload;
  if (typeof origin !== 'string' || typeof token !== 'string' || !token.trim() || token.length > 8192 || /[\r\n]/.test(token)) return null;
  try {
    if (balanceTokenOrigin(origin) !== origin) return null;
  } catch { return null; }
  return { origin, token };
}

export function createBalanceTokenStore({ credentials } = {}) {
  function requireCredentials() {
    if (!credentials || typeof credentials.readRecord !== 'function'
      || typeof credentials.modifyRecord !== 'function' || typeof credentials.deleteRecord !== 'function') {
      throw new BalanceTokenError('balance_credentials_unavailable');
    }
    return credentials;
  }

  return {
    async status(id, url) {
      const service = requireCredentials();
      const origin = balanceTokenOrigin(url);
      let record;
      try { record = await service.readRecord(credentialKey(id)); }
      catch { throw new BalanceTokenError('balance_credentials_unavailable'); }
      const payload = payloadOf(record);
      const configured = Boolean(payload && payload.origin === origin);
      return {
        configured,
        available: true,
        ...(payload && payload.origin !== origin ? { destinationChanged: true } : {}),
      };
    },

    async save(id, url, value) {
      const service = requireCredentials();
      const origin = balanceTokenOrigin(url);
      const token = typeof value === 'string' ? value.trim() : '';
      if (!token || token.length > 8192 || /[\r\n]/.test(token) || url.includes(token)) {
        throw new BalanceTokenError('balance_invalid_key');
      }
      try {
        await service.modifyRecord(credentialKey(id), async () => ({
          kind: 'grant',
          payload: { origin, token },
        }));
      } catch { throw new BalanceTokenError('balance_token_save_failed'); }
      return { configured: true, available: true };
    },

    async remove(id) {
      const service = requireCredentials();
      try { await service.deleteRecord(credentialKey(id)); }
      catch { throw new BalanceTokenError('balance_token_remove_failed'); }
      return { configured: false, available: true };
    },

    async resolve(id, url) {
      const service = requireCredentials();
      const origin = balanceTokenOrigin(url);
      let record;
      try { record = await service.readRecord(credentialKey(id)); }
      catch { throw new BalanceTokenError('balance_credentials_unavailable'); }
      const payload = payloadOf(record);
      return payload?.origin === origin ? payload.token : undefined;
    },
  };
}
