import { PROTOCOL } from './constants.js';
import { extractModelCapabilities } from './model-capabilities.js';
import { applyWireCapabilities, applyModelRequestCapabilities, capabilitiesForMode } from './model-request.js';

let cachedUndici = null;
async function getUndici() {
  if (cachedUndici !== null) return cachedUndici;
  try {
    cachedUndici = await import('undici');
  } catch {
    cachedUndici = undefined;
  }
  return cachedUndici;
}

const proxyAgents = new Map();
async function resolveDispatcher(proxyUrl) {
  if (!proxyUrl) return undefined;
  let parsed;
  try {
    parsed = new URL(proxyUrl);
  } catch {
    throw new Error('Invalid proxy URL; request was not sent');
  }
  if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(parsed.protocol)) {
    throw new Error('Unsupported proxy protocol; use HTTP, HTTPS, SOCKS5, or SOCKS5H');
  }
  const undici = await getUndici();
  if (typeof undici?.ProxyAgent !== 'function' || typeof undici?.fetch !== 'function') {
    throw new Error('Proxy support unavailable: undici ProxyAgent and fetch are required; request was not sent');
  }
  // Undici sends SOCKS5 target hostnames to the proxy without local DNS resolution.
  const agentUrl = parsed.protocol === 'socks5h:'
    ? parsed.href.replace(/^socks5h:/, 'socks5:')
    : proxyUrl;
  let agent = proxyAgents.get(agentUrl);
  if (!agent) {
    try {
      agent = new undici.ProxyAgent(agentUrl);
    } catch {
      throw new Error('Configured proxy could not be initialized; request was not sent');
    }
    proxyAgents.set(agentUrl, agent);
  }
  return agent;
}

export async function upstreamFetch(url, init, { proxy = false, channelProxy = '', globalProxy = '', attribution = {} } = {}) {
  const effectiveProxy = proxy ? (channelProxy || globalProxy || '') : '';
  const dispatcher = await resolveDispatcher(effectiveProxy);
  const headers = { ...attribution, ...(init.headers || {}) };
  if (dispatcher) {
    const undici = await getUndici();
    return undici.fetch(url, { ...init, headers, dispatcher });
  }
  return fetch(url, { ...init, headers });
}

export function joinUpstreamUrl(baseUrl, pathSuffix) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const p = String(pathSuffix || '').trim();
  if (!p) return base;
  return `${base}${p.startsWith('/') ? '' : '/'}${p}`;
}

export function modelsUrl(baseUrl, protocolPath) {
  const cleanPath = String(protocolPath || '/v1/messages').replace(/\/+$/, '');
  const idx = cleanPath.lastIndexOf('/');
  let parent = idx > 0 ? cleanPath.slice(0, idx) : '';
  if (parent.endsWith('/chat')) {
    const idx2 = parent.lastIndexOf('/');
    parent = idx2 > 0 ? parent.slice(0, idx2) : '';
  }
  if (parent === '.' || parent === '/') parent = '';
  return `${String(baseUrl || '').trim().replace(/\/+$/, '')}${parent}/models`;
}

