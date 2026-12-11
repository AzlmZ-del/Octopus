import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { apiRequest, apiUrl } from './client';

// RequestState 表示 Relay 请求的实时状态。
export type RequestState = 'running' | 'committed' | 'success' | 'failed' | 'canceled';

// RelayUsage 保存请求结束后确认的统一 Token 用量。
export interface RelayUsage {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    prompt_tokens_details: {
        cached_tokens: number;
        write_cached_tokens?: number;
    } | null;
}

// RelayLogOverview 是请求状态流发送的完整进程内请求状态。
export interface RelayLogOverview {
    id: number;
    status: RequestState;
    started_at: string;
    duration: number;
    // first_token_duration 是首字耗时（纳秒）：从请求到达到第一个字节写出客户端，含此前的选路与重试。
    // 未提交前为零；非流式请求与 duration 相同。
    first_token_duration: number;
    stream_duration: number;
    response_duration: number;
    model: string;
    reasoning_effort: string;
    protocol: number;
    group_id: number;
    group_name?: string;
    api_key_name: string;
    usage: RelayUsage;
    cost: number;
    output_chars: number;
    round: number;
    round_started_at: string;
    target_channel_key: string; // 本轮选中的渠道名称和 Key 名称, 以空格分隔。
    target_channel_id?: number;
    target_channel_name?: string;
    target_key_name?: string;
    target_model: string;
    target_protocol: number;
    sending: boolean;
    error?: string;
    // retry_errors 是本次请求全部失败轮次的历史, 只增不减, 由服务端随状态流推送。
    retry_errors?: RelayRetryError[];
}

// RelayRetryError 是一轮已经失败的上游请求; 即使随后重试成功或请求被取消, 历史也不会被清除。
export interface RelayRetryError {
    round: number;
    target_channel_key: string; // 本轮实际请求的渠道名称和 Key 名称; 选路失败轮次为空串。
    target_channel_id?: number;
    target_channel_name?: string;
    target_model: string;
    error: string;
}

// getRetryErrors 汇总一条日志的全部失败轮次, 最新一轮排在最前。
// 服务端历史是权威来源; 请求仍在进行且本轮错误还没落进历史时, 用当前快照补上这一轮。
export function getRetryErrors(log: RelayLogOverview): RelayRetryError[] {
    const rounds = new Map((log.retry_errors ?? []).map((entry) => [entry.round, entry]));
    if (log.status === 'running' && log.round > 0 && log.error && !rounds.has(log.round)) {
        rounds.set(log.round, {
            round: log.round,
            target_channel_key: log.target_channel_key,
            target_model: log.target_model,
            error: log.error,
        });
    }
    return [...rounds.values()].sort((a, b) => b.round - a.round);
}

// useClearLogs 清空已完成的内存日志。
export function useClearLogs() {
    return useMutation({
        mutationFn: () => apiRequest<null>('/api/v1/log/clear', { method: 'DELETE' }),
    });
}

// useStopRequest 按是否提供轮次参数, 中止单个轮次或整个请求。
export function useStopRequest() {
    return useMutation({
        mutationFn: ({ requestId, round }: { requestId: number; round?: number }) =>
            apiRequest<null>(`/api/v1/log/stop/${requestId}${round === undefined ? '' : `/${round}`}`, { method: 'POST' }),
    });
}

