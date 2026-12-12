import { createStore } from './store.js';
import { createModelCatalogService } from './model-catalog.js';
import { createModelSync } from './model-sync.js';
import { createRuntimeManager } from './router.js';
import { SETTING_KEY } from './constants.js';
import { createFailureArchive } from './failure-archive.js';
import { createProbeService } from './probe.js';
import { createOctopusAdapter, groupProviderId } from './adapter.js';
import { createHttpHandler, protectHttpHandler } from './http.js';
import { createPriceCache } from './pricecache.js';
import { createDshBridge } from './dsh.js';
import { getChannelBalanceMonitor } from './balance.js';
import { createXingchiLoginService } from './xingchi-login.js';
import { openXingchiLogin } from './xingchi-login-browser.js';
import { createBalanceTokenStore } from './balance-token.js';

export const name = 'octopus';
export const inject = ['webServer', 'llm', 'connection'];

const groupNameCollator = new Intl.Collator('zh-CN-u-co-pinyin', { sensitivity: 'base', numeric: true });
const startsWithHan = /^\p{Script=Han}/u;

export function providerIdsInDisplayOrder(groups) {
  return groups
    .toSorted((a, b) => {
      const scriptOrder = Number(startsWithHan.test(a.name)) - Number(startsWithHan.test(b.name));
      return scriptOrder || groupNameCollator.compare(a.name, b.name);
    })
    .map((group) => groupProviderId(group.id));
}

