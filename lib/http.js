import { readFileSync } from 'node:fs';
import { fetchUpstreamModels } from './upstream.js';

const pluginVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
import { SETTING_KEY } from './constants.js';
import { getChannelBalanceMonitor } from './balance.js';
import { normalizeBalanceConfig } from './balance-config.js';
import { balanceTokenOrigin } from './balance-token.js';

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(body);
}

function ok(res, data = null) {
  sendJson(res, 200, { code: 200, message: 'success', data });
}

function fail(res, status, message) {
  sendJson(res, status, { code: status, message: String(message || 'error') });
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 32 * 1024 * 1024) {
        reject(new Error('request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const raw = await readRawBody(req);
  if (!raw.length) return {};
  return JSON.parse(raw.toString('utf8'));
}

function parseMultipartFile(raw, contentType) {
  const match = String(contentType || '').match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!match) throw new Error('missing multipart boundary');
  const boundary = match[1] || match[2];
  const text = raw.toString('utf8');
  const parts = text.split(`--${boundary}`);
  for (const part of parts) {
    const sepIdx = part.indexOf('\r\n\r\n');
    const sepLen = sepIdx >= 0 ? 4 : 2;
    const altIdx = sepIdx >= 0 ? sepIdx : part.indexOf('\n\n');
    if (altIdx < 0) continue;
    const header = part.slice(0, altIdx);
    if (!header.includes('name="file"')) continue;
    let content = part.slice(altIdx + sepLen);
    if (content.endsWith('\r\n')) content = content.slice(0, -2);
    else if (content.endsWith('\n')) content = content.slice(0, -1);
    return content;
  }
  throw new Error("missing upload file field 'file'");
}

export function protectHttpHandler(connection, handler) {
  if (typeof connection?.admit !== 'function') throw new Error('Octopus requires DSH connection.admit for HTTP access control');
  return async (req, res) => {
    let admission;
    try {
      admission = connection.admit(req);
    } catch {
      return fail(res, 503, 'host_admission_unavailable');
    }
    if ('rejection' in admission) return fail(res, admission.rejection, admission.rejection === 401 ? 'unauthorized' : 'forbidden');
    const peer = admission.peer;
    if (peer.principal.kind !== 'owner' || peer.signal.aborted) return fail(res, 403, 'forbidden');
    const close = () => { if (!res.writableEnded) res.end(); };
    const cleanup = () => {
      peer.signal.removeEventListener('abort', close);
      res.removeListener('close', cleanup);
      res.removeListener('finish', cleanup);
    };
    peer.signal.addEventListener('abort', close, { once: true });
    res.once('close', cleanup);
    res.once('finish', cleanup);
    try {
      return await handler(req, res);
    } catch (error) {
      cleanup();
      throw error;
    }
  };
}

export function createHttpHandler({ store, runtime, archiveFailure, probe, priceCache, getAttributionHeaders, onCatalogChanged, xingchiLogin, balanceTokens, modelCatalog, modelSync }) {
  const PREFIX = '/__dsh-octopus';
  const activeStreams = new Set();
  const channelBalances = getChannelBalanceMonitor(store, balanceTokens ? {
    resolveAccessToken: (id, url) => balanceTokens.resolve(id, url),
  } : {});
  const queryChannelBalance = input => channelBalances.query(input);

  function trackSseStream(req, res, hb, unsub) {
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(hb);
      try {
        unsub?.();
      } catch {}
      activeStreams.delete(close);
      if (!res.writableEnded) {
        try {
          res.end();
        } catch {}
      }
    };
    activeStreams.add(close);
    req.on('close', close);
    res.on('close', close);
    return close;
  }

  function closeAllStreams() {
    for (const close of [...activeStreams]) {
      close();
    }
  }

  async function handleHttp(req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname.startsWith(PREFIX)
      ? url.pathname.slice(PREFIX.length) || '/'
      : url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      if (pathname === '/api/v1/version' && method === 'GET') {
        res.setHeader('cache-control', 'no-store');
        const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
        return ok(res, { version });
      }
      if (pathname === '/api/v1/health' && method === 'GET') {
        return ok(res, { status: 'ok', version: pluginVersion });
      }

      if (pathname === '/api/v1/channel/xingchi-login' && (method === 'GET' || method === 'POST')) {
        res.setHeader('cache-control', 'no-store');
        const peer = req.socket?.remoteAddress;
        const origin = req.headers?.origin;
        const host = req.headers?.host;
        if ((peer && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer)) || req.headers?.['sec-fetch-site'] === 'cross-site' || (origin && (!host || !['http://' + host, 'https://' + host].includes(origin)))) return fail(res, 403, 'xingchi_local_only');
        if (!xingchiLogin) return fail(res, 503, 'xingchi_credentials_unavailable');
        if (method === 'GET') return ok(res, await xingchiLogin.status(Number(url.searchParams.get('channel_id'))));
        const body = await readJsonBody(req);
        if (body.action === 'start') return ok(res, await xingchiLogin.start(body.channel_id));
        if (body.action === 'cancel') return ok(res, await xingchiLogin.cancel(body.channel_id));
        return fail(res, 400, 'xingchi_login_invalid_action');
      }

      if (pathname === '/api/v1/channel/balance-token' && (method === 'GET' || method === 'POST')) {
        res.setHeader('cache-control', 'no-store');
        const peer = req.socket?.remoteAddress;
        const origin = req.headers?.origin;
        const host = req.headers?.host;
        if ((peer && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer)) || req.headers?.['sec-fetch-site'] === 'cross-site' || (origin && (!host || !['http://' + host, 'https://' + host].includes(origin)))) return fail(res, 403, 'balance_token_local_only');
        if (!balanceTokens) return fail(res, 503, 'balance_credentials_unavailable');
        try {
          const body = method === 'POST' ? await readJsonBody(req) : {};
          const id = Number(method === 'GET' ? url.searchParams.get('channel_id') : body.channel_id);
          if (!Number.isSafeInteger(id) || id <= 0) return fail(res, 400, 'balance_invalid_request');
          let channel;
          try { channel = store.channelDetailGet(id); } catch { return fail(res, 404, 'balance_channel_missing'); }
          let config;
          try { config = normalizeBalanceConfig(channel.balance_config); }
          catch (error) { return fail(res, 400, error?.message === 'balance_invalid_divisor' ? error.message : 'balance_invalid_url'); }
          if (!config.url) return fail(res, 400, 'balance_invalid_url');
          const targetUrl = /^https?:\/\//i.test(config.url)
            ? config.url
            : String(channel.base_url || '').trim().replace(/\/+$/, '') + '/' + config.url.replace(/^\/+/, '');
          balanceTokenOrigin(targetUrl);
          if (method === 'GET') return ok(res, await balanceTokens.status(id, targetUrl));
          if (body.remove === true) return ok(res, await balanceTokens.remove(id));
          return ok(res, await balanceTokens.save(id, targetUrl, body.token));
        } catch (error) {
          const code = error?.message;
          const safeCodes = new Set([
            'balance_invalid_request', 'balance_invalid_url', 'balance_invalid_key',
            'balance_credentials_unavailable', 'balance_token_save_failed', 'balance_token_remove_failed',
          ]);
          if (safeCodes.has(code)) return fail(res, code === 'balance_credentials_unavailable' ? 503 : 400, code);
          return fail(res, 503, 'balance_credentials_unavailable');
        }
      }

      // Channel routes
      if (pathname === '/api/v1/channel/balance-cache' && method === 'GET') {
        res.setHeader('cache-control', 'no-store');
        return ok(res, channelBalances.snapshot());
      }
      if (pathname === '/api/v1/channel/balance' && method === 'POST') {
        res.setHeader('cache-control', 'no-store');
        const body = await readJsonBody(req);
        return ok(res, await queryChannelBalance(body));
      }
      if (pathname.startsWith('/api/v1/channel/detail/') && method === 'GET') {
        const id = Number(pathname.slice('/api/v1/channel/detail/'.length));
        return ok(res, store.channelDetailGet(id));
      }
      if (pathname === '/api/v1/channel/stats' && method === 'GET') {
        const days = Number(url.searchParams.get('days') || '0');
        return ok(res, store.channelStatsList(days));
      }
      if (pathname === '/api/v1/channel/grants' && method === 'GET') {
        return ok(res, store.channelGrantCandidates());
      }
      if (pathname === '/api/v1/channel/create' && method === 'POST') {
        const body = await readJsonBody(req);
        const detail = store.channelCreate(body);
        if (Array.isArray(body.model_metadata)) store.modelDiscoverySave(detail.id, body.model_metadata);
        onCatalogChanged?.();
        return ok(res, detail);
      }
      if (pathname === '/api/v1/channel/update' && method === 'POST') {
        const body = await readJsonBody(req);
        const detail = store.channelUpdate(body);
        if (Array.isArray(body.model_metadata)) store.modelDiscoverySave(detail.id, body.model_metadata);
        onCatalogChanged?.();
        return ok(res, detail);
      }
      if (pathname === '/api/v1/channel/enable' && method === 'POST') {
        const body = await readJsonBody(req);
        store.channelEnable(body.id, body.enabled);
        onCatalogChanged?.();
        return ok(res, null);
      }
      if (pathname.startsWith('/api/v1/channel/delete/') && method === 'DELETE') {
        const id = Number(pathname.slice('/api/v1/channel/delete/'.length));
        store.channelDelete(id);
        onCatalogChanged?.();
        return ok(res, null);
      }
      if (pathname === '/api/v1/channel/fetch-model' && method === 'POST') {
        const body = await readJsonBody(req);
        const globalFilter = store.settingGet(SETTING_KEY.ModelFilter);
        const globalProxy = store.settingGet(SETTING_KEY.ProxyURL);
        const models = await fetchUpstreamModels(
          body.channel,
          body.key,
          globalFilter,
          globalProxy,
          getAttributionHeaders?.() || {},
        );
        return ok(res, models);
      }
      if (pathname === '/api/v1/channel/assign-models' && method === 'POST') {
        const body = await readJsonBody(req);
        const results = store.groupAssignChannelModels(body);
        const touched = new Set();
        for (const r of results) {
          if (!r.skipped && r.group_id && !touched.has(r.group_id)) {
            touched.add(r.group_id);
            runtime.publishGroupChanged(store.groupGet(r.group_id));
          }
        }
        onCatalogChanged?.();
        return ok(res, results);
      }
      if (pathname === '/api/v1/channel/probe-models' && method === 'POST') {
        const body = await readJsonBody(req);
        const results = await probe.probeChannelModels(body);
        return ok(res, results);
      }

      if (pathname === '/api/v1/model/configs' && method === 'GET') return ok(res, store.modelConfigList());
      if (pathname === '/api/v1/model/config' && method === 'GET') return ok(res, store.modelConfigGet(url.searchParams.get('name'), Number(url.searchParams.get('channel_id') || 0)));
      if (pathname === '/api/v1/model/config' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = store.modelConfigSave(body);
        onCatalogChanged?.();
        return ok(res, result);
      }
      if (pathname === '/api/v1/model/catalog' && method === 'GET') return ok(res, store.modelCatalogList(url.searchParams.get('q') || ''));
      if (pathname === '/api/v1/model/catalog/refresh' && method === 'POST') {
        return ok(res, await modelSync.refresh());
      }
      if (pathname === '/api/v1/model/discover' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = await modelCatalog.discover(body.channel_id);
        onCatalogChanged?.();
        return ok(res, result);
      }
      if (pathname === '/api/v1/model/discovery' && method === 'POST') {
        const body = await readJsonBody(req);
        store.modelDiscoverySave(body.channel_id, body.models || []);
        onCatalogChanged?.();
        return ok(res);
      }

      // Group routes
      if (pathname === '/api/v1/group/list' && method === 'GET') {
        const groups = store.groupList().map((g) => runtime.formatGroupResponse(g));
        return ok(res, groups);
      }
      if (pathname.startsWith('/api/v1/group/get/') && method === 'GET') {
        const id = Number(pathname.slice('/api/v1/group/get/'.length));
        const g = store.groupGet(id);
        return ok(res, runtime.formatGroupResponse(g));
      }
      if (pathname === '/api/v1/group/events' && method === 'GET') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        });
        res.write(': connected\n\n');
        const unsub = runtime.subscribeGroupEvents((eventName, data) => {
          if (res.writableEnded) return;
          res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
        });
        const hb = setInterval(() => {
          if (!res.writableEnded) res.write(': ping\n\n');
        }, 15_000);
        trackSseStream(req, res, hb, unsub);
        return;
      }
      if (pathname === '/api/v1/group/create' && method === 'POST') {
        const body = await readJsonBody(req);
        const g = store.groupCreate(body);
        runtime.publishGroupChanged(g);
        onCatalogChanged?.();
        return ok(res, runtime.formatGroupResponse(g));
      }
      if (pathname.startsWith('/api/v1/group/update/') && method === 'POST') {
        const id = Number(pathname.slice('/api/v1/group/update/'.length));
        const body = await readJsonBody(req);
        const { group, modeChanged } = store.groupUpdate(id, body);
        if (modeChanged) runtime.resetRouteState(group.id);
        runtime.publishGroupChanged(group);
        onCatalogChanged?.();
        return ok(res, runtime.formatGroupResponse(group));
      }
      if (pathname.startsWith('/api/v1/group/delete/') && method === 'DELETE') {
        const id = Number(pathname.slice('/api/v1/group/delete/'.length));
        store.groupDelete(id);
        runtime.resetRouteState(id);
        runtime.publishGroupDeleted(id);
        onCatalogChanged?.();
        return ok(res, null);
      }
      if (pathname.startsWith('/api/v1/group/probe/') && method === 'POST') {
        const parts = pathname.slice('/api/v1/group/probe/'.length).split('/').filter(Boolean);
        const body = await readJsonBody(req);
        if (parts.length === 2) {
          const result = await probe.probeGroupItem(Number(parts[0]), Number(parts[1]), {
            streaming: Boolean(body.streaming),
          });
          return ok(res, result);
        }
        const results = await probe.probeGroup(Number(parts[0]), body.item_ids, {
          streaming: Boolean(body.streaming),
        });
        return ok(res, results);
      }
      if (pathname.startsWith('/api/v1/group/iq/') && method === 'POST') {
        const parts = pathname.slice('/api/v1/group/iq/'.length).split('/').filter(Boolean);
        const body = await readJsonBody(req);
        if (parts.length === 2) {
          const result = await probe.probeGroupItem(Number(parts[0]), Number(parts[1]), { iq: true });
          return ok(res, result);
        }
        const results = await probe.probeGroup(Number(parts[0]), body.item_ids, { iq: true });
        return ok(res, results);
      }
      if (pathname.startsWith('/api/v1/group/add-channel/') && method === 'POST') {
        const parts = pathname.slice('/api/v1/group/add-channel/'.length).split('/').filter(Boolean);
        const group = store.groupAddChannel(Number(parts[0]), Number(parts[1]));
        runtime.publishGroupChanged(group);
        return ok(res, runtime.formatGroupResponse(group));
      }

      // Model price routes
      if (pathname === '/api/v1/model/list' && method === 'GET') {
        return ok(res, store.llmList());
      }
      if (pathname === '/api/v1/model/create' && method === 'POST') {
        const body = await readJsonBody(req);
        return ok(res, store.llmCreate(body));
      }
      if (pathname === '/api/v1/model/update' && method === 'POST') {
        const body = await readJsonBody(req);
        return ok(res, store.llmUpdate(body));
      }
      if (pathname === '/api/v1/model/delete' && method === 'POST') {
        const body = await readJsonBody(req);
        store.llmDelete(body.name);
        return ok(res, null);
      }
      if (pathname === '/api/v1/model/update-price' && method === 'POST') {
        return ok(res, await priceCache.refresh());
      }
      // Daily sync only fills missing prices; rebuild explicitly rewrites existing rows,
      // so prices edited by hand survive until the user asks for a rebuild.
      if (pathname === '/api/v1/model/rebuild-price' && method === 'POST') {
        return ok(res, { count: priceCache.applyPrices() });
      }
      if (pathname === '/api/v1/model/last-update-time' && method === 'GET') {
        return ok(res, store.settingGet(SETTING_KEY.ModelPriceLastUpdate));
      }

      // Stats routes
      if (pathname === '/api/v1/stats/daily' && method === 'GET') {
        return ok(res, store.statsDailyGet());
      }
      if (pathname === '/api/v1/stats/hourly' && method === 'GET') {
        return ok(res, store.statsHourlyGet());
      }
      if (pathname === '/api/v1/stats/total' && method === 'GET') {
        return ok(res, store.statsTotalGet());
      }
      if (pathname === '/api/v1/stats/group' && method === 'GET') {
        const days = Number(url.searchParams.get('days') || '0');
        return ok(res, store.statsGroupList(days));
      }
      if (pathname === '/api/v1/stats/apikey' && method === 'GET') {
        return ok(res, []);
      }
      if (pathname === '/api/v1/stats/clear' && method === 'DELETE') {
        return ok(res, store.statsClear());
      }

      // Log routes
      if (pathname === '/api/v1/log/overview/stream' && method === 'GET') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        });
        const snapshot = runtime.listLogsSnapshot();
        res.write(`event: retention\ndata: ${runtime.getLogRetentionLimit()}\n\nevent: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`);
        const unsub = runtime.subscribeLogEvents((eventName, payload) => {
          if (res.writableEnded) return;
          const ev = payload === undefined ? 'log' : eventName;
          const data = payload === undefined ? eventName : payload;
          res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
        });
        const hb = setInterval(() => {
          if (!res.writableEnded) res.write(': ping\n\n');
        }, 15_000);
        trackSseStream(req, res, hb, unsub);
        return;
      }
      if (pathname.startsWith('/api/v1/log/request-body/') && method === 'GET') {
        const id = Number(pathname.slice('/api/v1/log/request-body/'.length));
        return ok(res, runtime.getLogRequestBody(id));
      }
      if (pathname.startsWith('/api/v1/log/response-body/') && method === 'GET') {
        const id = Number(pathname.slice('/api/v1/log/response-body/'.length));
        return ok(res, runtime.getLogResponseBody(id));
      }
      if (pathname.startsWith('/api/v1/log/stop/') && method === 'POST') {
        const parts = pathname.slice('/api/v1/log/stop/'.length).split('/').filter(Boolean);
        runtime.stopRequest(Number(parts[0]), parts[1] !== undefined ? Number(parts[1]) : undefined);
        res.statusCode = 204;
        res.end();
        return;
      }
      if (pathname === '/api/v1/log/clear' && method === 'DELETE') {
        runtime.clearCompletedLogs();
        res.statusCode = 204;
        res.end();
        return;
      }

      // Scheduled probe routes
      if (pathname === '/api/v1/scheduled-probe/list' && method === 'GET') {
        const views = store.scheduledProbeList().map((p) => ({
          ...p,
          rows: probe.buildScheduledRows(p),
        }));
        return ok(res, views);
      }
      if (pathname === '/api/v1/scheduled-probe/create' && method === 'POST') {
        const body = await readJsonBody(req);
        const created = store.scheduledProbeCreate(body);
        probe.resetScheduledCursor(created.id);
        return ok(res, { ...created, rows: probe.buildScheduledRows(created) });
      }
      if (pathname.startsWith('/api/v1/scheduled-probe/update/') && method === 'POST') {
        const id = Number(pathname.slice('/api/v1/scheduled-probe/update/'.length));
        const body = await readJsonBody(req);
        const updated = store.scheduledProbeUpdate(id, body);
        probe.resetScheduledCursor(updated.id);
        return ok(res, { ...updated, rows: probe.buildScheduledRows(updated) });
      }
      if (pathname.startsWith('/api/v1/scheduled-probe/delete/') && method === 'DELETE') {
        const id = Number(pathname.slice('/api/v1/scheduled-probe/delete/'.length));
        const grantIds = store.scheduledProbeDelete(id);
        runtime.forgetScheduledProbeResults(grantIds);
        probe.resetScheduledCursor(id);
        return ok(res, null);
      }
      if (pathname.startsWith('/api/v1/scheduled-probe/probe/') && method === 'POST') {
        const id = Number(pathname.slice('/api/v1/scheduled-probe/probe/'.length));
        const rows = await probe.probeScheduledNow(id, { iq: false });
        return ok(res, rows);
      }
      if (pathname.startsWith('/api/v1/scheduled-probe/iq/') && method === 'POST') {
        const id = Number(pathname.slice('/api/v1/scheduled-probe/iq/'.length));
        const rows = await probe.probeScheduledNow(id, { iq: true });
        return ok(res, rows);
      }
      if (pathname.startsWith('/api/v1/scheduled-probe/probe-grant/') && method === 'POST') {
        const grantId = Number(pathname.slice('/api/v1/scheduled-probe/probe-grant/'.length));
        const result = await probe.probeSingleScheduledGrant(grantId, { iq: false });
        return ok(res, result);
      }
      if (pathname.startsWith('/api/v1/scheduled-probe/iq-grant/') && method === 'POST') {
        const grantId = Number(pathname.slice('/api/v1/scheduled-probe/iq-grant/'.length));
        const result = await probe.probeSingleScheduledGrant(grantId, { iq: true });
        return ok(res, result);
      }
      if (pathname.startsWith('/api/v1/scheduled-probe/credential/') && method === 'POST') {
        const id = Number(pathname.slice('/api/v1/scheduled-probe/credential/'.length));
        const body = await readJsonBody(req);
        const updated = store.scheduledProbeSetCredentialExcluded(
          id,
          body.channel_id,
          body.model_name,
          body.key_name,
        );
        return ok(res, { ...updated, rows: probe.buildScheduledRows(updated) });
      }
      if (pathname.startsWith('/api/v1/scheduled-probe/order/') && method === 'POST') {
        const id = Number(pathname.slice('/api/v1/scheduled-probe/order/'.length));
        const body = await readJsonBody(req);
        const updated = store.scheduledProbeSetOrder(id, body.order);
        return ok(res, { ...updated, rows: probe.buildScheduledRows(updated) });
      }

      // Setting & backup routes
      if (pathname === '/api/v1/setting/list' && method === 'GET') {
        return ok(res, store.settingList());
      }
      if (pathname === '/api/v1/setting/set' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = store.settingSet(body.key, body.value);
        if (result.key === SETTING_KEY.LogRetentionLimit) runtime.setLogRetentionLimit(result.value);
        if (result.key === SETTING_KEY.FailureArchiveRetentionDays) archiveFailure.setRetentionDays(result.value);
        return ok(res, result);
      }
      if (pathname === '/api/v1/setting/export' && method === 'GET') {
        const dump = store.exportAll();
        const pad = (n) => String(n).padStart(2, '0');
        const d = new Date();
        const ts = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
        res.statusCode = 200;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.setHeader('content-disposition', `attachment; filename="octopus-export-${ts}.json"`);
        res.end(JSON.stringify(dump, null, 2));
        return;
      }
      if (pathname === '/api/v1/setting/import' && method === 'POST') {
        const raw = await readRawBody(req);
        const contentType = req.headers['content-type'] || '';
        const text = contentType.includes('multipart/form-data')
          ? parseMultipartFile(raw, contentType)
          : raw.toString('utf8');
        const dump = JSON.parse(text);
        const result = store.importIncremental(dump);
        runtime.setLogRetentionLimit(store.settingGet(SETTING_KEY.LogRetentionLimit));
        archiveFailure?.setRetentionDays(store.settingGet(SETTING_KEY.FailureArchiveRetentionDays));
        onCatalogChanged?.();
        return ok(res, result);
      }

      return fail(res, 404, `not found: ${method} ${pathname}`);
    } catch (err) {
      return fail(res, 400, err?.message || String(err));
    }
  }

  handleHttp.closeAllStreams = closeAllStreams;
  return handleHttp;
}
