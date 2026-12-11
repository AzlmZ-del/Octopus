import {
  PROBE_RESULT_TTL_MS,
  PROBE_VOTE_DOWN,
  ROUTE_PINNED_FAILURE_THRESHOLD,
  ROUTE_SCORE_MAX,
  ROUTE_SUCCESS_STREAK,
  SCORE_STEP_TTL_MS,
  parseLogRetentionLimit,
} from './constants.js';

export function probeFresh(result, now = Date.now()) {
  if (!result) return false;
  if (result.expires_at > 0) return result.expires_at > now;
  return result.probed_at + PROBE_RESULT_TTL_MS > now;
}

export function baseScore(route, itemId, now = Date.now()) {
  const score = route.scores[itemId] || 0;
  if (!score) return 0;
  const at = route.score_at[itemId] || 0;
  if (!at) return score;
  const steps = Math.floor((now - at) / SCORE_STEP_TTL_MS);
  if (steps <= 0) return score;
  return score > 0 ? Math.max(score - steps, 0) : Math.min(score + steps, 0);
}

function markScore(route, itemId, now, delta) {
  const next = Math.max(-ROUTE_SCORE_MAX, Math.min(ROUTE_SCORE_MAX, baseScore(route, itemId, now) + delta));
  if (next === 0) {
    delete route.scores[itemId];
    delete route.score_at[itemId];
    return;
  }
  route.scores[itemId] = next;
  route.score_at[itemId] = now;
}

function freshProbes(route, now = Date.now()) {
  const out = {};
  for (const [idStr, p] of Object.entries(route.probes || {})) {
    if (probeFresh(p, now)) out[idStr] = p;
    else delete route.probes[idStr];
  }
  return out;
}

function baseScoresAt(route, now = Date.now()) {
  const scores = {};
  const score_at = {};
  for (const idStr of Object.keys(route.scores || {})) {
    const score = baseScore(route, Number(idStr), now);
    if (score !== 0) {
      scores[idStr] = score;
      score_at[idStr] = route.score_at[idStr] || 0;
    }
  }
  return { scores, score_at };
}

function effectiveScore(route, itemId, now) {
  let score = baseScore(route, itemId, now);
  const p = route.probes[itemId];
  if (p && probeFresh(p, now)) {
    score += p.ok ? ROUTE_SCORE_MAX : PROBE_VOTE_DOWN;
  }
  return score;
}

function orderGroupItems(group, route, now = Date.now()) {
  return [...(group.items || [])].sort((a, b) => {
    const sa = effectiveScore(route, a.id, now);
    const sb = effectiveScore(route, b.id, now);
    if (sa !== sb) return sb - sa;
    return a.priority - b.priority;
  });
}

