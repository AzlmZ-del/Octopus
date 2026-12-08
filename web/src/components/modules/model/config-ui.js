// Generated mirror of Octopus/lib/model-config-ui.js; that file remains the canonical source.
export function createOctopusModelConfigUI(React, api, portal, queryClient, extras = {}) {
  const h = React.createElement;
  const resolveBrand = extras.resolveBrand || null;
  const toast = extras.toast || null;

  const label = {
    contextWindow: '上下文窗口（输入＋输出）',
    maxInputTokens: '最大输入 tokens',
    maxOutputTokens: '最大输出上限（流式单段）',
    maxOutputTokensNonStreaming: '最大输出上限（非流式单段）',
    defaultMaxTokens: '默认输出限制',
    reasoningEfforts: '支持的推理等级',
    defaultEffort: '默认推理等级',
    thinkingMode: '推理参数模式',
    effortMap: '等级映射 / 预算',
  };
  const modes = {
    effort: 'Effort（等级参数）',
    budget: 'Budget（token 预算）',
    adaptive: 'Adaptive（自适应推理）',
    deepseek: 'DeepSeek（thinking + effort）',
    none: '不发送推理参数',
  };
  const colors = {
    bg: 'var(--card, #fdfcfb)',
    pageBg: 'var(--background, #eeece6)',
    fg: 'var(--card-foreground, #2b2923)',
    muted: 'var(--muted-foreground, #6f6b60)',
    border: 'var(--border, #dedad0)',
    soft: 'var(--muted, #eae7df)',
    primary: 'var(--primary, #3f8f54)',
    primaryFg: 'var(--primary-foreground, #f6fbf7)',
    danger: 'var(--destructive, #c64733)',
    dangerFg: 'var(--destructive-foreground, #fffaf9)',
    ring: 'var(--ring, #3f8f54)',
  };

  const STYLE_CSS = `
    .octo-mc-scroll { scrollbar-width: thin; scrollbar-color: var(--border) transparent; }
    .octo-mc-scroll:not(.octo-mc-table-shell) { will-change: transform; }
    .octo-mc-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
    .octo-mc-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 999px; }
    .octo-mc-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      min-height: 32px; padding: 5px 12px; border-radius: 10px;
      border: 1px solid var(--border); background: var(--card); color: var(--card-foreground);
      font-size: 12.5px; font-weight: 500; line-height: 1.2; white-space: nowrap;
      cursor: pointer; user-select: none;
      transition: background-color 150ms cubic-bezier(0.22, 1, 0.36, 1), border-color 150ms cubic-bezier(0.22, 1, 0.36, 1), color 150ms cubic-bezier(0.22, 1, 0.36, 1), transform 120ms ease-out;
    }
    .octo-mc-btn:hover:not(:disabled) {
      background: color-mix(in oklab, var(--muted) 72%, var(--card));
      border-color: color-mix(in oklab, var(--foreground) 22%, var(--border));
    }
    .octo-mc-btn:active:not(:disabled) { transform: scale(0.98); }
    .octo-mc-btn:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
    .octo-mc-btn:disabled { opacity: 0.46; cursor: default; }
    .octo-mc-btn-primary {
      background: var(--primary); color: var(--primary-foreground);
      border-color: color-mix(in oklab, var(--primary) 82%, #000 18%);
    }
    .octo-mc-btn-primary:hover:not(:disabled) {
      background: color-mix(in oklab, var(--primary) 90%, var(--foreground) 10%);
      border-color: var(--primary);
    }
    .octo-mc-btn-danger {
      color: var(--destructive);
      background: color-mix(in oklab, var(--destructive) 8%, var(--card));
      border-color: color-mix(in oklab, var(--destructive) 26%, var(--border));
    }
    .octo-mc-btn-danger:hover:not(:disabled) {
      background: color-mix(in oklab, var(--destructive) 15%, var(--card));
      border-color: color-mix(in oklab, var(--destructive) 42%, var(--border));
    }
    .octo-mc-btn-sm { min-height: 28px; padding: 3px 9px; border-radius: 8px; font-size: 12px; }
    .octo-mc-btn-xs { min-height: 24px; padding: 2px 8px; border-radius: 7px; font-size: 11px; }
    .octo-mc-input {
      width: 100%; min-width: 0; min-height: 34px; padding: 6px 10px;
      border: 1px solid var(--border); border-radius: 10px;
      background: color-mix(in oklab, var(--background) 42%, var(--card));
      color: var(--card-foreground); font-size: 12.5px; line-height: 1.35;
      transition: border-color 150ms ease, box-shadow 150ms ease, background-color 150ms ease;
    }
    .octo-mc-input:hover:not(:disabled) { border-color: color-mix(in oklab, var(--foreground) 24%, var(--border)); }
    .octo-mc-input:focus-visible {
      outline: none; border-color: var(--ring); background: var(--card);
      box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 20%, transparent);
    }
    .octo-mc-input:disabled { opacity: 0.5; cursor: default; }
    .octo-mc-select {
      appearance: none; -webkit-appearance: none; padding-right: 28px; cursor: pointer;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 16 16' fill='none' stroke='%2378746a' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E");
      background-repeat: no-repeat; background-position: right 9px center;
    }
    .octo-mc-check {
      width: 15px; height: 15px; accent-color: var(--primary); cursor: pointer; border-radius: 4px;
    }
    .octo-mc-check:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
    .octo-mc-row { transition: background-color 140ms ease; }
    .octo-mc-row:hover { background: color-mix(in oklab, var(--muted) 42%, transparent); }
    .octo-mc-row[data-selected="true"] { background: color-mix(in oklab, var(--primary) 7%, var(--card)); }
    .octo-mc-name-btn {
      border: 0; padding: 0; background: none; color: var(--card-foreground);
      font-size: 13.5px; font-weight: 600; line-height: 1.3; text-align: left;
      cursor: pointer; overflow-wrap: anywhere;
      transition: color 140ms ease;
    }
    .octo-mc-name-btn-truncate {
      display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; overflow-wrap: normal;
    }
    .octo-mc-table-shell {
      container: octo-mc-list / inline-size;
      flex: 1; min-height: 0; overflow: auto;
      border: 1px solid var(--border); border-radius: 20px; background: var(--card);
    }
    .octo-mc-table {
      width: 100%; border-collapse: collapse; table-layout: fixed; min-width: 600px;
    }
    .octo-mc-col-check { width: 38px; }
    .octo-mc-col-model { width: 29%; }
    .octo-mc-col-specs { width: 15%; }
    .octo-mc-col-efforts { width: 21%; }
    .octo-mc-col-price { width: 19%; }
    .octo-mc-col-actions { width: 186px; }
    .octo-mc-model-cell {
      display: flex; align-items: center; gap: 10px; min-width: 0;
    }
    .octo-mc-model-line {
      display: flex; align-items: center; gap: 6px; min-width: 0;
    }
    .octo-mc-model-sub {
      display: flex; align-items: center; gap: 5px; min-width: 0; margin-top: 3px;
      font-size: 11.5px; line-height: 1.3; color: var(--muted-foreground); white-space: nowrap;
    }
    .octo-mc-model-official {
      min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .octo-mc-channel-pill {
      display: inline-flex; align-items: center; flex-shrink: 0;
      padding: 1px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 500; line-height: 1.35;
      background: color-mix(in oklab, var(--muted) 72%, transparent);
      color: var(--muted-foreground);
      font-variant-numeric: tabular-nums;
    }
    .octo-mc-spec-inline {
      display: inline-flex; flex-direction: column; align-items: flex-start;
      border: 1px solid transparent; border-radius: 10px; padding: 5px 8px; margin: -5px -8px;
      background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
      font-variant-numeric: tabular-nums;
      transition: background-color 140ms ease, border-color 140ms ease;
    }
    .octo-mc-spec-inline:hover {
      background: color-mix(in oklab, var(--primary) 8%, var(--card));
      border-color: color-mix(in oklab, var(--primary) 30%, var(--border));
    }
    .octo-mc-spec-inline:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
    .octo-mc-actions-bar {
      display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex-wrap: nowrap; width: 100%;
    }
    .octo-mc-icon-btn {
      width: 28px; min-width: 28px; height: 28px; min-height: 28px; padding: 0; border-radius: 8px;
    }
    .octo-mc-ch-select {
      width: 84px; min-width: 0; min-height: 28px; padding: 3px 20px 3px 8px; font-size: 11.5px; border-radius: 8px;
    }
    .octo-mc-ch-wrap {
      position: relative; display: inline-flex; width: 84px; flex-shrink: 0;
    }
    .octo-mc-ch-wrap .octo-mc-ch-select { width: 100%; }
    .octo-mc-ch-icon-badge { display: none; }
    @container octo-mc-list (width < 880px) {
      .octo-mc-col-model { width: 34%; }
      .octo-mc-col-specs { width: 15%; }
      .octo-mc-col-efforts { width: 21%; }
      .octo-mc-col-price { width: 19%; }
      .octo-mc-col-actions { width: 112px; }
      .octo-mc-act-text { display: none; }
      .octo-mc-act-compact { width: 28px; min-width: 28px; padding-inline: 0; }
      .octo-mc-ch-wrap { width: 28px; height: 28px; }
      .octo-mc-ch-wrap .octo-mc-ch-select {
        position: absolute; inset: 0; width: 28px; height: 28px; min-height: 28px;
        opacity: 0; padding: 0; cursor: pointer; z-index: 1;
      }
      .octo-mc-ch-icon-badge {
        display: inline-flex; align-items: center; justify-content: center;
        width: 28px; height: 28px; border-radius: 8px;
        border: 1px solid var(--border); background: var(--card); color: var(--card-foreground);
        pointer-events: none; transition: background-color 140ms ease, border-color 140ms ease;
      }
      .octo-mc-ch-wrap:hover .octo-mc-ch-icon-badge {
        background: color-mix(in oklab, var(--muted) 72%, var(--card));
        border-color: color-mix(in oklab, var(--foreground) 22%, var(--border));
      }
      .octo-mc-ch-wrap:focus-within .octo-mc-ch-icon-badge {
        outline: 2px solid var(--ring); outline-offset: 2px;
      }
    }
    @container octo-mc-list (width < 740px) {
      .octo-mc-table { min-width: 530px; }
      .octo-mc-table th, .octo-mc-table td { padding-inline: 8px !important; }
      .octo-mc-col-check { width: 32px; }
      .octo-mc-col-model { width: auto; }
      .octo-mc-col-specs { width: 92px; }
      .octo-mc-col-efforts { width: 146px; }
      .octo-mc-col-price { width: 116px; }
      .octo-mc-col-actions { width: 104px; }
      .octo-mc-model-cell { gap: 8px; }
      .octo-mc-model-avatar { width: 26px !important; height: 26px !important; border-radius: 8px !important; }
      .octo-mc-model-avatar svg { width: 16px !important; height: 16px !important; }
      .octo-mc-status-badge { padding: 3px !important; gap: 0 !important; border-color: transparent !important; background: transparent !important; }
      .octo-mc-status-text { display: none; }
      .octo-mc-status-dot { width: 7px !important; height: 7px !important; }
      .octo-mc-sub-word { display: none; }
    }
    .octo-mc-name-btn:hover { color: var(--primary); }
    .octo-mc-name-btn:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; border-radius: 4px; }
    .octo-mc-card {
      contain: paint;
      display: flex; flex-direction: column; gap: 10px; padding: 14px 16px;
      border-radius: 20px; border: 1px solid var(--border); background: var(--card); color: var(--card-foreground);
      transition: border-color 160ms ease, box-shadow 160ms ease;
    }
    .octo-mc-card-footer {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: center; gap: 6px;
    }
    .octo-mc-card-footer > div { display: contents !important; }
    .octo-mc-card-footer > div > *, .octo-mc-card-footer > span {
      box-sizing: border-box; width: 100% !important; min-width: 0; justify-content: center;
      padding-inline: 4px !important;
    }
    .octo-mc-card-footer > span { grid-column: 4; }
    .octo-mc-card:hover {
      border-color: color-mix(in oklab, var(--foreground) 18%, var(--border));
      box-shadow: 0 4px 14px -6px rgba(0, 0, 0, 0.08);
    }
    .octo-mc-card[data-selected="true"] {
      border-color: color-mix(in oklab, var(--primary) 48%, var(--border));
      background: color-mix(in oklab, var(--primary) 5%, var(--card));
    }
    .octo-mc-pill-tab {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 4px 10px; border-radius: 999px; border: 1px solid transparent;
      background: transparent; color: var(--muted-foreground); font-size: 12px; font-weight: 500;
      cursor: pointer; white-space: nowrap; transition: all 140ms ease;
    }
    .octo-mc-pill-tab:hover { color: var(--card-foreground); background: color-mix(in oklab, var(--muted) 65%, transparent); }
    .octo-mc-pill-tab[aria-pressed="true"] {
      color: var(--card-foreground); background: var(--card); border-color: var(--border);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
    }
    .octo-mc-pill-tab:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
    .octo-mc-metrics {
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
    }
    .octo-mc-metric-tile {
      display: flex; flex-direction: column; justify-content: space-between; gap: 5px;
      min-width: 0; padding: 9px 11px; border-radius: 13px;
      border: 1px solid color-mix(in oklab, var(--border) 72%, transparent);
      background: color-mix(in oklab, var(--muted) 42%, var(--card));
      font-variant-numeric: tabular-nums;
      transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
    }
    .octo-mc-metric-btn {
      width: 100%; font: inherit; color: inherit; text-align: left; cursor: pointer;
    }
    .octo-mc-metric-btn:hover {
      background: color-mix(in oklab, var(--primary) 7%, var(--card));
      border-color: color-mix(in oklab, var(--primary) 34%, var(--border));
    }
    .octo-mc-metric-btn:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
    .octo-mc-metric-btn[data-empty="true"] {
      border-style: dashed;
      background: color-mix(in oklab, var(--muted) 26%, transparent);
    }
    .octo-mc-metric-btn[data-empty="true"]:hover {
      border-style: solid;
      background: color-mix(in oklab, var(--primary) 6%, var(--card));
    }
    .octo-mc-metric-head {
      display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0;
    }
    .octo-mc-metric-title {
      display: inline-flex; align-items: center; gap: 4.5px;
      font-size: 11px; font-weight: 500; line-height: 1.2; color: var(--muted-foreground); white-space: nowrap;
    }
    .octo-mc-metric-unit {
      font-size: 10.5px; font-weight: 500; line-height: 1.1;
      color: color-mix(in oklab, var(--muted-foreground) 80%, transparent); white-space: nowrap;
    }
    .octo-mc-metric-edit-hint {
      display: inline-flex; align-items: center; gap: 3px;
      font-size: 10.5px; font-weight: 500; line-height: 1.1; color: var(--muted-foreground);
      opacity: 0.78; transition: color 140ms ease, opacity 140ms ease;
    }
    .octo-mc-metric-btn:hover .octo-mc-metric-edit-hint { color: var(--primary); opacity: 1; }
    .octo-mc-metric-main {
      display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 5px;
      font-size: 13.5px; font-weight: 650; line-height: 1.25; color: var(--card-foreground);
    }
    .octo-mc-metric-tag {
      font-size: 11px; font-weight: 500; color: var(--muted-foreground);
    }
    .octo-mc-metric-sep {
      font-size: 11.5px; font-weight: 400; color: color-mix(in oklab, var(--muted-foreground) 55%, transparent);
    }
    .octo-mc-metric-sub {
      display: flex; align-items: center; flex-wrap: wrap; gap: 3px 6px;
      font-size: 11px; line-height: 1.3; color: var(--muted-foreground);
    }
    .octo-mc-cell-nowrap .octo-mc-metric-sub {
      flex-wrap: nowrap; white-space: nowrap;
    }
    .octo-mc-metric-sub strong {
      font-weight: 600; color: color-mix(in oklab, var(--card-foreground) 84%, var(--muted-foreground));
    }
    .octo-mc-price-inline {
      border: 1px solid transparent; border-radius: 10px; padding: 5px 8px; margin: -5px -8px;
      background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
      font-variant-numeric: tabular-nums;
      transition: background-color 140ms ease, border-color 140ms ease;
    }
    .octo-mc-price-inline:hover {
      background: color-mix(in oklab, var(--primary) 8%, var(--card));
      border-color: color-mix(in oklab, var(--primary) 30%, var(--border));
    }
    .octo-mc-price-inline:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
    @media (max-width: 420px) {
      .octo-mc-metrics { grid-template-columns: 1fr; }
    }
    @keyframes octo-mc-drawer-in {
      from { opacity: 0; transform: translateX(18px); }
      to { opacity: 1; transform: translateX(0); }
    }
    @keyframes octo-mc-dialog-in {
      from { opacity: 0; transform: translateY(6px) scale(0.985); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .octo-mc-drawer { animation: octo-mc-drawer-in 200ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .octo-mc-dialog { animation: octo-mc-dialog-in 180ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    @media (prefers-reduced-motion: reduce) {
      .octo-mc-drawer, .octo-mc-dialog, .octo-mc-btn, .octo-mc-row, .octo-mc-card { animation: none !important; transition: none !important; }
    }
    @media (max-width: 620px) {
      .octo-mc-field-grid { grid-template-columns: 1fr !important; gap: 8px !important; }
    }
  `;

  function SvgIcon({ d, size = 14, strokeWidth = 1.75 }) {
    const paths = Array.isArray(d) ? d : [d];
    return h(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        style: { flexShrink: 0 },
      },
      ...paths.map((p, i) => h('path', { key: i, d: p })),
    );
  }

  const ICONS = {
    plus: ['M8 3.25v9.5', 'M3.25 8h9.5'],
    refresh: ['M13.25 8A5.25 5.25 0 1 1 11.7 4.28', 'M13.25 2.75v2.75H10.5'],
    catalog: ['M2.75 4.25 8 2l5.25 2.25L8 6.5 2.75 4.25Z', 'M2.75 8 8 10.25 13.25 8', 'M2.75 11.5 8 13.75l5.25-2.25'],
    spark: ['M8 2.25 9.4 6.6 13.75 8 9.4 9.4 8 13.75 6.6 9.4 2.25 8 6.6 6.6 8 2.25Z'],
    sliders: ['M2.5 4.5h11', 'M5.5 2.75v3.5', 'M2.5 11.5h11', 'M10.5 9.75v3.5'],
    coin: ['M8 2.25a5.75 5.75 0 1 0 0 11.5 5.75 5.75 0 0 0 0-11.5Z', 'M9.6 6.1c-.25-.55-.85-.85-1.6-.85-.95 0-1.6.48-1.6 1.18 0 .68.55.98 1.65 1.22 1.1.24 1.65.58 1.65 1.32 0 .76-.68 1.28-1.7 1.28-.82 0-1.45-.32-1.72-.92', 'M8 4.3v7.4'],
    close: ['M4.25 4.25l7.5 7.5', 'M11.75 4.25l-7.5 7.5'],
    check: ['M3.25 8.25 6.5 11.5l6.25-6.5'],
    warn: ['M8 2.5 1.9 13h12.2L8 2.5Z', 'M8 6.5v3', 'M8 11.3h.01'],
    link: ['M6.6 9.4a2.5 2.5 0 0 0 3.54 0l2.12-2.12a2.5 2.5 0 0 0-3.54-3.54L7.6 4.86', 'M9.4 6.6a2.5 2.5 0 0 0-3.54 0L3.74 8.72a2.5 2.5 0 0 0 3.54 3.54L8.4 11.14'],
    layers: ['M8 2.25 13.5 5 8 7.75 2.5 5 8 2.25Z', 'M2.5 8.25 8 11l5.5-2.75', 'M2.5 11.25 8 14l5.5-2.75'],
    edit: ['M11.1 2.6a1.4 1.4 0 0 1 1.98 1.98L5.75 11.9l-2.85.75.75-2.85 7.45-7.2Z'],
  };

  function BrandAvatar({ name, officialModel, size = 28, className }) {
    const query = officialModel ? `${officialModel} ${name}` : name;
    const resolved = resolveBrand ? resolveBrand(query) : null;
    if (resolved?.Icon) {
      return h(
        'span',
        {
          'aria-hidden': 'true',
          className,
          style: {
            width: size,
            height: size,
            borderRadius: Math.round(size * 0.32),
            background: 'color-mix(in oklab, var(--muted) 65%, var(--card))',
            border: '1px solid color-mix(in oklab, var(--border) 75%, transparent)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            color: resolved.color || colors.fg,
          },
        },
        h(resolved.Icon, {
          className: resolved.className || '',
          width: Math.round(size * 0.62),
          height: Math.round(size * 0.62),
        }),
      );
    }
    const letter = String(name || '?').replace(/^[^a-zA-Z0-9]+/, '').slice(0, 1).toUpperCase() || 'M';
    return h(
      'span',
      {
        'aria-hidden': 'true',
        className,
        style: {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.32),
          background: 'color-mix(in oklab, var(--primary) 14%, var(--card))',
          border: '1px solid color-mix(in oklab, var(--primary) 28%, var(--border))',
          color: colors.primary,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: Math.max(11, Math.round(size * 0.44)),
          fontWeight: 700,
          flexShrink: 0,
        },
      },
      letter,
    );
  }

  const formatCompactTokens = (n) => {
    if (!Number.isFinite(n) || n <= 0) return '—';
    if (n === 1048576) return '1M';
    if (n >= 1_000_000) {
      const m = n / 1_000_000;
      return `${Number.isInteger(m) ? m : Number(m.toFixed(2))}M`;
    }
    if (n % 1024 === 0 && n >= 4096) return `${n / 1024}K`;
    if (n >= 1000) {
      const k = n / 1000;
      return `${Number.isInteger(k) ? k : Number(k.toFixed(1))}K`;
    }
    return String(n);
  };

  const format = (v) =>
    v === undefined
      ? '未设定'
      : v === null
        ? '跟随服务端'
        : Array.isArray(v)
          ? v.length
            ? v.join(' / ')
            : '不支持'
          : typeof v === 'object'
            ? JSON.stringify(v)
            : typeof v === 'number'
              ? v.toLocaleString()
              : v;

  const formatPriceNum = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return '0';
    if (n >= 1) return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
    return n.toPrecision(3).replace(/\.?0+$/, '');
  };

  const hasConfiguredPrice = (price) => Boolean(price && Object.values(price).some((n) => Number(n) > 0));

  const statusMeta = (rowOrStatus, hasOverrides = false) => {
    if (hasOverrides) return { text: '手动覆盖', tone: 'accent' };
    const s = typeof rowOrStatus === 'string' ? rowOrStatus : rowOrStatus?.match_status;
    if (s === 'matched') return { text: '自动匹配', tone: 'ok' };
    if (s === 'manual') return { text: '指定映射', tone: 'accent' };
    if (s === 'pending') return { text: '待确认', tone: 'warn' };
    return { text: '未收录', tone: 'muted' };
  };

  function StatusBadge({ status, hasOverrides = false, compact = false }) {
    const meta = statusMeta(status, hasOverrides);
    const tones = {
      ok: {
        bg: 'color-mix(in oklab, var(--primary) 13%, transparent)',
        fg: 'var(--primary)',
        bd: 'color-mix(in oklab, var(--primary) 30%, transparent)',
        dot: 'var(--primary)',
      },
      accent: {
        bg: 'color-mix(in oklab, #2563eb 12%, transparent)',
        fg: 'color-mix(in oklab, #2563eb 78%, var(--card-foreground))',
        bd: 'color-mix(in oklab, #2563eb 28%, transparent)',
        dot: '#3b82f6',
      },
      warn: {
        bg: 'color-mix(in oklab, #d97706 14%, transparent)',
        fg: 'color-mix(in oklab, #b45309 82%, var(--card-foreground))',
        bd: 'color-mix(in oklab, #d97706 32%, transparent)',
        dot: '#d97706',
      },
      muted: {
        bg: 'color-mix(in oklab, var(--muted) 80%, transparent)',
        fg: 'var(--muted-foreground)',
        bd: 'var(--border)',
        dot: 'var(--muted-foreground)',
      },
    }[meta.tone];
    return h(
      'span',
      {
        className: compact ? 'octo-mc-status-badge' : undefined,
        title: `匹配状态：${meta.text}`,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: compact ? 4 : 5,
          padding: compact ? '1px 6px' : '2px 8px',
          borderRadius: 999,
          fontSize: compact ? 10.5 : 11.5,
          fontWeight: 500,
          lineHeight: compact ? 1.35 : 1.4,
          whiteSpace: 'nowrap',
          flexShrink: 0,
          background: tones.bg,
          color: tones.fg,
          border: '1px solid ' + tones.bd,
        },
      },
      h('span', {
        'aria-hidden': 'true',
        className: compact ? 'octo-mc-status-dot' : undefined,
        style: { width: compact ? 5 : 6, height: compact ? 5 : 6, borderRadius: 999, background: tones.dot, flexShrink: 0 },
      }),
      h('span', { className: compact ? 'octo-mc-status-text' : undefined }, meta.text),
    );
  }

  function EffortChips({ efforts, defaultEffort, twoRows = false }) {
    if (efforts === undefined) {
      return h('span', { style: { fontSize: 12, color: colors.muted, whiteSpace: 'nowrap' } }, '默认透传');
    }
    if (!Array.isArray(efforts) || efforts.length === 0) {
      return h(
        'span',
        {
          style: {
            display: 'inline-block',
            padding: '1px 7px',
            borderRadius: 6,
            fontSize: 11,
            whiteSpace: 'nowrap',
            color: colors.muted,
            background: 'color-mix(in oklab, var(--muted) 70%, transparent)',
          },
        },
        '无推理',
      );
    }
    const renderChip = (lv) => {
      const isDefault = defaultEffort === lv;
      return h(
        'span',
        {
          key: lv,
          title: isDefault ? `默认推理等级：${lv}` : undefined,
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            padding: twoRows ? '0.5px 5.5px' : '1px 6px',
            borderRadius: 6,
            fontSize: twoRows ? 10.5 : 11,
            fontFamily: 'var(--font-mono, monospace)',
            lineHeight: twoRows ? 1.42 : 1.45,
            whiteSpace: 'nowrap',
            flexShrink: 0,
            background: isDefault
              ? 'color-mix(in oklab, var(--primary) 16%, transparent)'
              : 'color-mix(in oklab, var(--muted) 78%, transparent)',
            color: isDefault ? colors.primary : colors.fg,
            border: isDefault
              ? '1px solid color-mix(in oklab, var(--primary) 36%, transparent)'
              : '1px solid color-mix(in oklab, var(--border) 75%, transparent)',
            fontWeight: isDefault ? 600 : 400,
          },
        },
        lv,
      );
    };
    if (!twoRows) {
      return h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' } },
        efforts.map(renderChip),
      );
    }
    const cap = 6;
    let shown = efforts;
    let hiddenCount = 0;
    if (efforts.length > cap) {
      shown = efforts.slice(0, cap - 1);
      if (defaultEffort && efforts.includes(defaultEffort) && !shown.includes(defaultEffort)) {
        shown = [...shown.slice(0, cap - 2), defaultEffort];
      }
      hiddenCount = efforts.length - shown.length;
    }
    if (shown.length <= 3 && hiddenCount === 0) {
      return h(
        'div',
        { style: { display: 'flex', flexWrap: 'nowrap', gap: 3.5, alignItems: 'center' } },
        shown.map(renderChip),
      );
    }
    const firstCount = Math.min(3, Math.ceil((shown.length + (hiddenCount > 0 ? 1 : 0)) / 2));
    const row1 = shown.slice(0, firstCount);
    const row2 = shown.slice(firstCount);
    return h(
      'div',
      {
        title: hiddenCount > 0 ? `支持推理等级：${efforts.join(' / ')}` : undefined,
        style: { display: 'flex', flexDirection: 'column', gap: 3.5, alignItems: 'flex-start' },
      },
      h('div', { style: { display: 'flex', flexWrap: 'nowrap', gap: 3.5, alignItems: 'center' } }, row1.map(renderChip)),
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'nowrap', gap: 3.5, alignItems: 'center' } },
        row2.map(renderChip),
        hiddenCount > 0
          ? h(
              'span',
              {
                style: {
                  display: 'inline-flex',
                  alignItems: 'center',
                  padding: '0.5px 5px',
                  borderRadius: 6,
                  fontSize: 10.5,
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1.42,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  color: colors.muted,
                  background: 'color-mix(in oklab, var(--muted) 55%, transparent)',
                  border: '1px dashed color-mix(in oklab, var(--border) 80%, transparent)',
                },
              },
              `+${hiddenCount}`,
            )
          : null,
      ),
    );
  }

  const dataCache = new Map();
  const inflightMap = new Map();
  const CACHE_TTL_MS = {
    '/api/v1/model/configs': 30_000,
    '/api/v1/model/catalog': 300_000,
  };
  function ttlForPath(path) {
    return CACHE_TTL_MS[path] ?? 15_000;
  }
  function invalidateDataCache(prefix = '/api/v1/model/') {
    for (const key of dataCache.keys()) {
      if (!prefix || key.startsWith(prefix)) dataCache.delete(key);
    }
  }
  function prefetchData(path, ttlMs = ttlForPath(path), force = false) {
    const entry = dataCache.get(path);
    let pending = !force ? inflightMap.get(path) : null;
    if (pending) return pending;
    if (!force && entry && Date.now() - entry.at < ttlMs) return Promise.resolve(entry.data);
    if (!pending) {
      pending = Promise.resolve()
        .then(() => api(path))
        .then((data) => {
          const cached = dataCache.get(path);
          const signature = JSON.stringify(data);
          const stable = cached && signature === cached.signature ? cached.data : data;
          // A manual refresh supersedes an older automatic request.
          if (inflightMap.get(path) === pending) dataCache.set(path, { data: stable, signature, at: Date.now() });
          return stable;
        })
        .finally(() => {
          if (inflightMap.get(path) === pending) inflightMap.delete(path);
        });
      inflightMap.set(path, pending);
    }
    return pending;
  }

  const notify = () => {
    invalidateDataCache('/api/v1/model/config');
    queryClient()?.invalidateQueries?.({ queryKey: ['models'] });
  };

  function emitNotice(kind, text, setLocal) {
    if (toast && typeof toast[kind] === 'function') {
      toast[kind](text);
      setLocal?.('');
    } else {
      setLocal?.(text);
    }
  }

  function Button({ children, onClick, disabled, title, variant = 'default', size = 'md', style, className = '', ...props }) {
    const classes = [
      'octo-mc-btn',
      variant === 'primary' ? 'octo-mc-btn-primary' : variant === 'danger' ? 'octo-mc-btn-danger' : '',
      size === 'sm' ? 'octo-mc-btn-sm' : size === 'xs' ? 'octo-mc-btn-xs' : '',
      className,
    ]
      .filter(Boolean)
      .join(' ');
    return h('button', { type: 'button', ...props, title, disabled, onClick, className: classes, style }, children);
  }

  function useData(path, active = true) {
    const [state, set] = React.useState(() => {
      const cached = dataCache.get(path);
      return cached ? { loading: false, data: cached.data, error: '' } : { loading: true, data: null, error: '' };
    });
    const generation = React.useRef(0);
    const fetchNow = React.useCallback(
      async (force = false, silent = false) => {
        const id = ++generation.current;
        if (!silent) set((prev) => prev.loading ? prev : { ...prev, loading: true });
        try {
          const data = await prefetchData(path, silent ? 0 : ttlForPath(path), force);
          if (id === generation.current) set((prev) =>
            !prev.loading && prev.data === data && !prev.error ? prev : { loading: false, data, error: '' });
          return data;
        } catch (e) {
          if (id === generation.current) set((prev) => ({ loading: false, data: prev.data, error: e.message }));
          throw e;
        }
      },
      [path],
    );
    React.useEffect(() => {
      const cached = dataCache.get(path);
      if (cached) set((prev) =>
        !prev.loading && prev.data === cached.data && !prev.error ? prev : { loading: false, data: cached.data, error: '' });
      // Only the list revalidates on return; detail refreshes must not reset unsaved edits.
      const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
      const revalidate = path === '/api/v1/model/configs';
      if (active && visible && (revalidate || !cached || Date.now() - cached.at >= ttlForPath(path))) {
        void fetchNow(false, Boolean(revalidate && cached)).catch(() => {});
      }
      return () => { generation.current++; };
    }, [path, fetchNow, active]);
    React.useEffect(() => {
      if (!active || path !== '/api/v1/model/configs' || typeof document === 'undefined') return;
      const resume = () => {
        if (document.visibilityState !== 'hidden') void fetchNow(false, true).catch(() => {});
      };
      document.addEventListener('visibilitychange', resume);
      return () => document.removeEventListener('visibilitychange', resume);
    }, [path, fetchNow, active]);
    const reload = React.useCallback(() => fetchNow(true).catch(() => null), [fetchNow]);
    return { ...state, reload };
  }

  function cleanSourceLabel(src) {
    if (!src) return '未记录来源';
    if (src.includes('标准规格聚合')) return '第三方规格聚合（models.dev）';
    if (src.includes('models.dev')) return '第三方目录（models.dev）';
    if (src.startsWith('https://aistudio.google.com/docs/') || src.startsWith('https://ai.google.dev/') || src.startsWith('https://docs.cloud.google.com/')) return 'Google 官方文档';
    if (src.includes('developers.openai.com')) return 'OpenAI 官方文档';
    return src;
  }

  function Field({ id, config, overrides, setOverrides, onError }) {
    const custom = Object.hasOwn(overrides, id);
    const value = overrides[id];
    const isNumber = ['contextWindow', 'maxInputTokens', 'maxOutputTokens', 'maxOutputTokensNonStreaming', 'defaultMaxTokens'].includes(id);
    const update = (v) => setOverrides((prev) => ({ ...prev, [id]: v }));
    const reset = () =>
      setOverrides((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    let control;
    if (isNumber) {
      control = h('input', {
        type: 'number',
        min: 1,
        step: 1,
        value: custom ? value : '',
        placeholder: config.automatic[id] !== undefined ? `自动：${format(config.automatic[id])}` : '留空跟随自动值',
        className: 'octo-mc-input',
        style: { fontVariantNumeric: 'tabular-nums' },
        onChange: (e) => (e.target.value === '' ? reset() : update(Number(e.target.value))),
      });
    } else if (id === 'reasoningEfforts') {
      control = h(EffortsInput, { value: custom ? value : [], placeholder: config.automatic.reasoningEfforts?.length ? `自动：${config.automatic.reasoningEfforts.join(', ')}` : '如 off, low, medium, high, max', onChange: update });
    } else if (id === 'defaultEffort') {
      control = h(
        'select',
        {
          className: 'octo-mc-input octo-mc-select',
          value: custom ? (value ?? '__server') : '__auto',
          onChange: (e) =>
            e.target.value === '__auto' ? reset() : update(e.target.value === '__server' ? null : e.target.value),
        },
        h('option', { value: '__auto' }, '使用自动值（' + format(config.automatic.defaultEffort) + '）'),
        h('option', { value: '__server' }, '跟随服务端默认'),
        [...new Set([...(overrides.reasoningEfforts ?? config.effective.reasoningEfforts ?? []), ...(value ? [value] : [])])].map(
          (v) => h('option', { key: v, value: v }, v),
        ),
      );
    } else if (id === 'thinkingMode') {
      control = h(
        'select',
        {
          className: 'octo-mc-input octo-mc-select',
          value: custom ? value : '__auto',
          onChange: (e) => (e.target.value === '__auto' ? reset() : update(e.target.value)),
        },
        h('option', { value: '__auto' }, '使用自动模式' + (config.automatic.thinkingMode ? `（${modes[config.automatic.thinkingMode] || config.automatic.thinkingMode}）` : '')),
        Object.entries(modes).map(([k, v]) => h('option', { value: k, key: k }, v)),
      );
    } else {
      control = h(MapInput, { value: custom ? value : {}, onChange: update, onError });
    }
    const autoMeta = config.automatic_sources?.[id];
    const autoSrc = autoMeta?.source;
    let sourceLink = null;
    try { const u = new URL(autoSrc); if (u.protocol === 'https:') sourceLink = u.href; } catch {};
    return h(
      'div',
      {
        className: 'octo-mc-field-grid',
        style: {
          display: 'grid',
          gridTemplateColumns: 'minmax(170px, 1fr) minmax(200px, 1.25fr)',
          gap: 14,
          padding: '12px 0',
          borderBottom: '1px solid color-mix(in oklab, var(--border) 70%, transparent)',
          alignItems: 'start',
        },
      },
      h(
        'div',
        null,
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
          h('label', { htmlFor: 'mc-' + id, style: { fontSize: 13, fontWeight: 600 } }, label[id]),
          custom
            ? h(
                'span',
                {
                  style: {
                    fontSize: 10.5,
                    padding: '1px 6px',
                    borderRadius: 999,
                    background: 'color-mix(in oklab, var(--primary) 14%, transparent)',
                    color: colors.primary,
                    fontWeight: 600,
                  },
                },
                '手动',
              )
            : null,
        ),
        h(
          'div',
          { style: { fontSize: 11.5, color: colors.muted, marginTop: 4, overflowWrap: 'anywhere', lineHeight: 1.45 } },
          '生效：',
          h('strong', { style: { color: colors.fg, fontWeight: 500 } }, id === 'thinkingMode' && config.effective[id] ? (modes[config.effective[id]] || config.effective[id]) : format(config.effective[id])),
          config.automatic[id] !== undefined && custom ? ` · 自动：${format(config.automatic[id])}` : '',
        ),
        autoSrc
          ? h(
              'div',
              { style: { fontSize: 11, color: colors.muted, marginTop: 2, opacity: 0.85, overflowWrap: 'anywhere' } },
              sourceLink ? h('a', { href: sourceLink, target: '_blank', rel: 'noopener noreferrer', style: { color: 'inherit', textDecoration: 'underline' } }, cleanSourceLabel(autoSrc)) : cleanSourceLabel(autoSrc),
              autoMeta?.updated_at ? ' · 校验于 ' + new Date(autoMeta.updated_at).toLocaleString() : '',
            )
          : null,
      ),
      h(
        'div',
        null,
        React.cloneElement(control, { id: 'mc-' + id, 'aria-label': label[id] }),
        h(
          'div',
          { style: { display: 'flex', gap: 6, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' } },
          custom ? h(Button, { onClick: reset, size: 'xs' }, '恢复自动') : null,
          id === 'reasoningEfforts'
            ? h(Button, { onClick: () => update([]), size: 'xs' }, '设为不支持推理')
            : null,
        ),
      ),
    );
  }

  function EffortsInput({ value, onChange, id, placeholder }) {
    const [text, setText] = React.useState(value.join(', '));
    const last = React.useRef(JSON.stringify(value));
    React.useEffect(() => {
      const next = JSON.stringify(value);
      if (next !== last.current) {
        last.current = next;
        setText(value.join(', '));
      }
    }, [JSON.stringify(value)]);
    return h('input', {
      id,
      'aria-label': label.reasoningEfforts,
      className: 'octo-mc-input',
      value: text,
      placeholder: placeholder || '如 off, low, medium, high, xhigh, max',
      onChange: (e) => {
        const rawText = e.target.value;
        setText(rawText);
        const values = rawText.split(/[\s,，]+/).filter(Boolean);
        last.current = JSON.stringify(values);
        onChange(values);
      },
    });
  }

  function MapInput({ value, onChange, onError, id }) {
    const [text, set] = React.useState(JSON.stringify(value));
    const [error, setError] = React.useState('');
    React.useEffect(() => {
      set(JSON.stringify(value));
      setError('');
      onError?.('');
    }, [JSON.stringify(value)]);
    return h(
      'div',
      null,
      h('textarea', {
        id,
        className: 'octo-mc-input',
        style: { fontFamily: 'var(--font-mono, monospace)', height: 64, resize: 'vertical' },
        value: text,
        'aria-label': '等级映射 JSON',
        onChange: (e) => {
          set(e.target.value);
          try {
            const v = JSON.parse(e.target.value);
            if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error();
            onChange(v);
            setError('');
            onError?.('');
          } catch {
            const message = '请输入有效的 JSON 对象，保存前需修正';
            setError(message);
            onError?.(message);
          }
        },
      }),
      error && h('p', { role: 'alert', style: { color: colors.danger, fontSize: 11.5, marginTop: 4 } }, error),
      h('p', { style: { fontSize: 11, color: colors.muted, marginTop: 4 } }, '例如 {"off":null,"high":16384}；数字用于预算模式。'),
    );
  }

  function Drawer({ name, channelId = 0, onClose, onSaved }) {
    const [scope, setScope] = React.useState(channelId);
    const [dirty, setDirty] = React.useState(false);
    const [overrides, setOverrides] = React.useState({});
    const [official, setOfficial] = React.useState('');
    const [search, setSearch] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');
    const [message, setMessage] = React.useState('');
    const [mapError, setMapError] = React.useState('');
    const state = useData('/api/v1/model/config?name=' + encodeURIComponent(name) + '&channel_id=' + scope);
    const catalog = useData('/api/v1/model/catalog');
    const ref = React.useRef(null);
    const previousFocus = React.useRef(null);

    React.useEffect(() => {
      if (state.data) {
        setMapError('');
        setOverrides(state.data.overrides);
        setOfficial(state.data.match_status === 'manual' ? state.data.official_model || '' : '');
        setDirty(false);
      }
    }, [state.data]);

    const close = () => {
      if (busy) return;
      if (dirty && !window.confirm('有尚未保存的模型参数，确定放弃修改？')) return;
      onClose();
    };

    React.useEffect(() => {
      previousFocus.current = portal().activeElement || document.activeElement;
      ref.current?.querySelector('button')?.focus();
      return () => previousFocus.current?.focus?.();
    }, []);

    const update = (fn) => {
      setDirty(true);
      setOverrides(fn);
    };

    const save = async () => {
      if (mapError) {
        setError(mapError);
        return;
      }
      if (!state.data || state.data.channel_id !== scope) return;
      setBusy(true);
      setError('');
      try {
        await api('/api/v1/model/config', {
          method: 'POST',
          body: { name, channel_id: scope, official_model: official || null, overrides },
        });
        notify();
        await state.reload();
        setDirty(false);
        onSaved?.();
        emitNotice('success', '模型参数已保存', setMessage);
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    };

    const changeScope = (id) => {
      if (dirty && !window.confirm('切换范围将放弃尚未保存的修改，继续？')) return;
      setScope(Number(id));
      setMapError('');
      setDirty(false);
      setError('');
      setMessage('');
    };

    const discover = async () => {
      setBusy(true);
      setError('');
      try {
        await api('/api/v1/model/discover', { method: 'POST', body: { channel_id: scope } });
        notify();
        await state.reload();
        emitNotice('success', '已同步渠道返回的模型能力，手动覆盖已保留', setMessage);
        onSaved?.();
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    };

    const trap = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
      if (e.key === 'Tab') {
        const nodes = [...ref.current.querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')];
        const first = nodes[0];
        const last = nodes.at(-1);
        const active = portal().activeElement || document.activeElement;
        if (e.shiftKey && active === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };

    const data = state.data && state.data.channel_id === scope ? state.data : null;
    const filteredCatalog = (catalog.data || [])
      .filter(
        (r) =>
          `${r.provider}/${r.id} ${r.name || ''}`.toLowerCase().includes(search.toLowerCase()) ||
          `${r.provider}/${r.id}` === official,
      )
      .slice(0, 300);

    return portal().ownerDocument
      ? ReactDOMPortal(
          h(
            'div',
            {
              style: {
                position: 'absolute',
                inset: 0,
                zIndex: 80,
                background: 'rgba(0, 0, 0, 0.34)',
                backdropFilter: 'blur(3px)',
                display: 'flex',
                justifyContent: 'flex-end',
              },
              onClick: (e) => e.target === e.currentTarget && close(),
            },
            h('style', null, STYLE_CSS),
            h(
              'section',
              {
                ref,
                role: 'dialog',
                'aria-modal': true,
                'aria-label': name + ' 模型参数',
                onKeyDown: trap,
                className: 'octo-mc-drawer',
                style: {
                  width: 'min(700px, 100%)',
                  height: '100%',
                  background: colors.bg,
                  color: colors.fg,
                  borderLeft: '1px solid ' + colors.border,
                  boxShadow: '-12px 0 36px rgba(0, 0, 0, 0.16)',
                  display: 'flex',
                  flexDirection: 'column',
                  fontFamily: 'inherit',
                },
              },
              h(
                'header',
                {
                  style: {
                    padding: '16px 22px',
                    borderBottom: '1px solid ' + colors.border,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                  },
                },
                h(BrandAvatar, { name, officialModel: data?.official_model, size: 36 }),
                h(
                  'div',
                  { style: { flex: 1, minWidth: 0 } },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h('h2', { style: { fontSize: 17, fontWeight: 700, overflowWrap: 'anywhere', lineHeight: 1.25 } }, name),
                    data ? h(StatusBadge, { status: data.match_status, hasOverrides: Object.keys(overrides).length > 0 }) : null,
                  ),
                  h(
                    'p',
                    { style: { fontSize: 12, color: colors.muted, marginTop: 3 } },
                    data?.official_model ? `标准映射：${data.official_model}` : '模型参数 · 自动发现与手动覆盖',
                  ),
                ),
                h(
                  Button,
                  { disabled: busy, onClick: close, size: 'sm', 'aria-label': '关闭模型参数' },
                  h(SvgIcon, { d: ICONS.close, size: 13 }),
                  '关闭',
                ),
              ),
              h(
                'div',
                {
                  inert: busy,
                  className: 'octo-mc-scroll',
                  style: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 22px' },
                },
                h(
                  'div',
                  {
                    style: {
                      padding: '12px 14px',
                      borderRadius: 14,
                      background: 'color-mix(in oklab, var(--muted) 55%, var(--card))',
                      border: '1px solid color-mix(in oklab, var(--border) 80%, transparent)',
                      marginBottom: 16,
                    },
                  },
                  h(
                    'div',
                    { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
                    h('label', { htmlFor: 'mc-scope-select', style: { fontSize: 12.5, fontWeight: 600 } }, '配置生效范围'),
                    scope
                      ? h(
                          Button,
                          { disabled: busy || dirty, onClick: discover, size: 'xs' },
                          h(SvgIcon, { d: ICONS.refresh, size: 12 }),
                          '从当前渠道同步能力',
                        )
                      : null,
                  ),
                  h(
                    'select',
                    {
                      id: 'mc-scope-select',
                      disabled: busy,
                      className: 'octo-mc-input octo-mc-select',
                      style: { marginTop: 8 },
                      value: scope,
                      onChange: (e) => changeScope(e.target.value),
                    },
                    h('option', { value: 0 }, '模型通用配置（所有渠道共享）'),
                    (data?.channels || []).map((c) => h('option', { key: c.id, value: c.id }, '仅渠道 · ' + c.name)),
                  ),
                  h(
                    'p',
                    { style: { fontSize: 11.5, color: colors.muted, marginTop: 6 } },
                    scope
                      ? '优先级：当前渠道手动覆盖 ＞ 模型通用配置 ＞ 渠道接口返回值 ＞ 官方文档已验证字段 ＞ 第三方目录。'
                      : '通用配置按模型名称生效；如需针对单个上游限制参数，可在上方切换具体渠道。',
                  ),
                ),
                state.loading && !data ? h('p', { role: 'status', style: { fontSize: 13, color: colors.muted } }, '正在读取模型参数…') : null,
                state.error
                  ? h(
                      'div',
                      {
                        role: 'alert',
                        style: {
                          padding: '10px 12px',
                          borderRadius: 12,
                          border: '1px solid color-mix(in oklab, var(--destructive) 35%, var(--border))',
                          color: colors.danger,
                          fontSize: 12.5,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        },
                      },
                      h('span', null, state.error),
                      h(Button, { onClick: state.reload, size: 'xs' }, '重试'),
                    )
                  : null,
                data
                  ? h(
                      React.Fragment,
                      null,
                      h(
                        'div',
                        {
                          style: {
                            padding: '12px 14px',
                            borderRadius: 14,
                            border: '1px solid ' + colors.border,
                            marginBottom: 18,
                          },
                        },
                        h(
                          'div',
                          { style: { display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' } },
                          h('h3', { style: { fontSize: 13.5, fontWeight: 600 } }, '对应标准规格模型'),
                          data.official_name
                            ? h('span', { style: { fontSize: 11.5, color: colors.muted } }, data.official_name)
                            : null,
                        ),
                        data.candidates?.length > 0 && (data.match_status === 'pending' || !official)
                          ? h(
                              'div',
                              { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 } },
                              data.candidates.slice(0, 6).map((cand) =>
                                h(
                                  Button,
                                  {
                                    key: cand.key,
                                    size: 'xs',
                                    variant: official === cand.key ? 'primary' : 'default',
                                    onClick: () => {
                                      setOfficial(cand.key);
                                      setDirty(true);
                                    },
                                  },
                                  cand.key,
                                ),
                              ),
                            )
                          : null,
                        h(
                          'div',
                          { style: { display: 'grid', gridTemplateColumns: 'minmax(140px, 0.85fr) minmax(180px, 1.15fr)', gap: 8, marginTop: 8 } },
                          h('input', {
                            className: 'octo-mc-input',
                            placeholder: '筛选厂商或模型 ID…',
                            value: search,
                            onChange: (e) => setSearch(e.target.value),
                            'aria-label': '搜索官方模型',
                          }),
                          h(
                            'select',
                            {
                              'aria-label': '对应目录模型',
                              className: 'octo-mc-input octo-mc-select',
                              value: official,
                              onChange: (e) => {
                                setOfficial(e.target.value);
                                setDirty(true);
                              },
                            },
                            h(
                              'option',
                              { value: '' },
                              '自动匹配' + (data.official_model && data.match_status !== 'manual' ? ' · ' + data.official_model : ''),
                            ),
                            filteredCatalog.map((r) =>
                              h('option', { key: r.provider + '/' + r.id, value: r.provider + '/' + r.id }, `${r.provider}/${r.id}`),
                            ),
                          ),
                        ),
                        !catalog.data?.length
                          ? h('p', { style: { fontSize: 11.5, color: colors.muted, marginTop: 6 } }, '本地规格目录为空，可在模型页点击「同步规格与价格」拉取最新数据。')
                          : null,
                        data.match_status === 'pending' && !official
                          ? h(
                              'p',
                              { style: { fontSize: 11.5, color: '#b45309', marginTop: 6 } },
                              '存在多个同名候选，请点击上方候选标签或在下拉框中指定准确规格。',
                            )
                          : null,
                        official && official !== data.official_model
                          ? h('p', { style: { fontSize: 11.5, color: colors.primary, marginTop: 6 } }, '保存后将按新选定的标准模型重新计算自动规格。')
                          : null,
                      ),
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 4 } },
                        h('h3', { style: { fontSize: 13.5, fontWeight: 600 } }, '能力上限与请求默认值'),
                        h('span', { style: { fontSize: 11.5, color: colors.muted } }, '留空即自动继承标准规格'),
                      ),
                      Object.keys(label).map((id) =>
                        h(Field, { key: id, id, config: data, overrides, setOverrides: update, onError: setMapError }),
                      ),
                      (data.warnings || []).map((w, i) =>
                        h('p', { key: i, role: 'status', style: { marginTop: 8, fontSize: 12, color: '#b45309' } }, w),
                      ),
                      h(
                        'p',
                        { style: { fontSize: 11, color: colors.muted, marginTop: 14 } },
                        '最近更新：',
                        data.updated_at ? new Date(data.updated_at).toLocaleString() : '尚未手动保存',
                      ),
                    )
                  : null,
                error ? h('p', { role: 'alert', style: { color: colors.danger, fontSize: 12.5, marginTop: 10 } }, error) : null,
                message ? h('p', { role: 'status', style: { color: colors.primary, fontSize: 12.5, marginTop: 10 } }, message) : null,
              ),
              h(
                'footer',
                {
                  style: {
                    padding: '12px 22px',
                    borderTop: '1px solid ' + colors.border,
                    display: 'flex',
                    gap: 8,
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  },
                },
                h(
                  Button,
                  {
                    onClick: () => {
                      setOverrides({});
                      setMapError('');
                      setOfficial('');
                      setDirty(true);
                    },
                    disabled: busy || !data || (Object.keys(overrides).length === 0 && !official),
                    size: 'sm',
                  },
                  '全部恢复自动',
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: 8 } },
                  h(Button, { onClick: close, disabled: busy, size: 'sm' }, '取消'),
                  h(
                    Button,
                    {
                      onClick: save,
                      disabled: busy || !data || !dirty || !!mapError,
                      variant: 'primary',
                      size: 'sm',
                    },
                    busy ? '保存中…' : '保存配置',
                  ),
                ),
              ),
            ),
          ),
          portal(),
        )
      : null;
  }

  let ReactDOMPortal;
  function configurePortal(fn) {
    ReactDOMPortal = fn;
  }

  function Styles() { return h('style', null, STYLE_CSS); }

  function OpenButton({ name, channelId = 0, ensureSaved, includeStyles = true }) {
    const [open, setOpen] = React.useState(false);
    const [id, setId] = React.useState(channelId);
    const [error, setError] = React.useState('');
    return h(
      React.Fragment,
      null,
      includeStyles ? h(Styles) : null,
      h(
        Button,
        {
          title: '设置 ' + name + ' 的模型参数',
          size: 'xs',
          onClick: async () => {
            try {
              const saved = ensureSaved ? await ensureSaved() : channelId;
              if (ensureSaved && !saved) throw Error('请先保存渠道名称和凭据');
              setId(saved || 0);
              setOpen(true);
            } catch (e) {
              setError(e.message);
            }
          },
        },
        h(SvgIcon, { d: ICONS.sliders, size: 12 }),
        '参数',
      ),
      error ? h('span', { role: 'alert', style: { fontSize: 11, color: colors.danger } }, error) : null,
      open ? h(Drawer, { name, channelId: id, onClose: () => setOpen(false) }) : null,
    );
  }

  function ModalDialog({ title, subtitle, onClose, children }) {
    if (!portal().ownerDocument || !ReactDOMPortal) return null;
    return ReactDOMPortal(
      h(
        'div',
        {
          style: {
            position: 'absolute',
            inset: 0,
            zIndex: 85,
            background: 'rgba(0, 0, 0, 0.34)',
            backdropFilter: 'blur(3px)',
            display: 'grid',
            placeItems: 'center',
            padding: 16,
          },
          onClick: (e) => e.target === e.currentTarget && onClose(),
          onKeyDown: (e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              onClose();
            }
          },
        },
        h('style', null, STYLE_CSS),
        h(
          'div',
          {
            role: 'dialog',
            'aria-modal': true,
            'aria-label': title,
            className: 'octo-mc-dialog',
            style: {
              width: 'min(440px, 100%)',
              padding: '20px 22px',
              borderRadius: 22,
              border: '1px solid ' + colors.border,
              background: colors.bg,
              color: colors.fg,
              boxShadow: '0 18px 48px rgba(0, 0, 0, 0.18)',
            },
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'start', justifyContent: 'space-between', gap: 12, marginBottom: 14 } },
            h(
              'div',
              { style: { minWidth: 0 } },
              h('h3', { style: { fontSize: 16, fontWeight: 700, overflowWrap: 'anywhere' } }, title),
              subtitle ? h('p', { style: { fontSize: 12, color: colors.muted, marginTop: 3 } }, subtitle) : null,
            ),
            h(Button, { onClick: onClose, size: 'xs', 'aria-label': '关闭弹窗' }, h(SvgIcon, { d: ICONS.close, size: 12 })),
          ),
          children,
        ),
      ),
      portal(),
    );
  }

  function Page({ search = '', filter = 'all', sort = 'asc', layout = 'list', active = true }) {
    const state = useData('/api/v1/model/configs', active);
    const [selected, setSelectedState] = React.useState(new Set());
    const [statusTab, setStatusTabState] = React.useState('all');
    const [editing, setEditingState] = React.useState(null);
    const [busy, setBusyState] = React.useState(false);
    const [message, setMessageState] = React.useState('');
    const [error, setErrorState] = React.useState('');
    const [price, setPriceState] = React.useState(null);
    const [creating, setCreatingState] = React.useState(false);
    const [draft, setDraftState] = React.useState({ name: '', input: '', output: '', cache_read: '', cache_write: '' });

    const pageSession = React.useRef({ active, token: {} });
    if (pageSession.current.active !== active) pageSession.current = { active, token: {} };
    const sessionToken = pageSession.current.token;
    const currentSetter = setter => value => {
      if (pageSession.current.token === sessionToken) setter(value);
    };
    const setSelected = currentSetter(setSelectedState);
    const setStatusTab = currentSetter(setStatusTabState);
    const setEditing = currentSetter(setEditingState);
    const setBusy = currentSetter(setBusyState);
    const setMessage = currentSetter(setMessageState);
    const setError = currentSetter(setErrorState);
    const setPrice = currentSetter(setPriceState);
    const setCreating = currentSetter(setCreatingState);
    const setDraft = currentSetter(setDraftState);
    const listCache = React.useRef(null);

    React.useEffect(() => {
      if (active) return;
      setBusy(false);
      setSelected(previous => previous.size ? new Set() : previous);
      setStatusTab('all');
      setEditing(null);
      setPrice(null);
      setCreating(false);
      setMessage('');
      setError('');
      setDraft(previous => Object.values(previous).some(Boolean) ? { name: '', input: '', output: '', cache_read: '', cache_write: '' } : previous);
    }, [active]);

    const allRows = state.data || [];
    const counts = {
      all: allRows.length,
      matched: allRows.filter((r) => r.match_status === 'matched' || r.match_status === 'manual').length,
      attention: allRows.filter((r) => r.match_status === 'pending' || r.match_status === 'unknown').length,
      custom: allRows.filter((r) => Object.keys(r.overrides || {}).length > 0).length,
    };

    const baseFiltered = allRows.filter(
      (r) =>
        (`${r.name} ${r.official_model || ''} ${r.official_name || ''}`).toLowerCase().includes(search.toLowerCase()) &&
        (filter === 'all' || (filter === 'priced' ? hasConfiguredPrice(r.price) : !hasConfiguredPrice(r.price))),
    );

    const rows = baseFiltered
      .filter((r) => {
        if (statusTab === 'matched') return r.match_status === 'matched' || r.match_status === 'manual';
        if (statusTab === 'attention') return r.match_status === 'pending' || r.match_status === 'unknown';
        if (statusTab === 'custom') return Object.keys(r.overrides || {}).length > 0;
        return true;
      })
      .sort((a, b) => (sort === 'desc' ? -1 : 1) * a.name.localeCompare(b.name));

    const refresh = async () => {
      setBusy(true);
      setError('');
      try {
        const result = await api('/api/v1/model/catalog/refresh', { method: 'POST', body: {} });
        invalidateDataCache('/api/v1/model/');
        notify();
        await state.reload();
        const extra = result.priced ? `，并补齐 ${result.priced} 个模型的参考价格` : '';
        const official = result.official_count !== undefined ? `，官方校验 ${result.official_count} 个型号` : '';
        const warning = result.warnings?.length ? '；' + result.warnings.join('；') : '';
        emitNotice(result.warnings?.length ? 'warning' : 'success', `已同步 ${result.count} 条规格目录${official}${extra}${warning}`, setMessage);
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    };

    const match = async () => {
      const targets = selected.size > 0 ? rows.filter((r) => selected.has(r.name)) : rows.filter((r) => r.match_status !== 'manual');
      if (!targets.length) return;
      if (
        selected.size > 0 &&
        targets.some((r) => r.match_status === 'manual') &&
        !window.confirm('所选模型包含手动指定的官方映射；继续将恢复自动匹配（手动参数会保留）。')
      ) {
        return;
      }
      setBusy(true);
      setError('');
      try {
        let count = 0;
        for (const row of targets) {
          await api('/api/v1/model/config', {
            method: 'POST',
            body: { name: row.name, channel_id: 0, official_model: null, overrides: row.overrides },
          });
          count++;
        }
        notify();
        await state.reload();
        emitNotice('success', `已自动校准 ${count} 个模型的规格映射`, setMessage);
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    };

    const renderSpecsCell = (r, card = false) => {
      const ctx = r.effective.contextWindow;
      const inp = r.effective.maxInputTokens;
      const out = r.effective.maxOutputTokens;
      const outputSource = r.sources?.maxOutputTokens || r.automatic_sources?.maxOutputTokens;
      const sourceText = outputSource ? cleanSourceLabel(outputSource.source) : '';
      const modeText = r.effective.maxOutputTokensNonStreaming ? `流式 ${formatCompactTokens(out)} · 非流式 ${formatCompactTokens(Math.min(out || Infinity, r.effective.maxOutputTokensNonStreaming))}` : '';
      const specTitle = [modeText, sourceText, outputSource?.source, '点击编辑模型上下文与输出参数'].filter(Boolean).join('\n');
      if (!ctx && !inp && !out) {
        if (!card) {
          return h(
            'button',
            {
              type: 'button',
              onClick: () => setEditingState(r.name),
              title: '点击配置模型上下文与输出上限',
              style: {
                border: '1px dashed var(--border)',
                borderRadius: 8,
                padding: '3px 9px',
                background: 'transparent',
                color: colors.muted,
                fontSize: 11.5,
                cursor: 'pointer',
              },
            },
            '未设定',
          );
        }
        return h(
          'button',
          {
            type: 'button',
            className: 'octo-mc-metric-tile octo-mc-metric-btn',
            'data-empty': 'true',
            title: '点击配置模型上下文与输出上限',
            onClick: () => setEditingState(r.name),
          },
          h(
            'div',
            { className: 'octo-mc-metric-head' },
            h('span', { className: 'octo-mc-metric-title' }, h(SvgIcon, { d: ICONS.layers, size: 11.5 }), '容量规格'),
            h('span', { className: 'octo-mc-metric-edit-hint' }, h(SvgIcon, { d: ICONS.sliders, size: 10.5 })),
          ),
          h('div', { className: 'octo-mc-metric-main', style: { fontSize: 12.5, fontWeight: 500, color: colors.muted } }, '未设定规格'),
          h('div', { className: 'octo-mc-metric-sub' }, '输出跟随上游'),
        );
      }
      const primaryNum = ctx ? formatCompactTokens(ctx) : inp ? formatCompactTokens(inp) : null;
      const primaryLabel = ctx ? '上下文' : inp ? '输入' : '上下文未限';
      const subContent = out
        ? h(
            React.Fragment,
            null,
            h('span', null, '输出', h('span', { className: card ? undefined : 'octo-mc-sub-word' }, '上限')),
            h('strong', null, formatCompactTokens(out)),
          )
        : inp && ctx
          ? h(
              React.Fragment,
              null,
              h('span', null, h('span', { className: card ? undefined : 'octo-mc-sub-word' }, '最大'), '输入'),
              h('strong', null, formatCompactTokens(inp)),
            )
          : h('span', null, '输出跟随上游');

      if (!card) {
        return h(
          'button',
          {
            type: 'button',
            className: 'octo-mc-spec-inline',
            title: specTitle,
            onClick: () => setEditingState(r.name),
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'baseline', gap: 4, fontSize: 13, fontWeight: 650, color: colors.fg } },
            primaryNum
              ? h(
                  React.Fragment,
                  null,
                  h('span', null, primaryNum),
                  h('span', { style: { fontSize: 11, fontWeight: 500, color: colors.muted } }, primaryLabel),
                )
              : primaryLabel,
          ),
          h('div', { className: 'octo-mc-metric-sub', style: { marginTop: 2 } }, subContent),
        );
      }

      return h(
        'button',
        {
          type: 'button',
          className: 'octo-mc-metric-tile octo-mc-metric-btn',
          title: specTitle,
          onClick: () => setEditingState(r.name),
        },
        h(
          'div',
          { className: 'octo-mc-metric-head' },
          h('span', { className: 'octo-mc-metric-title' }, h(SvgIcon, { d: ICONS.layers, size: 11.5 }), '容量规格'),
          h('span', { className: 'octo-mc-metric-edit-hint' }, h(SvgIcon, { d: ICONS.sliders, size: 10.5 })),
        ),
        h(
          'div',
          { className: 'octo-mc-metric-main' },
          primaryNum
            ? h(React.Fragment, null, h('span', null, primaryNum), h('span', { className: 'octo-mc-metric-tag' }, primaryLabel))
            : h('span', { style: { fontSize: 12.5, fontWeight: 600 } }, primaryLabel),
        ),
        h('div', { className: 'octo-mc-metric-sub' }, subContent),
      );
    };

    const renderPriceCell = (r, card = false) => {
      const priced = hasConfiguredPrice(r.price);
      const openPriceModal = () =>
        setPriceState({
          name: r.name,
          input: r.price?.input ?? 0,
          output: r.price?.output ?? 0,
          cache_read: r.price?.cache_read ?? 0,
          cache_write: r.price?.cache_write ?? 0,
          _exists: Boolean(r.price),
        });

      if (!priced) {
        if (!card) {
          return h(
            'button',
            {
              type: 'button',
              onClick: openPriceModal,
              style: {
                border: '1px dashed var(--border)',
                borderRadius: 8,
                padding: '3px 9px',
                background: 'transparent',
                color: colors.muted,
                fontSize: 11.5,
                cursor: 'pointer',
              },
            },
            '设置价格',
          );
        }
        return h(
          'button',
          {
            type: 'button',
            className: 'octo-mc-metric-tile octo-mc-metric-btn',
            'data-empty': 'true',
            title: '点击设置每百万 tokens 价格',
            onClick: openPriceModal,
          },
          h(
            'div',
            { className: 'octo-mc-metric-head' },
            h('span', { className: 'octo-mc-metric-title' }, h(SvgIcon, { d: ICONS.coin, size: 11.5 }), '计费单价'),
            h('span', { className: 'octo-mc-metric-unit' }, '$/M'),
          ),
          h('div', { className: 'octo-mc-metric-main', style: { fontSize: 12.5, fontWeight: 500, color: colors.muted } }, '设置价格'),
          h('div', { className: 'octo-mc-metric-sub' }, '未配置单价'),
        );
      }

      const p = r.price;
      const cr = Number(p.cache_read) || 0;
      const cw = Number(p.cache_write) || 0;
      const cacheNode =
        cr > 0 && cw > 0
          ? h(
              React.Fragment,
              null,
              h('span', null, '缓存', h('span', { className: card ? undefined : 'octo-mc-sub-word' }, ' 读/写')),
              h('strong', null, `${formatPriceNum(cr)} / ${formatPriceNum(cw)}`),
            )
          : cr > 0
            ? h(
                React.Fragment,
                null,
                h('span', null, '缓存', h('span', { className: card ? undefined : 'octo-mc-sub-word' }, '读取')),
                h('strong', null, `${formatPriceNum(cr)}`),
              )
            : cw > 0
              ? h(
                  React.Fragment,
                  null,
                  h('span', null, '缓存', h('span', { className: card ? undefined : 'octo-mc-sub-word' }, '写入')),
                  h('strong', null, `${formatPriceNum(cw)}`),
                )
              : h('span', null, '输入 / 输出单价');

      if (!card) {
        return h(
          'button',
          {
            type: 'button',
            className: 'octo-mc-price-inline',
            title: '点击编辑每百万 tokens 价格（入 / 出）',
            onClick: () => setPriceState({ name: r.name, ...p, _exists: true }),
          },
          h(
            'div',
            { style: { display: 'flex', alignItems: 'baseline', gap: 3.5, fontSize: 13, fontWeight: 650, color: colors.fg } },
            h('span', null, `${formatPriceNum(p.input)}`),
            h('span', { className: 'octo-mc-metric-sep' }, '/'),
            h('span', null, `${formatPriceNum(p.output)}`),
          ),
          h('div', { className: 'octo-mc-metric-sub', style: { marginTop: 2 } }, cacheNode),
        );
      }

      return h(
        'button',
        {
          type: 'button',
          className: 'octo-mc-metric-tile octo-mc-metric-btn',
          title: '点击编辑每百万 tokens 价格',
          onClick: () => setPriceState({ name: r.name, ...p, _exists: true }),
        },
        h(
          'div',
          { className: 'octo-mc-metric-head' },
          h('span', { className: 'octo-mc-metric-title' }, h(SvgIcon, { d: ICONS.coin, size: 11.5 }), '入 / 出单价'),
          h('span', { className: 'octo-mc-metric-edit-hint' }, '$/M', h(SvgIcon, { d: ICONS.edit, size: 10 })),
        ),
        h(
          'div',
          { className: 'octo-mc-metric-main' },
          h('span', null, `${formatPriceNum(p.input)}`),
          h('span', { className: 'octo-mc-metric-sep' }, '/'),
          h('span', null, `${formatPriceNum(p.output)}`),
        ),
        h('div', { className: 'octo-mc-metric-sub' }, cacheNode),
      );
    };

    const renderActions = (r, list = false) => {
      const openPrice = () =>
        setPriceState({
          name: r.name,
          input: r.price?.input ?? 0,
          output: r.price?.output ?? 0,
          cache_read: r.price?.cache_read ?? 0,
          cache_write: r.price?.cache_write ?? 0,
          _exists: Boolean(r.price),
        });
      if (list) {
        return h(
          'div',
          { className: 'octo-mc-actions-bar' },
          h(
            Button,
            {
              size: 'sm',
              className: 'octo-mc-act-compact',
              title: '编辑全局模型参数',
              'aria-label': `编辑 ${r.name} 参数`,
              onClick: () => setEditingState(r.name),
            },
            h(SvgIcon, { d: ICONS.sliders, size: 12.5 }),
            h('span', { className: 'octo-mc-act-text' }, '参数'),
          ),
          h(
            Button,
            {
              size: 'sm',
              className: 'octo-mc-icon-btn',
              title: '编辑每百万 tokens 价格',
              'aria-label': `编辑 ${r.name} 价格`,
              onClick: openPrice,
            },
            h(SvgIcon, { d: ICONS.coin, size: 13 }),
          ),
          r.channels.length > 0
            ? r.channels.length === 1
              ? h(
                  Button,
                  {
                    size: 'sm',
                    className: 'octo-mc-act-compact',
                    title: `单独覆盖「${r.channels[0].name}」渠道参数`,
                    'aria-label': `覆盖 ${r.channels[0].name} 渠道参数`,
                    onClick: () => setEditingState({ name: r.name, channelId: r.channels[0].id }),
                  },
                  h(SvgIcon, { d: ICONS.link, size: 12 }),
                  h('span', { className: 'octo-mc-act-text' }, '渠道'),
                )
              : h(
                  'span',
                  { className: 'octo-mc-ch-wrap', title: `按渠道单独覆盖参数（共 ${r.channels.length} 个渠道）` },
                  h(
                    'span',
                    { className: 'octo-mc-ch-icon-badge', 'aria-hidden': 'true' },
                    h(SvgIcon, { d: ICONS.link, size: 12 }),
                  ),
                  h(
                    'select',
                    {
                      'aria-label': '选择 ' + r.name + ' 的渠道参数',
                      value: '',
                      className: 'octo-mc-input octo-mc-select octo-mc-ch-select',
                      onChange: (e) => {
                        if (e.target.value) setEditingState({ name: r.name, channelId: Number(e.target.value) });
                      },
                    },
                    h('option', { value: '' }, `渠道 (${r.channels.length})`),
                    r.channels.map((c) => h('option', { key: c.id, value: c.id }, c.name)),
                  ),
                )
            : null,
        );
      }
      return h(
        'div',
        { style: { display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'nowrap' } },
        h(
          Button,
          { size: 'sm', onClick: () => setEditingState(r.name) },
          h(SvgIcon, { d: ICONS.sliders, size: 12.5 }),
          '参数',
        ),
        h(
          Button,
          { size: 'sm', onClick: openPrice },
          h(SvgIcon, { d: ICONS.coin, size: 12.5 }),
          '价格',
        ),
        r.channels.length > 0
          ? r.channels.length === 1
            ? h(
                Button,
                {
                  size: 'sm',
                  title: `单独覆盖「${r.channels[0].name}」渠道参数`,
                  onClick: () => setEditingState({ name: r.name, channelId: r.channels[0].id }),
                },
                '渠道覆盖',
              )
            : h(
                'select',
                {
                  'aria-label': '选择 ' + r.name + ' 的渠道参数',
                  value: '',
                  className: 'octo-mc-input octo-mc-select',
                  style: { width: 104, minHeight: 28, padding: '3px 24px 3px 8px', fontSize: 12, borderRadius: 8 },
                  onChange: (e) => {
                    if (e.target.value) setEditingState({ name: r.name, channelId: Number(e.target.value) });
                  },
                },
                h('option', { value: '' }, `渠道 (${r.channels.length})`),
                r.channels.map((c) => h('option', { key: c.id, value: c.id }, c.name)),
              )
          : null,
      );
    };

    const th = {
      textAlign: 'left',
      padding: '9px 12px',
      fontSize: 11.5,
      fontWeight: 600,
      color: colors.muted,
      whiteSpace: 'nowrap',
      borderBottom: '1px solid ' + colors.border,
      position: 'sticky',
      top: 0,
      zIndex: 2,
      background: 'color-mix(in oklab, var(--muted) 72%, var(--card))',
      backdropFilter: 'blur(6px)',
    };
    const td = {
      padding: '10px 12px',
      fontSize: 12.5,
      borderTop: '1px solid color-mix(in oklab, var(--border) 60%, transparent)',
      verticalAlign: 'middle',
    };

    const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.name));
    const tabs = [
      { id: 'all', label: '全部', count: counts.all },
      { id: 'matched', label: '已匹配', count: counts.matched },
      { id: 'attention', label: '待处理', count: counts.attention },
      { id: 'custom', label: '手动覆盖', count: counts.custom },
    ];

    return h(
      'section',
      {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          padding: '2px 2px 16px',
          color: colors.fg,
          height: '100%',
          minHeight: 0,
          overflow: 'hidden',
        },
      },
      h('style', null, STYLE_CSS),
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            padding: '8px 12px',
            borderRadius: 18,
            border: '1px solid ' + colors.border,
            background: colors.bg,
            flexShrink: 0,
          },
        },
        h(
          'div',
          {
            role: 'group',
            'aria-label': '模型匹配状态筛选',
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              gap: 2,
              padding: 3,
              borderRadius: 999,
              background: 'color-mix(in oklab, var(--muted) 70%, transparent)',
              flexWrap: 'wrap',
            },
          },
          tabs.map((tab) =>
            h(
              'button',
              {
                key: tab.id,
                type: 'button',
                className: 'octo-mc-pill-tab',
                'aria-pressed': statusTab === tab.id,
                onClick: () => setStatusTab(tab.id),
              },
              tab.label,
              h(
                'span',
                {
                  style: {
                    fontSize: 11,
                    fontVariantNumeric: 'tabular-nums',
                    opacity: statusTab === tab.id ? 0.9 : 0.65,
                  },
                },
                tab.count,
              ),
            ),
          ),
        ),
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginLeft: 'auto' } },
          h(
            Button,
            { onClick: () => setCreating(true), size: 'sm' },
            h(SvgIcon, { d: ICONS.plus, size: 13 }),
            '添加模型',
          ),
          h(
            Button,
            { disabled: busy, onClick: state.reload, size: 'sm', title: '重新读取当前模型配置列表' },
            h(SvgIcon, { d: ICONS.refresh, size: 13 }),
            '刷新',
          ),
          selected.size > 0
            ? h(
                Button,
                { disabled: busy, onClick: match, size: 'sm' },
                h(SvgIcon, { d: ICONS.spark, size: 13 }),
                `重配所选 (${selected.size})`,
              )
            : counts.attention > 0
              ? h(
                  Button,
                  { disabled: busy, onClick: match, size: 'sm', title: '对当前列表模型重新执行自动匹配' },
                  h(SvgIcon, { d: ICONS.spark, size: 13 }),
                  '自动校准',
                )
              : null,
          h(
            Button,
            { disabled: busy, onClick: refresh, variant: 'primary', size: 'sm' },
            h(SvgIcon, { d: ICONS.catalog, size: 13 }),
            busy ? '正在同步…' : '同步规格与价格',
          ),
        ),
      ),
      error || state.error
        ? h(
            'div',
            {
              role: 'alert',
              style: {
                padding: '9px 14px',
                borderRadius: 14,
                border: '1px solid color-mix(in oklab, var(--destructive) 35%, var(--border))',
                background: 'color-mix(in oklab, var(--destructive) 8%, var(--card))',
                color: colors.danger,
                fontSize: 12.5,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexShrink: 0,
              },
            },
            h('span', null, error || state.error),
            h(Button, { onClick: state.reload, size: 'xs' }, '重试'),
          )
        : null,
      message
        ? h(
            'p',
            {
              role: 'status',
              style: {
                padding: '8px 14px',
                borderRadius: 12,
                background: 'color-mix(in oklab, var(--primary) 10%, var(--card))',
                border: '1px solid color-mix(in oklab, var(--primary) 26%, var(--border))',
                color: colors.primary,
                fontSize: 12,
                flexShrink: 0,
              },
            },
            message,
          )
        : null,
      state.loading && !state.data
        ? h(
            'div',
            {
              role: 'status',
              style: {
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: colors.muted,
                fontSize: 13,
              },
            },
            '正在加载模型规格与计费配置…',
          )
        : !rows.length
          ? h(
              'div',
              {
                style: {
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  padding: 32,
                  borderRadius: 20,
                  border: '1px solid ' + colors.border,
                  background: colors.bg,
                  color: colors.muted,
                  textAlign: 'center',
                },
              },
              h('p', { style: { fontSize: 13.5, fontWeight: 500, color: colors.fg } }, allRows.length ? '当前筛选条件下没有匹配的模型' : '暂无模型数据'),
              h(
                'p',
                { style: { fontSize: 12 } },
                allRows.length ? '可切换状态标签或清空右上角搜索条件。' : '请先在「渠道」中拉取模型列表，或点击上方「添加模型」手动创建。',
              ),
              statusTab !== 'all'
                ? h(Button, { size: 'sm', onClick: () => setStatusTab('all') }, '查看全部模型')
                : null,
            )
          : (() => {
              const deps = [state.data, search, filter, statusTab, sort, selected, layout];
              const cached = listCache.current;
              if (cached && deps.every((value, index) => Object.is(value, cached.deps[index]))) return cached.node;
              // Cached list events use stable synchronous setters; async editors keep session guards.
              const node = layout === 'grid'
            ? h(
                'div',
                {
                  className: 'octo-mc-scroll',
                  style: {
                    flex: 1,
                    minHeight: 0,
                    overflowY: 'auto',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
                    gap: 12,
                    alignContent: 'start',
                    paddingBottom: 8,
                  },
                },
                rows.map((r) => {
                  const isSel = selected.has(r.name);
                  return h(
                    'article',
                    { key: r.name, className: 'octo-mc-card', 'data-selected': isSel ? 'true' : undefined },
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'start', gap: 10 } },
                      h(BrandAvatar, { name: r.name, officialModel: r.official_model, size: 34 }),
                      h(
                        'div',
                        { style: { flex: 1, minWidth: 0 } },
                        h(
                          'button',
                          { type: 'button', className: 'octo-mc-name-btn', onClick: () => setEditingState(r.name) },
                          r.name,
                        ),
                        h(
                          'div',
                          { style: { fontSize: 11.5, color: colors.muted, marginTop: 2, overflowWrap: 'anywhere' } },
                          r.official_model || '尚未匹配标准目录',
                          ` · ${r.channels.length} 个渠道`,
                        ),
                      ),
                      h('input', {
                        type: 'checkbox',
                        className: 'octo-mc-check',
                        'aria-label': '选择 ' + r.name,
                        checked: isSel,
                        onChange: (e) =>
                          setSelectedState((prev) => {
                            const n = new Set(prev);
                            e.target.checked ? n.add(r.name) : n.delete(r.name);
                            return n;
                          }),
                      }),
                    ),
                    h(
                      'div',
                      { className: 'octo-mc-metrics' },
                      renderSpecsCell(r, true),
                      renderPriceCell(r, true),
                    ),
                    h(
                      'div',
                      { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                      h(EffortChips, { efforts: r.effective.reasoningEfforts, defaultEffort: r.effective.defaultEffort }),
                    ),
                    h(
                      'div',
                      {
                        className: 'octo-mc-card-footer',
                        style: {
                          paddingTop: 8,
                          borderTop: '1px solid color-mix(in oklab, var(--border) 60%, transparent)',
                        },
                      },
                      renderActions(r),
                      h(StatusBadge, { status: r.match_status, hasOverrides: Object.keys(r.overrides).length > 0 }),
                    ),
                  );
                }),
              )
            : h(
                'div',
                { className: 'octo-mc-scroll octo-mc-table-shell' },
                h(
                  'table',
                  { className: 'octo-mc-table' },
                  h(
                    'colgroup',
                    null,
                    h('col', { className: 'octo-mc-col-check' }),
                    h('col', { className: 'octo-mc-col-model' }),
                    h('col', { className: 'octo-mc-col-specs' }),
                    h('col', { className: 'octo-mc-col-efforts' }),
                    h('col', { className: 'octo-mc-col-price' }),
                    h('col', { className: 'octo-mc-col-actions' }),
                  ),
                  h(
                    'thead',
                    null,
                    h(
                      'tr',
                      null,
                      h(
                        'th',
                        { style: { ...th, textAlign: 'center', paddingInline: 8 } },
                        h('input', {
                          type: 'checkbox',
                          className: 'octo-mc-check',
                          'aria-label': '选择当前列表全部模型',
                          checked: allChecked,
                          onChange: (e) => setSelectedState(e.target.checked ? new Set(rows.map((r) => r.name)) : new Set()),
                        }),
                      ),
                      h('th', { style: th }, '模型 / 映射与状态'),
                      h('th', { style: th }, '容量规格'),
                      h('th', { style: th }, '推理等级'),
                      h('th', { style: th }, '计费 ($/M)'),
                      h('th', { style: { ...th, textAlign: 'right', paddingRight: 14 } }, '操作'),
                    ),
                  ),
                  h(
                    'tbody',
                    null,
                    rows.map((r, idx) => {
                      const isSel = selected.has(r.name);
                      const cellStyle = idx === 0 ? { ...td, borderTop: 0 } : td;
                      return h(
                        'tr',
                        { key: r.name, className: 'octo-mc-row', 'data-selected': isSel ? 'true' : undefined },
                        h(
                          'td',
                          { style: { ...cellStyle, textAlign: 'center', paddingInline: 8 } },
                          h('input', {
                            type: 'checkbox',
                            className: 'octo-mc-check',
                            'aria-label': '选择 ' + r.name,
                            checked: isSel,
                            onChange: (e) =>
                              setSelectedState((prev) => {
                                const n = new Set(prev);
                                e.target.checked ? n.add(r.name) : n.delete(r.name);
                                return n;
                              }),
                          }),
                        ),
                        h(
                          'td',
                          { style: { ...cellStyle, minWidth: 0 } },
                          h(
                            'div',
                            { className: 'octo-mc-model-cell' },
                            h(BrandAvatar, { name: r.name, officialModel: r.official_model, size: 32, className: 'octo-mc-model-avatar' }),
                            h(
                              'div',
                              { style: { minWidth: 0, flex: 1 } },
                              h(
                                'div',
                                { className: 'octo-mc-model-line' },
                                h(
                                  'button',
                                  {
                                    type: 'button',
                                    className: 'octo-mc-name-btn octo-mc-name-btn-truncate',
                                    title: r.official_model ? `${r.name}\n标准映射：${r.official_model}` : r.name,
                                    onClick: () => setEditingState(r.name),
                                  },
                                  r.name,
                                ),
                              ),
                              h(
                                'div',
                                { className: 'octo-mc-model-sub' },
                                h(StatusBadge, {
                                  status: r.match_status,
                                  hasOverrides: Object.keys(r.overrides).length > 0,
                                  compact: true,
                                }),
                                h(
                                  'span',
                                  {
                                    className: 'octo-mc-model-official',
                                    title: r.official_model || '尚未匹配标准目录',
                                  },
                                  r.official_model
                                    ? (() => {
                                        const slash = r.official_model.indexOf('/');
                                        if (slash > 0 && r.official_model.slice(slash + 1).toLowerCase() === r.name.toLowerCase()) {
                                          return r.official_model.slice(0, slash);
                                        }
                                        return r.official_model;
                                      })()
                                    : '未映射',
                                ),
                                h(
                                  'span',
                                  {
                                    className: 'octo-mc-channel-pill',
                                    title: r.channels.length ? r.channels.map((c) => c.name).join('、') : '暂未绑定渠道',
                                  },
                                  `${r.channels.length} 渠道`,
                                ),
                              ),
                            ),
                          ),
                        ),
                        h('td', { className: 'octo-mc-cell-nowrap', style: { ...cellStyle, whiteSpace: 'nowrap' } }, renderSpecsCell(r)),
                        h(
                          'td',
                          { style: { ...cellStyle, whiteSpace: 'nowrap' } },
                          h(EffortChips, { efforts: r.effective.reasoningEfforts, defaultEffort: r.effective.defaultEffort, twoRows: true }),
                        ),
                        h('td', { className: 'octo-mc-cell-nowrap', style: { ...cellStyle, whiteSpace: 'nowrap' } }, renderPriceCell(r)),
                        h('td', { style: { ...cellStyle, textAlign: 'right', paddingRight: 14, whiteSpace: 'nowrap' } }, renderActions(r, true)),
                      );
                    }),
                  ),
                ),
              );
              listCache.current = { deps, node };
              return node;
            })(),
      active && editing
        ? h(Drawer, {
            key: typeof editing === 'string' ? editing : editing.name + ':' + editing.channelId,
            name: typeof editing === 'string' ? editing : editing.name,
            channelId: typeof editing === 'string' ? 0 : editing.channelId,
            onClose: () => setEditing(null),
            onSaved: state.reload,
          })
        : null,
      active && creating
        ? h(
            ModalDialog,
            {
              title: '添加模型',
              subtitle: '录入模型标识与每百万 tokens 计费单价（美元）',
              onClose: () => setCreating(false),
            },
            h(
              'form',
              {
                onSubmit: async (e) => {
                  e.preventDefault();
                  if (!draft.name.trim()) return;
                  try {
                    await api('/api/v1/model/create', {
                      method: 'POST',
                      body: {
                        name: draft.name.trim(),
                        input: Number(draft.input) || 0,
                        output: Number(draft.output) || 0,
                        cache_read: Number(draft.cache_read) || 0,
                        cache_write: Number(draft.cache_write) || 0,
                      },
                    });
                    setCreating(false);
                    setDraft({ name: '', input: '', output: '', cache_read: '', cache_write: '' });
                    notify();
                    await state.reload();
                    emitNotice('success', '已添加模型', setMessage);
                  } catch (err) {
                    setError(err.message);
                  }
                },
              },
              h(
                'label',
                { style: { display: 'block', fontSize: 12, fontWeight: 500, marginBottom: 12 } },
                '模型名称',
                h('input', {
                  autoFocus: true,
                  className: 'octo-mc-input',
                  style: { marginTop: 5 },
                  placeholder: '例如 claude-opus-5 或 gpt-6-astra',
                  value: draft.name,
                  onChange: (e) => setDraft((v) => ({ ...v, name: e.target.value })),
                }),
              ),
              h(
                'div',
                { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 } },
                ['input', 'output', 'cache_read', 'cache_write'].map((key, i) =>
                  h(
                    'label',
                    { key, style: { display: 'block', fontSize: 12, color: colors.muted } },
                    ['输入价格', '输出价格', '缓存读取', '缓存写入'][i],
                    h('input', {
                      type: 'number',
                      min: 0,
                      step: 'any',
                      placeholder: '0.00',
                      className: 'octo-mc-input',
                      style: { marginTop: 4, fontVariantNumeric: 'tabular-nums' },
                      value: draft[key],
                      onChange: (e) => setDraft((v) => ({ ...v, [key]: e.target.value })),
                    }),
                  ),
                ),
              ),
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 } },
                h(Button, { onClick: () => setCreating(false), size: 'sm' }, '取消'),
                h(
                  'button',
                  {
                    type: 'submit',
                    disabled: !draft.name.trim(),
                    className: 'octo-mc-btn octo-mc-btn-primary octo-mc-btn-sm',
                  },
                  '创建模型',
                ),
              ),
            ),
          )
        : null,
      active && price
        ? h(
            ModalDialog,
            {
              title: price.name,
              subtitle: '价格单位：美元 / 百万 tokens（$/M）',
              onClose: () => setPrice(null),
            },
            h(
              'form',
              {
                onSubmit: async (e) => {
                  e.preventDefault();
                  try {
                    const { _exists, ...payload } = price;
                    await api('/api/v1/model/update', { method: 'POST', body: payload });
                    setPrice(null);
                    notify();
                    await state.reload();
                    emitNotice('success', '模型价格已更新', setMessage);
                  } catch (err) {
                    setError(err.message);
                  }
                },
              },
              h(
                'div',
                { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 } },
                ['input', 'output', 'cache_read', 'cache_write'].map((k, i) =>
                  h(
                    'label',
                    { key: k, style: { display: 'block', fontSize: 12, color: colors.muted } },
                    ['输入单价', '输出单价', '缓存读取', '缓存写入'][i],
                    h('input', {
                      type: 'number',
                      step: 'any',
                      min: 0,
                      className: 'octo-mc-input',
                      style: { marginTop: 4, fontVariantNumeric: 'tabular-nums' },
                      value: price[k] ?? 0,
                      onChange: (e) => setPrice((p) => ({ ...p, [k]: e.target.value === '' ? 0 : Number(e.target.value) })),
                    }),
                  ),
                ),
              ),
              h(
                'div',
                { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 18 } },
                price._exists
                  ? h(
                      Button,
                      {
                        variant: 'danger',
                        size: 'sm',
                        onClick: async () => {
                          if (!window.confirm('删除 ' + price.name + ' 的价格记录？模型参数和渠道授权会保留。')) return;
                          try {
                            await api('/api/v1/model/delete', { method: 'POST', body: { name: price.name } });
                            setPrice(null);
                            notify();
                            await state.reload();
                            emitNotice('success', '已清除模型价格记录', setMessage);
                          } catch (err) {
                            setError(err.message);
                          }
                        },
                      },
                      '清除价格',
                    )
                  : h('span', null),
                h(
                  'div',
                  { style: { display: 'flex', gap: 8 } },
                  h(Button, { onClick: () => setPrice(null), size: 'sm' }, '取消'),
                  h('button', { type: 'submit', className: 'octo-mc-btn octo-mc-btn-primary octo-mc-btn-sm' }, '保存价格'),
                ),
              ),
            ),
          )
        : null,
    );
  }

  return {
    Page,
    Drawer,
    OpenButton,
    Styles,
    configurePortal,
    prefetch: () => prefetchData('/api/v1/model/configs').catch(() => null),
    invalidateCache: invalidateDataCache,
  };
}
