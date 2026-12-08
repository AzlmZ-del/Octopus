import { useEffect, useRef, useState } from 'react';
import { apiRequest } from '@/api/client';
import { useLocaleSelection } from '@/provider/locale';

interface LoginStatus {
    available: boolean;
    configured: boolean;
    phase: string;
    error: string;
}
const waiting = (phase?: string) => ['opening', 'waiting', 'saving'].includes(phase ?? '');

export function FormXingchiLogin({ channelId, baseUrl, active }: { channelId?: number; baseUrl: string; active: boolean }) {
    const { resolvedLocale } = useLocaleSelection();
    const english = resolvedLocale === 'en';
    const traditional = resolvedLocale === 'zh_hant';
    const copy = english
        ? { title: 'Xingchi web sign-in', hint: 'Complete sign-in in a separate window. Credentials are saved in the host credential store.', start: 'Open sign-in', again: 'Sign in again', cancel: 'Cancel sign-in', saved: 'Login credentials saved', none: 'Not connected', pending: 'Waiting for sign-in…', first: 'Save this channel first.', failed: 'Sign-in failed. Retry on the host computer with Chrome or Edge installed.', unavailable: 'Host credential storage is unavailable.' }
        : traditional
            ? { title: '星馳網頁登入', hint: '在獨立視窗完成登入，憑據儲存在宿主憑據庫。', start: '打開登入視窗', again: '重新登入', cancel: '取消登入', saved: '已儲存登入憑據', none: '尚未登入', pending: '等待完成登入…', first: '請先儲存渠道。', failed: '登入失敗，請在已安裝 Chrome 或 Edge 的宿主電腦重試。', unavailable: '宿主憑據庫不可用。' }
            : { title: '星驰网页登录', hint: '在独立窗口完成登录，凭据保存在宿主凭据库。', start: '打开登录窗口', again: '重新登录', cancel: '取消登录', saved: '已保存登录凭据', none: '尚未登录', pending: '等待完成登录…', first: '请先保存渠道。', failed: '登录失败，请在已安装 Chrome 或 Edge 的宿主电脑重试。', unavailable: '宿主凭据库不可用。' };
    let supported = false;
    try {
        const url = new URL(baseUrl);
        supported = url.origin === 'https://api.xingchiapi.com' && !url.username && !url.password;
    } catch {}
    const [status, setStatus] = useState<LoginStatus | null>(null);
    const [error, setError] = useState(false);
    const [busy, setBusy] = useState(false);
    const [revision, setRevision] = useState(0);
    const generation = useRef(0);
    const pending = useRef(false);
    useEffect(() => {
        const version = ++generation.current;
        pending.current = false;
        setStatus(null); setError(false); setBusy(false);
        if (!active || !supported || !channelId) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const current = () => generation.current === version;
        const read = async () => {
            try {
                const next = await apiRequest<LoginStatus>(`/api/v1/channel/xingchi-login?channel_id=${encodeURIComponent(channelId)}`, { signal: controller.signal });
                if (!current()) return;
                setStatus(next); setError(next.phase === 'error');
                if (waiting(next.phase)) timer = setTimeout(() => { void read(); }, 1000);
            } catch { if (current()) setError(true); }
        };
        void read();
        return () => { ++generation.current; controller.abort(); clearTimeout(timer); };
    }, [active, supported, channelId, baseUrl, revision]);
    const act = async () => {
        if (!active || !supported || !channelId || pending.current) return;
        const version = generation.current;
        pending.current = true; setBusy(true); setError(false);
        try {
            const next = await apiRequest<LoginStatus>('/api/v1/channel/xingchi-login', {
                method: 'POST', body: { channel_id: channelId, action: waiting(status?.phase) ? 'cancel' : 'start' },
            });
            if (generation.current === version) setStatus(next);
        } catch { if (generation.current === version) setError(true); }
        finally {
            if (generation.current === version) {
                pending.current = false; setBusy(false); setRevision(value => value + 1);
            }
        }
    };
    if (!supported) return null;
    return <section className="space-y-2" aria-label={copy.title}>
        <h4 className="text-sm font-medium">{copy.title}</h4>
        <p className="text-xs text-muted-foreground">{copy.hint}</p>
        <button type="button" disabled={!active || busy || !channelId || status?.available === false} onClick={() => void act()} className="rounded-xl border px-3 py-2 text-sm disabled:opacity-50">
            {waiting(status?.phase) ? copy.cancel : status?.configured ? copy.again : copy.start}
        </button>
        <p role="status" className="text-xs text-muted-foreground">{!channelId ? copy.first : status?.available === false ? copy.unavailable : waiting(status?.phase) ? copy.pending : status?.configured ? copy.saved : copy.none}</p>
        {error && <p role="alert" className="text-xs text-destructive">{copy.failed}</p>}
    </section>;
}
