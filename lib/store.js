import { DatabaseSync } from 'node:sqlite';
import { createModelCapabilitiesStore } from './model-capabilities.js';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  ALL_PROTOCOLS,
  DB_DUMP_VERSION,
  DEFAULT_CHANNEL_PATHS,
  DEFAULT_SETTINGS,
  SETTING_KEY,
  normalizeRelayConfig,
  parseLogRetentionLimit,
  parseFailureArchiveRetentionDays,
} from './constants.js';
import { getPresetPrice } from './prices.js';
import { normalizeBalanceConfig } from './balance-config.js';

function resolveDataDir() {
  const base = process.env.DSH_HOME || join(homedir(), '.dsh');
  return join(base, 'octopus');
}

function formatDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function dateCutoff(days) {
  const d = new Date();
  d.setDate(d.getDate() - (days - 1));
  return formatDateKey(d);
}

function emptyMetrics() {
  return {
    input_token: 0,
    cached_token: 0,
    cache_write_token: 0,
    output_token: 0,
    input_cost: 0,
    output_cost: 0,
    wait_time: 0,
    request_success: 0,
    request_failed: 0,
  };
}

function pickMetrics(row) {
  if (!row) return emptyMetrics();
  return {
    input_token: Number(row.input_token) || 0,
    cached_token: Number(row.cached_token) || 0,
    cache_write_token: Number(row.cache_write_token) || 0,
    output_token: Number(row.output_token) || 0,
    input_cost: Number(row.input_cost) || 0,
    output_cost: Number(row.output_cost) || 0,
    wait_time: Number(row.wait_time) || 0,
    request_success: Number(row.request_success) || 0,
    request_failed: Number(row.request_failed) || 0,
  };
}

function safeJsonParse(raw, fallback) {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function normalizeChannelConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') throw new Error('channel config is required');
  const name = String(cfg.name || '').trim();
  if (!name) throw new Error('channel name is required');
  const base_url = String(cfg.base_url || '').trim();
  if (!base_url) throw new Error('channel base_url is required');

  const pathOrDefault = (val, def) => {
    const s = String(val ?? '').trim();
    return s || def;
  };
  const custom_header = Array.isArray(cfg.custom_header)
    ? cfg.custom_header
        .map((h) => ({
          header_key: String(h?.header_key || '').trim(),
          header_value: String(h?.header_value ?? ''),
        }))
        .filter((h) => h.header_key)
    : [];

  return {
    name,
    dialect: 'generic',
    enabled: cfg.enabled !== false,
    base_url,
    openai_chat_completion_path: pathOrDefault(
      cfg.openai_chat_completion_path,
      DEFAULT_CHANNEL_PATHS.openai_chat_completion_path,
    ),
    openai_response_path: pathOrDefault(cfg.openai_response_path, DEFAULT_CHANNEL_PATHS.openai_response_path),
    anthropic_message_path: pathOrDefault(
      cfg.anthropic_message_path,
      DEFAULT_CHANNEL_PATHS.anthropic_message_path,
    ),
    openai_image_generation_path: pathOrDefault(
      cfg.openai_image_generation_path,
      DEFAULT_CHANNEL_PATHS.openai_image_generation_path,
    ),
    openai_image_edit_path: pathOrDefault(
      cfg.openai_image_edit_path,
      DEFAULT_CHANNEL_PATHS.openai_image_edit_path,
    ),
    proxy: Boolean(cfg.proxy),
    channel_proxy: String(cfg.channel_proxy || '').trim(),
    custom_header,
    param_override: String(cfg.param_override || ''),
    match_regex: String(cfg.match_regex || '').trim(),
  };
}

