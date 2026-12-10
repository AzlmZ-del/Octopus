import type { QueryClient } from '@tanstack/react-query';
import type { ChannelStats, ChannelStatsFormatted } from '../api/channel';

export interface ChannelBalanceState {
    key_name?: string;
    balance?: string;
    checked_at?: string;
    today_usage?: string;
    single_usage?: string;
    usage_event?: number;
    usage_at?: number;
    refreshing?: boolean;
    error?: string;
    channel_stats?: ChannelStatsFormatted;
    daily_stats?: ChannelStatsFormatted;
}

export type ChannelBalanceCache = Record<string, ChannelBalanceState>;

// Each owner retains one serialized publication queue and its last successful pairs.
export function createChannelStatsCoordinator(
    queryClient: QueryClient,
    format: (row: ChannelStats) => ChannelStatsFormatted,
    readDaily: () => Promise<ChannelStats[]>,
) {
    const checks = new Map<string, ChannelBalanceState>();
    let queue: Promise<unknown> = Promise.resolve();
    const sync = <T extends ChannelBalanceCache | undefined>(data: T): Promise<T> => {
        const publish = async (): Promise<T> => {
            if (!data || typeof data !== 'object') return data;
            const updated: [string, ChannelBalanceState][] = [];
            for (const [id, value] of Object.entries(data)) {
                const checked = value?.checked_at;
                const previous = checks.get(id);
                const checkedAt = typeof checked === 'string' ? Date.parse(checked) : NaN;
                if (!Number.isFinite(checkedAt) || value.balance == null || !Number.isFinite(Number(value.balance)) || value.refreshing || value.error) continue;
                if (previous?.checked_at === checked) continue;
                if (previous?.checked_at && checkedAt < Date.parse(previous.checked_at)) continue;
                updated.push([id, value]);
            }
            if (updated.length) {
                try {
                    const [, daily] = await Promise.all([
                        queryClient.invalidateQueries({ queryKey: ['channels', 'stats'], exact: true }, { throwOnError: true, cancelRefetch: true }),
                        readDaily(),
                    ]);
                    const rows = queryClient.getQueryData<ChannelStats[]>(['channels', 'stats']);
                    if (!Array.isArray(rows)) throw new Error('Channel statistics unavailable');
                    for (const [id, value] of updated) {
                        const row = rows.find(row => String(row.channel_id) === id);
                        const day = daily.find(row => String(row.channel_id) === id);
                        if (!row || !day) continue;
                        const previous = checks.get(id);
                        const usage_at = value.usage_event && value.usage_event !== previous?.usage_event
                            ? Date.now() : previous?.usage_at ?? value.usage_at;
                        checks.set(id, { ...value, usage_at, channel_stats: format(row), daily_stats: format(day) });
                    }
                } catch { /* Keep the previous pair; the same check can retry. */ }
            }
            const result: ChannelBalanceCache = {};
            for (const [id, value] of Object.entries(data)) {
                const previous = checks.get(id);
                result[id] = { ...previous, refreshing: value?.refreshing, error: value?.error };
            }
            for (const id of checks.keys()) if (!(id in data)) checks.delete(id);
            return result as T;
        };
        const task = queue.then(publish, publish);
        queue = task.catch(() => {});
        return task;
    };
    const clear = () => {
        const task = queue.then(() => checks.clear(), () => checks.clear());
        queue = task.catch(() => {});
        return task;
    };
    return { sync, clear };
}

export function channelDisplayStats(
    channel: ChannelStatsFormatted & { displayStats?: ChannelStatsFormatted['formatted'] },
    balance: ChannelBalanceState | undefined,
    ready: boolean,
    baseline: ChannelStatsFormatted,
): ChannelStatsFormatted['formatted'] {
    if (channel.displayStats) return channel.displayStats;
    if (balance?.channel_stats?.formatted) return balance.channel_stats.formatted;
    return ready && !balance ? channel.formatted : baseline.formatted;
}
