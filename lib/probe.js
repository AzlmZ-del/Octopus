import {
  DEFAULT_IQ_PROBE_ANSWER,
  DEFAULT_IQ_PROBE_PROMPT,
  DEFAULT_IQ_PROBE_QUESTION_ID,
  PROBE_RESULT_TTL_MS,
  PROTOCOL,
  SETTING_KEY,
} from './constants.js';
import {
  buildUpstreamRequest,
  selectProtocol,
  streamProtocolResponse,
  upstreamFetch,
} from './upstream.js';

const PROBE_PROMPT = 'hi';
const PROBE_MAX_TOKENS = 16;
const PROBE_HARD_TIMEOUT_MS = 45_000;
const IQ_PROBE_MAX_TOKENS = 2048;
const IQ_PROBE_HARD_TIMEOUT_MS = 90_000;
const PROBE_CONCURRENCY = 4;

export function parseIQAnswer(text) {
  const s = String(text || '').trim();
  if (!s) return { answer: '', ok: false };
  if ([...s].length <= 24) return lastNumber(s);
  const markerRe = /(?:答案|answer|最少|至少|minimum|at least)[^\d\n]{0,10}?(-?\d+)/gi;
  let lastMatch = null;
  let m;
  while ((m = markerRe.exec(s)) !== null) lastMatch = m[1];
  if (lastMatch !== null) return lastNumber(lastMatch);
  const lines = s.split('\n');
  const tail = lines[lines.length - 1].trim();
  if (lines.length > 1 && tail && [...tail].length <= 24) return lastNumber(tail);
  return { answer: '', ok: false };
}

function lastNumber(text) {
  const matches = String(text).match(/-?\d+/g);
  if (!matches || matches.length === 0) return { answer: '', ok: false };
  const n = Number.parseInt(matches[matches.length - 1], 10);
  if (!Number.isSafeInteger(n)) return { answer: '', ok: false };
  return { answer: String(n), ok: true };
}

export function iqAnswerMatches(replyAnswer, expected) {
  const a = String(replyAnswer || '').trim();
  const e = String(expected || '').trim();
  if (!a || !e) return false;
  if (/^-?\d+$/.test(e)) return Number.parseInt(a, 10) === Number.parseInt(e, 10);
  return a.toLowerCase().includes(e.toLowerCase());
}

export function isWindowOpen(probe, at = new Date()) {
  if (!probe.weekdays) return true;
  const day = (at.getDay() + 6) % 7;
  const hour = at.getHours();
  const hasDay = (d) => (probe.weekdays & (1 << d)) !== 0;
  if (probe.start_hour === probe.end_hour) return hasDay(day);
  if (probe.start_hour > probe.end_hour) {
    return hour >= probe.start_hour ? hasDay(day) : hour < probe.end_hour && hasDay((day + 6) % 7);
  }
  return hour >= probe.start_hour && hour < probe.end_hour && hasDay(day);
}

