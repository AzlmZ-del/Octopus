const ORIGIN = 'https://api.xingchiapi.com';
const SAFE_ERRORS = new Set(['xingchi_browser_missing', 'xingchi_login_closed', 'xingchi_login_timeout', 'xingchi_login_cancelled', 'xingchi_browser_error']);

export function isXingchiLoginChannel(base) {
  try {
    const url = new URL(base);
    return url.origin === ORIGIN && !url.username && !url.password;
  } catch { return false; }
}

export function createXingchiLoginService({ store, credentials, openLogin }) {
  let attempt = null;
  let disposed = false;
  const results = new Map();
  const keyFor = id => `octopus/xingchi-login-${id}`;
  function channel(id) {
    if (!Number.isSafeInteger(id) || id <= 0) throw Error('xingchi_channel_invalid');
    let value;
    try { value = store.channelDetailGet(id); } catch { throw Error('xingchi_channel_invalid'); }
    if (!value || !isXingchiLoginChannel(value.base_url)) throw Error('xingchi_channel_invalid');
    return value;
  }
  async function status(id) {
    channel(id);
    const available = !!credentials?.modifyRecord && !!credentials?.describeRecord;
    let configured = false;
    if (available) {
      try { configured = (await credentials.describeRecord(keyFor(id))).configured === true; }
      catch { throw Error('xingchi_credentials_unavailable'); }
    }
    const current = attempt?.id === id ? attempt : results.get(id);
    return { available, configured, phase: current?.phase || 'idle', error: current?.error || '' };
  }
  return {
    status,
    async start(id) {
      channel(id);
      if (disposed) throw Error('xingchi_login_cancelled');
      if (!credentials?.modifyRecord || !credentials?.describeRecord) throw Error('xingchi_credentials_unavailable');
      if (attempt) {
        if (attempt.id !== id) throw Error('xingchi_login_busy');
        return status(id);
      }
      const current = { id, phase: 'opening', error: '', controller: new AbortController() };
      attempt = current;
      current.task = Promise.resolve().then(async () => {
        try {
          const tokens = await openLogin({ signal: current.controller.signal });
          if (current.controller.signal.aborted || disposed) throw Error('xingchi_login_cancelled');
          channel(id);
          if (!tokens || typeof tokens.access_token !== 'string' || !tokens.access_token.trim() || typeof tokens.refresh_token !== 'string' || !tokens.refresh_token.trim() || tokens.access_token.length > 32768 || tokens.refresh_token.length > 32768 || /[\r\n]/.test(tokens.access_token + tokens.refresh_token)) throw Error('xingchi_browser_error');
          current.phase = 'saving';
          await credentials.modifyRecord(keyFor(id), async () => {
            if (current.controller.signal.aborted || disposed) throw Error('xingchi_login_cancelled');
            return { kind: 'grant', payload: {
              origin: ORIGIN, access_token: tokens.access_token, refresh_token: tokens.refresh_token,
              ...(tokens.expires_at ? { expires_at: tokens.expires_at } : {}),
              updated_at: new Date().toISOString(),
            } };
          });
          current.phase = 'complete';
        } catch (error) {
          const code = current.controller.signal.aborted ? 'xingchi_login_cancelled' : error?.message;
          current.phase = code === 'xingchi_login_cancelled' || code === 'xingchi_login_closed' ? 'cancelled' : 'error';
          current.error = SAFE_ERRORS.has(code) ? code : 'xingchi_credentials_save_failed';
        } finally {
          results.set(id, { phase: current.phase, error: current.error });
          if (attempt === current) attempt = null;
        }
      });
      current.phase = 'waiting';
      return status(id);
    },
    async cancel(id) {
      channel(id);
      if (attempt?.id === id) {
        attempt.controller.abort();
        await attempt.task;
      }
      return status(id);
    },
    async dispose() {
      disposed = true;
      const current = attempt;
      if (current) { current.controller.abort(); await current.task; }
    },
  };
}