export async function fetchUpstreamModels(channel, apiKey, globalFilter, globalProxy, attribution) {
  const baseUrl = String(channel?.base_url || '').trim();
  if (!baseUrl) throw new Error('channel base url is required');
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('api key is required');

  const customHeaders = {};
  for (const h of channel.custom_header || []) {
    if (h?.header_key) customHeaders[h.header_key] = h.header_value ?? '';
  }
  const fetchOpts = {
    proxy: Boolean(channel.proxy),
    channelProxy: channel.channel_proxy || '',
    globalProxy: globalProxy || '',
    attribution,
  };

  const openAiUrl = modelsUrl(baseUrl, channel.openai_response_path || '/v1/responses');
  const anthropicUrl = modelsUrl(baseUrl, channel.anthropic_message_path || '/v1/messages');

  const [openaiRes, anthropicRes] = await Promise.allSettled([
    (async () => {
      const res = await upstreamFetch(
        openAiUrl,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${key}`, ...customHeaders },
          signal: AbortSignal.timeout(20000),
        },
        fetchOpts,
      );
      if (!res.ok) {
        const text = (await res.text().catch(() => '')).slice(0, 400);
        throw new Error(`HTTP ${res.status}: ${text}`);
      }
      const data = await res.json();
      return (data?.data || []).filter(m => m.id);
    })(),
    (async () => {
      const models = [];
      let afterId = '';
      for (let page = 0; page < 10; page++) {
        const u = new URL(anthropicUrl);
        if (afterId) u.searchParams.set('after_id', afterId);
        const res = await upstreamFetch(
          u.toString(),
          {
            method: 'GET',
            headers: {
              'x-api-key': key,
              'anthropic-version': '2023-06-01',
              ...customHeaders,
            },
            signal: AbortSignal.timeout(20000),
          },
          fetchOpts,
        );
        if (!res.ok) {
          const text = (await res.text().catch(() => '')).slice(0, 400);
          throw new Error(`HTTP ${res.status}: ${text}`);
        }
        const data = await res.json();
        for (const m of data?.data || []) {
          if (m?.id) models.push(m);
        }
        if (!data?.has_more || !data?.last_id) break;
        afterId = data.last_id;
      }
      return models;
    })(),
  ]);

  if (openaiRes.status === 'rejected' && anthropicRes.status === 'rejected') {
    throw new Error(`openai: ${openaiRes.reason?.message}; anthropic: ${anthropicRes.reason?.message}`);
  }

  let reChannel = null;
  let reGlobal = null;
  if (channel.match_regex) reChannel = new RegExp(channel.match_regex);
  if (globalFilter) reGlobal = new RegExp(globalFilter);

  const matches = (name) => {
    if (reChannel && !reChannel.test(name)) return false;
    if (reGlobal && !reGlobal.test(name)) return false;
    return true;
  };

  const map = new Map();
  const order = [];
  if (openaiRes.status === 'fulfilled') {
    for (const entry of openaiRes.value) {
      const name = entry.id;
      if (!matches(name)) continue;
      if (!map.has(name)) {
        map.set(name, 0);
        order.push(name);
      }
      map.set(name, map.get(name) | PROTOCOL.OpenAIResponse);
    }
  }
  if (anthropicRes.status === 'fulfilled') {
    for (const entry of anthropicRes.value) {
      const name = entry.id;
      if (!matches(name)) continue;
      if (!map.has(name)) {
        map.set(name, 0);
        order.push(name);
      }
      map.set(name, map.get(name) | PROTOCOL.AnthropicMessage);
    }
  }
  const metadata = new Map();
  for (const result of [anthropicRes, openaiRes]) if (result.status === 'fulfilled') for (const m of result.value) {
    metadata.set(m.id, { ...(metadata.get(m.id) || {}), ...extractModelCapabilities(m) });
  }
  return order.map((name) => ({ name, protocols: map.get(name), metadata: metadata.get(name) || {}, metadata_source: new URL(baseUrl).origin + '/models', updated_at: new Date().toISOString() }));
}

export function selectProtocol(mask) {
  if (mask & PROTOCOL.OpenAIChatCompletion) return PROTOCOL.OpenAIChatCompletion;
  if (mask & PROTOCOL.OpenAIResponse) return PROTOCOL.OpenAIResponse;
  if (mask & PROTOCOL.AnthropicMessage) return PROTOCOL.AnthropicMessage;
  if (mask & PROTOCOL.OpenAIImage) return PROTOCOL.OpenAIImage;
  return PROTOCOL.OpenAIChatCompletion;
}

export function shouldStripReasoning(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  if (!msg) return false;
  if (
    msg.includes('encrypted_content') ||
    msg.includes('previous_response_id') ||
    msg.includes('signature')
  ) {
    return true;
  }
  if (isResourceOwnershipError(msg)) return true;
  const rejected = [
    'invalid',
    'not found',
    'unknown',
    'expired',
    'verify',
    'decrypt',
    'mismatch',
    'does not exist',
    'not accessible',
    'does not belong',
  ].some((k) => msg.includes(k));
  if (msg.includes('conversation')) return rejected;
  return msg.includes('reasoning') && !msg.includes('reasoning effort') && rejected;
}

function isResourceOwnershipError(msg) {
  const presence = ['resource', 'account', 'organization', 'organisation', 'project'].some((k) =>
    msg.includes(k),
  );
  if (!presence) return false;
  return ['different', 'another', 'other'].some((k) => msg.includes(k));
}

function extractTextFromBlocks(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('');
}

function hasInlineImage(content) {
  return Array.isArray(content) && content.some((b) => b && b.type === 'image' && typeof b.data === 'string');
}

function buildOpenAIChatUserContent(content) {
  if (!hasInlineImage(content)) return extractTextFromBlocks(content);
  const parts = [];
  for (const b of content) {
    if (!b) continue;
    if (b.type === 'text' && b.text) {
      parts.push({ type: 'text', text: b.text });
    } else if (b.type === 'image' && typeof b.data === 'string') {
      parts.push({
        type: 'image_url',
        image_url: { url: `data:${b.mediaType || 'image/png'};base64,${b.data}` },
      });
    }
  }
  return parts.length > 0 ? parts : '';
}

function buildOpenAIResponsesUserContent(content) {
  if (!hasInlineImage(content)) return extractTextFromBlocks(content);
  const parts = [];
  for (const b of content) {
    if (!b) continue;
    if (b.type === 'text' && b.text) {
      parts.push({ type: 'input_text', text: b.text });
    } else if (b.type === 'image' && typeof b.data === 'string') {
      parts.push({
        type: 'input_image',
        detail: 'auto',
        image_url: `data:${b.mediaType || 'image/png'};base64,${b.data}`,
      });
    }
  }
  return parts.length > 0 ? parts : '';
}

function buildAnthropicContentParts(content, emptyFallback = '') {
  if (!Array.isArray(content)) {
    const text = typeof content === 'string' ? content : '';
    return text ? [{ type: 'text', text }] : emptyFallback ? [{ type: 'text', text: emptyFallback }] : [];
  }
  const parts = [];
  let hasImages = false;
  let hasText = false;
  for (const b of content) {
    if (!b) continue;
    if (b.type === 'text' && b.text) {
      parts.push({ type: 'text', text: b.text });
      hasText = true;
    } else if (b.type === 'image' && typeof b.data === 'string') {
      parts.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: b.mediaType || 'image/png',
          data: b.data,
        },
      });
      hasImages = true;
    }
  }
  if (hasImages && !hasText) {
    parts.unshift({ type: 'text', text: '(see attached image)' });
  } else if (parts.length === 0 && emptyFallback) {
    parts.push({ type: 'text', text: emptyFallback });
  }
  return parts;
}

function mergeParamOverride(body, paramOverrideRaw) {
  if (!paramOverrideRaw || !String(paramOverrideRaw).trim()) return body;
  try {
    const override = JSON.parse(paramOverrideRaw);
    if (override && typeof override === 'object' && !Array.isArray(override)) {
      return { ...body, ...override };
    }
  } catch {}
  return body;
}

function convertToolsForOpenAI(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  return tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description || '',
      parameters: t.parameters || { type: 'object', properties: {} },
    },
  }));
}

function convertToolsForResponses(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  return tools.map((t) => ({
    type: 'function',
    name: t.name,
    description: t.description || '',
    parameters: t.parameters || { type: 'object', properties: {} },
    // Responses otherwise normalizes optional fields into required fields.
    strict: false,
  }));
}

function convertToolsForAnthropic(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined;
  return tools.map((t) => ({
    name: t.name,
    description: t.description || '',
    input_schema: t.parameters || { type: 'object', properties: {} },
  }));
}

function buildOpenAIChatBody(options, modelName, { stripReasoning = false } = {}) {
  const messages = [];
  const pendingToolImages = [];
  const flushToolImages = () => {
    if (pendingToolImages.length === 0) return;
    messages.push({
      role: 'user',
      content: [{ type: 'text', text: 'Attached image(s) from tool result:' }, ...pendingToolImages.splice(0)],
    });
  };

  if (options.system) messages.push({ role: 'system', content: options.system });
  for (const m of options.messages || []) {
    if (m.role !== 'tool') flushToolImages();
    if (m.role === 'system') {
      const text = extractTextFromBlocks(m.content);
      if (text) messages.push({ role: 'system', content: text });
      continue;
    }
    if (m.role === 'developer') {
      const text = extractTextFromBlocks(m.content);
      if (text) messages.push({ role: 'developer', content: text });
      continue;
    }
    if (m.role === 'tool') {
      const text = extractTextFromBlocks(m.content);
      const hasImages = hasInlineImage(m.content);
      messages.push({
        role: 'tool',
        tool_call_id: m.toolCallId || '',
        content: text || (hasImages ? '(see attached image)' : '(no output)'),
      });
      if (hasImages) {
        for (const b of m.content || []) {
          if (b && b.type === 'image' && typeof b.data === 'string') {
            pendingToolImages.push({
              type: 'image_url',
              image_url: { url: `data:${b.mediaType || 'image/png'};base64,${b.data}` },
            });
          }
        }
      }
      continue;
    }
    if (m.role === 'assistant') {
      const textParts = [];
      const reasoningParts = [];
      const toolCalls = [];
      for (const b of m.content || []) {
        if (b.type === 'text') textParts.push(b.text || '');
        else if (b.type === 'reasoning' && !stripReasoning) reasoningParts.push(b.text || '');
        else if (b.type === 'tool-call') {
          toolCalls.push({
            id: b.id,
            type: 'function',
            function: { name: b.name, arguments: b.arguments || '{}' },
          });
        }
      }
      const msg = {
        role: 'assistant',
        content: textParts.join('') || (toolCalls.length > 0 ? null : ''),
      };
      if (reasoningParts.length > 0) msg.reasoning_content = reasoningParts.join('');
      if (toolCalls.length > 0) msg.tool_calls = toolCalls;
      messages.push(msg);
      continue;
    }
    messages.push({ role: 'user', content: buildOpenAIChatUserContent(m.content) });
  }
  flushToolImages();

  const body = {
    model: modelName,
    messages,
    stream: true,
    stream_options: { include_usage: true },
  };
  const tools = convertToolsForOpenAI(options.tools);
  if (tools) body.tools = tools;
  if (options.maxTokens) body.max_tokens = options.maxTokens;
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.reasoningEffort) body.reasoning_effort = options.reasoningEffort;
  return body;
}

function buildOpenAIResponsesBody(options, modelName, { stripReasoning = false } = {}) {
  const input = [];
  for (const m of options.messages || []) {
    if (m.role === 'system' || m.role === 'developer') {
      const text = extractTextFromBlocks(m.content);
      if (text) input.push({ role: 'developer', content: text });
      continue;
    }
    if (m.role === 'tool') {
      const output = hasInlineImage(m.content)
        ? buildOpenAIResponsesUserContent(m.content)
        : extractTextFromBlocks(m.content) || '(no output)';
      input.push({
        type: 'function_call_output',
        call_id: m.toolCallId || '',
        output,
      });
      continue;
    }
    if (m.role === 'assistant') {
      const text = (m.content || [])
        .filter((b) => b.type === 'text')
        .map((b) => b.text || '')
        .join('');
      if (text) {
        input.push({
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text }],
        });
      }
      for (const b of m.content || []) {
        if (b.type === 'tool-call') {
          input.push({
            type: 'function_call',
            call_id: b.id,
            name: b.name,
            arguments: b.arguments || '{}',
          });
        }
      }
      continue;
    }
    input.push({ role: 'user', content: buildOpenAIResponsesUserContent(m.content) });
  }

  const body = {
    model: modelName,
    input,
    stream: true,
    store: false,
  };
  if (options.system) body.instructions = options.system;
  const tools = convertToolsForResponses(options.tools);
  if (tools) body.tools = tools;
  if (options.maxTokens) body.max_output_tokens = options.maxTokens;
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.reasoningEffort && !stripReasoning) {
    body.reasoning = { effort: options.reasoningEffort };
  }
  return body;
}

function buildAnthropicBody(options, modelName, { stripReasoning = false } = {}) {
  const systemParts = [];
  if (options.system) systemParts.push(options.system);
  const messages = [];
  for (const m of options.messages || []) {
    if (m.role === 'system') {
      const text = extractTextFromBlocks(m.content);
      if (text) systemParts.push(text);
      continue;
    }
    if (m.role === 'developer') {
      const text = extractTextFromBlocks(m.content);
      if (text) messages.push({ role: 'user', content: [{ type: 'text', text }] });
      continue;
    }
    if (m.role === 'tool') {
      const hasImages = hasInlineImage(m.content);
      let block;
      const followUpParts = [];
      if (hasImages && m.isError) {
        const text = extractTextFromBlocks(m.content);
        block = {
          type: 'tool_result',
          tool_use_id: m.toolCallId || '',
          content: text || '(see attached image)',
          is_error: true,
        };
        followUpParts.push(...buildAnthropicContentParts(m.content).filter((p) => p.type === 'image'));
      } else {
        block = {
          type: 'tool_result',
          tool_use_id: m.toolCallId || '',
          content: hasImages ? buildAnthropicContentParts(m.content) : extractTextFromBlocks(m.content) || '(no output)',
          ...(m.isError ? { is_error: true } : {}),
        };
      }
      const prev = messages[messages.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        prev.content.push(block, ...followUpParts);
      } else {
        messages.push({ role: 'user', content: [block, ...followUpParts] });
      }
      continue;
    }
    if (m.role === 'assistant') {
      const content = [];
      for (const b of m.content || []) {
        if (b.type === 'text' && b.text) {
          content.push({ type: 'text', text: b.text });
        } else if (b.type === 'tool-call') {
          let inputObj = {};
          try {
            inputObj = JSON.parse(b.arguments || '{}');
          } catch {}
          content.push({
            type: 'tool_use',
            id: b.id,
            name: b.name,
            input: inputObj,
          });
        }
      }
      if (content.length > 0) messages.push({ role: 'assistant', content });
      continue;
    }
    const parts = buildAnthropicContentParts(m.content);
    const prev = messages[messages.length - 1];
    if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
      prev.content.push(...parts);
    } else {
      messages.push({ role: 'user', content: parts.length > 0 ? parts : [{ type: 'text', text: '' }] });
    }
  }

  const body = {
    model: modelName,
    messages,
    max_tokens: options.maxTokens || 8192,
    stream: true,
  };
  if (systemParts.length > 0) body.system = systemParts.join('\n\n');
  const tools = convertToolsForAnthropic(options.tools);
  if (tools) body.tools = tools;
  if (options.temperature !== undefined) body.temperature = options.temperature;
  return body;
}

export function buildUpstreamRequest(channel, apiKey, protocol, options, modelName, opts = {}) {
  const declaredCapability = opts.capability || {};
  opts = { ...opts, capability: capabilitiesForMode(declaredCapability, Boolean(opts.nonStream)) };
  // Resolve transforms after channel selection so mixed groups and retries use their actual endpoint.
  const transforms = globalThis[Symbol.for('dsh.local.upstream-option-transforms.v1')];
  if (transforms) {
    for (const transform of transforms) options = transform(channel.base_url, options);
  }
  options = applyModelRequestCapabilities(options, opts.capability || {});
  const customHeaders = {};
  for (const h of channel.custom_header || []) {
    if (h?.header_key) customHeaders[h.header_key] = h.header_value ?? '';
  }

  let pathSuffix = channel.openai_chat_completion_path || '/v1/chat/completions';
  let headers = { 'content-type': 'application/json', ...customHeaders };
  let body;

  if (protocol === PROTOCOL.AnthropicMessage) {
    pathSuffix = channel.anthropic_message_path || '/v1/messages';
    headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
    const anthropicOptions = options.maxTokens === undefined && opts.capability?.maxOutputTokens
      ? { ...options, maxTokens: Math.min(8192, opts.capability.maxOutputTokens) }
      : options;
    body = buildAnthropicBody(anthropicOptions, modelName, opts);
  } else if (protocol === PROTOCOL.OpenAIResponse) {
    pathSuffix = channel.openai_response_path || '/v1/responses';
    headers.authorization = `Bearer ${apiKey}`;
    body = buildOpenAIResponsesBody(options, modelName, opts);
  } else {
    pathSuffix = channel.openai_chat_completion_path || '/v1/chat/completions';
    headers.authorization = `Bearer ${apiKey}`;
    body = buildOpenAIChatBody(options, modelName, opts);
  }

  body = mergeParamOverride(body, channel.param_override);
  if (opts.nonStream) body.stream = false;
  const wireCapability = capabilitiesForMode(declaredCapability, body.stream === false);
  body = applyWireCapabilities(body, protocol, options, wireCapability, opts.stripReasoning);
  const limit = wireCapability.maxOutputTokens;
  if (limit && [body.max_tokens, body.max_output_tokens, body.max_completion_tokens].some(n => n > limit)) throw new Error(`输出限制超过模型上限 ${limit}`);
  if (opts.nonStream) {
    body.stream = false;
    delete body.stream_options;
  }

  return {
    url: joinUpstreamUrl(channel.base_url, pathSuffix),
    headers,
    body,
  };
}

const diagnosticEventTypes = new Set([
  'message', 'error', 'done', 'unknown', 'invalid_json',
  'chat.chunk', 'chat.finish', 'json.response',
  'response.created', 'response.in_progress', 'response.completed', 'response.failed',
  'response.incomplete', 'response.cancelled', 'response.canceled',
  'response.output_item.added', 'response.output_item.done',
  'response.output_text.delta', 'response.output_text.done',
  'response.reasoning_summary_text.delta', 'response.reasoning_text.delta',
  'response.function_call_arguments.delta', 'response.function_call_arguments.done',
  'message_start', 'message_delta', 'message_stop', 'ping',
  'content_block_start', 'content_block_delta', 'content_block_stop',
]);

function recordStreamEvent(diagnostics, type) {
  if (!diagnostics) return;
  diagnostics.last_event_type = diagnosticEventTypes.has(type) ? type : 'unknown';
  if (['done', 'chat.finish', 'json.response', 'response.completed', 'response.failed', 'response.incomplete', 'response.cancelled', 'response.canceled', 'message_stop'].includes(type)) {
    diagnostics.terminal_received = true;
  }
}

async function* parseSseEvents(bodyStream, signal, diagnostics) {
  const reader = bodyStream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventName = '';
  let dataLines = [];
  let eventBytes = 0;
  const maxEventBytes = 32 * 1024 * 1024;

  try {
    while (true) {
      if (signal?.aborted) throw signal.reason || new Error('Aborted');
      const { value, done } = await reader.read();
      if (done) break;
      if (diagnostics) {
        diagnostics.response_bytes += value.byteLength;
        diagnostics.first_body_byte_ms ??= Date.now() - diagnostics._started_ms;
      }
      if (value.byteLength > maxEventBytes) throw new Error('upstream response exceeds safe buffer limit');
      buffer += decoder.decode(value, { stream: true });
      if (Buffer.byteLength(buffer) + eventBytes > maxEventBytes) throw new Error('upstream response exceeds safe buffer limit');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (line === '') {
          if (dataLines.length > 0) {
            if (diagnostics) {
              diagnostics.event_count++;
              diagnostics.first_event_ms ??= Date.now() - diagnostics._started_ms;
              diagnostics.last_event_ms = Date.now() - diagnostics._started_ms;
            }
            yield { event: eventName || 'message', data: dataLines.join('\n') };
            eventName = '';
            dataLines = [];
          }
          eventBytes = 0;
          continue;
        }
        eventBytes += Buffer.byteLength(line) + 1;
        if (eventBytes > maxEventBytes) throw new Error('upstream response exceeds safe buffer limit');
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
    }
    if (dataLines.length > 0) {
      if (diagnostics) {
        diagnostics.event_count++;
        diagnostics.first_event_ms ??= Date.now() - diagnostics._started_ms;
        diagnostics.last_event_ms = Date.now() - diagnostics._started_ms;
      }
      yield { event: eventName || 'message', data: dataLines.join('\n') };
    }
  } finally {
    try {
      await reader.cancel();
    } catch {}
  }
}

export async function* streamProtocolResponse({
  response,
  protocol,
  signal,
  onFirstByte,
  onOutputChars,
  diagnostics,
  requireTerminal = false,
}) {
  if (diagnostics) {
    diagnostics._started_ms ??= Date.now();
    diagnostics.response_bytes ??= 0;
    diagnostics.event_count ??= 0;
    diagnostics.malformed_event_count ??= 0;
    diagnostics.terminal_received ??= false;
  }
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/event-stream')) {
    const reader = response.body.getReader();
    const parts = [];
    let bytes = 0;
    try {
      while (true) {
        signal?.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (diagnostics) {
          diagnostics.response_bytes += value.byteLength;
          diagnostics.first_body_byte_ms ??= Date.now() - diagnostics._started_ms;
        }
        if (bytes > 32 * 1024 * 1024) throw new Error('upstream response exceeds safe buffer limit');
        parts.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const json = JSON.parse(Buffer.concat(parts).toString('utf8'));
    recordStreamEvent(diagnostics, 'json.response');
    if (diagnostics && ['queued', 'in_progress'].includes(json?.status)) diagnostics.terminal_received = false;
    onFirstByte?.();
    yield* emitNonStreamJson(json, protocol, onOutputChars);
    return;
  }

  if (protocol === PROTOCOL.AnthropicMessage) {
    yield* streamAnthropicSse(response.body, signal, onFirstByte, onOutputChars, requireTerminal, diagnostics);
  } else if (protocol === PROTOCOL.OpenAIResponse) {
    yield* streamOpenAIResponsesSse(response.body, signal, onFirstByte, onOutputChars, requireTerminal, diagnostics);
  } else {
    yield* streamOpenAIChatSse(response.body, signal, onFirstByte, onOutputChars, requireTerminal, diagnostics);
  }
}

function normalizeOpenAIChatUsage(u) {
  if (!u) return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const promptTokens = u.prompt_tokens || 0;
  const cacheRead =
    u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? u.cached_tokens ?? 0;
  const cacheWrite = u.prompt_tokens_details?.cache_write_tokens || 0;
  // DSH TokenUsage requires inputTokens to be uncached input only (disjoint from cacheReadTokens/cacheWriteTokens).
  const inputTokens = Math.max(0, promptTokens - cacheRead - cacheWrite);
  const outputTokens = u.completion_tokens || 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: u.total_tokens || inputTokens + cacheRead + cacheWrite + outputTokens,
    ...(cacheRead ? { cacheReadTokens: cacheRead } : {}),
    ...(cacheWrite ? { cacheWriteTokens: cacheWrite } : {}),
  };
}

function normalizeOpenAIResponsesUsage(u) {
  if (!u) return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const rawInput = u.input_tokens || 0;
  const cacheRead = u.input_tokens_details?.cached_tokens || 0;
  const cacheWrite = u.input_tokens_details?.cache_write_tokens || 0;
  // Responses input_tokens includes cached tokens; subtract them to keep TokenUsage fields disjoint.
  const inputTokens = Math.max(0, rawInput - cacheRead - cacheWrite);
  const outputTokens = u.output_tokens || 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: u.total_tokens || inputTokens + cacheRead + cacheWrite + outputTokens,
    ...(cacheRead ? { cacheReadTokens: cacheRead } : {}),
    ...(cacheWrite ? { cacheWriteTokens: cacheWrite } : {}),
  };
}

function normalizeAnthropicUsage(u) {
  if (!u) return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const inputTokens = u.input_tokens || 0;
  const cacheRead = u.cache_read_input_tokens || 0;
  const cacheWrite = u.cache_creation_input_tokens || 0;
  const outputTokens = u.output_tokens || 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + cacheRead + cacheWrite + outputTokens,
    ...(cacheRead ? { cacheReadTokens: cacheRead } : {}),
    ...(cacheWrite ? { cacheWriteTokens: cacheWrite } : {}),
  };
}

function* emitNonStreamJson(json, protocol, onOutputChars) {
  let idx = 0;
  let hasToolCalls = false;
  let hasContent = false;
  let usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const chatFinishReason = protocol === PROTOCOL.OpenAIChatCompletion ? json?.choices?.[0]?.finish_reason : '';
  if (chatFinishReason === 'error') throw Object.assign(new Error('upstream stream failed'), { type: 'upstream_error' });
  if (chatFinishReason === 'content_filter') throw Object.assign(new Error('upstream response blocked by content_filter'), { code: 'content_filter' });
  const maxTokens = (protocol === PROTOCOL.OpenAIResponse && json?.status === 'incomplete' && json?.incomplete_details?.reason === 'max_output_tokens')
    || (chatFinishReason === 'length')
    || (protocol === PROTOCOL.AnthropicMessage && json?.stop_reason === 'max_tokens');
  if (json?.error || (protocol === PROTOCOL.OpenAIResponse && !maxTokens && ['failed', 'cancelled', 'canceled', 'incomplete', 'queued', 'in_progress'].includes(json?.status))) {
    const failure = json.error || {};
    throw Object.assign(new Error(failure.message || `upstream response ${json.status || 'failed'}`), {
      eventType: `response.${json.status || 'failed'}`, code: failure.code, type: failure.type, param: failure.param,
    });
  }

  if (protocol === PROTOCOL.AnthropicMessage) {
    for (const block of json?.content || []) {
      if (block.type === 'thinking' && block.thinking) {
        yield { type: 'block-start', index: idx, blockType: 'reasoning' };
        yield { type: 'reasoning-delta', index: idx, text: block.thinking };
        yield { type: 'block-end', index: idx, block: { type: 'reasoning', text: block.thinking } };
        onOutputChars?.(block.thinking.length);
        idx++;
        hasContent = true;
      } else if (block.type === 'text' && block.text) {
        yield { type: 'block-start', index: idx, blockType: 'text' };
        yield { type: 'text-delta', index: idx, text: block.text };
        yield { type: 'block-end', index: idx, block: { type: 'text', text: block.text } };
        onOutputChars?.(block.text.length);
        idx++;
        hasContent = true;
      } else if (block.type === 'tool_use') {
        const args = JSON.stringify(block.input || {});
        yield { type: 'block-start', index: idx, blockType: 'tool-call' };
        yield { type: 'tool-call-delta', index: idx, id: block.id, name: block.name, argumentsDelta: args };
        yield { type: 'block-end', index: idx, block: { type: 'tool-call', id: block.id, name: block.name, arguments: args } };
        idx++;
        hasToolCalls = true;
        hasContent = true;
      }
    }
    usage = normalizeAnthropicUsage(json?.usage);
  } else if (protocol === PROTOCOL.OpenAIResponse) {
    for (const item of json?.output || []) {
      if (item.type === 'message') {
        for (const c of item.content || []) {
          if (c.text) {
            yield { type: 'block-start', index: idx, blockType: 'text' };
            yield { type: 'text-delta', index: idx, text: c.text };
            yield { type: 'block-end', index: idx, block: { type: 'text', text: c.text } };
            onOutputChars?.(c.text.length);
            idx++;
            hasContent = true;
          }
        }
      } else if (item.type === 'function_call') {
        const args = item.arguments || '{}';
        yield { type: 'block-start', index: idx, blockType: 'tool-call' };
        yield { type: 'tool-call-delta', index: idx, id: item.call_id || item.id, name: item.name, argumentsDelta: args };
        yield { type: 'block-end', index: idx, block: { type: 'tool-call', id: item.call_id || item.id, name: item.name, arguments: args } };
        idx++;
        hasToolCalls = true;
        hasContent = true;
      }
    }
    usage = normalizeOpenAIResponsesUsage(json?.usage);
  } else {
    const choice = json?.choices?.[0];
    const msg = choice?.message || {};
    if (msg.reasoning_content) {
      yield { type: 'block-start', index: idx, blockType: 'reasoning' };
      yield { type: 'reasoning-delta', index: idx, text: msg.reasoning_content };
      yield { type: 'block-end', index: idx, block: { type: 'reasoning', text: msg.reasoning_content } };
      onOutputChars?.(msg.reasoning_content.length);
      idx++;
      hasContent = true;
    }
    if (msg.content) {
      yield { type: 'block-start', index: idx, blockType: 'text' };
      yield { type: 'text-delta', index: idx, text: msg.content };
      yield { type: 'block-end', index: idx, block: { type: 'text', text: msg.content } };
      onOutputChars?.(msg.content.length);
      idx++;
      hasContent = true;
    }
    for (const tc of msg.tool_calls || []) {
      const args = tc.function?.arguments || '{}';
      yield { type: 'block-start', index: idx, blockType: 'tool-call' };
      yield { type: 'tool-call-delta', index: idx, id: tc.id, name: tc.function?.name, argumentsDelta: args };
      yield { type: 'block-end', index: idx, block: { type: 'tool-call', id: tc.id, name: tc.function?.name || '', arguments: args } };
      idx++;
      hasToolCalls = true;
      hasContent = true;
    }
    usage = normalizeOpenAIChatUsage(json?.usage);
  }

  yield { type: 'usage', usage };
  if (!hasContent) {
    yield {
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'upstream returned empty response', code: 'EMPTY_RESPONSE' } },
    };
    return;
  }
  yield { type: 'finish', reason: { kind: maxTokens ? 'max-tokens' : hasToolCalls ? 'tool-calls' : 'stop' } };
}

async function* streamOpenAIChatSse(bodyStream, signal, onFirstByte, onOutputChars, requireTerminal = false, diagnostics) {
  let firstSeen = false;
  let nextIndex = 0;
  let reasoningIndex = -1;
  let reasoningText = '';
  let textIndex = -1;
  let textContent = '';
  const toolSlots = new Map();
  let finishReason = 'stop';
  let usage = null;
  let terminal = false;

  for await (const ev of parseSseEvents(bodyStream, signal, diagnostics)) {
    if (ev.data === '[DONE]') { recordStreamEvent(diagnostics, 'done'); terminal = true; break; }
    let payload;
    try {
      payload = JSON.parse(ev.data);
    } catch {
      if (diagnostics) diagnostics.malformed_event_count++;
      recordStreamEvent(diagnostics, 'invalid_json');
      continue;
    }
    recordStreamEvent(diagnostics, payload?.error ? 'error' : payload?.choices?.[0]?.finish_reason ? 'chat.finish' : 'chat.chunk');
    if (payload?.error) {
      throw Object.assign(new Error(payload.error.message || JSON.stringify(payload.error)), {
        code: payload.error.code, type: payload.error.type, param: payload.error.param,
      });
    }
    if (!firstSeen) {
      firstSeen = true;
      onFirstByte?.();
    }
    const rawUsage = payload?.usage || payload?.choices?.[0]?.usage;
    if (rawUsage) {
      usage = normalizeOpenAIChatUsage(rawUsage);
    }
    const choice = payload?.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta || {};

    const rDelta = delta.reasoning_content ?? delta.reasoning;
    if (typeof rDelta === 'string' && rDelta.length > 0) {
      if (reasoningIndex === -1) {
        reasoningIndex = nextIndex++;
        yield { type: 'block-start', index: reasoningIndex, blockType: 'reasoning' };
      }
      reasoningText += rDelta;
      onOutputChars?.(rDelta.length);
      yield { type: 'reasoning-delta', index: reasoningIndex, text: rDelta };
    }

    if (typeof delta.content === 'string' && delta.content.length > 0) {
      if (reasoningIndex !== -1 && reasoningText !== null) {
        yield { type: 'block-end', index: reasoningIndex, block: { type: 'reasoning', text: reasoningText } };
        reasoningText = null;
      }
      if (textIndex === -1) {
        textIndex = nextIndex++;
        yield { type: 'block-start', index: textIndex, blockType: 'text' };
      }
      textContent += delta.content;
      onOutputChars?.(delta.content.length);
      yield { type: 'text-delta', index: textIndex, text: delta.content };
    }

    if (Array.isArray(delta.tool_calls)) {
      if (reasoningIndex !== -1 && reasoningText !== null) {
        yield { type: 'block-end', index: reasoningIndex, block: { type: 'reasoning', text: reasoningText } };
        reasoningText = null;
      }
      if (textIndex !== -1 && textContent !== null) {
        yield { type: 'block-end', index: textIndex, block: { type: 'text', text: textContent } };
        textContent = null;
      }
      for (const tc of delta.tool_calls) {
        const tcIdx = tc.index ?? 0;
        let slot = toolSlots.get(tcIdx);
        if (!slot) {
          slot = {
            blockIndex: nextIndex++,
            id: tc.id || `call_${tcIdx}`,
            name: tc.function?.name || '',
            arguments: '',
          };
          toolSlots.set(tcIdx, slot);
          yield { type: 'block-start', index: slot.blockIndex, blockType: 'tool-call' };
        }
        if (tc.id) slot.id = tc.id;
        if (tc.function?.name) slot.name = tc.function.name;
        const argDelta = tc.function?.arguments || '';
        if (argDelta || tc.function?.name) {
          slot.arguments += argDelta;
          onOutputChars?.(argDelta.length);
          yield {
            type: 'tool-call-delta',
            index: slot.blockIndex,
            id: slot.id,
            ...(slot.name ? { name: slot.name } : {}),
            argumentsDelta: argDelta,
          };
        }
      }
    }

    if (choice.finish_reason === 'error') throw Object.assign(new Error('upstream stream failed'), { type: 'upstream_error' });
    if (choice.finish_reason === 'content_filter') throw Object.assign(new Error('upstream response blocked by content_filter'), { code: 'content_filter' });
    if (choice.finish_reason) { finishReason = choice.finish_reason; terminal = true; }
  }
  if (requireTerminal && !terminal) throw new Error('upstream stream ended before terminal event');

  if (reasoningIndex !== -1 && reasoningText !== null) {
    yield { type: 'block-end', index: reasoningIndex, block: { type: 'reasoning', text: reasoningText } };
  }
  if (textIndex !== -1 && textContent !== null) {
    yield { type: 'block-end', index: textIndex, block: { type: 'text', text: textContent } };
  }
  for (const slot of toolSlots.values()) {
    yield {
      type: 'block-end',
      index: slot.blockIndex,
      block: { type: 'tool-call', id: slot.id, name: slot.name, arguments: slot.arguments || '{}' },
    };
  }
  if (usage) yield { type: 'usage', usage };
  if (nextIndex === 0) {
    yield {
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'upstream returned empty stream', code: 'EMPTY_RESPONSE' } },
    };
    return;
  }
  const kind = finishReason === 'length' ? 'max-tokens'
    : finishReason === 'tool_calls' || toolSlots.size > 0 ? 'tool-calls' : 'stop';
  yield { type: 'finish', reason: { kind } };
}

async function* streamOpenAIResponsesSse(bodyStream, signal, onFirstByte, onOutputChars, requireTerminal = false, diagnostics) {
  let firstSeen = false;
  let nextIndex = 0;
  let textIndex = -1;
  let textContent = '';
  let reasoningIndex = -1;
  let reasoningText = '';
  const calls = new Map();
  let usage = null;
  let hasToolCalls = false;
  let incompleteReason = '';
  let terminal = false;

  for await (const ev of parseSseEvents(bodyStream, signal, diagnostics)) {
    if (ev.data === '[DONE]') { recordStreamEvent(diagnostics, 'done'); terminal = true; break; }
    let payload;
    try {
      payload = JSON.parse(ev.data);
    } catch {
      if (diagnostics) diagnostics.malformed_event_count++;
      recordStreamEvent(diagnostics, 'invalid_json');
      continue;
    }
    const type = payload?.type || ev.event;
    recordStreamEvent(diagnostics, type);
    const failure = payload?.response?.error || payload?.error || payload;
    const upstreamError = message => Object.assign(new Error(message), {
      eventType: type, code: failure?.code, type: failure?.type, param: failure?.param,
    });
    if (type === 'error' || (payload?.error && !payload?.response)) {
      throw upstreamError(payload?.error?.message || payload?.message || 'upstream error');
    }
    // The Responses API reports a failure as a terminal event, not as a top-level `error` field.
    if (type === 'response.failed') {
      throw upstreamError(failure?.message || payload?.message || 'upstream response failed');
    }
    if (type === 'response.cancelled' || type === 'response.canceled') {
      throw upstreamError(payload?.response?.error?.message || 'upstream response cancelled');
    }
    if (type === 'response.incomplete') {
      const reason = payload?.response?.incomplete_details?.reason || '';
      if (reason && reason !== 'max_output_tokens') {
        throw upstreamError(payload?.response?.error?.message || `upstream response incomplete: ${reason}`);
      }
      incompleteReason = reason || 'max_output_tokens';
    }
    if (!firstSeen) {
      firstSeen = true;
      onFirstByte?.();
    }
    if (type === 'response.reasoning_summary_text.delta' || type === 'response.reasoning_text.delta') {
      const delta = payload.delta || '';
      if (delta) {
        if (reasoningIndex === -1) {
          reasoningIndex = nextIndex++;
          yield { type: 'block-start', index: reasoningIndex, blockType: 'reasoning' };
        }
        reasoningText += delta;
        onOutputChars?.(delta.length);
        yield { type: 'reasoning-delta', index: reasoningIndex, text: delta };
      }
    } else if (type === 'response.output_text.delta') {
      const delta = payload.delta || '';
      if (delta) {
        if (textIndex === -1) {
          textIndex = nextIndex++;
          yield { type: 'block-start', index: textIndex, blockType: 'text' };
        }
        textContent += delta;
        onOutputChars?.(delta.length);
        yield { type: 'text-delta', index: textIndex, text: delta };
      }
    } else if (type === 'response.output_item.added' && payload.item?.type === 'function_call') {
      const item = payload.item;
      const slot = {
        blockIndex: nextIndex++,
        id: item.call_id || item.id || `call_${nextIndex}`,
        name: item.name || '',
        arguments: '',
      };
      calls.set(item.id || slot.id, slot);
      hasToolCalls = true;
      yield { type: 'block-start', index: slot.blockIndex, blockType: 'tool-call' };
    } else if (type === 'response.function_call_arguments.delta') {
      const slot = calls.get(payload.item_id) || [...calls.values()].at(-1);
      if (slot) {
        const argDelta = payload.delta || '';
        slot.arguments += argDelta;
        onOutputChars?.(argDelta.length);
        yield {
          type: 'tool-call-delta',
          index: slot.blockIndex,
          id: slot.id,
          ...(slot.name ? { name: slot.name } : {}),
          argumentsDelta: argDelta,
        };
      }
    } else if (type === 'response.completed' || type === 'response.incomplete') {
      if (payload.response?.status === 'failed') {
        throw upstreamError(payload.response?.error?.message || 'upstream response failed');
      }
      const u = payload.response?.usage;
      if (u) {
        usage = normalizeOpenAIResponsesUsage(u);
      }
      if (payload.response?.status === 'incomplete' && !incompleteReason) {
        incompleteReason = payload.response?.incomplete_details?.reason || 'max_output_tokens';
      }
      terminal = true;
      if (requireTerminal) break;
    }
  }
  if (requireTerminal && !terminal) throw new Error('upstream stream ended before terminal event');

  if (reasoningIndex !== -1) {
    yield { type: 'block-end', index: reasoningIndex, block: { type: 'reasoning', text: reasoningText } };
  }
  if (textIndex !== -1) {
    yield { type: 'block-end', index: textIndex, block: { type: 'text', text: textContent } };
  }
  for (const slot of calls.values()) {
    yield {
      type: 'block-end',
      index: slot.blockIndex,
      block: { type: 'tool-call', id: slot.id, name: slot.name, arguments: slot.arguments || '{}' },
    };
  }
  if (usage) yield { type: 'usage', usage };
  if (nextIndex === 0) {
    yield {
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'upstream returned empty stream', code: 'EMPTY_RESPONSE' } },
    };
    return;
  }
  yield {
    type: 'finish',
    reason: { kind: incompleteReason ? 'max-tokens' : hasToolCalls ? 'tool-calls' : 'stop' },
  };
}

async function* streamAnthropicSse(bodyStream, signal, onFirstByte, onOutputChars, requireTerminal = false, diagnostics) {
  let firstSeen = false;
  const blocks = new Map();
  let stopReason = 'end_turn';
  let inputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let outputTokens = 0;
  let terminal = false;

  for await (const ev of parseSseEvents(bodyStream, signal, diagnostics)) {
    let payload;
    try {
      payload = JSON.parse(ev.data);
    } catch {
      if (diagnostics) diagnostics.malformed_event_count++;
      recordStreamEvent(diagnostics, 'invalid_json');
      continue;
    }
    const type = payload?.type || ev.event;
    recordStreamEvent(diagnostics, type);
    if (type === 'error' || payload?.error) {
      throw Object.assign(new Error(payload?.error?.message || JSON.stringify(payload)), {
        code: payload?.error?.code, type: payload?.error?.type, param: payload?.error?.param,
      });
    }
    if (!firstSeen) {
      firstSeen = true;
      onFirstByte?.();
    }
    if (type === 'message_stop') { terminal = true; if (requireTerminal) break; }
    if (type === 'message_start') {
      const u = payload.message?.usage;
      if (u) {
        if (u.input_tokens != null) inputTokens = u.input_tokens;
        if (u.cache_read_input_tokens != null) cacheReadTokens = u.cache_read_input_tokens;
        if (u.cache_creation_input_tokens != null) cacheWriteTokens = u.cache_creation_input_tokens;
        if (u.output_tokens != null) outputTokens = u.output_tokens;
      }
    } else if (type === 'content_block_start') {
      const idx = payload.index ?? blocks.size;
      const cb = payload.content_block || {};
      if (cb.type === 'thinking') {
        blocks.set(idx, { type: 'reasoning', text: '' });
        yield { type: 'block-start', index: idx, blockType: 'reasoning' };
      } else if (cb.type === 'tool_use') {
        blocks.set(idx, { type: 'tool-call', id: cb.id || `call_${idx}`, name: cb.name || '', arguments: '' });
        yield { type: 'block-start', index: idx, blockType: 'tool-call' };
      } else {
        blocks.set(idx, { type: 'text', text: '' });
        yield { type: 'block-start', index: idx, blockType: 'text' };
      }
    } else if (type === 'content_block_delta') {
      const idx = payload.index ?? 0;
      const d = payload.delta || {};
      const slot = blocks.get(idx);
      if (!slot) continue;
      if (d.type === 'thinking_delta' && d.thinking) {
        slot.text += d.thinking;
        onOutputChars?.(d.thinking.length);
        yield { type: 'reasoning-delta', index: idx, text: d.thinking };
      } else if (d.type === 'text_delta' && d.text) {
        slot.text += d.text;
        onOutputChars?.(d.text.length);
        yield { type: 'text-delta', index: idx, text: d.text };
      } else if (d.type === 'input_json_delta' && d.partial_json) {
        slot.arguments += d.partial_json;
        onOutputChars?.(d.partial_json.length);
        yield {
          type: 'tool-call-delta',
          index: idx,
          id: slot.id,
          ...(slot.name ? { name: slot.name } : {}),
          argumentsDelta: d.partial_json,
        };
      }
    } else if (type === 'content_block_stop') {
      const idx = payload.index ?? 0;
      const slot = blocks.get(idx);
      if (slot) {
        if (slot.type === 'tool-call') {
          yield {
            type: 'block-end',
            index: idx,
            block: { type: 'tool-call', id: slot.id, name: slot.name, arguments: slot.arguments || '{}' },
          };
        } else {
          yield { type: 'block-end', index: idx, block: { type: slot.type, text: slot.text } };
        }
      }
    } else if (type === 'message_delta') {
      if (payload.delta?.stop_reason) stopReason = payload.delta.stop_reason;
      const u = payload.usage;
      if (u) {
        if (u.input_tokens != null) inputTokens = u.input_tokens;
        if (u.cache_read_input_tokens != null) cacheReadTokens = u.cache_read_input_tokens;
        if (u.cache_creation_input_tokens != null) cacheWriteTokens = u.cache_creation_input_tokens;
        if (u.output_tokens != null) outputTokens = u.output_tokens;
      }
    }
  }

  if (requireTerminal && !terminal) throw new Error('upstream stream ended before terminal event');
  yield {
    type: 'usage',
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens,
      ...(cacheReadTokens ? { cacheReadTokens } : {}),
      ...(cacheWriteTokens ? { cacheWriteTokens } : {}),
    },
  };
  if (blocks.size === 0) {
    yield {
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'upstream returned empty stream', code: 'EMPTY_RESPONSE' } },
    };
    return;
  }
  const kind =
    stopReason === 'tool_use' ? 'tool-calls' : stopReason === 'max_tokens' ? 'max-tokens' : 'stop';
  yield { type: 'finish', reason: { kind } };
}
