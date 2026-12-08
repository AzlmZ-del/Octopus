import { useEffect, useRef, useState } from 'react';
import { getBalanceTokenStatus, saveBalanceToken, queryChannelBalance, type BalanceTokenStatus, type ChannelBalanceConfig, type ChannelDetail } from '@/api/channel';
import { useLocaleSelection } from '@/provider/locale';

const copy = {
    zh_hans: { title: '余额', url: '余额查询地址', path: 'JSON 路径', divisor: '除数', source: '凭据来源', saved: '已保存的渠道凭据', manual: '仅本次手动凭据', access_token: '独立访问令牌', keyName: '渠道凭据', secret: '本次手动密钥', token: '新访问令牌（不回显已保存值）', remove: '保存时删除已存令牌', save: '保存并查询余额', busy: '保存中…', invalid: '请填写有效地址、JSON 路径和正数有限除数。', missing: '请选择有效渠道凭据，或填写本次手动密钥。', failed: '保存或查询失败，草稿已保留，请重试。', success: '配置已保存，余额：', statusLoading: '正在读取令牌状态…', configured: '令牌已配置', absent: '令牌未配置', changed: '目的地已改变，请重新保存令牌。', statusFailed: '无法读取令牌状态。', hint: '余额字段仅在此处显式保存。密钥和令牌草稿不写入渠道配置。', first: '保存配置后才能读取令牌状态。' },
    zh_hant: { title: '餘額', url: '餘額查詢地址', path: 'JSON 路徑', divisor: '除數', source: '憑據來源', saved: '已儲存的渠道憑據', manual: '僅本次手動憑據', access_token: '獨立存取權杖', keyName: '渠道憑據', secret: '本次手動密鑰', token: '新存取權杖（不回顯已儲存值）', remove: '儲存時刪除既有權杖', save: '儲存並查詢餘額', busy: '儲存中…', invalid: '請填寫有效地址、JSON 路徑和正數有限除數。', missing: '請選擇有效渠道憑據，或填寫本次手動密鑰。', failed: '儲存或查詢失敗，草稿已保留，請重試。', success: '配置已儲存，餘額：', statusLoading: '正在讀取權杖狀態…', configured: '權杖已配置', absent: '權杖未配置', changed: '目的地已改變，請重新儲存權杖。', statusFailed: '無法讀取權杖狀態。', hint: '餘額欄位僅在此處明確儲存。密鑰和權杖草稿不寫入渠道配置。', first: '儲存配置後才能讀取權杖狀態。' },
    en: { title: 'Balance', url: 'Balance URL', path: 'JSON path', divisor: 'Divisor', source: 'Credential source', saved: 'Saved channel credential', manual: 'Manual credential for this request', access_token: 'Separate access token', keyName: 'Channel credential', secret: 'Manual key for this request', token: 'New access token (stored value is never shown)', remove: 'Delete stored token on save', save: 'Save and query balance', busy: 'Saving…', invalid: 'Enter a valid URL, JSON path and finite positive divisor.', missing: 'Select a valid channel credential or enter a manual key.', failed: 'Save or query failed. Drafts are retained; retry.', success: 'Configuration saved. Balance: ', statusLoading: 'Reading token status…', configured: 'Token configured', absent: 'Token not configured', changed: 'Destination changed; save a new token.', statusFailed: 'Could not read token status.', hint: 'Balance fields are saved explicitly here. Key and token drafts are never channel configuration.', first: 'Save configuration before reading token status.' },
};

function validBalancePath(path: string): boolean {
    if (path.length > 256 || !path.startsWith('$')) return false;
    let rest = path.slice(1), count = 0;
    while (rest) {
        const match = /^(?:\.([A-Za-z_$][\w$]*)|\[(0|[1-9]\d*)\])/.exec(rest);
        if (!match || ['__proto__', 'prototype', 'constructor'].includes(match[1] ?? match[2])) return false;
        rest = rest.slice(match[0].length);
        if (++count > 32) return false;
    }
    return count > 0;
}

export interface FormBalanceProps {
    channelId?: number;
    baseUrl: string;
    keys: ChannelDetail['keys'];
    config?: ChannelBalanceConfig;
    onSaveConfig: (config: ChannelBalanceConfig) => Promise<ChannelDetail>;
}