export function apply(ctx) {
  const disposers = [];
  ctx.effect(() => async () => {
    for (const dispose of disposers.reverse()) {
      try {
        await dispose();
      } catch {}
    }
  });

  const store = createStore();
  disposers.push(() => store.close());
  const archiveFailure = createFailureArchive({
    retentionDays: store.settingGet(SETTING_KEY.FailureArchiveRetentionDays),
    getSecrets(entry) {
      const ids = new Set([entry.target_channel_id, ...(entry.retry_errors || []).map(error => error.target_channel_id)]);
      const secrets = [];
      for (const id of ids) {
        if (!id) continue;
        try {
          const channel = store.channelDetailGet(id);
          secrets.push(...channel.keys.map(key => key.key), ...(channel.custom_header || []).map(header => header.header_value));
        } catch {}
      }
      return secrets;
    },
  });
  archiveFailure.cleanup();
  const archiveCleanupTimer = setInterval(() => archiveFailure.cleanup(), 60 * 60 * 1000);
  archiveCleanupTimer.unref?.();
  disposers.push(() => clearInterval(archiveCleanupTimer));
  const runtime = createRuntimeManager({
    logRetentionLimit: store.settingGet(SETTING_KEY.LogRetentionLimit),
    logHistory: store.logHistory,
    archiveFailure,
  });
  const credentials = ctx.get('credentials');
  const balanceTokens = createBalanceTokenStore({ credentials });
  const channelBalances = getChannelBalanceMonitor(store, {
    resolveAccessToken: (id, url) => balanceTokens.resolve(id, url),
  });
  void channelBalances.refreshOnStartup();

  let dshBridge = null;
  const bridgeReady = createDshBridge(ctx)
    .then((bridge) => {
      dshBridge = bridge;
      return bridge;
    })
    .catch(() => null);

  const getAttributionHeaders = () => {
    try {
      return dshBridge ? dshBridge.attributionHeaders() : { 'user-agent': 'deepseek-harness-octopus/1.0.0' };
    } catch {
      return { 'user-agent': 'deepseek-harness-octopus/1.0.0' };
    }
  };

  const probe = createProbeService({ store, runtime, getAttributionHeaders });
  probe.startScheduler();
  disposers.push(() => probe.stopScheduler());

  const priceCache = createPriceCache({ store, getAttributionHeaders });
  priceCache.start();

  const adapter = createOctopusAdapter({
    store,
    runtime,
    getAttributionHeaders,
    getBridge: () => dshBridge,
    ensureBridge: () => bridgeReady,
  });
  disposers.push(() => adapter.dispose());
  // One provider route per group; registerAdapter rejects an empty route list, so zero groups means no registration.
  let registration = null;
  const syncProviders = () => {
    const providers = providerIdsInDisplayOrder(store.groupList());
    if (providers.length === 0) {
      registration?.();
      registration = null;
    } else if (registration) {
      registration.replace(providers);
    } else {
      registration = ctx.llm.registerAdapter(providers, adapter);
    }
    return providers;
  };
  syncProviders();
  disposers.push(() => registration?.());

  // Selectors cache each provider's listing and reload listModels() only on this event.
  const onCatalogChanged = () => {
    try {
      for (const provider of syncProviders()) ctx.emit('llm/models-updated', provider);
    } catch (err) {
      console.warn('[octopus] provider sync failed:', err?.message || err);
    }
  };
  void bridgeReady.then((bridge) => {
    if (bridge) onCatalogChanged();
  });

  const xingchiLogin = createXingchiLoginService({ store, credentials, openLogin: openXingchiLogin });
  disposers.push(() => { void xingchiLogin.dispose(); });

  const modelCatalog = createModelCatalogService({ store, getAttributionHeaders });
  const modelSync = createModelSync({ store, modelCatalog, priceCache, onCatalogChanged });
  const startupTimer = setTimeout(() => {
    void modelSync.refreshDailyOnStartup().then(result => {
      if (!result.success) console.warn('[octopus] startup model sync incomplete:', result.warnings?.join('; '));
    });
  }, 1500);
  startupTimer.unref?.();
  disposers.push(() => { clearTimeout(startupTimer); return modelSync.stop(); });
  const httpHandler = createHttpHandler({
    modelSync,
    modelCatalog,
    xingchiLogin,
    balanceTokens,
    store,
    runtime,
    archiveFailure,
    probe,
    priceCache,
    getAttributionHeaders,
    onCatalogChanged,
  });

  const unregisterRoute = ctx.webServer.register({
    kind: 'prefix',
    path: '/__dsh-octopus',
    handler: protectHttpHandler(ctx.connection, (req, res) =>
      ctx.waterfall('connection/request', req, res, () => httpHandler(req, res))),
  });
  disposers.push(() => {
    unregisterRoute?.();
    httpHandler.closeAllStreams?.();
  });

  const tools = ctx.get('tools');
  if (tools?.register) {
    const unregisterTool = tools.register({
      name: 'octopus_gateway',
      description:
        'Inspect or control local Octopus LLM gateway groups (list groups and member health, probe a group, or switch active member).',
      parameters: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['status', 'probe', 'switch'],
            description: 'Operation to perform: status, probe, or switch.',
          },
          group: {
            type: 'string',
            description: 'Target group name (required for probe and switch; optional filter for status).',
          },
          item_id: {
            type: 'number',
            description: 'Group member item_id (used with action="switch" in manual mode, or pinned_item_id in failover mode).',
          },
        },
        required: ['action'],
      },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
      },
      async execute({ action, group, item_id }) {
        if (action === 'status') {
          const groups = store.groupList().map((g) => runtime.formatGroupResponse(g));
          const filtered = group ? groups.filter((g) => g.name === group) : groups;
          return JSON.stringify(filtered, null, 2);
        }
        if (action === 'probe') {
          if (!group) throw new Error('group is required for probe');
          const g = store.groupGetByName(group);
          const results = await probe.probeGroup(g.id);
          return JSON.stringify(results, null, 2);
        }
        if (action === 'switch') {
          if (!group) throw new Error('group is required for switch');
          const g = store.groupGetByName(group);
          const patch =
            g.mode === 'manual'
              ? { active_item_id: Number(item_id) || 0 }
              : { pinned_item_id: Number(item_id) || 0 };
          const { group: updated } = store.groupUpdate(g.id, patch);
          runtime.publishGroupChanged(updated);
          return JSON.stringify(runtime.formatGroupResponse(updated), null, 2);
        }
        throw new Error(`Unsupported action: ${action}`);
      },
    });
    disposers.push(() => unregisterTool?.());
  }
}
