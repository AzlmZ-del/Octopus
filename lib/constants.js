export const PROTOCOL = {
  OpenAIChatCompletion: 1 << 1,
  OpenAIResponse: 1 << 2,
  AnthropicMessage: 1 << 3,
  OpenAIImage: 1 << 4,
};

export const ALL_PROTOCOLS =
  PROTOCOL.OpenAIChatCompletion |
  PROTOCOL.OpenAIResponse |
  PROTOCOL.AnthropicMessage |
  PROTOCOL.OpenAIImage;

export const DEFAULT_CHANNEL_PATHS = {
  openai_chat_completion_path: '/v1/chat/completions',
  openai_response_path: '/v1/responses',
  anthropic_message_path: '/v1/messages',
  openai_image_generation_path: '/v1/images/generations',
  openai_image_edit_path: '/v1/images/edits',
};

export const DEFAULT_RELAY_CONFIG = {
  member_max_attempts: 2,
  member_retry_interval_seconds: 3,
  member_non_stream_response_timeout_seconds: 120,
  member_stream_first_event_timeout_seconds: 30,
  member_stream_total_timeout_seconds: 180,
  member_cooldown_seconds: 60,
  member_affinity_seconds: 300,
  reasoning_filter: false,
};

export const SETTING_KEY = {
  ProxyURL: 'proxy_url',
  StatsSaveInterval: 'stats_save_interval',
  LogRetentionLimit: 'log_retention_limit',
  FailureArchiveRetentionDays: 'failure_archive_retention_days',
  ModelInfoUpdateInterval: 'model_info_update_interval',
  CORSAllowOrigins: 'cors_allow_origins',
  ModelFilter: 'model_filter',
  IQProbePrompt: 'iq_probe_prompt',
  IQProbeAnswer: 'iq_probe_answer',
  ModelPriceLastUpdate: 'model_price_last_update',
};

export const DEFAULT_IQ_PROBE_QUESTION_ID = 'candy-21';
export const DEFAULT_IQ_PROBE_PROMPT =
  '在一个黑色的袋子里放有三种口味的糖果, 每种糖果有两种不同的形状(圆形和五角星形, 不同的形状靠手感可以分辨)。现已知不同口味的糖和不同形状的数量统计如下表。参赛者需要在活动前决定摸出的糖果数目, 那么, 最少取出多少个糖果才能保证手中同时拥有不同形状的苹果味和桃子味的糖?(圆形苹果配五角星桃子, 或圆形桃子配五角星苹果, 均满足要求)圆形糖果: 苹果味 7 个, 桃子味 9 个, 西瓜味 8 个; 五角星形糖果: 苹果味 7 个, 桃子味 6 个, 西瓜味 4 个。只要给我答案, 你不需要任何思考, 我只需要答案的数字。';
export const DEFAULT_IQ_PROBE_ANSWER = '21';

export function parseLogRetentionLimit(value) {
  const limit = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000) {
    throw new Error('log retention limit must be an integer between 1 and 10000');
  }
  return limit;
}

export function parseFailureArchiveRetentionDays(value) {
  const days = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isSafeInteger(days) || days < 1 || days > 365) {
    throw new Error('failure archive retention days must be an integer between 1 and 365');
  }
  return days;
}

export const DEFAULT_SETTINGS = [
  { key: SETTING_KEY.ProxyURL, value: '' },
  { key: SETTING_KEY.StatsSaveInterval, value: '10' },
  { key: SETTING_KEY.LogRetentionLimit, value: '100' },
  { key: SETTING_KEY.FailureArchiveRetentionDays, value: '7' },
  { key: SETTING_KEY.CORSAllowOrigins, value: '' },
  { key: SETTING_KEY.ModelInfoUpdateInterval, value: '24' },
  { key: SETTING_KEY.ModelFilter, value: '' },
  { key: SETTING_KEY.IQProbePrompt, value: DEFAULT_IQ_PROBE_PROMPT },
  { key: SETTING_KEY.IQProbeAnswer, value: DEFAULT_IQ_PROBE_ANSWER },
];

export const PROBE_RESULT_TTL_MS = 10 * 60 * 1000;
export const SCORE_STEP_TTL_MS = 5 * 60 * 1000;
export const ROUTE_SCORE_MAX = 3;
export const ROUTE_SUCCESS_STREAK = 3;
export const PROBE_VOTE_DOWN = -1;
export const ROUTE_PINNED_FAILURE_THRESHOLD = 5;
export const DB_DUMP_VERSION = 5;

export function normalizeRelayConfig(cfg) {
  const d = DEFAULT_RELAY_CONFIG;
  if (!cfg || typeof cfg !== 'object') return { ...d };
  const n = (v, min, fallback) => {
    const num = Number(v);
    return Number.isFinite(num) && num >= min ? Math.trunc(num) : fallback;
  };
  return {
    member_max_attempts: n(cfg.member_max_attempts, 1, d.member_max_attempts),
    member_retry_interval_seconds: n(cfg.member_retry_interval_seconds, 1, d.member_retry_interval_seconds),
    member_non_stream_response_timeout_seconds: n(
      cfg.member_non_stream_response_timeout_seconds,
      1,
      d.member_non_stream_response_timeout_seconds,
    ),
    member_stream_first_event_timeout_seconds: n(
      cfg.member_stream_first_event_timeout_seconds,
      1,
      d.member_stream_first_event_timeout_seconds,
    ),
    member_stream_total_timeout_seconds: n(
      cfg.member_stream_total_timeout_seconds,
      1,
      d.member_stream_total_timeout_seconds,
    ),
    ...(cfg.member_stream_idle_timeout_seconds === undefined ? {} : {
      member_stream_idle_timeout_seconds: n(
        cfg.member_stream_idle_timeout_seconds,
        1,
        n(cfg.member_stream_total_timeout_seconds, 1, d.member_stream_total_timeout_seconds),
      ),
    }),
    member_cooldown_seconds: n(cfg.member_cooldown_seconds, 1, d.member_cooldown_seconds),
    member_affinity_seconds: n(cfg.member_affinity_seconds, 0, d.member_affinity_seconds),
    reasoning_filter: Boolean(cfg.reasoning_filter),
  };
}
