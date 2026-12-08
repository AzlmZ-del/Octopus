const DAILY_SYNC_KEY = 'model_catalog_daily_sync_date';

function localDateKey(date) {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function createModelSync({ store, modelCatalog, priceCache, onCatalogChanged, now = () => new Date() }) {
  let inFlight = null;
  let startupAttempt = null;
  let stopped = false;

  function refresh() {
    if (stopped) return Promise.reject(new Error('Model sync stopped'));
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const catalog = await modelCatalog.refresh();
      const warnings = [...(catalog.warnings || [])];
      let priced = 0;
      try {
        await priceCache.refresh();
        priced = store.llmBackfillMissingPrices(name => priceCache.lookup(name));
      } catch (error) {
        warnings.push('价格同步失败：' + (error?.message || String(error)));
      }
      if (!warnings.length) store.settingSet(DAILY_SYNC_KEY, localDateKey(now()));
      if (!stopped) onCatalogChanged?.();
      return { ...catalog, priced, warnings, success: !warnings.length };
    })().finally(() => { inFlight = null; });
    return inFlight;
  }

  function refreshDailyOnStartup() {
    if (startupAttempt) return startupAttempt;
    if (store.settingGet(DAILY_SYNC_KEY) === localDateKey(now())) {
      startupAttempt = Promise.resolve({ success: true, updated: false });
    } else {
      startupAttempt = refresh().then(result => ({ ...result, updated: true }))
        .catch(error => ({ success: false, updated: false, warnings: [error?.message || String(error)] }));
    }
    return startupAttempt;
  }

  async function stop() {
    stopped = true;
    await inFlight?.catch(() => {});
  }

  return { refresh, refreshDailyOnStartup, stop };
}