export function createProbeService({ store, runtime, getAttributionHeaders }) {
  async function executeGrantProbe(grantId, { streaming = false, iq = false, timeoutMs } = {}) {
    const startedAt = Date.now();
    let grant;
    try {
      grant = store.channelGrantGet(grantId);
    } catch (err) {
      return {
        grant_id: grantId,
        ok: false,
        latency_ms: 0,
        message: err.message,
        probed_at: startedAt,
      };
    }

    const question = iq
      ? {
          id: DEFAULT_IQ_PROBE_QUESTION_ID,
          prompt: store.settingGet(SETTING_KEY.IQProbePrompt).trim() || DEFAULT_IQ_PROBE_PROMPT,
          answer: store.settingGet(SETTING_KEY.IQProbeAnswer).trim() || DEFAULT_IQ_PROBE_ANSWER,
        }
      : null;

    const protocol = selectProtocol(grant.protocols || PROTOCOL.OpenAIChatCompletion);
    const prompt = question ? question.prompt : PROBE_PROMPT;
    const maxTokens = question ? IQ_PROBE_MAX_TOKENS : PROBE_MAX_TOKENS;
    const hardCap = question ? IQ_PROBE_HARD_TIMEOUT_MS : PROBE_HARD_TIMEOUT_MS;
    const effectiveTimeout = Math.min(timeoutMs || hardCap, hardCap);

    const reqSpec = buildUpstreamRequest(
      grant.channel,
      grant.key.key,
      protocol,
      {
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        maxTokens,
      },
      grant.model.name,
      { nonStream: !streaming },
    );

    const globalProxy = store.settingGet(SETTING_KEY.ProxyURL);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error(`probe timeout after ${effectiveTimeout}ms`)), effectiveTimeout);

    try {
      const res = await upstreamFetch(
        reqSpec.url,
        {
          method: 'POST',
          headers: reqSpec.headers,
          body: JSON.stringify(reqSpec.body),
          signal: ctrl.signal,
        },
        {
          proxy: grant.channel.proxy,
          channelProxy: grant.channel.channel_proxy,
          globalProxy,
          attribution: getAttributionHeaders?.() || {},
        },
      );

      if (!res.ok) {
        const errText = (await res.text().catch(() => '')).slice(0, 500);
        return {
          grant_id: grantId,
          ok: false,
          latency_ms: Date.now() - startedAt,
          message: `HTTP ${res.status}: ${errText || res.statusText}`,
          probed_at: Date.now(),
        };
      }

      let visibleText = '';
      for await (const chunk of streamProtocolResponse({
        response: res,
        protocol,
        signal: ctrl.signal,
      })) {
        if (chunk.type === 'text-delta') visibleText += chunk.text;
        else if (chunk.type === 'finish' && chunk.reason?.kind === 'error') {
          throw new Error(chunk.reason.failure?.message || 'probe failed');
        }
      }

      const latency_ms = Date.now() - startedAt;
      const probed_at = Date.now();
      let iqResult;
      if (question) {
        const parsed = parseIQAnswer(visibleText);
        iqResult = {
          question_id: question.id,
          answer: parsed.ok ? parsed.answer : '',
          correct: parsed.ok && iqAnswerMatches(parsed.answer, question.answer),
        };
      }

      return {
        grant_id: grantId,
        ok: true,
        latency_ms,
        message: '',
        probed_at,
        ...(iqResult ? { iq: iqResult } : {}),
      };
    } catch (err) {
      return {
        grant_id: grantId,
        ok: false,
        latency_ms: Date.now() - startedAt,
        message: err?.message || String(err),
        probed_at: Date.now(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  function landGrantProbeInGroups(grantId, result, expiresAt = 0) {
    const groups = store.groupList();
    for (const g of groups) {
      let touched = false;
      for (const item of g.items) {
        if (item.channel_grant_id === grantId) {
          runtime.recordRouteProbe(g, item.id, {
            group_id: g.id,
            item_id: item.id,
            ok: result.ok,
            latency_ms: result.latency_ms,
            message: result.message,
            probed_at: result.probed_at,
            expires_at: expiresAt,
            ...(result.iq ? { iq: result.iq } : {}),
          });
          touched = true;
        }
      }
      if (touched) runtime.publishGroupChanged(store.groupGet(g.id));
    }
  }

  async function runBounded(items, worker) {
    const results = new Array(items.length);
    let idx = 0;
    const runners = Array.from({ length: Math.min(PROBE_CONCURRENCY, items.length) }, async () => {
      while (idx < items.length) {
        const current = idx++;
        results[current] = await worker(items[current], current);
      }
    });
    await Promise.all(runners);
    return results;
  }

  async function probeGroupItem(groupId, itemId, { streaming = false, iq = false } = {}) {
    const group = store.groupGet(groupId);
    const item = group.items.find((i) => i.id === Number(itemId));
    if (!item) throw new Error('group item not found');
    const timeoutSec = streaming
      ? group.relay_config.member_stream_first_event_timeout_seconds
      : group.relay_config.member_non_stream_response_timeout_seconds;
    const raw = await executeGrantProbe(item.channel_grant_id, {
      streaming,
      iq,
      timeoutMs: timeoutSec * 1000,
    });
    const result = {
      group_id: group.id,
      item_id: item.id,
      ok: raw.ok,
      latency_ms: raw.latency_ms,
      message: raw.message,
      probed_at: raw.probed_at,
      expires_at: raw.probed_at + PROBE_RESULT_TTL_MS,
      ...(raw.iq ? { iq: raw.iq } : {}),
    };
    runtime.recordRouteProbe(group, item.id, result);
    return result;
  }

  async function probeGroup(groupId, itemIds = [], { streaming = false, iq = false } = {}) {
    const group = store.groupGet(groupId);
    const targets =
      Array.isArray(itemIds) && itemIds.length > 0
        ? group.items.filter((i) => itemIds.includes(i.id))
        : group.items;
    return runBounded(targets, (item) => probeGroupItem(group.id, item.id, { streaming, iq }));
  }

  async function probeChannelModels({ channel_id, model_names, key_name = '', streaming = false }) {
    const want = new Set((model_names || []).map((m) => String(m || '').trim()).filter(Boolean));
    const targets = store
      .channelGrantCandidates()
      .filter(
        (c) =>
          c.channel_id === Number(channel_id) &&
          c.available &&
          want.has(c.model_name) &&
          (!key_name || c.key_name === key_name),
      );
    return runBounded(targets, async (c) => {
      const res = await executeGrantProbe(c.id, { streaming });
      return {
        model_name: c.model_name,
        key_name: c.key_name,
        ok: res.ok,
        latency_ms: res.latency_ms,
        message: res.message,
      };
    });
  }

  function buildScheduledRows(probe) {
    const credits = store.scheduledProbeCredits(probe);
    const results = runtime.getScheduledProbeResults(credits.map((c) => c.grant_id));
    return credits.map((c) => {
      const r = results.get(c.grant_id);
      return {
        grant_id: c.grant_id,
        channel_id: c.channel_id,
        channel_name: c.channel_name,
        model_name: c.model_name,
        key_name: c.key_name,
        probed: Boolean(r),
        ok: Boolean(r?.ok),
        latency_ms: r?.latency_ms || 0,
        message: r?.message || '',
        probed_at: r?.probed_at || 0,
        iq_asked: Boolean(r?.iq),
        iq_answer: r?.iq?.answer || '',
        iq_correct: Boolean(r?.iq?.correct),
      };
    });
  }

  async function probeSingleScheduledGrant(grantId, { iq = false, expiresAt = 0 } = {}) {
    const raw = await executeGrantProbe(Number(grantId), { iq });
    const stored = { ...raw, item_id: Number(grantId), expires_at: expiresAt };
    runtime.recordScheduledProbeResult(Number(grantId), stored);
    landGrantProbeInGroups(Number(grantId), stored, expiresAt);
    return stored;
  }

  async function probeScheduledNow(probeId, { iq = false } = {}) {
    const probe = store.scheduledProbeGet(probeId);
    if (!probe) throw new Error('scheduled probe not found');
    const credits = store.scheduledProbeCredits(probe);
    if (credits.length === 0) throw new Error('no available credentials for this monitor');
    const expiresAt = Date.now() + Math.max(probe.interval_minutes, 1) * 60_000 * 2;
    await runBounded(credits, (c) => probeSingleScheduledGrant(c.grant_id, { iq, expiresAt }));
    return buildScheduledRows(probe);
  }

  const probeCursors = new Map();
  let tickTimer = null;

  function resetScheduledCursor(probeId) {
    probeCursors.delete(Number(probeId));
  }

  async function runSchedulerTick() {
    const now = new Date();
    const probes = store.scheduledProbeList();
    for (const probe of probes) {
      if (!probe.enabled || !isWindowOpen(probe, now)) continue;
      const credits = store.scheduledProbeCredits(probe);
      if (credits.length === 0) continue;
      const stepMs = Math.max(15_000, Math.floor((probe.interval_minutes * 60_000) / credits.length));
      const state = probeCursors.get(probe.id) || { index: 0, nextAt: 0 };
      if (Date.now() < state.nextAt) continue;

      const idx = state.index % credits.length;
      const credit = credits[idx];
      const jitter = Math.min(15_000, Math.floor(stepMs / 4));
      state.index = idx + 1;
      state.nextAt = Date.now() + stepMs + Math.floor((Math.random() * 2 - 1) * jitter);
      probeCursors.set(probe.id, state);

      const expiresAt = Date.now() + Math.max(probe.interval_minutes, 1) * 60_000 * 2;
      void probeSingleScheduledGrant(credit.grant_id, { iq: !probe.iq_disabled, expiresAt });
    }
  }

  function startScheduler() {
    if (tickTimer) return;
    tickTimer = setInterval(() => {
      void runSchedulerTick();
    }, 15_000);
    tickTimer.unref?.();
  }

  function stopScheduler() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  return {
    probeGroupItem,
    probeGroup,
    probeChannelModels,
    buildScheduledRows,
    probeSingleScheduledGrant,
    probeScheduledNow,
    resetScheduledCursor,
    startScheduler,
    stopScheduler,
  };
}
