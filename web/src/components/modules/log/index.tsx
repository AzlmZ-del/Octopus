import { Loader2, Logs } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useLogs } from '@/api/log';
import { VirtualizedGrid } from '@/components/common/VirtualizedGrid';
import { LogCard } from './Item';
import { useLogState } from './state';
import { defaultLogFilters, logActionCopy } from './filters';
import { useLocaleSelection } from '@/provider/locale';

// Log 展示进程内日志概览，并按 RequestID 实时更新卡片。
export function Log({ active = true }: { active?: boolean }) {
    const t = useTranslations('log');
    const shared = useLogState();
    const standalone = useLogs(active && !shared);
    const { logs, isLoading, error, arrivals } = shared ?? standalone;
    const visibleLogs = shared?.filtered ?? logs;
    const { resolvedLocale } = useLocaleSelection();
    const copy = logActionCopy[resolvedLocale];

    if (!active) return null;
    if (isLoading) {
        return (
            <div className="flex h-full items-center justify-center">
                <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (logs.length === 0) {
        return (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
                {!error && <Logs className="size-8" />}
                <span className="text-sm">{error ? t('list.disconnected') : t('list.empty')}</span>
            </div>
        );
    }

    return (
        <div className="flex h-full min-h-0 flex-col gap-3">
            {error && (
                <div className="flex shrink-0 items-center justify-center px-1 pb-3 text-xs text-destructive">
                    <span>{t('list.disconnected')}</span>
                </div>
            )}
            {visibleLogs.length === 0 && <div role="status" className="flex flex-col items-center gap-3 p-6 text-sm text-muted-foreground">
                <span>{copy.noMatches}</span>
                <button type="button" className="text-primary" onClick={() => shared?.setFilters(defaultLogFilters)}>{copy.resetAll}</button>
            </div>}
            <div className="octo-log-list min-h-0 flex-1">
                <VirtualizedGrid
                    items={visibleLogs}
                    layout="list"
                    columns={{ default: 1 }}
                    estimateItemHeight={104}
                    overscan={8}
                    getArrivalTime={(log) => arrivals?.get(log.id)}
                    getItemKey={(log) => `log-${log.id}`}
                    renderItem={(log) => <LogCard log={log} />}
                />
            </div>
        </div>
    );
}