export function FormBalance({ channelId, baseUrl, keys, config, onSaveConfig }: FormBalanceProps) {
    const { resolvedLocale } = useLocaleSelection();
    const t = copy[resolvedLocale];
    const [draft, setDraft] = useState(() => ({ url: config?.url || '/v1/usage', json_path: config?.json_path || '$.balance', key_source: config?.key_source ?? 'saved', key_name: config?.key_name ?? '', divisor: String(config?.divisor ?? 1) }));
    const [manual, setManual] = useState('');
    const [token, setToken] = useState('');
    const [remove, setRemove] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [status, setStatus] = useState<BalanceTokenStatus | null>(null);
    const [statusState, setStatusState] = useState<'idle' | 'loading' | 'failed'>('idle');
    const revision = useRef(0);
    const alive = useRef(true);
    const lifecycle = useRef(0);
    const pending = useRef(false);
    const statusGeneration = useRef(0);
    const request = useRef<AbortController | null>(null);
    const statusRequest = useRef<AbortController | null>(null);
    const cancelStatus = () => { ++statusGeneration.current; statusRequest.current?.abort(); statusRequest.current = null; };
    const readStatus = (id: number) => {
        cancelStatus();
        const generation = statusGeneration.current, lifetime = lifecycle.current;
        const controller = new AbortController();
        statusRequest.current = controller;
        const current = () => alive.current && lifetime === lifecycle.current && generation === statusGeneration.current;
        setStatus(null); setStatusState('loading');
        void getBalanceTokenStatus(id, controller.signal).then(value => {
            if (current()) { setStatus(value); setStatusState('idle'); }
        }, () => { if (current()) setStatusState('failed'); });
        return () => { if (generation === statusGeneration.current) cancelStatus(); };
    };
    useEffect(() => {
        alive.current = true;
        const generation = ++lifecycle.current;
        pending.current = false;
        setBusy(false);
        return () => { alive.current = false; if (lifecycle.current === generation) lifecycle.current++; request.current?.abort(); cancelStatus(); };
    }, []);
    useEffect(() => {
        cancelStatus();
        setStatus(null);
        if (!channelId || !config?.url || config.key_source !== 'access_token') { setStatusState('idle'); return; }
        return readStatus(channelId);
    }, [channelId, baseUrl, config?.url, config?.key_source]);

    const edit = (change: () => void) => { revision.current++; setMessage(''); change(); };
    const destinationChanged = draft.url.trim() !== (config?.url || '/v1/usage').trim();
    const failures = {
        zh_hans: { config: '配置保存失败，草稿已保留，请重试。', token: '配置已保存；令牌保存失败，令牌草稿已保留，请重试。', query: '配置已保存；余额查询失败，可重试查询。' },
        zh_hant: { config: '配置儲存失敗，草稿已保留，請重試。', token: '配置已儲存；權杖儲存失敗，權杖草稿已保留，請重試。', query: '配置已儲存；餘額查詢失敗，可重試查詢。' },
        en: { config: 'Configuration save failed. Drafts retained; retry.', token: 'Configuration saved; token save failed. Token draft retained; retry.', query: 'Configuration saved; balance query failed. Retry the query.' },
    };
    const save = async () => {
        if (pending.current) return;
        const divisor = Number(draft.divisor);
        let url: URL;
        try {
            url = new URL(/^https?:\/\//i.test(draft.url.trim()) ? draft.url.trim() : baseUrl.replace(/\/+$/, '') + '/' + draft.url.trim().replace(/^\/+/, ''));
            if (!draft.url.trim() || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash || !validBalancePath(draft.json_path.trim()) || !draft.divisor.trim() || !Number.isFinite(divisor) || divisor <= 0) throw Error('invalid');
        } catch { setMessage(t.invalid); return; }
        const key = keys.find(key => key.enabled !== false && key.key.trim() && (!draft.key_name || key.name === draft.key_name));
        if ((draft.key_source === 'saved' && !key) || (draft.key_source === 'manual' && !manual.trim())) { setMessage(t.missing); return; }
        const generation = lifecycle.current;
        const current = () => alive.current && generation === lifecycle.current;
        const savedRevision = revision.current;
        let phase: 'config' | 'token' | 'query' = 'config';
        const next: ChannelBalanceConfig = { url: draft.url.trim(), json_path: draft.json_path.trim(), key_source: draft.key_source, key_name: draft.key_source === 'saved' ? key!.name : '', divisor };
        pending.current = true; setBusy(true); setMessage('');
        const controller = new AbortController(); request.current = controller;
        cancelStatus(); setStatusState('idle');
        try {
            const saved = await onSaveConfig(next);
            if (!current()) return;
            if (next.key_source === 'access_token' && (remove || token.trim())) {
                phase = 'token';
                cancelStatus(); setStatusState('idle');
                const value = await saveBalanceToken(saved.id, remove ? { remove: true } : { token }, controller.signal);
                if (!current()) return;
                cancelStatus(); setStatus(value); setStatusState('idle');
                if (revision.current === savedRevision) { setToken(''); setRemove(false); }
            } else if (next.key_source === 'access_token') {
                readStatus(saved.id);
            }
            if (!current()) return;
            phase = 'query';
            const result = await queryChannelBalance({ channel_id: saved.id, ...next, ...(next.key_source === 'manual' ? { key: manual } : {}) });
            if (current()) setMessage(t.success + (result.balance ?? '—'));
        } catch {
            if (current()) setMessage(failures[resolvedLocale][phase]);
        } finally {
            if (current()) { pending.current = false; setBusy(false); }
        }
    };

    const field = (name: 'url' | 'json_path' | 'divisor', label: string) => <label className="block space-y-1"><span>{label}</span><input aria-label={label} data-balance-field={name} disabled={busy} value={draft[name]} aria-invalid={name === 'divisor' && (!draft.divisor.trim() || !Number.isFinite(Number(draft.divisor)) || Number(draft.divisor) <= 0)} onChange={event => edit(() => setDraft({ ...draft, [name]: event.target.value }))} className="w-full rounded-xl border bg-background px-3 py-2" /></label>;
    return <section className="space-y-3 text-sm" aria-label={t.title}>
        <p className="text-muted-foreground">{t.hint}</p>
        {field('url', t.url)}{field('json_path', t.path)}{field('divisor', t.divisor)}
        <label className="block space-y-1"><span>{t.source}</span><select aria-label={t.source} data-balance-field="key_source" disabled={busy} value={draft.key_source} onChange={event => edit(() => setDraft({ ...draft, key_source: event.target.value as ChannelBalanceConfig['key_source'] }))} className="w-full rounded-xl border bg-background px-3 py-2">
            {(['saved', 'manual', 'access_token'] as const).map(value => <option key={value} value={value}>{t[value]}</option>)}
        </select></label>
        {draft.key_source === 'saved' && <label className="block space-y-1"><span>{t.keyName}</span><select aria-label={t.keyName} data-balance-field="key_name" disabled={busy} value={draft.key_name} onChange={event => edit(() => setDraft({ ...draft, key_name: event.target.value }))} className="w-full rounded-xl border bg-background px-3 py-2"><option value="">{t.saved}</option>{keys.filter(key => key.enabled !== false).map(key => <option key={key.name} value={key.name}>{key.name}</option>)}</select></label>}
        {draft.key_source === 'manual' && <label className="block space-y-1"><span>{t.secret}</span><input aria-label={t.secret} data-balance-field="manual" type="password" autoComplete="off" disabled={busy} value={manual} onChange={event => edit(() => setManual(event.target.value))} className="w-full rounded-xl border bg-background px-3 py-2" /></label>}
        {draft.key_source === 'access_token' && <>
            <p role="status">{statusState === 'loading' ? t.statusLoading : statusState === 'failed' || status?.available === false ? t.statusFailed : destinationChanged || status?.destinationChanged ? t.changed : status?.configured ? t.configured : channelId ? t.absent : t.first}</p>
            <label className="block space-y-1"><span>{t.token}</span><input aria-label={t.token} data-balance-field="token" type="password" autoComplete="off" disabled={busy || remove} value={token} onChange={event => edit(() => setToken(event.target.value))} className="w-full rounded-xl border bg-background px-3 py-2" /></label>
            <label className="flex items-center gap-2"><input data-balance-field="remove" type="checkbox" disabled={busy} checked={remove} onChange={event => edit(() => setRemove(event.target.checked))} />{t.remove}</label>
        </>}
        <button type="button" data-balance-save disabled={busy} onClick={() => void save()} className="rounded-xl border px-3 py-2">{busy ? t.busy : t.save}</button>
        {message && <p role="status" data-balance-message>{message}</p>}
    </section>;
}
