import { appendFileSync, mkdirSync, readdirSync, unlinkSync, lstatSync } from 'node:fs';
import { parseFailureArchiveRetentionDays } from './constants.js';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const fields = [
  'id', 'status', 'started_at', 'round_started_at', 'duration', 'first_token_duration',
  'stream_duration', 'response_duration', 'model', 'group_id', 'group_name',
  'reasoning_effort', 'protocol', 'target_protocol', 'target_channel_id',
  'target_channel_name', 'target_channel_key', 'target_key_name', 'target_model',
  'round', 'output_chars', 'usage', 'error', 'error_code', 'error_details',
  'http_status', 'upstream_request_id', 'committed',
];

const requestSummaryFields = {
  body_bytes: 'number', message_count: 'number', tool_count: 'number', max_output_tokens: 'number',
  stream: 'boolean', reasoning_stripped: 'boolean',
};
const diagnosticFields = {
  stage: 'string', request_prepared_ms: 'number', fetch_started_ms: 'number', headers_received_ms: 'number',
  first_body_byte_ms: 'number', first_event_ms: 'number', first_meaningful_output_ms: 'number',
  last_event_ms: 'number', ended_ms: 'number', response_bytes: 'number', event_count: 'number',
  malformed_event_count: 'number', last_event_type: 'string', terminal_received: 'boolean',
  finish_kind: 'string', abort_source: 'string',
  timeouts: { first_output_ms: 'number', idle_ms: 'number', total_ms: 'number' },
};
const metadataFields = {
  correlation_id: 'string', plugin_version: 'string',
  request_summary: requestSummaryFields, diagnostics: diagnosticFields,
};
const retryFields = {
  round: 'number', target_channel_key: 'string', target_channel_id: 'number', target_channel_name: 'string',
  target_key_name: 'string', target_model: 'string', error: 'string', duration: 'number', output_chars: 'number',
  error_details: {
    name: 'string', code: 'string', event_type: 'string', type: 'string', param: 'string',
    cause: { name: 'string', code: 'string', message: 'string' },
  },
  started_at: 'string', ended_at: 'string', http_status: 'number', upstream_request_id: 'string',
  target_protocol: 'number', request_summary: requestSummaryFields, diagnostics: diagnosticFields,
  retry_decision: 'string',
};

function pickFields(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const result = {};
  for (const [key, type] of Object.entries(allowed)) {
    if (!Object.hasOwn(value, key)) continue;
    const field = value[key];
    if (typeof type === 'object') {
      const nested = pickFields(field, type);
      if (nested !== undefined) result[key] = nested;
    } else if (typeof field === type && (type !== 'number' || Number.isFinite(field))) {
      result[key] = field;
    }
  }
  return result;
}

export function createFailureArchive({
  directory = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'octopus', 'failures'),
  getSecrets = () => [],
  retentionDays = 7,
} = {}) {
  const runtimeId = randomUUID();
  let days = parseFailureArchiveRetentionDays(retentionDays);
  function cleanup() {
    try {
      const directoryInfo = lstatSync(directory);
      if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) return;
      const today = new Date().toISOString().slice(0, 10);
      const cutoff = new Date(Date.parse(today) - (days - 1) * 86400000).toISOString().slice(0, 10);
      for (const item of readdirSync(directory, { withFileTypes: true })) {
        if (!item.isFile() || !/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(item.name)) continue;
        const date = item.name.slice(0, 10);
        const timestamp = Date.parse(date);
        if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) continue;
        if (date < cutoff) unlinkSync(join(directory, item.name));
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') console.error('[octopus] failed to clean failure archive:', error?.code || 'archive_cleanup_failed');
    }
  }
  const archive = entry => {
    if (entry.status !== 'failed') return;
    try {
      const secrets = getSecrets(entry).filter(value => typeof value === 'string' && value.length > 0)
        .sort((a, b) => b.length - a.length);
      const redact = value => {
        if (typeof value !== 'string') return value;
        for (const secret of secrets) value = value.split(secret).join('[REDACTED]');
        return value.replace(/\bBearer\s+[^\s"'<>]+/gi, 'Bearer [REDACTED]')
          .replace(/\b(?:sk|nap)[-_][A-Za-z0-9_-]+/g, '[REDACTED]')
          .replace(/((?:api[_-]?key|access[_-]?token|authorization|password)["']?\s*[:=]\s*["']?)[^\s"'&,}]+/gi, '$1[REDACTED]')
          .replace(/(https?:\/\/)[^\s/@]+@/gi, '$1[REDACTED]@');
      };
      const archivedAt = new Date().toISOString();
      const record = { schema_version: 1, runtime_id: runtimeId, archived_at: archivedAt };
      for (const field of fields) if (entry[field] !== undefined) record[field] = entry[field];
      Object.assign(record, pickFields(entry, metadataFields));
      if (Array.isArray(entry.retry_errors)) {
        record.retry_errors = entry.retry_errors.map(error => pickFields(error, retryFields)).filter(Boolean);
      }
      const line = JSON.stringify(record, (_key, value) => redact(value));
      mkdirSync(directory, { recursive: true });
      appendFileSync(join(directory, `${archivedAt.slice(0, 10)}.jsonl`), line + '\n', { encoding: 'utf8', mode: 0o600 });
      cleanup();
    } catch (error) {
      console.error('[octopus] failed to persist failure archive:', error?.code || 'archive_write_failed');
    }
  };
  archive.cleanup = cleanup;
  archive.setRetentionDays = value => {
    days = parseFailureArchiveRetentionDays(value);
    cleanup();
  };
  return archive;
}
