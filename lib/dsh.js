import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET = 2048 * 2048;
const DEFAULT_REQUEST_IMAGE_MAX_BYTES = 1024 * 1024;
const DEFAULT_MAX_REQUEST_IMAGE_BYTES = 20 * 1024 * 1024;
const DEFAULT_MAX_REQUEST_IMAGES = 50;
const DEFAULT_IMAGE_OFFLOAD_COUNT_QUANTUM = 10;

function candidateAnchors() {
  const anchors = [];
  if (process.resourcesPath) {
    anchors.push(join(process.resourcesPath, 'app.asar', 'dsh', 'package.json'));
  }
  if (process.argv[1]) {
    anchors.push(process.argv[1]);
  }
  anchors.push(import.meta.url);
  return anchors;
}

async function importFromDshOrFallback(specifier, asarSubpath) {
  try {
    return await import(specifier);
  } catch {}

  for (const anchor of candidateAnchors()) {
    try {
      const req = createRequire(anchor);
      const resolved = req.resolve(specifier);
      return await import(pathToFileURL(resolved).href);
    } catch {}
  }

  if (process.resourcesPath && asarSubpath) {
    const direct = join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', asarSubpath);
    if (existsSync(direct)) {
      try {
        return await import(pathToFileURL(direct).href);
      } catch {}
    }
  }
  return null;
}

function loadPiAiCatalogFromAnchors() {
  const map = new Map();
  const relPath = join('@earendil-works', 'pi-ai', 'dist', 'providers', 'all.js');
  const dirs = [];
  if (process.resourcesPath) {
    dirs.push(join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules'));
  }
  for (const anchor of candidateAnchors()) {
    try {
      const req = createRequire(anchor);
      const llmPath = req.resolve('@deepseek-ai/dsh-llm');
      const idx = llmPath.lastIndexOf('node_modules');
      if (idx >= 0) dirs.push(llmPath.slice(0, idx + 'node_modules'.length));
    } catch {}
  }
  for (const nmDir of dirs) {
    const full = join(nmDir, relPath);
    if (!existsSync(full)) continue;
    try {
      const req = createRequire(join(nmDir, '..', 'package.json'));
      const mod = req(full);
      if (typeof mod?.builtinProviders === 'function' && typeof mod?.getBuiltinModels === 'function') {
        for (const p of mod.builtinProviders()) {
          for (const m of mod.getBuiltinModels(p.id) || []) {
            if (!m?.id || !Array.isArray(m.input) || m.input.length === 0) continue;
            const key = String(m.id).trim().toLowerCase();
            const existing = map.get(key);
            if (!existing) {
              map.set(key, [...m.input]);
            } else if (m.input.includes('image') && !existing.includes('image')) {
              map.set(key, [...new Set([...existing, ...m.input])]);
            }
          }
        }
        break;
      }
    } catch {}
  }
  return map;
}

function fallbackRequestImageDimensions(width, height, maxPixels) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }
  const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)));
  if (scale === 1) return { width, height };
  if (width >= height) {
    let projectedWidth = Math.max(1, Math.floor(width * scale));
    let projectedHeight = Math.max(1, Math.round((projectedWidth * height) / width));
    while (projectedWidth * projectedHeight > maxPixels && projectedWidth > 1) {
      projectedWidth -= 1;
      projectedHeight = Math.max(1, Math.round((projectedWidth * height) / width));
    }
    return { width: projectedWidth, height: projectedHeight };
  }
  let projectedHeight = Math.max(1, Math.floor(height * scale));
  let projectedWidth = Math.max(1, Math.round((projectedHeight * width) / height));
  while (projectedWidth * projectedHeight > maxPixels && projectedHeight > 1) {
    projectedHeight -= 1;
    projectedWidth = Math.max(1, Math.round((projectedHeight * width) / height));
  }
  return { width: projectedWidth, height: projectedHeight };
}

function imageExtension(mediaType) {
  switch (mediaType) {
    case 'image/png':
      return '.png';
    case 'image/jpeg':
      return '.jpg';
    case 'image/webp':
      return '.webp';
    case 'image/gif':
      return '.gif';
    default:
      return '.png';
  }
}

function imageIdentity(ref) {
  return ref.name === undefined ? String(ref.attachmentId) : `${JSON.stringify(ref.name)} (${ref.attachmentId})`;
}