// useLogs 订阅进程内日志概览，并按 RequestID 更新同一条记录。
export function useLogs(enabled = true) {
    const [logs, setLogs] = useState<RelayLogOverview[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<Error | null>(null);
    const retention = useRef(100);
    const committedLogs = useRef<RelayLogOverview[]>([]);
    const arrivals = useRef(new Map<number, number>());
    const queryClient = useQueryClient();

    useEffect(() => {
        if (!enabled) return;
        let alive = true;
        arrivals.current.clear();
        setIsLoading(true);
        setError(null);
        let source: EventSource | null = null;
        let frame: ReturnType<typeof setTimeout> | number | null = null;
        let retryTimer: ReturnType<typeof setTimeout> | null = null;
        const hasRaf = typeof requestAnimationFrame === 'function';
        let rows = new Map(committedLogs.current.map(log => [log.id, log]));
        let receivedSnapshot = false;
        let newestId = Math.max(0, ...rows.keys());
        let refresh: Promise<void> | null = null;
        let statsDirty = false;
        const cancelFrame = () => {
            if (frame === null) return;
            if (hasRaf) cancelAnimationFrame(frame as number);
            else clearTimeout(frame as ReturnType<typeof setTimeout>);
            frame = null;
        };
        const flush = () => {
            frame = null;
            if (!alive) return;
            const next = [...rows.values()].sort((a, b) => b.id - a.id).slice(0, retention.current);
            rows = new Map(next.map(log => [log.id, log]));
            committedLogs.current = next;
            const now = Date.now();
            for (const [id, at] of arrivals.current) if (!rows.has(id) || now - at >= 200) arrivals.current.delete(id);
            setLogs(next);
            setIsLoading(false);
            setError(null);
        };
        const schedule = () => {
            if (frame === null) frame = hasRaf ? requestAnimationFrame(flush) : setTimeout(flush, 16);
        };
        const refreshStats = (log: RelayLogOverview, previous?: RelayLogOverview) => {
            if (!['success', 'failed', 'canceled'].includes(log.status) || previous?.status === log.status) return;
            statsDirty = true;
            if (refresh) return;
            refresh = Promise.resolve().then(async () => {
                while (alive && statsDirty) {
                    statsDirty = false;
                    await Promise.allSettled([
                        Promise.resolve().then(() => alive ? queryClient.invalidateQueries({ queryKey: ['channels', 'stats'], exact: false }, { cancelRefetch: true, throwOnError: true }) : undefined),
                        Promise.resolve().then(() => alive ? queryClient.invalidateQueries({ queryKey: ['channels', 'balance-cache'], exact: true }, { cancelRefetch: true, throwOnError: true }) : undefined),
                    ]);
                }
            }).finally(() => { refresh = null; });
        };
        const isLog = (value: unknown): value is RelayLogOverview =>
            value !== null && typeof value === 'object' &&
            Number.isSafeInteger((value as RelayLogOverview).id) && (value as RelayLogOverview).id > 0;
        const parse = (event: Event): unknown => {
            try { return JSON.parse((event as MessageEvent<string>).data); }
            catch { return undefined; }
        };
        const connect = () => {
            if (!alive || source) return;
            receivedSnapshot = false;
            arrivals.current.clear();
            const current = new EventSource(apiUrl('/api/v1/log/overview/stream'));
            source = current;
            const isCurrent = () => alive && source === current;
            current.onopen = () => {
                if (!isCurrent()) return;
                if (retryTimer !== null) { clearTimeout(retryTimer); retryTimer = null; }
                setError(null);
                setIsLoading(false);
            };
            current.addEventListener('retention', event => {
                if (!isCurrent()) return;
                const limit = parse(event);
                if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > 10000) return;
                retention.current = limit;
                schedule();
            });
            current.addEventListener('snapshot', event => {
                if (!isCurrent()) return;
                const snapshot = parse(event);
                if (!Array.isArray(snapshot)) return;
                const unique = new Map<number, RelayLogOverview>();
                for (const log of snapshot) if (isLog(log)) unique.set(log.id, log);
                // Snapshots are authoritative, including after clearing or reconnecting.
                rows = unique;
                receivedSnapshot = true;
                newestId = Math.max(0, ...unique.keys());
                arrivals.current.clear();
                cancelFrame();
                flush();
            });
            current.addEventListener('log', event => {
                if (!isCurrent()) return;
                const next = parse(event);
                if (!isLog(next)) {
                    setError(new Error('Invalid log update'));
                    return;
                }
                if (receivedSnapshot && next.id > newestId) arrivals.current.set(next.id, Date.now());
                newestId = Math.max(newestId, next.id);
                refreshStats(next, rows.get(next.id));
                rows.set(next.id, next);
                schedule();
            });
            current.onerror = () => {
                if (!isCurrent()) return;
                setIsLoading(false);
                setError(new Error('Log stream disconnected'));
                if (current.readyState === 2) {
                    source = null;
                    if (retryTimer === null) retryTimer = setTimeout(() => {
                        retryTimer = null;
                        if (alive) connect();
                    }, 1500);
                }
            };
        };
        connect();
        return () => {
            alive = false;
            arrivals.current.clear();
            statsDirty = false;
            cancelFrame();
            if (retryTimer !== null) clearTimeout(retryTimer);
            source?.close();
            source = null;
        };
    }, [enabled, queryClient]);

    return { logs, isLoading, error, arrivals: arrivals.current };
}

// useLogRequestBody 在调用方启用时按需获取指定日志的请求体。
export function useLogRequestBody(id: number, startedAt: string, enabled: boolean) {
    return useQuery({
        queryKey: ['logs', id, startedAt, 'request-body'],
        queryFn: () => apiRequest<string>(`/api/v1/log/request-body/${id}`),
        enabled,
        staleTime: Infinity,
    });
}

// useLogResponseBody 在调用方启用时获取指定日志的最终响应体。
export function useLogResponseBody(id: number, startedAt: string, enabled: boolean) {
    return useQuery({
        queryKey: ['logs', id, startedAt, 'response-body'],
        queryFn: () => apiRequest<string>(`/api/v1/log/response-body/${id}`),
        enabled,
        staleTime: Infinity,
    });
}
