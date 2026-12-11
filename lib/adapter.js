import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createOutputGate, createStreamWatchdog, isMeaningfulChunk } from './stream-progress.js';
import { getChannelBalanceMonitor } from './balance.js';
import { groupModelCapabilities, applyModelRequestCapabilities } from './model-request.js';
import { calculateTokenCost } from './prices.js';
import { PROTOCOL, SETTING_KEY } from './constants.js';
import {
  buildUpstreamRequest,
  selectProtocol,
  shouldStripReasoning,
  streamProtocolResponse,
  upstreamFetch,
} from './upstream.js';



const pluginVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export const PROVIDER_PREFIX = 'octopus-g';
export const AUTO_MODEL = 'auto';

export function groupProviderId(groupId) {
  return `${PROVIDER_PREFIX}${groupId}`;
}

export function parseGroupProvider(provider) {
  const match = /^octopus-g(\d+)$/.exec(String(provider || ''));
  return match ? Number(match[1]) : 0;
}

// Use bare model names when unique in a group so cost-meter price matching works directly; retain legacy @channel ids for existing sessions.
export function groupMemberEntries(group) {
  const items = (group.items || []).filter((item) => item.available);
  const channelKey = (item) => `${item.model_name}@${item.channel_name}`;
  const counts = new Map();
  const modelCounts = new Map();
  for (const item of items) {
    counts.set(channelKey(item), (counts.get(channelKey(item)) || 0) + 1);
    modelCounts.set(item.model_name, (modelCounts.get(item.model_name) || 0) + 1);
  }
  const seen = new Set();
  const seenLegacy = new Set();
  return items.map((item) => {
    const duplicateModel = modelCounts.get(item.model_name) > 1;
    let legacyId = channelKey(item);
    let id = duplicateModel ? legacyId : item.model_name;
    let name = duplicateModel ? `${item.model_name} · ${item.channel_name}` : item.model_name;
    if (counts.get(legacyId) > 1) {
      legacyId = `${legacyId}#${item.key_name}`;
      id = duplicateModel ? legacyId : `${id}#${item.key_name}`;
      name = `${name} · ${item.key_name}`;
    }
    if (seenLegacy.has(legacyId)) legacyId = `${legacyId}#${item.id}`;
    seenLegacy.add(legacyId);
    if (seen.has(id)) id = `${id}#${item.id}`;
    seen.add(id);
    return { id, legacyId, name, item };
  });
}