export function createRuntimeManager({ archiveFailure = () => {}, logRetentionLimit = 100, logHistory } = {}) {
  let retentionLimit = parseLogRetentionLimit(logRetentionLimit);
  const routes = new Map();
  const groupListeners = new Set();
  const scheduledProbeResults = new Map();

  const requestLogs = new Map();
  const pendingLogs = new Map();
  const requestBodies = new Map();
  const responseBodies = new Map();
  const activeControllers = new Map();
  const logListeners = new Set();
  let nextRequestId = logHistory?.nextId() ?? 1;
  for (const { entry, requestBody, responseBody } of logHistory?.load() ?? []) {
    const interrupted = entry.status === 'running' || entry.status === 'committed';
    if (interrupted) {
      entry.status = 'canceled';
      entry.sending = false;
      entry.error = 'Request interrupted by gateway restart';
      entry.error_code = 'GATEWAY_RESTARTED';
    }
    requestLogs.set(entry.id, entry);
    if (requestBody) requestBodies.set(entry.id, requestBody);
    if (responseBody) responseBodies.set(entry.id, responseBody);
    if (interrupted) persistRequestLog(entry.id);
  }
  trimRequestLogs();

  function persistRequestLog(id) {
    const entry = requestLogs.get(id);
    if (!entry || !logHistory) return;
    try {
      logHistory.save(snapshotLog(entry), requestBodies.get(id) || '', responseBodies.get(id) || '');
    } catch (error) {
      console.error('[octopus] failed to persist request log:', error?.code || 'log_write_failed');
    }
  }

  function ensureRoute(group) {
    let route = routes.get(group.id);
    if (!route) {
      route = {
        group_id: group.id,
        current_item_id: 0,
        probe_item_id: 0,
        affinity_until: 0,
        cooldowns: {},
        scores: {},
        score_at: {},
        probes: {},
        affinityArmed: false,
        successes: {},
        pinnedFailures: {},
      };
      routes.set(group.id, route);
    }
    const validIds = new Set((group.items || []).map((i) => i.id));
    if (route.current_item_id && !validIds.has(route.current_item_id)) {
      route.current_item_id = 0;
      route.affinity_until = 0;
      route.affinityArmed = false;
    }
    if (route.probe_item_id && !validIds.has(route.probe_item_id)) {
      route.probe_item_id = 0;
    }
    for (const idStr of Object.keys(route.cooldowns)) {
      if (!validIds.has(Number(idStr))) delete route.cooldowns[idStr];
    }
    for (const idStr of Object.keys(route.scores)) {
      if (!validIds.has(Number(idStr))) {
        delete route.scores[idStr];
        delete route.score_at[idStr];
      }
    }
    for (const idStr of Object.keys(route.probes)) {
      if (!validIds.has(Number(idStr))) delete route.probes[idStr];
    }
    return route;
  }

  function snapshotRouteState(route, now = Date.now()) {
    const { scores, score_at } = baseScoresAt(route, now);
    const cooldowns = {};
    for (const [k, v] of Object.entries(route.cooldowns)) {
      if (v > now) cooldowns[k] = v;
    }
    return {
      group_id: route.group_id,
      current_item_id: route.current_item_id,
      probe_item_id: route.probe_item_id,
      affinity_until: route.affinity_until > now ? route.affinity_until : 0,
      cooldowns,
      scores,
      score_at,
      probes: freshProbes(route, now),
    };
  }

  function routeStateOf(group) {
    const now = Date.now();
    const route = routes.get(group.id);
    if (group.mode === 'manual') {
      return {
        group_id: group.id,
        current_item_id: group.active_item_id || 0,
        probe_item_id: 0,
        affinity_until: 0,
        cooldowns: {},
        scores: {},
        score_at: {},
        probes: route ? freshProbes(route, now) : {},
      };
    }
    if (!route) {
      return {
        group_id: group.id,
        current_item_id: 0,
        probe_item_id: 0,
        affinity_until: 0,
        cooldowns: {},
        scores: {},
        score_at: {},
        probes: {},
      };
    }
    return snapshotRouteState(route, now);
  }

  function emitGroupEvent(eventName, data) {
    for (const listener of groupListeners) {
      try {
        listener(eventName, data);
      } catch {}
    }
  }

  function publishRuntime(route) {
    emitGroupEvent('runtime', snapshotRouteState(route, Date.now()));
  }

  function formatGroupResponse(group) {
    return {
      id: group.id,
      name: group.name,
      mode: group.mode,
      pinned_item_id: group.pinned_item_id,
      relay_config: group.relay_config,
      items: group.items,
      runtime: routeStateOf(group),
    };
  }

  function publishGroupChanged(group) {
    emitGroupEvent('changed', formatGroupResponse(group));
  }

  function publishGroupDeleted(groupId) {
    emitGroupEvent('deleted', groupId);
  }

  function resetRouteState(groupId) {
    routes.delete(Number(groupId));
  }

  function pickGroupItem(group) {
    if (group.mode === 'manual') {
      return (group.items || []).find((i) => i.id === group.active_item_id) || null;
    }
    group = { ...group, items: (group.items || []).filter(item => item.available !== false) };
    const route = ensureRoute(group);
    const now = Date.now();
    if (route.affinity_until <= now) route.affinity_until = 0;

    if (group.pinned_item_id) {
      const pinned = (group.items || []).find((i) => i.id === group.pinned_item_id);
      if (pinned) {
        const deadline = route.cooldowns[pinned.id];
        if (!deadline || deadline <= now) {
          let changed = false;
          if (deadline !== undefined) {
            delete route.cooldowns[pinned.id];
            changed = true;
          }
          if (route.current_item_id !== pinned.id) {
            route.current_item_id = pinned.id;
            route.affinity_until = 0;
            changed = true;
          }
          if (changed) publishRuntime(route);
          return pinned;
        }
      }
    }

    if (route.current_item_id && route.affinity_until > now) {
      const cur = (group.items || []).find((i) => i.id === route.current_item_id);
      if (cur) return cur;
    }

    for (const item of orderGroupItems(group, route, now)) {
      if (item.id === route.current_item_id) break;
      const deadline = route.cooldowns[item.id];
      const cooling = deadline !== undefined;
      if (cooling && deadline > now) continue;
      if (cooling) {
        if (route.probe_item_id !== 0) continue;
        route.probe_item_id = item.id;
        publishRuntime(route);
        return item;
      }
      route.current_item_id = item.id;
      publishRuntime(route);
      return item;
    }

    if (route.current_item_id) {
      const cur = (group.items || []).find((i) => i.id === route.current_item_id);
      if (cur && (!route.cooldowns[cur.id] || route.cooldowns[cur.id] <= now)) return cur;
    }

    for (const item of orderGroupItems(group, route, now)) {
      const deadline = route.cooldowns[item.id];
      if (!deadline || deadline <= now) {
        route.current_item_id = item.id;
        publishRuntime(route);
        return item;
      }
    }
    return null;
  }

  function releaseRouteProbe(group, itemId) {
    if (group.mode === 'manual') return;
    const route = routes.get(group.id);
    if (!route || route.probe_item_id !== itemId) return;
    route.probe_item_id = 0;
    publishRuntime(route);
  }

  function recordRouteSuccess(group, itemId) {
    if (group.mode === 'manual') return;
    const route = ensureRoute(group);
    const now = Date.now();
    let changed = false;

    if (route.probe_item_id === itemId) {
      route.probe_item_id = 0;
      delete route.cooldowns[itemId];
      if (route.current_item_id === 0 || route.affinity_until <= now) {
        route.current_item_id = itemId;
        route.affinity_until = 0;
      }
      changed = true;
    }

    if (group.pinned_item_id && itemId === group.pinned_item_id) {
      if (route.pinnedFailures[itemId]) {
        delete route.pinnedFailures[itemId];
        changed = true;
      }
      const base = baseScore(route, itemId, now);
      if (base < 0) {
        markScore(route, itemId, now, -base);
        changed = true;
      }
    }

    if (baseScore(route, itemId, now) < 0) {
      markScore(route, itemId, now, 1);
      changed = true;
    } else if ((route.scores[itemId] || 0) < 0) {
      delete route.scores[itemId];
      delete route.score_at[itemId];
      changed = true;
    }

    route.successes[itemId] = (route.successes[itemId] || 0) + 1;
    if (route.successes[itemId] >= ROUTE_SUCCESS_STREAK) {
      route.successes[itemId] = 0;
      if ((route.scores[itemId] || 0) < ROUTE_SCORE_MAX) {
        markScore(route, itemId, now, 1);
        changed = true;
      }
    }

    if (route.current_item_id === itemId && route.affinityArmed) {
      route.affinityArmed = false;
      const affinitySec = group.relay_config?.member_affinity_seconds ?? 300;
      if (affinitySec > 0) {
        route.affinity_until = now + affinitySec * 1000;
        changed = true;
      }
    }

    if (changed) publishRuntime(route);
  }

  function recordRouteFailure(group, itemId, failuresInRequest) {
    if (group.mode === 'manual') return false;
    const route = ensureRoute(group);
    route.successes[itemId] = 0;

    if (group.pinned_item_id && itemId === group.pinned_item_id) {
      route.pinnedFailures[itemId] = (route.pinnedFailures[itemId] || 0) + 1;
      if (route.pinnedFailures[itemId] <= ROUTE_PINNED_FAILURE_THRESHOLD) return false;
    } else if (route.probe_item_id !== itemId && failuresInRequest < (group.relay_config?.member_max_attempts || 2)) {
      return false;
    }

    const now = Date.now();
    const cooldownSec = group.relay_config?.member_cooldown_seconds || 60;
    route.cooldowns[itemId] = now + cooldownSec * 1000;

    const repeatPenalty = (route.scores[itemId] || 0) < 0 && baseScore(route, itemId, now) === 0;
    markScore(route, itemId, now, repeatPenalty ? -2 : -1);

    if (route.probe_item_id === itemId) route.probe_item_id = 0;
    if (route.current_item_id === itemId) {
      route.current_item_id = 0;
      route.affinity_until = 0;
      route.affinityArmed = true;
    }
    publishRuntime(route);
    return true;
  }

  function recordRouteProbe(group, itemId, result) {
    const route = ensureRoute(group);
    route.probes[itemId] = result;
    if (result.ok && group.mode === 'failover') {
      const now = Date.now();
      delete route.cooldowns[itemId];
      if (baseScore(route, itemId, now) < 0) {
        markScore(route, itemId, now, -baseScore(route, itemId, now));
      }
    }
    publishRuntime(route);
  }

  function recordScheduledProbeResult(grantId, result) {
    scheduledProbeResults.set(grantId, result);
  }

  function getScheduledProbeResults(grantIds) {
    const out = new Map();
    for (const id of grantIds) {
      if (scheduledProbeResults.has(id)) out.set(id, scheduledProbeResults.get(id));
    }
    return out;
  }

  function forgetScheduledProbeResults(grantIds) {
    for (const id of grantIds) scheduledProbeResults.delete(id);
  }

  function emitLog(entry) {
    for (const listener of logListeners) {
      try {
        listener('log', entry);
      } catch {}
    }
  }

  function emitLogSnapshot(snapshot) {
    for (const listener of logListeners) {
      try {
        listener('snapshot', snapshot);
      } catch {}
    }
  }

  function trimRequestLogs() {
    const removed = [];
    while (requestLogs.size > retentionLimit) {
      const oldest = requestLogs.keys().next().value;
      requestLogs.delete(oldest);
      requestBodies.delete(oldest);
      responseBodies.delete(oldest);
      removed.push(oldest);
    }
    if (removed.length && logHistory) {
      try {
        logHistory.remove(removed);
      } catch (error) {
        console.error('[octopus] failed to trim request logs:', error?.code || 'log_trim_failed');
      }
    }
  }

  function setLogRetentionLimit(value) {
    retentionLimit = parseLogRetentionLimit(value);
    trimRequestLogs();
    for (const listener of logListeners) {
      try { listener('retention', retentionLimit); } catch {}
    }
    emitLogSnapshot(listLogsSnapshot());
  }

  function createRequestLog({ model, group_name = '', reasoning_effort = '', protocol = 2, group_id = 0, requestBody = '', api_key_name = 'DSH' }) {
    const id = nextRequestId++;
    const startedAt = new Date();
    const overview = {
      id,
      status: 'running',
      started_at: startedAt.toISOString(),
      duration: 0,
      first_token_duration: 0,
      stream_duration: 0,
      response_duration: 0,
      model,
      reasoning_effort,
      protocol,
      group_id,
      group_name,
      api_key_name,
      usage: {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0,
        prompt_tokens_details: { cached_tokens: 0, write_cached_tokens: 0 },
      },
      cost: 0,
      output_chars: 0,
      round: 0,
      round_started_at: startedAt.toISOString(),
      target_channel_key: '',
      target_key_name: '',
      target_model: '',
      target_protocol: protocol,
      sending: false,
      retry_errors: [],
      _startMs: startedAt.getTime(),
      _roundStartMs: startedAt.getTime(),
    };
    requestLogs.set(id, overview);
    pendingLogs.set(id, overview);
    trimRequestLogs();
    if (requestBody) requestBodies.set(id, requestBody);
    persistRequestLog(id);
    emitLog(snapshotLog(overview));
    return id;
  }

  function snapshotLog(entry) {
    const { _startMs, _roundStartMs, ...rest } = entry;
    return {
      ...rest,
      usage: {
        ...rest.usage,
        prompt_tokens_details: rest.usage.prompt_tokens_details ? { ...rest.usage.prompt_tokens_details } : null,
      },
      retry_errors: [...(rest.retry_errors || [])],
    };
  }

  function updateRequestLog(id, patch) {
    const entry = requestLogs.get(id) || pendingLogs.get(id);
    if (!entry) return;
    const wasFailed = entry.status === 'failed';
    Object.assign(entry, patch);
    if (entry.status === 'failed' && !wasFailed) archiveFailure(snapshotLog(entry));
    if (['failed', 'success', 'canceled'].includes(entry.status)) pendingLogs.delete(id);
    if (Object.keys(patch).some(key => key !== 'output_chars')) persistRequestLog(id);
    if (requestLogs.has(id)) emitLog(snapshotLog(entry));
  }

  function setLogResponseBody(id, body) {
    if (body && requestLogs.has(id)) {
      responseBodies.set(id, body);
      persistRequestLog(id);
    }
  }

  function registerAbortControllers(id, requestCtrl, roundCtrl) {
    activeControllers.set(id, { requestCtrl, roundCtrl });
  }

  function unregisterAbortControllers(id) {
    activeControllers.delete(id);
    pendingLogs.delete(id);
  }

  function stopRequest(id, round) {
    const ctrls = activeControllers.get(Number(id));
    if (!ctrls) return;
    if (round !== undefined) {
      ctrls.roundCtrl?.abort(new Error(`round ${round} stopped by user`));
    } else {
      ctrls.requestCtrl?.abort(new Error('request canceled by user'));
    }
  }

  function clearCompletedLogs() {
    const removed = [];
    for (const [id, entry] of requestLogs.entries()) {
      if (entry.status !== 'running' && entry.status !== 'committed') removed.push(id);
    }
    if (removed.length) logHistory?.remove(removed);
    for (const id of removed) {
      requestLogs.delete(id);
      requestBodies.delete(id);
      responseBodies.delete(id);
    }
    emitLogSnapshot(listLogsSnapshot());
  }

  function listLogsSnapshot() {
    return [...requestLogs.values()]
      .sort((a, b) => b.id - a.id)
      .map(snapshotLog);
  }

  return {
    routeStateOf,
    formatGroupResponse,
    publishGroupChanged,
    publishGroupDeleted,
    resetRouteState,
    pickGroupItem,
    releaseRouteProbe,
    recordRouteSuccess,
    recordRouteFailure,
    recordRouteProbe,
    recordScheduledProbeResult,
    getScheduledProbeResults,
    forgetScheduledProbeResults,
    subscribeGroupEvents(fn) {
      groupListeners.add(fn);
      return () => groupListeners.delete(fn);
    },
    createRequestLog,
    getLogRetentionLimit: () => retentionLimit,
    setLogRetentionLimit,
    updateRequestLog,
    setLogResponseBody,
    registerAbortControllers,
    unregisterAbortControllers,
    stopRequest,
    clearCompletedLogs,
    listLogsSnapshot,
    getLogRequestBody: (id) => requestBodies.get(Number(id)) || '',
    getLogResponseBody: (id) => responseBodies.get(Number(id)) || '',
    subscribeLogEvents(fn) {
      logListeners.add(fn);
      return () => logListeners.delete(fn);
    },
  };
}