function normalizedAccessText(ref, access) {
  return (
    ` Normalized copy (read-only; may be resized or re-encoded): ${JSON.stringify(access.readonlyPath)} (${ref.width}x${ref.height}px, ${ref.mediaType}).` +
    ' Source dimensions, format, and byte size may differ.' +
    ` Copy to a writable path ending in ${imageExtension(ref.mediaType)} before editing.`
  );
}

function fallbackRequestImageHandleText(ref, version, access) {
  const preview = `Image ${imageIdentity(ref)}; request preview ${version.width}x${version.height}px.`;
  return access === undefined
    ? `${preview} It may be resized or re-encoded; source dimensions, format, and byte size may differ.`
    : preview + normalizedAccessText(ref, access);
}

function fallbackOffloadedImageText(ref, access) {
  const identity = `image omitted to fit request image limits; ${imageIdentity(ref)}.`;
  if (access === undefined) {
    return `[${identity} No local normalized image path is available; ask the user to attach it again if needed.]`;
  }
  return `[${identity}${normalizedAccessText(ref, access)}]`;
}

function fallbackRequiredImageOffload(messages, budget, versionBytes) {
  const lengths = [];
  for (const message of messages || []) {
    if (!Array.isArray(message?.content)) continue;
    for (const block of message.content) {
      if (block?.type !== 'image' || block.offloaded === true) continue;
      const bytes = versionBytes(block);
      lengths.push(budget.representation === 'base64' ? Math.ceil(bytes / 3) * 4 : bytes);
    }
  }
  const total = lengths.reduce((sum, bytes) => sum + bytes, 0);
  const excessCount = budget.maxImages === undefined ? 0 : Math.max(0, lengths.length - budget.maxImages);
  const excessBytes = budget.maxBytes === undefined ? 0 : Math.max(0, total - budget.maxBytes);
  if (excessCount === 0 && excessBytes === 0) return 0;
  const countQuantum = budget.countQuantum ?? 1;
  const byteQuantum = budget.byteQuantum ?? 1;
  const removeCount = excessCount === 0 ? 0 : Math.ceil(excessCount / countQuantum) * countQuantum;
  const removeBytes = excessBytes === 0 ? 0 : Math.ceil(excessBytes / byteQuantum) * byteQuantum;
  let count = 0;
  let removedBytes = 0;
  for (const imageBytes of lengths) {
    const byteTargetMet =
      removeBytes === 0 || (byteQuantum === 1 ? removedBytes >= removeBytes : removedBytes > removeBytes);
    if (count >= removeCount && byteTargetMet) break;
    removedBytes += imageBytes;
    count += 1;
  }
  return count;
}

function normalizeModalities(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const clean = [];
  for (const item of list) {
    if (typeof item === 'string' && item.trim() && !clean.includes(item.trim())) {
      clean.push(item.trim());
    }
  }
  return clean.length > 0 ? clean : null;
}

export function extractConfiguredModelModalities(entries) {
  const map = new Map();
  if (!Array.isArray(entries)) return map;

  const record = (modelId, modalities) => {
    const clean = normalizeModalities(modalities);
    if (!modelId || !clean) return;
    const key = String(modelId).trim().toLowerCase();
    if (!key) return;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, clean);
    } else if (clean.includes('image') && !existing.includes('image')) {
      map.set(key, [...new Set([...existing, ...clean])]);
    }
  };

  for (const entry of entries) {
    const cfg = entry?.options?.config || entry?.config;
    if (!cfg || typeof cfg !== 'object') continue;

    if (Array.isArray(cfg.models)) {
      for (const m of cfg.models) {
        record(m?.id, m?.inputModalities || m?.input);
      }
    }

    if (cfg.providers && typeof cfg.providers === 'object') {
      for (const provider of Object.values(cfg.providers)) {
        if (!provider || typeof provider !== 'object') continue;
        if (Array.isArray(provider.models)) {
          for (const m of provider.models) {
            record(m?.id, m?.input || m?.inputModalities);
          }
        }
        if (provider.modelOverrides && typeof provider.modelOverrides === 'object') {
          for (const [id, override] of Object.entries(provider.modelOverrides)) {
            record(id, override?.input || override?.inputModalities);
          }
        }
      }
    }

    if (cfg.regions && typeof cfg.regions === 'object') {
      for (const region of Object.values(cfg.regions)) {
        if (!Array.isArray(region?.lastCatalog)) continue;
        for (const m of region.lastCatalog) {
          if (m?.supportsImages === true) {
            record(m?.id, ['text', 'image']);
          }
        }
      }
    }
  }

  return map;
}

