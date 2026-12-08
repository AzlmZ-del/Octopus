const OFFICIAL_HOSTS = new Set(['aistudio.google.com', 'ai.google.dev', 'docs.cloud.google.com', 'developers.openai.com']);

export function isOfficialFieldSource(meta) {
  if (meta?.source_type !== 'official') return false;
  try {
    const url = new URL(meta.source);
    return url.protocol === 'https:' && OFFICIAL_HOSTS.has(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}

export function fieldSource(record, field) {
  const meta = record.capability_sources?.[field];
  if (meta) return { ...meta, source_type: isOfficialFieldSource(meta) ? 'official' : 'third-party' };
  const source = record.source || '模型目录';
  const legacySeed = record.provider === 'openai' && record.id === 'gpt-5.2' && source === 'https://developers.openai.com/api/docs/models/gpt-5.2';
  const candidate = { source, source_type: record.sourceType || (legacySeed ? 'official' : undefined), updated_at: record.updated_at || null };
  return { ...candidate, source_type: isOfficialFieldSource(candidate) ? 'official' : 'third-party' };
}

export function mergeCatalogRecord(previous, incoming) {
  const capabilities = { ...(previous?.capabilities || {}) };
  const capability_sources = {};
  for (const field of Object.keys(capabilities)) capability_sources[field] = fieldSource(previous, field);
  for (const [field, value] of Object.entries(incoming.capabilities || {})) {
    const nextSource = fieldSource(incoming, field);
    const oldSource = capability_sources[field];
    if (isOfficialFieldSource(oldSource) && !isOfficialFieldSource(nextSource)) continue;
    capabilities[field] = value;
    capability_sources[field] = nextSource;
  }
  const entries = Object.values(capability_sources);
  const official = entries.filter(isOfficialFieldSource);
  const sourceType = official.length === entries.length && entries.length ? 'official' : official.length ? 'mixed' : 'third-party';
  return {
    ...previous, ...incoming, capabilities, capability_sources, sourceType,
    source: official[0]?.source || incoming.source || previous?.source || '模型目录',
  };
}