export function createStore(dbPath = join(resolveDataDir(), 'octopus.db')) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      dialect TEXT NOT NULL DEFAULT 'generic',
      enabled INTEGER NOT NULL DEFAULT 1,
      base_url TEXT NOT NULL DEFAULT '',
      openai_chat_completion_path TEXT NOT NULL DEFAULT '/v1/chat/completions',
      openai_response_path TEXT NOT NULL DEFAULT '/v1/responses',
      anthropic_message_path TEXT NOT NULL DEFAULT '/v1/messages',
      openai_image_generation_path TEXT NOT NULL DEFAULT '/v1/images/generations',
      openai_image_edit_path TEXT NOT NULL DEFAULT '/v1/images/edits',
      proxy INTEGER NOT NULL DEFAULT 0,
      channel_proxy TEXT NOT NULL DEFAULT '',
      custom_header TEXT NOT NULL DEFAULT '[]',
      param_override TEXT NOT NULL DEFAULT '',
      match_regex TEXT NOT NULL DEFAULT '',
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS channel_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      key TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0,
      UNIQUE(channel_id, name)
    );

    CREATE TABLE IF NOT EXISTS channel_models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0,
      UNIQUE(channel_id, name)
    );

    CREATE TABLE IF NOT EXISTS channel_grants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_model_id INTEGER NOT NULL REFERENCES channel_models(id) ON DELETE CASCADE,
      channel_key_id INTEGER NOT NULL REFERENCES channel_keys(id) ON DELETE CASCADE,
      protocols INTEGER NOT NULL DEFAULT 0,
      UNIQUE(channel_model_id, channel_key_id)
    );

    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      mode TEXT NOT NULL DEFAULT 'manual',
      active_item_id INTEGER NOT NULL DEFAULT 0,
      pinned_item_id INTEGER NOT NULL DEFAULT 0,
      relay_config TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS group_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      channel_grant_id INTEGER NOT NULL REFERENCES channel_grants(id) ON DELETE CASCADE,
      priority INTEGER NOT NULL DEFAULT 0,
      UNIQUE(group_id, channel_grant_id)
    );

    CREATE TABLE IF NOT EXISTS llm_infos (
      name TEXT PRIMARY KEY,
      input REAL NOT NULL DEFAULT 0,
      output REAL NOT NULL DEFAULT 0,
      cache_read REAL NOT NULL DEFAULT 0,
      cache_write REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS scheduled_probes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      interval_minutes INTEGER NOT NULL DEFAULT 10,
      enabled INTEGER NOT NULL DEFAULT 1,
      iq_disabled INTEGER NOT NULL DEFAULT 0,
      weekdays INTEGER NOT NULL DEFAULT 0,
      start_hour INTEGER NOT NULL DEFAULT 0,
      end_hour INTEGER NOT NULL DEFAULT 0,
      credit_order TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS scheduled_probe_targets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      probe_id INTEGER NOT NULL REFERENCES scheduled_probes(id) ON DELETE CASCADE,
      channel_id INTEGER NOT NULL,
      model_name TEXT NOT NULL,
      excluded_keys TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS stats_total (
      id INTEGER PRIMARY KEY,
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS stats_daily (
      date TEXT PRIMARY KEY,
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS stats_hourly (
      hour INTEGER PRIMARY KEY,
      date TEXT NOT NULL DEFAULT '',
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS stats_channel_daily (
      date TEXT NOT NULL,
      channel_id INTEGER NOT NULL,
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date, channel_id)
    );

    CREATE TABLE IF NOT EXISTS stats_channel_model_daily (
      date TEXT NOT NULL,
      channel_id INTEGER NOT NULL,
      channel_model_id INTEGER NOT NULL,
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date, channel_model_id)
    );

    CREATE TABLE IF NOT EXISTS stats_group (
      group_id INTEGER PRIMARY KEY,
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS stats_group_daily (
      date TEXT NOT NULL,
      group_id INTEGER NOT NULL,
      input_token INTEGER NOT NULL DEFAULT 0,
      cached_token INTEGER NOT NULL DEFAULT 0,
      cache_write_token INTEGER NOT NULL DEFAULT 0,
      output_token INTEGER NOT NULL DEFAULT 0,
      input_cost REAL NOT NULL DEFAULT 0,
      output_cost REAL NOT NULL DEFAULT 0,
      wait_time INTEGER NOT NULL DEFAULT 0,
      request_success INTEGER NOT NULL DEFAULT 0,
      request_failed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (date, group_id)
    );
  `);

  if (!db.prepare('PRAGMA table_info(channels)').all().some(column => column.name === 'balance_config')) {
    db.exec("ALTER TABLE channels ADD COLUMN balance_config TEXT NOT NULL DEFAULT '{}'");
  }

  db.exec(`CREATE TABLE IF NOT EXISTS channel_balance_usage (
    channel_id INTEGER PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
    signature TEXT NOT NULL,
    date TEXT NOT NULL,
    last_balance REAL NOT NULL,
    spent REAL NOT NULL DEFAULT 0
  )`);

  db.exec(`CREATE TABLE IF NOT EXISTS request_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    overview TEXT NOT NULL,
    request_body TEXT NOT NULL DEFAULT '',
    response_body TEXT NOT NULL DEFAULT ''
  )`);
  const saveRequestLog = db.prepare(`INSERT INTO request_logs (id, overview, request_body, response_body)
    VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET
    overview = excluded.overview, request_body = excluded.request_body, response_body = excluded.response_body`);
  const deleteRequestLog = db.prepare('DELETE FROM request_logs WHERE id = ?');
  const logHistory = {
    load: () => db.prepare('SELECT * FROM request_logs ORDER BY id ASC').all().map(row => ({
      entry: JSON.parse(row.overview), requestBody: row.request_body, responseBody: row.response_body,
    })),
    nextId: () => Number(db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'request_logs'").get()?.seq || 0) + 1,
    save: (entry, requestBody, responseBody) => saveRequestLog.run(entry.id, JSON.stringify(entry), requestBody, responseBody),
    remove: ids => tx(() => { for (const id of ids) deleteRequestLog.run(id); }),
  };

  const insertSettingIfMissing = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const s of DEFAULT_SETTINGS) insertSettingIfMissing.run(s.key, s.value);
  db.prepare('INSERT OR IGNORE INTO stats_total (id) VALUES (1)').run();

  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const res = fn();
      db.exec('COMMIT');
      return res;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {}
      throw err;
    }
  }

  function mapChannelRow(row) {
    return {
      id: row.id,
      name: row.name,
      dialect: row.dialect || 'generic',
      enabled: Boolean(row.enabled),
      base_url: row.base_url,
      openai_chat_completion_path: row.openai_chat_completion_path,
      openai_response_path: row.openai_response_path,
      anthropic_message_path: row.anthropic_message_path,
      openai_image_generation_path: row.openai_image_generation_path,
      openai_image_edit_path: row.openai_image_edit_path,
      proxy: Boolean(row.proxy),
      channel_proxy: row.channel_proxy || '',
      custom_header: safeJsonParse(row.custom_header, []),
      param_override: row.param_override || '',
      match_regex: row.match_regex || '',
      balance_config: normalizeBalanceConfig(safeJsonParse(row.balance_config, {})),
    };
  }

  function channelGet(id) {
    const row = db.prepare('SELECT * FROM channels WHERE id = ?').get(Number(id));
    if (!row) throw new Error(`channel ${id} not found`);
    return mapChannelRow(row);
  }

  function channelDetailGet(id) {
    const ch = channelGet(id);
    const keys = db
      .prepare('SELECT name, key, enabled FROM channel_keys WHERE channel_id = ? ORDER BY id ASC')
      .all(ch.id)
      .map((k) => ({ name: k.name, key: k.key, enabled: Boolean(k.enabled) }));
    const models = db
      .prepare('SELECT name FROM channel_models WHERE channel_id = ? ORDER BY id ASC')
      .all(ch.id)
      .map((m) => m.name);
    const grants = db
      .prepare(
        `SELECT cm.name AS model_name, ck.name AS key_name, cg.protocols AS protocols
         FROM channel_grants cg
         JOIN channel_models cm ON cm.id = cg.channel_model_id
         JOIN channel_keys ck ON ck.id = cg.channel_key_id
         WHERE cm.channel_id = ?
         ORDER BY cm.id ASC, ck.id ASC`,
      )
      .all(ch.id)
      .map((g) => ({
        model_name: g.model_name,
        key_name: g.key_name,
        protocols: Number(g.protocols) || 0,
      }));
    return { ...ch, keys, models, grants, model_metadata: modelCapabilities.modelDiscoveryList(ch.id) };
  }

  function syncChannelChildren(channelId, keys, models, grants) {
    const existingKeys = db
      .prepare('SELECT id, name FROM channel_keys WHERE channel_id = ?')
      .all(channelId);
    const keyMap = new Map(existingKeys.map((k) => [k.name, k.id]));
    const wantedKeys = new Set();

    const insertKey = db.prepare(
      'INSERT INTO channel_keys (channel_id, name, key, enabled) VALUES (?, ?, ?, ?)',
    );
    const updateKey = db.prepare('UPDATE channel_keys SET key = ?, enabled = ? WHERE id = ?');
    for (const rawKey of Array.isArray(keys) ? keys : []) {
      const kName = String(rawKey?.name || '').trim();
      if (!kName) continue;
      if (wantedKeys.has(kName)) throw new Error(`duplicate key name "${kName}"`);
      wantedKeys.add(kName);
      const kVal = String(rawKey?.key || '').trim();
      const kEnabled = rawKey?.enabled !== false ? 1 : 0;
      const existingId = keyMap.get(kName);
      if (existingId !== undefined) {
        updateKey.run(kVal, kEnabled, existingId);
      } else {
        const info = insertKey.run(channelId, kName, kVal, kEnabled);
        keyMap.set(kName, Number(info.lastInsertRowid));
      }
    }
    const delKey = db.prepare('DELETE FROM channel_keys WHERE id = ?');
    for (const [kName, kId] of keyMap.entries()) {
      if (!wantedKeys.has(kName)) {
        delKey.run(kId);
        keyMap.delete(kName);
      }
    }

    const existingModels = db
      .prepare('SELECT id, name FROM channel_models WHERE channel_id = ?')
      .all(channelId);
    const modelMap = new Map(existingModels.map((m) => [m.name, m.id]));
    const wantedModels = new Set();

    const insertModel = db.prepare('INSERT INTO channel_models (channel_id, name) VALUES (?, ?)');
    for (const rawModel of Array.isArray(models) ? models : []) {
      const mName = String(rawModel || '').trim();
      if (!mName || wantedModels.has(mName)) continue;
      wantedModels.add(mName);
      if (!modelMap.has(mName)) {
        const info = insertModel.run(channelId, mName);
        modelMap.set(mName, Number(info.lastInsertRowid));
      }
    }
    const delModel = db.prepare('DELETE FROM channel_models WHERE id = ?');
    for (const [mName, mId] of modelMap.entries()) {
      if (!wantedModels.has(mName)) {
        delModel.run(mId);
        modelMap.delete(mName);
      }
    }

    const existingGrants = db
      .prepare(
        `SELECT cg.id, cg.channel_model_id, cg.channel_key_id, cg.protocols
         FROM channel_grants cg
         JOIN channel_models cm ON cm.id = cg.channel_model_id
         WHERE cm.channel_id = ?`,
      )
      .all(channelId);
    const grantByPair = new Map(
      existingGrants.map((g) => [`${g.channel_model_id}:${g.channel_key_id}`, g]),
    );
    const wantedGrantPairs = new Set();

    const insertGrant = db.prepare(
      'INSERT INTO channel_grants (channel_model_id, channel_key_id, protocols) VALUES (?, ?, ?)',
    );
    const updateGrant = db.prepare('UPDATE channel_grants SET protocols = ? WHERE id = ?');
    for (const rawGrant of Array.isArray(grants) ? grants : []) {
      const mName = String(rawGrant?.model_name || '').trim();
      const kName = String(rawGrant?.key_name || '').trim();
      const protocols = (Number(rawGrant?.protocols) || 0) & ALL_PROTOCOLS;
      if (!mName || !kName || protocols === 0) continue;
      const mId = modelMap.get(mName);
      const kId = keyMap.get(kName);
      if (mId === undefined || kId === undefined) continue;
      const pairKey = `${mId}:${kId}`;
      if (wantedGrantPairs.has(pairKey)) continue;
      wantedGrantPairs.add(pairKey);
      const prev = grantByPair.get(pairKey);
      if (prev) {
        if (prev.protocols !== protocols) updateGrant.run(protocols, prev.id);
      } else {
        insertGrant.run(mId, kId, protocols);
      }
    }
    const delGrant = db.prepare('DELETE FROM channel_grants WHERE id = ?');
    for (const [pairKey, g] of grantByPair.entries()) {
      if (!wantedGrantPairs.has(pairKey)) delGrant.run(g.id);
    }
  }

  // Set by the price cache so newly discovered models pick up online prices, not just presets.
  let externalPriceResolver = null;
  function setPriceResolver(fn) {
    externalPriceResolver = typeof fn === 'function' ? fn : null;
  }

  function addChannelModelPrices(modelNames) {
    const insertPrice = db.prepare(
      'INSERT OR IGNORE INTO llm_infos (name, input, output, cache_read, cache_write) VALUES (?, ?, ?, ?, ?)',
    );
    for (const raw of modelNames) {
      const lower = String(raw || '').trim().toLowerCase();
      if (!lower) continue;
      const preset = externalPriceResolver?.(lower) || getPresetPrice(lower);
      insertPrice.run(
        lower,
        preset?.input ?? 0,
        preset?.output ?? 0,
        preset?.cache_read ?? 0,
        preset?.cache_write ?? 0,
      );
    }
  }

  // Only channel models reference a price row. Groups are unrelated namespaces, so including
  // them would keep a price alive forever whenever a group name happens to match a model name.
  function llmCleanupGhosts() {
    db.exec(`
      DELETE FROM llm_infos
      WHERE LOWER(name) NOT IN (
        SELECT DISTINCT LOWER(name) FROM channel_models
      )
    `);
  }

  function llmCleanupGroupPrices(names) {
    const candidates = names || db.prepare('SELECT name FROM groups').all().map((row) => row.name);
    const remove = db.prepare(
      `DELETE FROM llm_infos
       WHERE LOWER(name) = LOWER(?)
         AND LOWER(name) NOT IN (SELECT DISTINCT LOWER(name) FROM channel_models)`,
    );
    for (const name of candidates) remove.run(name);
  }

  llmCleanupGroupPrices();

  function channelCreate(req) {
    const cfg = normalizeChannelConfig(req);
    return tx(() => {
      const info = db
        .prepare(
          `INSERT INTO channels (
            name, dialect, enabled, base_url,
            openai_chat_completion_path, openai_response_path, anthropic_message_path,
            openai_image_generation_path, openai_image_edit_path,
            proxy, channel_proxy, custom_header, param_override, match_regex
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          cfg.name,
          cfg.dialect,
          cfg.enabled ? 1 : 0,
          cfg.base_url,
          cfg.openai_chat_completion_path,
          cfg.openai_response_path,
          cfg.anthropic_message_path,
          cfg.openai_image_generation_path,
          cfg.openai_image_edit_path,
          cfg.proxy ? 1 : 0,
          cfg.channel_proxy,
          JSON.stringify(cfg.custom_header),
          cfg.param_override,
          cfg.match_regex,
        );
      const id = Number(info.lastInsertRowid);
      db.prepare('UPDATE channels SET balance_config = ? WHERE id = ?').run(JSON.stringify(normalizeBalanceConfig(req.balance_config)), id);
      syncChannelChildren(id, req.keys, req.models, req.grants);
      addChannelModelPrices(req.models || []);
      return channelDetailGet(id);
    });
  }

  function channelUpdate(req) {
    const id = Number(req?.id);
    if (!id) throw new Error('channel id is required');
    const cfg = normalizeChannelConfig(req);
    return tx(() => {
      const exists = db.prepare('SELECT id FROM channels WHERE id = ?').get(id);
      if (!exists) throw new Error(`channel ${id} not found`);
      db.prepare(
        `UPDATE channels SET
          name = ?, dialect = ?, enabled = ?, base_url = ?,
          openai_chat_completion_path = ?, openai_response_path = ?, anthropic_message_path = ?,
          openai_image_generation_path = ?, openai_image_edit_path = ?,
          proxy = ?, channel_proxy = ?, custom_header = ?, param_override = ?, match_regex = ?
         WHERE id = ?`,
      ).run(
        cfg.name,
        cfg.dialect,
        cfg.enabled ? 1 : 0,
        cfg.base_url,
        cfg.openai_chat_completion_path,
        cfg.openai_response_path,
        cfg.anthropic_message_path,
        cfg.openai_image_generation_path,
        cfg.openai_image_edit_path,
        cfg.proxy ? 1 : 0,
        cfg.channel_proxy,
        JSON.stringify(cfg.custom_header),
        cfg.param_override,
        cfg.match_regex,
        id,
      );
      if (Object.hasOwn(req, 'balance_config')) {
        db.prepare('UPDATE channels SET balance_config = ? WHERE id = ?').run(JSON.stringify(normalizeBalanceConfig(req.balance_config)), id);
      }
      syncChannelChildren(id, req.keys, req.models, req.grants);
      addChannelModelPrices(req.models || []);
      llmCleanupGhosts();
      return channelDetailGet(id);
    });
  }

  function channelEnable(id, enabled) {
    const info = db
      .prepare('UPDATE channels SET enabled = ? WHERE id = ?')
      .run(enabled ? 1 : 0, Number(id));
    if (info.changes === 0) throw new Error(`channel ${id} not found`);
  }

  function channelDelete(id) {
    tx(() => {
      const info = db.prepare('DELETE FROM channels WHERE id = ?').run(Number(id));
      if (info.changes === 0) throw new Error(`channel ${id} not found`);
      llmCleanupGhosts();
    });
  }

  function channelGrantCandidates() {
    return db
      .prepare(
        `SELECT
          cg.id AS id,
          c.id AS channel_id,
          c.name AS channel_name,
          cm.name AS model_name,
          ck.name AS key_name,
          cg.protocols AS protocols,
          CASE WHEN c.enabled = 1 AND ck.enabled = 1 AND TRIM(ck.key) <> '' THEN 1 ELSE 0 END AS available
         FROM channel_grants cg
         JOIN channel_models cm ON cm.id = cg.channel_model_id
         JOIN channel_keys ck ON ck.id = cg.channel_key_id
         JOIN channels c ON c.id = cm.channel_id
         ORDER BY c.id ASC, cm.id ASC, ck.id ASC`,
      )
      .all()
      .map((r) => ({
        id: r.id,
        channel_id: r.channel_id,
        channel_name: r.channel_name,
        model_name: r.model_name,
        key_name: r.key_name,
        protocols: Number(r.protocols) || 0,
        available: Boolean(r.available),
      }));
  }

  function channelGrantGet(grantId) {
    const row = db
      .prepare(
        `SELECT
          cg.id AS grant_id,
          cg.protocols AS protocols,
          cm.id AS model_id,
          cm.name AS model_name,
          ck.id AS key_id,
          ck.name AS key_name,
          ck.key AS api_key,
          ck.enabled AS key_enabled,
          c.id AS channel_id,
          c.enabled AS channel_enabled
         FROM channel_grants cg
         JOIN channel_models cm ON cm.id = cg.channel_model_id
         JOIN channel_keys ck ON ck.id = cg.channel_key_id
         JOIN channels c ON c.id = cm.channel_id
         WHERE cg.id = ?`,
      )
      .get(Number(grantId));
    if (!row) throw new Error(`grant ${grantId} not found`);
    if (!row.channel_enabled) throw new Error('channel is disabled');
    if (!row.key_enabled) throw new Error(`key "${row.key_name}" is disabled`);
    if (!String(row.api_key || '').trim()) throw new Error(`key "${row.key_name}" is empty`);
    return {
      id: row.grant_id,
      protocols: Number(row.protocols) || 0,
      channel: channelGet(row.channel_id),
      model: { id: row.model_id, name: row.model_name, channel_id: row.channel_id },
      key: { id: row.key_id, name: row.key_name, key: row.api_key, enabled: Boolean(row.key_enabled) },
    };
  }

  function channelBalanceUsageRecord(id, signature, balance, at = new Date()) {
    const current = Number(balance);
    if (!Number.isFinite(current)) throw new Error('invalid balance');
    const date = formatDateKey(at);
    return tx(() => {
      const previous = db.prepare('SELECT * FROM channel_balance_usage WHERE channel_id = ?').get(id);
      const comparable = previous?.signature === signature && previous.date === date;
      const decrease = comparable ? Math.max(0, previous.last_balance - current) : 0;
      const spent = Number(((comparable ? previous.spent : 0) + decrease).toFixed(10));
      db.prepare(`INSERT INTO channel_balance_usage (channel_id, signature, date, last_balance, spent)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(channel_id) DO UPDATE SET
        signature = excluded.signature, date = excluded.date,
        last_balance = excluded.last_balance, spent = excluded.spent`).run(id, signature, date, current, spent);
      return String(spent);
    });
  }

  function channelBalanceUsageGet(id, signature, at = new Date()) {
    const row = db.prepare('SELECT signature, date, spent FROM channel_balance_usage WHERE channel_id = ?').get(id);
    return row?.signature === signature && row.date === formatDateKey(at) ? String(row.spent) : '0';
  }

  function channelStatsList(days = 0) {
    const channels = db.prepare('SELECT * FROM channels ORDER BY id ASC').all().map(channel => {
      const config = normalizeBalanceConfig(safeJsonParse(channel.balance_config, {}));
      return { ...channel, balance_sync_enabled: Boolean(config.url && config.key_source !== 'manual') };
    });
    const models = db.prepare('SELECT * FROM channel_models ORDER BY id ASC').all();

    if (!days || days <= 0) {
      const modelsByCh = new Map();
      for (const m of models) {
        const list = modelsByCh.get(m.channel_id) || [];
        list.push({ model_id: m.id, model_name: m.name, ...pickMetrics(m) });
        modelsByCh.set(m.channel_id, list);
      }
      return channels.map((c) => ({
        channel_id: c.id,
        channel_name: c.name,
        enabled: Boolean(c.enabled),
        balance_sync_enabled: c.balance_sync_enabled,
        models: modelsByCh.get(c.id) || [],
        ...pickMetrics(c),
      }));
    }

    const since = dateCutoff(days);
    const chAgg = new Map(
      db
        .prepare(
          `SELECT channel_id,
            SUM(input_token) AS input_token, SUM(cached_token) AS cached_token,
            SUM(cache_write_token) AS cache_write_token, SUM(output_token) AS output_token,
            SUM(input_cost) AS input_cost, SUM(output_cost) AS output_cost,
            SUM(wait_time) AS wait_time, SUM(request_success) AS request_success, SUM(request_failed) AS request_failed
           FROM stats_channel_daily WHERE date >= ? GROUP BY channel_id`,
        )
        .all(since)
        .map((r) => [r.channel_id, pickMetrics(r)]),
    );
    const mAgg = new Map(
      db
        .prepare(
          `SELECT channel_model_id,
            SUM(input_token) AS input_token, SUM(cached_token) AS cached_token,
            SUM(cache_write_token) AS cache_write_token, SUM(output_token) AS output_token,
            SUM(input_cost) AS input_cost, SUM(output_cost) AS output_cost,
            SUM(wait_time) AS wait_time, SUM(request_success) AS request_success, SUM(request_failed) AS request_failed
           FROM stats_channel_model_daily WHERE date >= ? GROUP BY channel_model_id`,
        )
        .all(since)
        .map((r) => [r.channel_model_id, pickMetrics(r)]),
    );

    const modelsByCh = new Map();
    for (const m of models) {
      const list = modelsByCh.get(m.channel_id) || [];
      list.push({ model_id: m.id, model_name: m.name, ...(mAgg.get(m.id) || emptyMetrics()) });
      modelsByCh.set(m.channel_id, list);
    }
    return channels.map((c) => ({
      channel_id: c.id,
      channel_name: c.name,
      enabled: Boolean(c.enabled),
      balance_sync_enabled: c.balance_sync_enabled,
      models: modelsByCh.get(c.id) || [],
      ...(chAgg.get(c.id) || emptyMetrics()),
    }));
  }

  function mapGroupRow(row) {
    const items = db
      .prepare(
        `SELECT
          gi.id AS id,
          gi.group_id AS group_id,
          gi.channel_grant_id AS channel_grant_id,
          gi.priority AS priority,
          c.id AS channel_id,
          c.name AS channel_name,
          cm.name AS model_name,
          ck.name AS key_name,
          cg.protocols AS protocols,
          CASE WHEN c.enabled = 1 AND ck.enabled = 1 AND TRIM(ck.key) <> '' THEN 1 ELSE 0 END AS available
         FROM group_items gi
         JOIN channel_grants cg ON cg.id = gi.channel_grant_id
         JOIN channel_models cm ON cm.id = cg.channel_model_id
         JOIN channel_keys ck ON ck.id = cg.channel_key_id
         JOIN channels c ON c.id = cm.channel_id
         WHERE gi.group_id = ?
         ORDER BY gi.priority ASC, gi.id ASC`,
      )
      .all(row.id)
      .map((i) => ({
        id: i.id,
        group_id: i.group_id,
        channel_grant_id: i.channel_grant_id,
        priority: i.priority,
        channel_id: i.channel_id,
        channel_name: i.channel_name,
        model_name: i.model_name,
        key_name: i.key_name,
        protocols: Number(i.protocols) || 0,
        available: Boolean(i.available),
      }));

    return {
      id: row.id,
      name: row.name,
      mode: row.mode === 'failover' ? 'failover' : 'manual',
      active_item_id: Number(row.active_item_id) || 0,
      pinned_item_id: Number(row.pinned_item_id) || 0,
      relay_config: normalizeRelayConfig(safeJsonParse(row.relay_config, {})),
      items,
    };
  }

  function groupList() {
    const rows = db.prepare('SELECT * FROM groups ORDER BY name ASC').all();
    return rows.map(mapGroupRow);
  }

  function groupGet(id) {
    const row = db.prepare('SELECT * FROM groups WHERE id = ?').get(Number(id));
    if (!row) throw new Error(`group ${id} not found`);
    return mapGroupRow(row);
  }

  function groupGetByName(name) {
    const row = db.prepare('SELECT * FROM groups WHERE name = ?').get(String(name || '').trim());
    if (!row) throw new Error(`group "${name}" not found`);
    return mapGroupRow(row);
  }

  function syncGroupItems(groupId, itemsInput) {
    const existing = db
      .prepare('SELECT id, channel_grant_id FROM group_items WHERE group_id = ?')
      .all(groupId);
    const byGrant = new Map(existing.map((i) => [i.channel_grant_id, i.id]));
    const wantedGrants = [];
    const seen = new Set();
    for (const item of Array.isArray(itemsInput) ? itemsInput : []) {
      const grantId = Number(item?.channel_grant_id);
      if (!grantId || seen.has(grantId)) continue;
      seen.add(grantId);
      wantedGrants.push(grantId);
    }

    const del = db.prepare('DELETE FROM group_items WHERE id = ?');
    for (const [grantId, itemId] of byGrant.entries()) {
      if (!seen.has(grantId)) del.run(itemId);
    }
    const upd = db.prepare('UPDATE group_items SET priority = ? WHERE id = ?');
    const ins = db.prepare(
      'INSERT INTO group_items (group_id, channel_grant_id, priority) VALUES (?, ?, ?)',
    );
    for (let idx = 0; idx < wantedGrants.length; idx++) {
      const grantId = wantedGrants[idx];
      const existingId = byGrant.get(grantId);
      if (existingId !== undefined) {
        upd.run(idx, existingId);
      } else {
        ins.run(groupId, grantId, idx);
      }
    }

    const row = db.prepare('SELECT active_item_id, pinned_item_id FROM groups WHERE id = ?').get(groupId);
    if (row) {
      const validIds = new Set(
        db
          .prepare('SELECT id FROM group_items WHERE group_id = ?')
          .all(groupId)
          .map((r) => r.id),
      );
      if (row.active_item_id && !validIds.has(row.active_item_id)) {
        db.prepare('UPDATE groups SET active_item_id = 0 WHERE id = ?').run(groupId);
      }
      if (row.pinned_item_id && !validIds.has(row.pinned_item_id)) {
        db.prepare('UPDATE groups SET pinned_item_id = 0 WHERE id = ?').run(groupId);
      }
    }
  }

  function groupCreate(req) {
    const name = String(req?.name || '').trim();
    if (!name) throw new Error('group name is required');
    const mode = req?.mode === 'failover' ? 'failover' : 'manual';
    const relayConfig = normalizeRelayConfig(req?.relay_config);
    return tx(() => {
      const info = db
        .prepare('INSERT INTO groups (name, mode, active_item_id, pinned_item_id, relay_config) VALUES (?, ?, 0, 0, ?)')
        .run(name, mode, JSON.stringify(relayConfig));
      const id = Number(info.lastInsertRowid);
      if (Array.isArray(req?.items) && req.items.length > 0) {
        syncGroupItems(id, req.items);
      }
      return groupGet(id);
    });
  }

  function groupUpdate(id, req) {
    const groupId = Number(id);
    return tx(() => {
      const row = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
      if (!row) throw new Error(`group ${groupId} not found`);

      const nextName = req.name !== undefined ? String(req.name || '').trim() : row.name;
      if (!nextName) throw new Error('group name cannot be empty');
      const nextMode = req.mode !== undefined ? (req.mode === 'failover' ? 'failover' : 'manual') : row.mode;
      const modeChanged = nextMode !== row.mode;
      const nextRelay =
        req.relay_config !== undefined
          ? normalizeRelayConfig(req.relay_config)
          : normalizeRelayConfig(safeJsonParse(row.relay_config, {}));

      let nextActive = req.active_item_id !== undefined ? Number(req.active_item_id) || 0 : row.active_item_id;
      let nextPinned = req.pinned_item_id !== undefined ? Number(req.pinned_item_id) || 0 : row.pinned_item_id;
      if (modeChanged && nextMode === 'failover' && req.active_item_id === undefined) {
        nextActive = 0;
      }

      db.prepare(
        'UPDATE groups SET name = ?, mode = ?, active_item_id = ?, pinned_item_id = ?, relay_config = ? WHERE id = ?',
      ).run(nextName, nextMode, nextActive, nextPinned, JSON.stringify(nextRelay), groupId);

      if (req.items !== undefined) {
        syncGroupItems(groupId, req.items);
      }
      if (nextName !== row.name) {
        llmCleanupGroupPrices([row.name, nextName]);
      }
      return { group: groupGet(groupId), modeChanged };
    });
  }

  function groupDelete(id) {
    const groupId = Number(id);
    tx(() => {
      const info = db.prepare('DELETE FROM groups WHERE id = ?').run(groupId);
      if (info.changes === 0) throw new Error(`group ${groupId} not found`);
      llmCleanupGhosts();
    });
  }

  function groupAddChannel(groupId, channelId) {
    return tx(() => {
      const g = groupGet(groupId);
      const existingGrants = new Set(g.items.map((i) => i.channel_grant_id));
      const grants = db
        .prepare(
          `SELECT cg.id
           FROM channel_grants cg
           JOIN channel_models cm ON cm.id = cg.channel_model_id
           JOIN channel_keys ck ON ck.id = cg.channel_key_id
           JOIN channels c ON c.id = cm.channel_id
           WHERE c.id = ? AND c.enabled = 1 AND ck.enabled = 1 AND TRIM(ck.key) <> ''
           ORDER BY cm.id ASC, ck.id ASC`,
        )
        .all(Number(channelId));
      const nextItems = g.items.map((i) => ({ channel_grant_id: i.channel_grant_id }));
      for (const row of grants) {
        if (!existingGrants.has(row.id)) {
          existingGrants.add(row.id);
          nextItems.push({ channel_grant_id: row.id });
        }
      }
      syncGroupItems(g.id, nextItems);
      return groupGet(g.id);
    });
  }

  function groupAssignChannelModels(req) {
    const channelId = Number(req?.channel_id);
    if (!channelId) throw new Error('channel_id is required');
    const keyFilter = String(req?.key_name || '').trim();
    const assignments = Array.isArray(req?.assignments) ? req.assignments : [];

    return tx(() => {
      channelGet(channelId);
      const keys = db.prepare('SELECT id, name, key, enabled FROM channel_keys WHERE channel_id = ?').all(channelId);
      const keyByName = new Map(keys.map((k) => [k.name, k]));
      const models = db.prepare('SELECT id, name FROM channel_models WHERE channel_id = ?').all(channelId);
      const modelIdByName = new Map(models.map((m) => [m.name, m.id]));

      const insModel = db.prepare('INSERT INTO channel_models (channel_id, name) VALUES (?, ?)');
      const insGrant = db.prepare('INSERT INTO channel_grants (channel_model_id, channel_key_id, protocols) VALUES (?, ?, ?)');
      const updGrant = db.prepare('UPDATE channel_grants SET protocols = ? WHERE id = ?');

      for (const assignment of assignments) {
        const modelName = String(assignment?.model_name || '').trim();
        if (!modelName) continue;
        for (const g of Array.isArray(assignment?.grants) ? assignment.grants : []) {
          if (String(g?.model_name || '').trim() !== modelName) continue;
          const protocols = (Number(g?.protocols) || 0) & ALL_PROTOCOLS;
          if (!protocols) continue;
          const keyRow = keyByName.get(String(g?.key_name || '').trim());
          if (!keyRow) continue;
          let modelId = modelIdByName.get(modelName);
          if (modelId === undefined) {
            modelId = Number(insModel.run(channelId, modelName).lastInsertRowid);
            modelIdByName.set(modelName, modelId);
          }
          const existing = db
            .prepare('SELECT id, protocols FROM channel_grants WHERE channel_model_id = ? AND channel_key_id = ?')
            .get(modelId, keyRow.id);
          if (existing) {
            if (existing.protocols !== protocols) updGrant.run(protocols, existing.id);
          } else {
            insGrant.run(modelId, keyRow.id, protocols);
          }
        }
      }

      const results = [];
      for (const assignment of assignments) {
        const name = String(assignment?.model_name || '').trim();
        const groupId = Number(assignment?.group_id) || 0;
        const result = {
          model_name: name,
          group_id: groupId,
          grant_count: 0,
          skipped: false,
        };
        if (!name || !groupId) {
          result.skipped = true;
          result.reason = 'no_target_group';
          results.push(result);
          continue;
        }
        const gRow = db.prepare('SELECT id, name FROM groups WHERE id = ?').get(groupId);
        if (!gRow) {
          result.skipped = true;
          result.reason = 'group_not_found';
          results.push(result);
          continue;
        }
        result.group_name = gRow.name;
        const modelRow = db
          .prepare('SELECT id FROM channel_models WHERE channel_id = ? AND name = ?')
          .get(channelId, name);
        if (!modelRow) {
          result.skipped = true;
          result.reason = 'unsaved';
          results.push(result);
          continue;
        }
        const grants = db
          .prepare(
            `SELECT cg.id, ck.enabled AS key_enabled, ck.key AS api_key, ck.name AS key_name, c.enabled AS channel_enabled
             FROM channel_grants cg
             JOIN channel_keys ck ON ck.id = cg.channel_key_id
             JOIN channels c ON c.id = ck.channel_id
             WHERE cg.channel_model_id = ?
             ORDER BY ck.id ASC`,
          )
          .all(modelRow.id)
          .filter((r) => !keyFilter || r.key_name === keyFilter);

        if (grants.length === 0) {
          result.skipped = true;
          result.reason = 'unsaved';
          results.push(result);
          continue;
        }

        const existingGroupItems = db
          .prepare('SELECT channel_grant_id, priority FROM group_items WHERE group_id = ?')
          .all(groupId);
        const existingSet = new Set(existingGroupItems.map((i) => i.channel_grant_id));
        let nextPriority =
          existingGroupItems.reduce((max, i) => Math.max(max, i.priority), -1) + 1;

        let added = 0;
        let unavailable = 0;
        let already = 0;
        const insItem = db.prepare(
          'INSERT INTO group_items (group_id, channel_grant_id, priority) VALUES (?, ?, ?)',
        );
        for (const g of grants) {
          if (!g.channel_enabled || !g.key_enabled || !String(g.api_key || '').trim()) {
            unavailable++;
            continue;
          }
          if (existingSet.has(g.id)) {
            already++;
            continue;
          }
          insItem.run(groupId, g.id, nextPriority++);
          existingSet.add(g.id);
          added++;
        }
        result.grant_count = added;
        if (added === 0) {
          result.skipped = true;
          result.reason = unavailable > 0 && already === 0 ? 'unavailable' : already > 0 ? 'already_in_group' : 'unsaved';
        }
        results.push(result);
      }
      return results;
    });
  }

  function llmList() {
    return db.prepare('SELECT name, input, output, cache_read, cache_write FROM llm_infos ORDER BY name ASC').all();
  }

  function llmGet(name) {
    const row = db
      .prepare('SELECT name, input, output, cache_read, cache_write FROM llm_infos WHERE LOWER(name) = LOWER(?)')
      .get(String(name || '').trim());
    return row || null;
  }

  function llmCreate(info) {
    const name = String(info?.name || '').trim().toLowerCase();
    if (!name) throw new Error('model name is required');
    const row = {
      name,
      input: Number(info?.input) || 0,
      output: Number(info?.output) || 0,
      cache_read: Number(info?.cache_read) || 0,
      cache_write: Number(info?.cache_write) || 0,
    };
    db.prepare(
      'INSERT INTO llm_infos (name, input, output, cache_read, cache_write) VALUES (?, ?, ?, ?, ?)',
    ).run(row.name, row.input, row.output, row.cache_read, row.cache_write);
    return row;
  }

  function llmUpdate(info) {
    const name = String(info?.name || '').trim().toLowerCase();
    if (!name) throw new Error('model name is required');
    const row = {
      name,
      input: Number(info?.input) || 0,
      output: Number(info?.output) || 0,
      cache_read: Number(info?.cache_read) || 0,
      cache_write: Number(info?.cache_write) || 0,
    };
    const res = db
      .prepare('UPDATE llm_infos SET input = ?, output = ?, cache_read = ?, cache_write = ? WHERE name = ?')
      .run(row.input, row.output, row.cache_read, row.cache_write, row.name);
    if (res.changes === 0) {
      db.prepare(
        'INSERT INTO llm_infos (name, input, output, cache_read, cache_write) VALUES (?, ?, ?, ?, ?)',
      ).run(row.name, row.input, row.output, row.cache_read, row.cache_write);
    }
    return row;
  }

  function llmDelete(name) {
    db.prepare('DELETE FROM llm_infos WHERE LOWER(name) = LOWER(?)').run(String(name || '').trim());
  }

  // `resolve` lets the caller price from the online feed; without it the static table applies.
  function llmRebuildPrices(resolve) {
    return tx(() => {
      llmCleanupGhosts();
      const rows = llmList();
      const upd = db.prepare(
        'UPDATE llm_infos SET input = ?, output = ?, cache_read = ?, cache_write = ? WHERE name = ?',
      );
      for (const row of rows) {
        const preset = (resolve ? resolve(row.name) : null) || getPresetPrice(row.name);
        upd.run(
          preset?.input ?? 0,
          preset?.output ?? 0,
          preset?.cache_read ?? 0,
          preset?.cache_write ?? 0,
          row.name,
        );
      }
      return rows.length;
    });
  }

  function llmBackfillMissingPrices(resolve) {
    return tx(() => {
      const channelNames = db.prepare('SELECT DISTINCT LOWER(name) AS name FROM channel_models').all();
      const insertMissing = db.prepare(
        'INSERT OR IGNORE INTO llm_infos (name, input, output, cache_read, cache_write) VALUES (?, 0, 0, 0, 0)',
      );
      for (const { name } of channelNames) if (name) insertMissing.run(name);
      const zeroRows = db
        .prepare(
          'SELECT name FROM llm_infos WHERE input = 0 AND output = 0 AND cache_read = 0 AND cache_write = 0',
        )
        .all();
      const upd = db.prepare(
        'UPDATE llm_infos SET input = ?, output = ?, cache_read = ?, cache_write = ? WHERE name = ?',
      );
      let updated = 0;
      for (const row of zeroRows) {
        const preset = (resolve ? resolve(row.name) : null) || externalPriceResolver?.(row.name) || getPresetPrice(row.name);
        if (!preset || !(preset.input > 0 || preset.output > 0 || preset.cache_read > 0 || preset.cache_write > 0)) continue;
        upd.run(preset.input ?? 0, preset.output ?? 0, preset.cache_read ?? 0, preset.cache_write ?? 0, row.name);
        updated++;
      }
      return updated;
    });
  }

  function settingList() {
    return db.prepare('SELECT key, value FROM settings ORDER BY key ASC').all();
  }

  function settingGet(key) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : '';
  }

  function settingSet(key, value) {
    const k = String(key || '').trim();
    const v = String(value ?? '');
    if (!k) throw new Error('setting key is required');
    if (k === SETTING_KEY.LogRetentionLimit) parseLogRetentionLimit(value);
    if (k === SETTING_KEY.FailureArchiveRetentionDays) parseFailureArchiveRetentionDays(value);
    if (k === SETTING_KEY.ModelFilter && v) {
      try {
        new RegExp(v);
      } catch (err) {
        throw new Error(`invalid model filter regex: ${err.message}`);
      }
    }
    if (k === SETTING_KEY.ProxyURL && v) {
      let parsed;
      try {
        parsed = new URL(v);
      } catch {
        throw new Error('invalid proxy URL');
      }
      if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(parsed.protocol) || !parsed.host) {
        throw new Error('proxy URL must use http, https, socks5, or socks5h with a host');
      }
    }
    if (k === SETTING_KEY.IQProbePrompt && !v.trim()) {
      throw new Error('iq probe prompt must not be empty');
    }
    if (k === SETTING_KEY.IQProbeAnswer && !v.trim()) {
      throw new Error('iq probe answer must not be empty');
    }
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
      k,
      v,
    );
    return { key: k, value: v };
  }

  function scheduledProbeMapRow(row) {
    const targets = db
      .prepare('SELECT id, probe_id, channel_id, model_name, excluded_keys FROM scheduled_probe_targets WHERE probe_id = ? ORDER BY id ASC')
      .all(row.id)
      .map((t) => ({
        id: t.id,
        probe_id: t.probe_id,
        channel_id: t.channel_id,
        model_name: t.model_name,
        excluded_keys: safeJsonParse(t.excluded_keys, []),
      }));
    return {
      id: row.id,
      name: row.name,
      interval_minutes: row.interval_minutes,
      enabled: Boolean(row.enabled),
      iq_disabled: Boolean(row.iq_disabled),
      weekdays: Number(row.weekdays) || 0,
      start_hour: Number(row.start_hour) || 0,
      end_hour: Number(row.end_hour) || 0,
      credit_order: safeJsonParse(row.credit_order, []),
      created_at: row.created_at,
      updated_at: row.updated_at,
      targets,
    };
  }

  function scheduledProbeList() {
    return db.prepare('SELECT * FROM scheduled_probes ORDER BY id ASC').all().map(scheduledProbeMapRow);
  }

  function scheduledProbeGet(id) {
    const row = db.prepare('SELECT * FROM scheduled_probes WHERE id = ?').get(Number(id));
    return row ? scheduledProbeMapRow(row) : null;
  }

  function scheduledProbeCredits(probe) {
    const credits = [];
    for (const target of probe.targets || []) {
      const ch = db.prepare('SELECT id, name, enabled FROM channels WHERE id = ?').get(target.channel_id);
      if (!ch) continue;
      const cm = db
        .prepare('SELECT id, name FROM channel_models WHERE channel_id = ? AND name = ?')
        .get(ch.id, target.model_name);
      if (!cm) continue;
      const excluded = new Set(target.excluded_keys || []);
      const grants = db
        .prepare(
          `SELECT cg.id AS grant_id, ck.name AS key_name, ck.key AS api_key, ck.enabled AS key_enabled
           FROM channel_grants cg
           JOIN channel_keys ck ON ck.id = cg.channel_key_id
           WHERE cg.channel_model_id = ?
           ORDER BY ck.name ASC`,
        )
        .all(cm.id);
      for (const g of grants) {
        if (excluded.has(g.key_name)) continue;
        if (!ch.enabled || !g.key_enabled || !String(g.api_key || '').trim()) continue;
        credits.push({
          grant_id: g.grant_id,
          channel_id: ch.id,
          channel_name: ch.name,
          model_name: cm.name,
          key_name: g.key_name,
          order_key: `${ch.id}\0${cm.name}\0${g.key_name}`,
        });
      }
    }
    const orderMap = new Map((probe.credit_order || []).map((k, idx) => [k, idx]));
    credits.sort((a, b) => {
      const ia = orderMap.has(a.order_key) ? orderMap.get(a.order_key) : Number.MAX_SAFE_INTEGER;
      const ib = orderMap.has(b.order_key) ? orderMap.get(b.order_key) : Number.MAX_SAFE_INTEGER;
      return ia - ib;
    });
    return credits;
  }

  function scheduledProbeCreate(req) {
    const name = String(req?.name || '').trim();
    if (!name) throw new Error('name is required');
    const interval = Math.max(1, Math.min(1440, Math.trunc(Number(req?.interval_minutes) || 10)));
    const targets = Array.isArray(req?.targets) ? req.targets : [];
    if (targets.length === 0) throw new Error('at least one target is required');
    const now = Date.now();
    return tx(() => {
      const info = db
        .prepare(
          `INSERT INTO scheduled_probes
           (name, interval_minutes, enabled, iq_disabled, weekdays, start_hour, end_hour, credit_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          name,
          interval,
          req?.enabled === false ? 0 : 1,
          req?.iq_disabled ? 1 : 0,
          Number(req?.weekdays) || 0,
          Number(req?.start_hour) || 0,
          Number(req?.end_hour) || 0,
          JSON.stringify(Array.isArray(req?.credit_order) ? req.credit_order : []),
          now,
          now,
        );
      const id = Number(info.lastInsertRowid);
      const insT = db.prepare(
        'INSERT INTO scheduled_probe_targets (probe_id, channel_id, model_name, excluded_keys) VALUES (?, ?, ?, ?)',
      );
      for (const t of targets) {
        insT.run(
          id,
          Number(t.channel_id),
          String(t.model_name || ''),
          JSON.stringify(Array.isArray(t.excluded_keys) ? t.excluded_keys : []),
        );
      }
      return scheduledProbeGet(id);
    });
  }

  function scheduledProbeUpdate(id, req) {
    const probeId = Number(id);
    const existing = scheduledProbeGet(probeId);
    if (!existing) throw new Error('scheduled probe not found');
    const name = req?.name !== undefined ? String(req.name || '').trim() : existing.name;
    if (!name) throw new Error('name is required');
    const interval =
      req?.interval_minutes !== undefined
        ? Math.max(1, Math.min(1440, Math.trunc(Number(req.interval_minutes) || 10)))
        : existing.interval_minutes;
    const now = Date.now();
    return tx(() => {
      db.prepare(
        `UPDATE scheduled_probes SET
         name = ?, interval_minutes = ?, enabled = ?, iq_disabled = ?, weekdays = ?, start_hour = ?, end_hour = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        name,
        interval,
        (req?.enabled !== undefined ? req.enabled : existing.enabled) ? 1 : 0,
        (req?.iq_disabled !== undefined ? req.iq_disabled : existing.iq_disabled) ? 1 : 0,
        req?.weekdays !== undefined ? Number(req.weekdays) || 0 : existing.weekdays,
        req?.start_hour !== undefined ? Number(req.start_hour) || 0 : existing.start_hour,
        req?.end_hour !== undefined ? Number(req.end_hour) || 0 : existing.end_hour,
        now,
        probeId,
      );
      if (Array.isArray(req?.targets)) {
        db.prepare('DELETE FROM scheduled_probe_targets WHERE probe_id = ?').run(probeId);
        const insT = db.prepare(
          'INSERT INTO scheduled_probe_targets (probe_id, channel_id, model_name, excluded_keys) VALUES (?, ?, ?, ?)',
        );
        for (const t of req.targets) {
          insT.run(
            probeId,
            Number(t.channel_id),
            String(t.model_name || ''),
            JSON.stringify(Array.isArray(t.excluded_keys) ? t.excluded_keys : []),
          );
        }
      }
      return scheduledProbeGet(probeId);
    });
  }

  function scheduledProbeDelete(id) {
    const probeId = Number(id);
    const existing = scheduledProbeGet(probeId);
    if (!existing) throw new Error('scheduled probe not found');
    const grantIds = scheduledProbeCredits(existing).map((c) => c.grant_id);
    db.prepare('DELETE FROM scheduled_probes WHERE id = ?').run(probeId);
    return grantIds;
  }

  function scheduledProbeSetCredentialExcluded(probeId, channelId, modelName, keyName) {
    return tx(() => {
      const targets = db
        .prepare('SELECT id, excluded_keys FROM scheduled_probe_targets WHERE probe_id = ? AND channel_id = ? AND model_name = ?')
        .all(Number(probeId), Number(channelId), String(modelName || ''));
      for (const t of targets) {
        const list = safeJsonParse(t.excluded_keys, []);
        if (!list.includes(keyName)) {
          list.push(keyName);
          db.prepare('UPDATE scheduled_probe_targets SET excluded_keys = ? WHERE id = ?').run(
            JSON.stringify(list),
            t.id,
          );
        }
      }
      return scheduledProbeGet(probeId);
    });
  }

  function scheduledProbeSetOrder(probeId, order) {
    db.prepare('UPDATE scheduled_probes SET credit_order = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(Array.isArray(order) ? order : []),
      Date.now(),
      Number(probeId),
    );
    return scheduledProbeGet(probeId);
  }

  function recordRequestStats({
    groupId,
    channelId,
    channelModelId,
    channelKeyId,
    success,
    waitTimeMs = 0,
    inputTokens = 0,
    cachedTokens = 0,
    cacheWriteTokens = 0,
    outputTokens = 0,
    inputCost = 0,
    outputCost = 0,
  }) {
    const now = new Date();
    const dateKey = formatDateKey(now);
    const hourKey = now.getHours();
    const okInc = success ? 1 : 0;
    const failInc = success ? 0 : 1;
    const waitMs = Math.max(0, Math.round(waitTimeMs));

    const addCols = `
      input_token = input_token + ?,
      cached_token = cached_token + ?,
      cache_write_token = cache_write_token + ?,
      output_token = output_token + ?,
      input_cost = input_cost + ?,
      output_cost = output_cost + ?,
      wait_time = wait_time + ?,
      request_success = request_success + ?,
      request_failed = request_failed + ?
    `;
    const vals = [
      inputTokens,
      cachedTokens,
      cacheWriteTokens,
      outputTokens,
      inputCost,
      outputCost,
      waitMs,
      okInc,
      failInc,
    ];

    tx(() => {
      db.prepare(`UPDATE stats_total SET ${addCols} WHERE id = 1`).run(...vals);

      db.prepare(
        `INSERT INTO stats_daily (date, input_token, cached_token, cache_write_token, output_token, input_cost, output_cost, wait_time, request_success, request_failed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(date) DO UPDATE SET ${addCols}`,
      ).run(dateKey, ...vals, ...vals);

      const curHour = db.prepare('SELECT date FROM stats_hourly WHERE hour = ?').get(hourKey);
      if (curHour && curHour.date === dateKey) {
        db.prepare(`UPDATE stats_hourly SET ${addCols} WHERE hour = ?`).run(...vals, hourKey);
      } else {
        db.prepare(
          `INSERT INTO stats_hourly (hour, date, input_token, cached_token, cache_write_token, output_token, input_cost, output_cost, wait_time, request_success, request_failed)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(hour) DO UPDATE SET
             date = excluded.date,
             input_token = excluded.input_token,
             cached_token = excluded.cached_token,
             cache_write_token = excluded.cache_write_token,
             output_token = excluded.output_token,
             input_cost = excluded.input_cost,
             output_cost = excluded.output_cost,
             wait_time = excluded.wait_time,
             request_success = excluded.request_success,
             request_failed = excluded.request_failed`,
        ).run(hourKey, dateKey, ...vals);
      }

      if (groupId) {
        db.prepare(
          `INSERT INTO stats_group (group_id, input_token, cached_token, cache_write_token, output_token, input_cost, output_cost, wait_time, request_success, request_failed)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(group_id) DO UPDATE SET ${addCols}`,
        ).run(groupId, ...vals, ...vals);
        db.prepare(
          `INSERT INTO stats_group_daily (date, group_id, input_token, cached_token, cache_write_token, output_token, input_cost, output_cost, wait_time, request_success, request_failed)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(date, group_id) DO UPDATE SET ${addCols}`,
        ).run(dateKey, groupId, ...vals, ...vals);
      }

      if (channelId) {
        db.prepare(`UPDATE channels SET ${addCols} WHERE id = ?`).run(...vals, channelId);
        db.prepare(
          `INSERT INTO stats_channel_daily (date, channel_id, input_token, cached_token, cache_write_token, output_token, input_cost, output_cost, wait_time, request_success, request_failed)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(date, channel_id) DO UPDATE SET ${addCols}`,
        ).run(dateKey, channelId, ...vals, ...vals);
      }

      if (channelModelId) {
        db.prepare(`UPDATE channel_models SET ${addCols} WHERE id = ?`).run(...vals, channelModelId);
        if (channelId) {
          db.prepare(
            `INSERT INTO stats_channel_model_daily (date, channel_id, channel_model_id, input_token, cached_token, cache_write_token, output_token, input_cost, output_cost, wait_time, request_success, request_failed)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(date, channel_model_id) DO UPDATE SET ${addCols}`,
          ).run(dateKey, channelId, channelModelId, ...vals, ...vals);
        }
      }

      if (channelKeyId) {
        db.prepare(`UPDATE channel_keys SET ${addCols} WHERE id = ?`).run(...vals, channelKeyId);
      }
    });
  }

  function statsTotalGet() {
    const row = db.prepare('SELECT * FROM stats_total WHERE id = 1').get();
    return { id: 1, ...pickMetrics(row) };
  }

  function statsDailyGet() {
    const d = new Date();
    d.setDate(d.getDate() - (d.getDay() + 53 * 7));
    const since = formatDateKey(d);
    const items = db
      .prepare('SELECT * FROM stats_daily WHERE date >= ? ORDER BY date ASC')
      .all(since)
      .map((r) => ({ date: r.date, ...pickMetrics(r) }));
    let max_request_count = 0;
    for (const item of items) {
      const count = item.request_success + item.request_failed;
      if (count > max_request_count) max_request_count = count;
    }
    return { max_request_count, items };
  }

  function statsHourlyGet() {
    const today = formatDateKey(new Date());
    return db
      .prepare('SELECT * FROM stats_hourly WHERE date = ? ORDER BY hour ASC')
      .all(today)
      .map((r) => ({ hour: r.hour, date: r.date, ...pickMetrics(r) }));
  }

  function statsGroupList(days = 0) {
    const groups = db.prepare('SELECT id, name FROM groups ORDER BY name ASC').all();
    if (!days || days <= 0) {
      const byId = new Map(
        db
          .prepare('SELECT * FROM stats_group')
          .all()
          .map((r) => [r.group_id, pickMetrics(r)]),
      );
      return groups.map((g) => ({
        group_id: g.id,
        group_name: g.name,
        ...(byId.get(g.id) || emptyMetrics()),
      }));
    }
    const since = dateCutoff(days);
    const byId = new Map(
      db
        .prepare(
          `SELECT group_id,
            SUM(input_token) AS input_token, SUM(cached_token) AS cached_token,
            SUM(cache_write_token) AS cache_write_token, SUM(output_token) AS output_token,
            SUM(input_cost) AS input_cost, SUM(output_cost) AS output_cost,
            SUM(wait_time) AS wait_time, SUM(request_success) AS request_success, SUM(request_failed) AS request_failed
           FROM stats_group_daily WHERE date >= ? GROUP BY group_id`,
        )
        .all(since)
        .map((r) => [r.group_id, pickMetrics(r)]),
    );
    return groups.map((g) => ({
      group_id: g.id,
      group_name: g.name,
      ...(byId.get(g.id) || emptyMetrics()),
    }));
  }

  function statsClear() {
    const zeroCols = `
      input_token = 0,
      cached_token = 0,
      cache_write_token = 0,
      output_token = 0,
      input_cost = 0,
      output_cost = 0,
      wait_time = 0,
      request_success = 0,
      request_failed = 0
    `;
    tx(() => {
      db.prepare(`UPDATE stats_total SET ${zeroCols} WHERE id = 1`).run();
      db.prepare(`UPDATE channels SET ${zeroCols}`).run();
      db.prepare(`UPDATE channel_keys SET ${zeroCols}`).run();
      db.prepare(`UPDATE channel_models SET ${zeroCols}`).run();
      db.exec(`
        DELETE FROM stats_daily;
        DELETE FROM stats_hourly;
        DELETE FROM stats_group;
        DELETE FROM stats_group_daily;
        DELETE FROM stats_channel_daily;
        DELETE FROM stats_channel_model_daily;
      `);
    });
    return null;
  }

  const modelCapabilities = createModelCapabilitiesStore(db);

  function exportAll() {
    return {
      version: DB_DUMP_VERSION,
      exported_at: new Date().toISOString(),
      channels: db.prepare('SELECT * FROM channels').all().map((c) => ({
        ...mapChannelRow(c),
        ...pickMetrics(c),
      })),
      channel_keys: db.prepare('SELECT * FROM channel_keys').all().map((k) => ({
        id: k.id,
        channel_id: k.channel_id,
        name: k.name,
        key: k.key,
        enabled: Boolean(k.enabled),
        ...pickMetrics(k),
      })),
      channel_models: db.prepare('SELECT * FROM channel_models').all().map((m) => ({
        id: m.id,
        channel_id: m.channel_id,
        name: m.name,
        ...pickMetrics(m),
      })),
      channel_grants: db.prepare('SELECT * FROM channel_grants').all(),
      groups: db.prepare('SELECT * FROM groups').all().map((g) => ({
        id: g.id,
        name: g.name,
        mode: g.mode,
        active_item_id: g.active_item_id,
        pinned_item_id: g.pinned_item_id,
        relay_config: normalizeRelayConfig(safeJsonParse(g.relay_config, {})),
      })),
      group_items: db.prepare('SELECT * FROM group_items').all(),
      llm_infos: llmList(),
      model_capabilities: modelCapabilities.modelCapabilitiesExport(),
      settings: settingList(),
      scheduled_probes: db.prepare('SELECT * FROM scheduled_probes').all().map((p) => ({
        ...p,
        enabled: Boolean(p.enabled),
        iq_disabled: Boolean(p.iq_disabled),
        credit_order: safeJsonParse(p.credit_order, []),
      })),
      scheduled_probe_targets: db.prepare('SELECT * FROM scheduled_probe_targets').all().map((t) => ({
        ...t,
        excluded_keys: safeJsonParse(t.excluded_keys, []),
      })),
      stats_total: db.prepare('SELECT * FROM stats_total').all(),
      stats_daily: db.prepare('SELECT * FROM stats_daily').all(),
      stats_hourly: db.prepare('SELECT * FROM stats_hourly').all(),
      stats_channel_daily: db.prepare('SELECT * FROM stats_channel_daily').all(),
      stats_channel_model_daily: db.prepare('SELECT * FROM stats_channel_model_daily').all(),
      stats_group: db.prepare('SELECT * FROM stats_group').all(),
      stats_group_daily: db.prepare('SELECT * FROM stats_group_daily').all(),
    };
  }

  function importIncremental(dump) {
    if (!dump || typeof dump !== 'object') throw new Error('empty dump');
    if (dump.version && dump.version !== DB_DUMP_VERSION) {
      throw new Error(`unsupported dump version: ${dump.version}`);
    }
    const rows_affected = {};
    tx(() => {
      const dumpIds = {
        channels: new Set((dump.channels || []).map(row => row.id)),
        groups: new Set((dump.groups || []).map(row => row.id)),
        channel_models: new Set((dump.channel_models || []).map(row => row.id)),
        channel_keys: new Set((dump.channel_keys || []).map(row => row.id)),
        channel_grants: new Set((dump.channel_grants || []).map(row => row.id)),
      };
      function requireDumpParent(table, row, field, parent) {
        if (!dumpIds[parent].has(row[field])) throw new Error(`import conflict in ${table}: missing ${parent} ${row[field]}`);
      }
      function checkIdentity(table, row, fields, uniqueFields = fields) {
        if (!Number.isSafeInteger(row.id) || row.id <= 0) throw new Error(`invalid import id in ${table}`);
        const matches = db.prepare(
          `SELECT id, ${fields.join(', ')} FROM ${table} WHERE id = ? OR (${uniqueFields.map(field => `${field} = ?`).join(' AND ')})`,
        ).all(row.id, ...uniqueFields.map(field => row[field]));
        if (matches.some(existing => existing.id !== row.id || fields.some(field => existing[field] !== row[field]))) {
          throw new Error(`import conflict in ${table} for id ${row.id}`);
        }
      }
      let n = 0;
      const insChannel = db.prepare(
        `INSERT OR IGNORE INTO channels (
          id, name, dialect, enabled, base_url,
          openai_chat_completion_path, openai_response_path, anthropic_message_path,
          openai_image_generation_path, openai_image_edit_path,
          proxy, channel_proxy, custom_header, param_override, match_regex,
          input_token, cached_token, cache_write_token, output_token,
          input_cost, output_cost, wait_time, request_success, request_failed
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const ch of dump.channels || []) {
        const cfg = normalizeChannelConfig(ch);
        checkIdentity(
          'channels',
          {
            ...cfg,
            id: ch.id,
            proxy: cfg.proxy ? 1 : 0,
            custom_header: JSON.stringify(cfg.custom_header),
          },
          [
            'name', 'dialect', 'base_url', 'openai_chat_completion_path', 'openai_response_path',
            'anthropic_message_path', 'openai_image_generation_path', 'openai_image_edit_path',
            'proxy', 'channel_proxy', 'custom_header', 'param_override', 'match_regex',
          ],
          ['name'],
        );
        const m = pickMetrics(ch);
        const inserted = insChannel.run(
          ch.id,
          cfg.name,
          cfg.dialect,
          cfg.enabled ? 1 : 0,
          cfg.base_url,
          cfg.openai_chat_completion_path,
          cfg.openai_response_path,
          cfg.anthropic_message_path,
          cfg.openai_image_generation_path,
          cfg.openai_image_edit_path,
          cfg.proxy ? 1 : 0,
          cfg.channel_proxy,
          JSON.stringify(cfg.custom_header),
          cfg.param_override,
          cfg.match_regex,
          m.input_token,
          m.cached_token,
          m.cache_write_token,
          m.output_token,
          m.input_cost,
          m.output_cost,
          m.wait_time,
          m.request_success,
          m.request_failed,
        ).changes;
        n += inserted;
        if (inserted) {
          db.prepare('UPDATE channels SET balance_config = ? WHERE id = ?').run(JSON.stringify(normalizeBalanceConfig(ch.balance_config)), ch.id);
        }
      }
      rows_affected.channels = n;

      n = 0;
      const insGroup = db.prepare(
        'INSERT OR IGNORE INTO groups (id, name, mode, active_item_id, pinned_item_id, relay_config) VALUES (?, ?, ?, ?, ?, ?)',
      );
      for (const g of dump.groups || []) {
        checkIdentity('groups', g, ['name']);
        n += insGroup.run(
          g.id,
          g.name,
          g.mode === 'failover' ? 'failover' : 'manual',
          Number(g.active_item_id) || 0,
          Number(g.pinned_item_id) || 0,
          JSON.stringify(normalizeRelayConfig(g.relay_config)),
        ).changes;
      }
      rows_affected.groups = n;

      n = 0;
      const insKey = db.prepare(
        `INSERT INTO channel_keys (id, channel_id, name, key, enabled, input_token, cached_token, cache_write_token, output_token, input_cost, output_cost, wait_time, request_success, request_failed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET key = excluded.key, enabled = excluded.enabled, name = excluded.name`,
      );
      for (const k of dump.channel_keys || []) {
        requireDumpParent('channel_keys', k, 'channel_id', 'channels');
        checkIdentity('channel_keys', k, ['channel_id', 'name']);
        const m = pickMetrics(k);
        n += insKey.run(
          k.id,
          k.channel_id,
          k.name,
          k.key,
          k.enabled !== false ? 1 : 0,
          m.input_token,
          m.cached_token,
          m.cache_write_token,
          m.output_token,
          m.input_cost,
          m.output_cost,
          m.wait_time,
          m.request_success,
          m.request_failed,
        ).changes;
      }
      rows_affected.channel_keys = n;

      n = 0;
      const insModel = db.prepare(
        `INSERT INTO channel_models (id, channel_id, name, input_token, cached_token, cache_write_token, output_token, input_cost, output_cost, wait_time, request_success, request_failed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
      );
      for (const mRow of dump.channel_models || []) {
        requireDumpParent('channel_models', mRow, 'channel_id', 'channels');
        checkIdentity('channel_models', mRow, ['channel_id', 'name']);
        const m = pickMetrics(mRow);
        n += insModel.run(
          mRow.id,
          mRow.channel_id,
          mRow.name,
          m.input_token,
          m.cached_token,
          m.cache_write_token,
          m.output_token,
          m.input_cost,
          m.output_cost,
          m.wait_time,
          m.request_success,
          m.request_failed,
        ).changes;
      }
      rows_affected.channel_models = n;

      n = 0;
      const insGrant = db.prepare(
        `INSERT INTO channel_grants (id, channel_model_id, channel_key_id, protocols)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET protocols = excluded.protocols`,
      );
      for (const g of dump.channel_grants || []) {
        requireDumpParent('channel_grants', g, 'channel_model_id', 'channel_models');
        requireDumpParent('channel_grants', g, 'channel_key_id', 'channel_keys');
        checkIdentity('channel_grants', g, ['channel_model_id', 'channel_key_id']);
        n += insGrant.run(g.id, g.channel_model_id, g.channel_key_id, Number(g.protocols) || 0).changes;
      }
      rows_affected.channel_grants = n;

      n = 0;
      const insGroupItem = db.prepare(
        'INSERT OR IGNORE INTO group_items (id, group_id, channel_grant_id, priority) VALUES (?, ?, ?, ?)',
      );
      for (const gi of dump.group_items || []) {
        requireDumpParent('group_items', gi, 'group_id', 'groups');
        requireDumpParent('group_items', gi, 'channel_grant_id', 'channel_grants');
        checkIdentity('group_items', gi, ['group_id', 'channel_grant_id']);
        n += insGroupItem.run(gi.id, gi.group_id, gi.channel_grant_id, Number(gi.priority) || 0).changes;
      }
      rows_affected.group_items = n;

      n = 0;
      const insLlm = db.prepare(
        `INSERT INTO llm_infos (name, input, output, cache_read, cache_write)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           input = excluded.input, output = excluded.output,
           cache_read = excluded.cache_read, cache_write = excluded.cache_write`,
      );
      for (const l of dump.llm_infos || []) {
        const name = String(l.name || '').trim().toLowerCase();
        if (!name) continue;
        n += insLlm.run(
          name,
          Number(l.input) || 0,
          Number(l.output) || 0,
          Number(l.cache_read) || 0,
          Number(l.cache_write) || 0,
        ).changes;
      }
      rows_affected.llm_infos = n;

      n = 0;
      const insSet = db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      );
      for (const s of dump.settings || []) {
        if (s.key === SETTING_KEY.LogRetentionLimit) parseLogRetentionLimit(s.value);
        if (s.key === SETTING_KEY.FailureArchiveRetentionDays) parseFailureArchiveRetentionDays(s.value);
        n += insSet.run(String(s.key), String(s.value ?? '')).changes;
      }
      rows_affected.settings = n;

      n = 0;
      const insProbe = db.prepare(
        `INSERT OR IGNORE INTO scheduled_probes
         (id, name, interval_minutes, enabled, iq_disabled, weekdays, start_hour, end_hour, credit_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const p of dump.scheduled_probes || []) {
        n += insProbe.run(
          p.id,
          String(p.name || ''),
          Math.max(1, Number(p.interval_minutes) || 10),
          p.enabled === false ? 0 : 1,
          p.iq_disabled ? 1 : 0,
          Number(p.weekdays) || 0,
          Number(p.start_hour) || 0,
          Number(p.end_hour) || 0,
          JSON.stringify(Array.isArray(p.credit_order) ? p.credit_order : []),
          Number(p.created_at) || Date.now(),
          Number(p.updated_at) || Date.now(),
        ).changes;
      }
      rows_affected.scheduled_probes = n;

      n = 0;
      const insProbeTarget = db.prepare(
        'INSERT OR IGNORE INTO scheduled_probe_targets (id, probe_id, channel_id, model_name, excluded_keys) VALUES (?, ?, ?, ?, ?)',
      );
      for (const t of dump.scheduled_probe_targets || []) {
        n += insProbeTarget.run(
          t.id,
          t.probe_id,
          t.channel_id,
          String(t.model_name || ''),
          JSON.stringify(Array.isArray(t.excluded_keys) ? t.excluded_keys : []),
        ).changes;
      }
      rows_affected.scheduled_probe_targets = n;

      const metricColumns = Object.keys(emptyMetrics());
      const total = (dump.stats_total || []).find(row => row.id === 1);
      rows_affected.stats_total = total ? db.prepare(
        `UPDATE stats_total SET ${metricColumns.map(column => `${column} = ?`).join(', ')} WHERE id = 1 AND ${metricColumns.map(column => `${column} = 0`).join(' AND ')}`,
      ).run(...Object.values(pickMetrics(total))).changes : 0;
      for (const [table, identityColumns] of [
        ['stats_daily', ['date']],
        ['stats_hourly', ['hour', 'date']],
        ['stats_channel_daily', ['date', 'channel_id']],
        ['stats_channel_model_daily', ['date', 'channel_id', 'channel_model_id']],
        ['stats_group', ['group_id']],
        ['stats_group_daily', ['date', 'group_id']],
      ]) {
        const columns = [...identityColumns, ...metricColumns];
        const insert = db.prepare(`INSERT OR IGNORE INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
        rows_affected[table] = 0;
        for (const row of dump[table] || []) {
          rows_affected[table] += insert.run(...identityColumns.map(column => row[column]), ...Object.values(pickMetrics(row))).changes;
        }
      }
      modelCapabilities.modelCapabilitiesImport(dump.model_capabilities);
    });
    return { rows_affected };
  }

  return {
    ...modelCapabilities,
    dbPath,
    logHistory,
    close: () => db.close(),
    channelGet,
    channelDetailGet,
    channelCreate,
    channelUpdate,
    channelEnable,
    channelDelete,
    channelGrantCandidates,
    channelGrantGet,
    channelStatsList,
    channelBalanceUsageRecord,
    channelBalanceUsageGet,
    groupList,
    groupGet,
    groupGetByName,
    groupCreate,
    groupUpdate,
    groupDelete,
    groupAddChannel,
    groupAssignChannelModels,
    llmList,
    llmGet,
    llmCreate,
    llmUpdate,
    llmDelete,
    llmRebuildPrices,
    llmBackfillMissingPrices,
    setPriceResolver,
    settingList,
    settingGet,
    settingSet,
    scheduledProbeList,
    scheduledProbeGet,
    scheduledProbeCredits,
    scheduledProbeCreate,
    scheduledProbeUpdate,
    scheduledProbeDelete,
    scheduledProbeSetCredentialExcluded,
    scheduledProbeSetOrder,
    recordRequestStats,
    statsTotalGet,
    statsDailyGet,
    statsHourlyGet,
    statsGroupList,
    statsClear,
    exportAll,
    importIncremental,
  };
}