export async function createDshBridge(ctx) {
  const [dshLlm, dshAttachment] = await Promise.all([
    importFromDshOrFallback('@deepseek-ai/dsh-llm', join('@deepseek-ai', 'dsh-llm', 'lib', 'index.js')),
    importFromDshOrFallback('@deepseek-ai/dsh-attachment', join('@deepseek-ai', 'dsh-attachment', 'lib', 'index.js')),
  ]);

  const builtinCatalog = loadPiAiCatalogFromAnchors();

  const attributionHeaders = () => {
    if (typeof dshLlm?.attributionHeaders === 'function') {
      return dshLlm.attributionHeaders();
    }
    return { 'user-agent': 'deepseek-harness-octopus/1.0.0' };
  };

  const resolveAttachments = () => ctx?.get?.('attachments');

  const resolveImageAccess = (attachments, ref) => {
    if (!attachments) return undefined;
    if (typeof dshLlm?.resolveImageAttachmentAccess === 'function') {
      return dshLlm.resolveImageAttachmentAccess(
        attachments,
        (hostPath) => ctx?.get?.('fs')?.processPathFromHostPath?.(hostPath),
        ref,
      );
    }
    const hostPath = attachments.imageHostPath?.(ref);
    if (hostPath === undefined) return undefined;
    const readonlyPath = ctx?.get?.('fs')?.processPathFromHostPath?.(hostPath);
    return readonlyPath === undefined ? undefined : { readonlyPath };
  };

  const requestImageDimensions = (width, height, maxPixels = DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET) => {
    if (typeof dshAttachment?.requestImageDimensions === 'function') {
      return dshAttachment.requestImageDimensions(width, height, maxPixels);
    }
    return fallbackRequestImageDimensions(width, height, maxPixels);
  };

  const requestImageTarget = (image) => ({
    ...requestImageDimensions(image.width, image.height, DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET),
    maxBytes: DEFAULT_REQUEST_IMAGE_MAX_BYTES,
  });

  const requestImageHandleText = (ref, version, access) => {
    if (typeof dshLlm?.requestImageHandleText === 'function') {
      return dshLlm.requestImageHandleText(ref, version, access);
    }
    return fallbackRequestImageHandleText(ref, version, access);
  };

  const offloadedImageText = (ref, access) => {
    if (typeof dshLlm?.offloadedImageText === 'function') {
      return dshLlm.offloadedImageText(ref, access);
    }
    return fallbackOffloadedImageText(ref, access);
  };

  const requiredImageOffload = (messages, versionBytes) => {
    const budget = {
      representation: 'base64',
      maxBytes: DEFAULT_MAX_REQUEST_IMAGE_BYTES,
      maxImages: DEFAULT_MAX_REQUEST_IMAGES,
      countQuantum: DEFAULT_IMAGE_OFFLOAD_COUNT_QUANTUM,
    };
    if (typeof dshLlm?.requiredImageOffload === 'function') {
      return dshLlm.requiredImageOffload(messages, budget, versionBytes);
    }
    return fallbackRequiredImageOffload(messages, budget, versionBytes);
  };

  const resolveModelInputModalities = (modelName) => {
    const raw = String(modelName || '').trim().toLowerCase();
    if (!raw) return ['text'];

    const candidates = [raw];
    const slashIdx = raw.lastIndexOf('/');
    if (slashIdx >= 0 && slashIdx + 1 < raw.length) {
      candidates.push(raw.slice(slashIdx + 1));
    }

    let configuredMap = null;
    try {
      const configEditor = ctx?.get?.('configEditor');
      if (configEditor?.entries) {
        configuredMap = extractConfiguredModelModalities(configEditor.entries());
      }
    } catch {}

    if (configuredMap) {
      for (const id of candidates) {
        const hit = configuredMap.get(id);
        if (hit) return [...hit];
      }
    }

    for (const id of candidates) {
      const hit = builtinCatalog.get(id);
      if (hit) return [...hit];
    }

    return ['text'];
  };

  return {
    attributionHeaders,
    resolveAttachments,
    resolveImageAccess,
    requestImageTarget,
    requestImageHandleText,
    offloadedImageText,
    requiredImageOffload,
    resolveModelInputModalities,
  };
}