export function createOctopusAdapter({ store, runtime, getAttributionHeaders, getBridge, ensureBridge }) {
  const channelBalances = getChannelBalanceMonitor(store);
  const shutdown = new AbortController();
  const activeStreams = new Set();
  function contentHasImage(content) {
    return Array.isArray(content) && content.some((b) => b && b.type === 'image');
  }

  function resolveModalities(group, member, bridge) {
    if (!bridge) return ['text'];
    if (member) {
      return bridge.resolveModelInputModalities(member.item.model_name);
    }
    const items = (group.items || []).filter((item) => item.available);
    const merged = ['text'];
    for (const item of items) {
      const mods = bridge.resolveModelInputModalities(item.model_name);
      for (const mod of mods) {
        if (!merged.includes(mod)) merged.push(mod);
      }
    }
    return merged;
  }

  async function prepareRequestMessages(messages, bridge, signal) {
    const hasImages = (messages || []).some((m) => contentHasImage(m.content));
    if (!hasImages) return messages;

    for (const m of messages || []) {
      if (m.role !== 'user' && m.role !== 'tool' && contentHasImage(m.content)) {
        const err = new Error(`Octopus cannot represent an image in an in-history ${m.role} message`);
        err.code = 'UNSUPPORTED_CONTENT';
        throw err;
      }
    }

    const attachments = bridge?.resolveAttachments?.();
    if (!attachments) {
      const err = new Error('Octopus image input requires the durable attachment service');
      err.code = 'UNSUPPORTED_CONTENT';
      throw err;
    }

    const refs = new Map();
    for (const m of messages || []) {
      for (const b of m.content || []) {
        if (b && b.type === 'image' && b.offloaded !== true && b.attachment) {
          refs.set(b.attachment.attachmentId, b.attachment);
        }
      }
    }

    const orderedRefs = [...refs.values()];
    const prepared = await Promise.all(
      orderedRefs.map((ref) => attachments.readImageRequest(ref, bridge.requestImageTarget(ref), signal)),
    );
    const requestImages = new Map();
    for (let i = 0; i < orderedRefs.length; i++) {
      requestImages.set(orderedRefs[i].attachmentId, prepared[i]);
    }

    const offloadImages = bridge.requiredImageOffload(
      messages,
      (block) => requestImages.get(block.attachment.attachmentId)?.bytes || 0,
    );
    if (offloadImages > 0) {
      const err = new Error(
        `Octopus request images exceed the route image budget; ${offloadImages} more oldest occurrence(s) must be offloaded.`,
      );
      err.code = 'IMAGE_OFFLOAD_REQUIRED';
      err.offloadImages = offloadImages;
      throw err;
    }

    return (messages || []).map((m) => {
      if (!contentHasImage(m.content)) return m;
      const nextContent = [];
      for (const block of m.content) {
        if (block?.type !== 'image' || !block.attachment) {
          nextContent.push(block);
          continue;
        }
        const access = bridge.resolveImageAccess(attachments, block.attachment);
        if (block.offloaded === true) {
          nextContent.push({
            type: 'text',
            text: bridge.offloadedImageText(block.attachment, access),
          });
          continue;
        }
        const version = requestImages.get(block.attachment.attachmentId);
        nextContent.push({
          type: 'text',
          text: bridge.requestImageHandleText(block.attachment, version, access),
        });
        nextContent.push({
          type: 'image',
          data: Buffer.from(version.data).toString('base64'),
          mediaType: version.mediaType,
        });
      }
      return { ...m, content: nextContent };
    });
  }

  function groupForProvider(provider) {
    const groupId = parseGroupProvider(provider);
    if (!groupId) return null;
    try {
      return store.groupGet(groupId);
    } catch {
      return null;
    }
  }

  function unknownModel(message) {
    const err = new Error(message);
    err.code = 'UNKNOWN_MODEL';
    return err;
  }

  function resolveTarget(provider, model) {
    const group = groupForProvider(provider);
    if (!group) throw unknownModel(`Octopus provider "${provider}" has no group`);
    if (model === AUTO_MODEL) return { group, member: null };
    const entries = groupMemberEntries(group);
    const member = entries.find((entry) => entry.id === model) || entries.find((entry) => entry.legacyId === model);
    if (!member) throw unknownModel(`Octopus group "${group.name}" has no available member "${model}"`);
    return { group, member };
  }

  function modelInfo(provider, group, member, bridge) {
    const base = {
      provider,
      inputModalities: resolveModalities(group, member, bridge),
    };
    const capability = groupModelCapabilities(group, member, store);
    if (capability.contextWindow || capability.maxInputTokens) base.context = { contextWindow: capability.contextWindow || capability.maxInputTokens };
    if (capability.defaultMaxTokens) base.defaultMaxTokens = capability.defaultMaxTokens;
    if (capability.reasoningEfforts?.length) base.reasoning = {
      efforts: capability.reasoningEfforts.map(id => ({ id, name: id })),
      ...(capability.defaultEffort ? { defaultEffort: capability.defaultEffort } : {}),
    };
    if (!member) {
      return {
        ...base,
        id: AUTO_MODEL,
        name: `自动 · ${group.mode}`,
        description: `Octopus group "${group.name}" picks a member by its ${group.mode} rule`,
      };
    }
    return {
      ...base,
      id: member.id,
      name: member.name,
      description: `Octopus group "${group.name}" pinned to ${member.item.model_name} on ${member.item.channel_name}`,
    };
  }
  function classifyErrorCode(status, message) {
    const msg = String(message || '').toLowerCase();
    if (status === 401 || status === 403) return 'AUTH';
    if (status === 429 || msg.includes('rate limit')) return 'RATE_LIMIT';
    if (msg.includes('quota') || msg.includes('insufficient')) return 'QUOTA_EXCEEDED';
    if (msg.includes('context') && (msg.includes('exceed') || msg.includes('length') || msg.includes('too long'))) {
      return 'CONTEXT_WINDOW_EXCEEDED';
    }
    if (status === 400 || status === 413 || status === 422) return 'INVALID_REQUEST';
    if (status >= 500 || msg.trim() === 'unable to forward upstream stream') return 'SERVER';
    if (msg.includes('timeout') || msg.includes('timed out')) return 'TIMEOUT';
    if (msg.includes('abort')) return 'ABORTED';
    return 'TRANSPORT';
  }

  function isRetryableStreamError(status, error) {
    const message = String(error?.message || error).trim().toLowerCase();
    const code = classifyErrorCode(status, message);
    if (['authentication_error', 'permission_error', 'invalid_request_error'].includes(error?.type)) return false;
    if (['invalid_api_key', 'insufficient_quota', 'context_length_exceeded', 'invalid_request', 'content_filter'].includes(error?.code)) return false;
    if (['AUTH', 'INVALID_REQUEST', 'QUOTA_EXCEEDED', 'CONTEXT_WINDOW_EXCEEDED', 'ABORTED'].includes(code)) return false;
    if (['response.cancelled', 'response.canceled', 'response.incomplete'].includes(error?.eventType)) return false;
    return ['SERVER', 'RATE_LIMIT', 'TIMEOUT'].includes(code)
      || error?.code === 'upstream_stream_read_error'
      || ['upstream_error', 'server_error', 'api_error', 'overloaded_error'].includes(error?.type)
      || /^(terminated|upstream http\/2 stream failed|upstream stream ended without meaningful output|upstream returned empty stream|upstream returned empty response|upstream stream ended before terminal event)$/.test(message)
      || /\b(econnreset|econnrefused|enotfound|eai_again|socket hang up|premature close|fetch failed|network error)\b/.test(message);
  }

  function sleepWithSignal(ms, signal) {
    if (ms <= 0) return Promise.resolve(true);
    return new Promise((resolve) => {
      if (signal?.aborted) {
        resolve(false);
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve(true);
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        resolve(false);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  return {
    providerInfo(provider) {
      const group = groupForProvider(provider);
      return { id: provider, name: group ? `Octopus · ${group.name}` : 'Octopus' };
    },

    // The registry consumes this as an already-resolved policy, so every field must be present.
    // Member retries happen inside stream(); maxRetries 0 keeps the core from replaying a group.
    providerRetryPolicy() {
      return Object.freeze({
        mode: 'normal',
        maxRetries: 0,
        retryableCodes: Object.freeze(['SERVER']),
        initialDelayMs: 1000,
        maxDelayMs: 30000,
        jitterRatio: 0.2,
      });
    },

    imageRequestPricing() {},

    imageRequestTarget(_provider, _model, image) {
      const bridge = getBridge?.();
      if (bridge) return bridge.requestImageTarget(image);
      return { width: image.width, height: image.height, maxBytes: image.bytes };
    },

    async listModels(provider) {
      const bridge = (await ensureBridge?.()) || getBridge?.();
      if (shutdown.signal.aborted) return [];
      const group = groupForProvider(provider);
      if (!group) return [];
      const entries = [{ group, member: null }, ...groupMemberEntries(group).map((member) => ({ group, member }))];
      return entries.map(({ member }) => {
        const info = modelInfo(provider, group, member, bridge);
        return { provider, id: info.id, name: info.name, inputModalities: info.inputModalities };
      });
    },

    async resolveModel(provider, model) {
      const bridge = (await ensureBridge?.()) || getBridge?.();
      shutdown.signal.throwIfAborted();
      const { group, member } = resolveTarget(provider, model);
      return modelInfo(provider, group, member, bridge);
    },

    async prepareCall(provider, model, signal) {
      const info = await this.resolveModel(provider, model, signal);
      return {
        model: info,
        stream: (options) => this.stream(options, provider),
      };
    },

    async dispose() {
      shutdown.abort(new Error('request interrupted by gateway reload'));
      await Promise.all([...activeStreams].map(task => task.promise));
    },

    async *stream(options, providerArg) {
      if (shutdown.signal.aborted) {
        yield { type: 'finish', reason: { kind: 'aborted', failure: { message: shutdown.signal.reason.message, code: 'ABORTED' } } };
        return;
      }
      const task = Promise.withResolvers();
      activeStreams.add(task);
      const signal = options.signal ? AbortSignal.any([options.signal, shutdown.signal]) : shutdown.signal;
      try {
        yield* streamRequest({ ...options, signal }, providerArg);
      } catch (error) {
        if (!shutdown.signal.aborted) throw error;
        yield { type: 'finish', reason: { kind: 'aborted', failure: { message: shutdown.signal.reason.message, code: 'ABORTED' } } };
      } finally {
        activeStreams.delete(task);
        task.resolve();
      }
    },
  };

  async function* streamRequest(options, providerArg) {
      const provider = providerArg || options.provider;
      const bridge = (await ensureBridge?.()) || getBridge?.();
      options.signal.throwIfAborted();
      const logId = runtime.createRequestLog({
        model: options.model,
        reasoning_effort: options.reasoningEffort || '',
        protocol: PROTOCOL.OpenAIChatCompletion,
        requestBody: JSON.stringify({
          model: options.model, system: options.system, messages: options.messages,
          tools: options.tools?.map(tool => tool.name), reasoningEffort: options.reasoningEffort,
          maxTokens: options.maxTokens,
        }, null, 2),
      });
      const requestStartedMs = Date.now();
      runtime.updateRequestLog(logId, {
        correlation_id: randomUUID(),
        plugin_version: pluginVersion,
        request_summary: { message_count: options.messages?.length || 0, tool_count: options.tools?.length || 0, max_output_tokens: options.maxTokens },
        diagnostics: { stage: 'prepare_request' },
      });
      let group;
      let pinned;
      try {
        ({ group, member: pinned } = resolveTarget(provider, options.model));
      } catch (err) {
        runtime.updateRequestLog(logId, { status: options.signal?.aborted ? 'canceled' : 'failed', error: err.message, error_code: 'UNKNOWN_MODEL' });
        yield { type: 'finish', reason: { kind: 'error', failure: { message: err.message, code: 'UNKNOWN_MODEL' } } };
        return;
      }
      runtime.updateRequestLog(logId, {
        model: pinned ? `${group.name} / ${pinned.name}` : group.name,
        group_name: group.name,
        group_id: group.id,
      });
      const groupId = group.id;
      const pinnedItemId = pinned?.item.id || 0;

      const reqCtrl = new AbortController();
      const onCallerAbort = () => reqCtrl.abort(options.signal?.reason || new Error('Aborted'));
      if (options.signal) {
        if (options.signal.aborted) reqCtrl.abort(options.signal.reason);
        else options.signal.addEventListener('abort', onCallerAbort, { once: true });
      }

      const hasImages = (options.messages || []).some((m) => contentHasImage(m.content));
      if (hasImages && !resolveModalities(group, pinned, bridge).includes('image')) {
        options.signal?.removeEventListener('abort', onCallerAbort);
        runtime.updateRequestLog(logId, {
          status: reqCtrl.signal.aborted ? 'canceled' : 'failed',
          error: `Octopus model "${options.model}" does not support image input`,
          error_code: 'UNSUPPORTED_CONTENT',
        });
        yield {
          type: 'finish',
          reason: {
            kind: 'error',
            failure: { message: `Octopus model "${options.model}" does not support image input`, code: 'UNSUPPORTED_CONTENT' },
          },
        };
        return;
      }

      let resolvedMessages = options.messages;
      try {
        resolvedMessages = await prepareRequestMessages(options.messages, bridge, reqCtrl.signal);
      } catch (err) {
        options.signal?.removeEventListener('abort', onCallerAbort);
        const failure = {
          message: err?.message || String(err),
          code: err?.code || 'UNSUPPORTED_CONTENT',
          ...(err?.offloadImages !== undefined ? { offloadImages: err.offloadImages } : {}),
        };
        runtime.updateRequestLog(logId, {
          status: reqCtrl.signal.aborted ? 'canceled' : 'failed', error: failure.message, error_code: failure.code,
        });
        yield { type: 'finish', reason: { kind: 'error', failure } };
        return;
      }
      const requestOptions = resolvedMessages === options.messages ? options : { ...options, messages: resolvedMessages };

      const startMs = Date.now();
      const retryErrors = [];
      let failedItemId = 0;
      let failures = 0;
      let reasoningStripped = false;
      let blockedRounds = 0;
      let round = 0;
      let activeDiagnostics = { stage: 'route_selection', request_prepared_ms: Date.now() - requestStartedMs };

      try {
        while (true) {
          if (reqCtrl.signal.aborted) {
            const msg = reqCtrl.signal.reason?.message || 'request canceled';
            runtime.updateRequestLog(logId, {
              status: 'canceled',
              duration: (Date.now() - startMs) * 1e6,
              sending: false,
              error: msg,
              retry_errors: retryErrors,
            });
            yield { type: 'finish', reason: { kind: 'aborted', failure: { message: msg, code: 'ABORTED' } } };
            return;
          }

          try {
            group = store.groupGet(groupId);
          } catch {
            const msg = `group ${groupId} not found`;
            runtime.updateRequestLog(logId, {
              status: 'failed',
              duration: (Date.now() - startMs) * 1e6,
              sending: false,
              error: msg,
              retry_errors: retryErrors,
            });
            yield { type: 'finish', reason: { kind: 'error', failure: { message: msg, code: 'UNKNOWN_MODEL' } } };
            return;
          }

          // Pinned selections never fall back to other members: the user chose that exact upstream.
          const item = pinnedItemId
            ? (group.items || []).find((candidate) => candidate.id === pinnedItemId && candidate.available) || null
            : runtime.pickGroupItem(group);
          if (!item) {
            blockedRounds = pinnedItemId ? 2 : blockedRounds + 1;
            const msg = pinnedItemId
              ? `member "${pinned.name}" is no longer available in group "${group.name}"`
              : group.mode === 'manual'
                ? `manual group "${group.name}" has no active member selected`
                : `no available member in group "${group.name}"`;
            if (blockedRounds <= 1) {
              const ok = await sleepWithSignal(
                (group.relay_config.member_retry_interval_seconds || 3) * 1000,
                reqCtrl.signal,
              );
              if (!ok) continue;
              continue;
            }
            runtime.updateRequestLog(logId, {
              status: 'failed',
              duration: (Date.now() - startMs) * 1e6,
              sending: false,
              error: msg,
              retry_errors: retryErrors,
            });
            yield { type: 'finish', reason: { kind: 'error', failure: { message: msg, code: 'NO_ADAPTER' } } };
            return;
          }

          let grant;
          try {
            grant = store.channelGrantGet(item.channel_grant_id);
          } catch (err) {
            runtime.releaseRouteProbe(group, item.id);
            blockedRounds++;
            if (blockedRounds <= 1) {
              await sleepWithSignal((group.relay_config.member_retry_interval_seconds || 3) * 1000, reqCtrl.signal);
              continue;
            }
            runtime.updateRequestLog(logId, {
              status: 'failed',
              duration: (Date.now() - startMs) * 1e6,
              sending: false,
              error: err.message,
              retry_errors: retryErrors,
            });
            yield { type: 'finish', reason: { kind: 'error', failure: { message: err.message, code: 'AUTH' } } };
            return;
          }

          blockedRounds = 0;
          round++;
          const roundCtrl = new AbortController();
          const onReqAbortForRound = () => roundCtrl.abort(reqCtrl.signal.reason || new Error('Aborted'));
          reqCtrl.signal.addEventListener('abort', onReqAbortForRound, { once: true });
          runtime.registerAbortControllers(logId, reqCtrl, roundCtrl);

          const protocol = selectProtocol(grant.protocols || PROTOCOL.OpenAIChatCompletion);
          const targetChannelKey = `${grant.channel.name}·${grant.key.name}`;
          const roundStartMs = Date.now();
          let firstByteMs = 0;
          let outputChars = 0;

          runtime.updateRequestLog(logId, {
            round,
            round_started_at: new Date(roundStartMs).toISOString(),
            target_channel_key: targetChannelKey,
            target_channel_id: grant.channel.id,
            target_channel_name: grant.channel.name,
            target_key_name: grant.key.name,
            target_model: grant.model.name,
            target_protocol: protocol,
            sending: true,
            http_status: 0,
            upstream_request_id: '',
            error_details: null,
            error_code: '',
            output_chars: 0,
            first_token_duration: 0,
          });

          const firstTimeoutMs = (group.relay_config.member_stream_first_event_timeout_seconds || 30) * 1000;
          const totalTimeoutMs = (group.relay_config.member_stream_total_timeout_seconds || 180) * 1000;
          const idleTimeoutMs = (group.relay_config.member_stream_idle_timeout_seconds || group.relay_config.member_stream_total_timeout_seconds || 180) * 1000;
          const diagnostics = {
            _started_ms: roundStartMs, stage: 'prepare_request', response_bytes: 0,
            event_count: 0, malformed_event_count: 0, terminal_received: false,
            timeouts: { first_output_ms: firstTimeoutMs, idle_ms: idleTimeoutMs, total_ms: totalTimeoutMs },
          };
          activeDiagnostics = diagnostics;
          let requestSummary;
          let httpStatus = 0;
          let upstreamRequestId = '';
          const diagnosticSnapshot = () => {
            const { _started_ms, ...metadata } = diagnostics;
            return { ...metadata, timeouts: { ...metadata.timeouts } };
          };
          const watchdog = createStreamWatchdog(roundCtrl, { firstTimeoutMs, idleTimeoutMs, totalTimeoutMs });
          const outputGate = createOutputGate({ bufferResponse: true });
          let terminalChunk;
          let hasToolCalls = false;
          const openTools = new Set();

          let roundError = null;
          let roundErrorStatus = 0;
          let lastUsage = {
            prompt_tokens: 0,
            completion_tokens: 0,
            total_tokens: 0,
            prompt_tokens_details: { cached_tokens: 0, write_cached_tokens: 0 },
          };
          let assembledText = '';

          try {
            const capability = store.modelConfigGet?.(grant.model.name, grant.channel.id)?.effective || {};
            const modelOptions = applyModelRequestCapabilities(requestOptions, capability);
            const reqSpec = buildUpstreamRequest(
              grant.channel,
              grant.key.key,
              protocol,
              modelOptions,
              grant.model.name,
              { stripReasoning: reasoningStripped || Boolean(group.relay_config.reasoning_filter), capability },
            );

            const requestBody = JSON.stringify(reqSpec.body);
            requestSummary = {
              body_bytes: Buffer.byteLength(requestBody),
              message_count: (reqSpec.body.messages || reqSpec.body.input || []).length,
              tool_count: reqSpec.body.tools?.length || 0,
              max_output_tokens: reqSpec.body.max_output_tokens ?? reqSpec.body.max_completion_tokens ?? reqSpec.body.max_tokens,
              stream: reqSpec.body.stream === true,
              reasoning_stripped: reasoningStripped || Boolean(group.relay_config.reasoning_filter),
            };
            diagnostics.request_prepared_ms = Date.now() - roundStartMs;
            diagnostics.stage = 'awaiting_headers';
            diagnostics.fetch_started_ms = Date.now() - roundStartMs;
            runtime.updateRequestLog(logId, { request_summary: requestSummary, diagnostics: diagnosticSnapshot() });
            const globalProxy = store.settingGet(SETTING_KEY.ProxyURL);
            const res = await upstreamFetch(
              reqSpec.url,
              {
                method: 'POST',
                headers: reqSpec.headers,
                body: requestBody,
                signal: roundCtrl.signal,
              },
              {
                proxy: grant.channel.proxy,
                channelProxy: grant.channel.channel_proxy,
                globalProxy,
                attribution: getAttributionHeaders?.() || {},
              },
            );

            httpStatus = res.status;
            upstreamRequestId = res.headers.get('x-request-id') || res.headers.get('request-id') || '';
            diagnostics.headers_received_ms = Date.now() - roundStartMs;
            diagnostics.stage = res.ok ? 'awaiting_output' : 'http_error';
            runtime.updateRequestLog(logId, {
              http_status: httpStatus,
              upstream_request_id: upstreamRequestId,
              diagnostics: diagnosticSnapshot(),
            });
            if (!res.ok) {
              roundErrorStatus = res.status;
              let errBody = '';
              if (res.body) {
                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                try {
                  while (errBody.length < 800) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    diagnostics.response_bytes += value.byteLength;
                    diagnostics.first_body_byte_ms ??= Date.now() - roundStartMs;
                    errBody += decoder.decode(value.subarray(0, 3200), { stream: true });
                  }
                } finally {
                  await reader.cancel().catch(() => {});
                }
              }
              errBody = errBody.slice(0, 800);
              throw new Error(`HTTP ${res.status}: ${errBody || res.statusText}`);
            }

            for await (const chunk of streamProtocolResponse({
              response: res,
              protocol,
              signal: roundCtrl.signal,
              requireTerminal: true,
              diagnostics,
              onOutputChars: (delta) => {
                outputChars += delta;
              },
            })) {
              roundCtrl.signal.throwIfAborted();
              if (isMeaningfulChunk(chunk)) {
                diagnostics.first_meaningful_output_ms ??= Date.now() - roundStartMs;
                diagnostics.stage = 'receiving_output';
                watchdog.progress();
                if (!firstByteMs) {
                  firstByteMs = Date.now();
                  runtime.updateRequestLog(logId, {
                    first_token_duration: (firstByteMs - startMs) * 1e6,
                    sending: false,
                  });
                }
              }
              if (chunk.type === 'text-delta') {
                assembledText += chunk.text;
              }
              if (chunk.type === 'usage') {
                const uncachedInput = chunk.usage.inputTokens || 0;
                const cacheRead = chunk.usage.cacheReadTokens || 0;
                const cacheWrite = chunk.usage.cacheWriteTokens || 0;
                lastUsage = {
                  prompt_tokens: uncachedInput + cacheRead + cacheWrite,
                  completion_tokens: chunk.usage.outputTokens || 0,
                  total_tokens: chunk.usage.totalTokens || 0,
                  prompt_tokens_details: {
                    cached_tokens: cacheRead,
                    write_cached_tokens: cacheWrite,
                  },
                };
              } else if (chunk.type === 'finish') {
                diagnostics.finish_kind = chunk.reason?.kind;
                if (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted') {
                  throw new Error(chunk.reason.failure?.message || 'upstream stream failed');
                }
                if (!outputGate.committed) throw new Error('upstream stream ended without meaningful output');
                if (openTools.size || (hasToolCalls && chunk.reason.kind === 'max-tokens')) {
                  throw new Error('upstream returned incomplete tool calls');
                }
                const prevResponse =
                  chunk.replayState?.response && typeof chunk.replayState.response === 'object'
                    ? chunk.replayState.response
                    : {};
                terminalChunk = {
                  ...chunk,
                  replayState: {
                    ...chunk.replayState,
                    response: {
                      ...prevResponse,
                      responseModel: prevResponse.responseModel || grant.model.name,
                    },
                  },
                };
                continue;
              }
              if (chunk.type === 'block-start' && chunk.blockType === 'tool-call') {
                hasToolCalls = true;
                openTools.add(chunk.index);
              }
              if (chunk.type === 'block-end' && chunk.block?.type === 'tool-call') {
                let args;
                try { args = JSON.parse(chunk.block.arguments); }
                catch { throw new Error('upstream returned invalid tool arguments'); }
                if (!args || typeof args !== 'object' || Array.isArray(args) || !chunk.block.name || !chunk.block.id) {
                  throw new Error('upstream returned invalid tool arguments');
                }
                openTools.delete(chunk.index);
              }
              outputGate.accept(chunk);
              runtime.updateRequestLog(logId, { output_chars: outputChars });
            }
            roundCtrl.signal.throwIfAborted();
            if (!terminalChunk) throw new Error('upstream stream ended before terminal event');
          } catch (err) {
            roundError = roundCtrl.signal.aborted ? roundCtrl.signal.reason : err;
          } finally {
            diagnostics.ended_ms = Date.now() - roundStartMs;
            diagnostics.abort_source = roundCtrl.signal.aborted
              ? (roundCtrl.signal.reason?.timeoutSource || (reqCtrl.signal.aborted ? 'request_cancel' : 'round_cancel'))
              : 'none';
            watchdog.dispose();
            reqCtrl.signal.removeEventListener('abort', onReqAbortForRound);
          }

          if (!roundError) {
            diagnostics.stage = 'finalizing';
            runtime.updateRequestLog(logId, { diagnostics: diagnosticSnapshot() });
            const endMs = Date.now();
            const price = store.llmGet(grant.model.name) || store.llmGet(group.name);
            const { input_cost, output_cost } = calculateTokenCost(price, {
              prompt_tokens: lastUsage.prompt_tokens,
              cached_tokens: lastUsage.prompt_tokens_details.cached_tokens,
              write_cached_tokens: lastUsage.prompt_tokens_details.write_cached_tokens,
              completion_tokens: lastUsage.completion_tokens,
            });
            const cost = input_cost + output_cost;

            runtime.recordRouteSuccess(group, item.id);
            store.recordRequestStats({
              groupId: group.id,
              channelId: grant.channel.id,
              channelModelId: grant.model.id,
              channelKeyId: grant.key.id,
              success: true,
              waitTimeMs: (firstByteMs || endMs) - startMs,
              inputTokens: lastUsage.prompt_tokens,
              cachedTokens: lastUsage.prompt_tokens_details.cached_tokens,
              cacheWriteTokens: lastUsage.prompt_tokens_details.write_cached_tokens,
              outputTokens: lastUsage.completion_tokens,
              inputCost: input_cost,
              outputCost: output_cost,
            });
            void channelBalances.refreshAfterSuccess(grant.channel.id);
            runtime.setLogResponseBody(logId, assembledText);
            runtime.updateRequestLog(logId, {
              status: 'success',
              error: '',
              duration: (endMs - startMs) * 1e6,
              first_token_duration: ((firstByteMs || endMs) - startMs) * 1e6,
              stream_duration: (endMs - (firstByteMs || endMs)) * 1e6,
              response_duration: (endMs - roundStartMs) * 1e6,
              usage: lastUsage,
              cost,
              output_chars: outputChars,
              sending: false,
              retry_errors: retryErrors,
              committed: false,
            });
            runtime.updateRequestLog(logId, { committed: true });
            for (const chunk of outputGate.release()) {
              reqCtrl.signal.throwIfAborted();
              yield chunk;
            }
            reqCtrl.signal.throwIfAborted();
            yield terminalChunk;
            return;
          }

          if (reqCtrl.signal.aborted) {
            runtime.releaseRouteProbe(group, item.id);
            const msg = reqCtrl.signal.reason?.message || 'request canceled';
            runtime.updateRequestLog(logId, {
              status: 'canceled',
              duration: (Date.now() - startMs) * 1e6,
              sending: false,
              error: msg,
              retry_errors: retryErrors,
            });
            yield { type: 'finish', reason: { kind: 'aborted', failure: { message: msg, code: 'ABORTED' } } };
            return;
          }

          const errMsg = roundError?.message || String(roundError);
          const errorDetails = {
            name: roundError?.name,
            code: roundError?.code,
            event_type: roundError?.eventType,
            type: roundError?.type,
            param: roundError?.param,
            cause: roundError?.cause ? {
              name: roundError.cause.name,
              code: roundError.cause.code,
              message: roundError.cause.message,
            } : undefined,
          };
          const failedAt = Date.now();
          runtime.updateRequestLog(logId, {
            output_chars: outputChars,
            usage: lastUsage,
            stream_duration: firstByteMs ? (failedAt - firstByteMs) * 1e6 : 0,
            response_duration: (failedAt - roundStartMs) * 1e6,
            error_code: classifyErrorCode(roundErrorStatus, errMsg),
            error_details: errorDetails,
            diagnostics: diagnosticSnapshot(),
            committed: false,
          });
          retryErrors.unshift({
            round,
            started_at: new Date(roundStartMs).toISOString(),
            ended_at: new Date(failedAt).toISOString(),
            http_status: httpStatus,
            upstream_request_id: upstreamRequestId,
            target_protocol: protocol,
            request_summary: requestSummary,
            diagnostics: diagnosticSnapshot(),
            target_channel_key: targetChannelKey,
            target_channel_id: grant.channel.id,
            target_channel_name: grant.channel.name,
            target_key_name: grant.key.name,
            target_model: grant.model.name,
            error: errMsg,
            error_details: errorDetails,
            duration: (failedAt - roundStartMs) * 1e6,
            output_chars: outputChars,
          });

          const hardFailure = ['AUTH', 'QUOTA_EXCEEDED', 'CONTEXT_WINDOW_EXCEEDED', 'ABORTED'].includes(classifyErrorCode(roundErrorStatus, errMsg))
            || ['authentication_error', 'permission_error', 'invalid_request_error'].includes(roundError?.type)
            || ['invalid_api_key', 'insufficient_quota', 'context_length_exceeded', 'invalid_request', 'content_filter'].includes(roundError?.code)
            || ['response.cancelled', 'response.canceled', 'response.incomplete'].includes(roundError?.eventType);
          const stripReasoning = !hardFailure && !reasoningStripped && shouldStripReasoning(roundError);
          const retryable = !hardFailure && (isRetryableStreamError(roundErrorStatus, roundError) || stripReasoning);
          retryErrors[0].retry_decision = retryable ? (stripReasoning ? 'reasoning_cleanup' : 'retry') : 'non_retryable';
          if (!retryable) {
            runtime.releaseRouteProbe(group, item.id);
            store.recordRequestStats({
              groupId: group.id,
              channelId: grant.channel.id,
              channelModelId: grant.model.id,
              channelKeyId: grant.key.id,
              success: false,
              waitTimeMs: Date.now() - startMs,
            });
            runtime.updateRequestLog(logId, {
              status: 'failed',
              duration: (Date.now() - startMs) * 1e6,
              sending: false,
              error: errMsg,
              retry_errors: retryErrors,
            });
            yield {
              type: 'finish',
              reason: {
                kind: 'error',
                failure: { message: errMsg, code: classifyErrorCode(roundErrorStatus, errMsg) },
              },
            };
            return;
          }

          if (stripReasoning) reasoningStripped = true;

          if (failedItemId !== item.id) {
            failedItemId = item.id;
            failures = 0;
          }
          failures++;

          const cooled = runtime.recordRouteFailure(group, item.id, failures);
          store.recordRequestStats({
            groupId: group.id,
            channelId: grant.channel.id,
            channelModelId: grant.model.id,
            channelKeyId: grant.key.id,
            success: false,
            waitTimeMs: Date.now() - startMs,
          });
          runtime.updateRequestLog(logId, { error: errMsg, retry_errors: retryErrors, sending: false });

          const maxRounds = pinnedItemId || group.mode === 'manual' ? group.relay_config.member_max_attempts || 2 : Math.max(group.items.length * (group.relay_config.member_max_attempts || 2), 3);
          if (round >= maxRounds) {
            retryErrors[0].retry_decision = 'attempts_exhausted';
            const failureMessage = !outputGate.committed && /timeout|without meaningful output/i.test(errMsg)
              ? `${errMsg}；已尝试 ${round} 次，均未收到有效输出。可切换模型或渠道，或压缩当前会话上下文后重试。`
              : errMsg;
            runtime.updateRequestLog(logId, {
              status: 'failed',
              duration: (Date.now() - startMs) * 1e6,
              sending: false,
              error: errMsg,
              retry_errors: retryErrors,
            });
            yield {
              type: 'finish',
              reason: {
                kind: 'error',
                failure: { message: failureMessage, code: classifyErrorCode(roundErrorStatus, errMsg) },
              },
            };
            return;
          }

          if (!cooled) {
            await sleepWithSignal((group.relay_config.member_retry_interval_seconds || 3) * 1000, reqCtrl.signal);
          }
        }
      } catch (error) {
        const { _started_ms, ...metadata } = activeDiagnostics;
        runtime.updateRequestLog(logId, {
          diagnostics: { ...metadata, ended_ms: Date.now() - (_started_ms ?? requestStartedMs) },
          status: reqCtrl.signal.aborted ? 'canceled' : 'failed',
          duration: (Date.now() - startMs) * 1e6,
          sending: false,
          error: error?.message || String(error),
          retry_errors: retryErrors,
        });
        throw error;
      } finally {
        runtime.unregisterAbortControllers(logId);
        options.signal?.removeEventListener('abort', onCallerAbort);
      }
  }
}
