import { createContext, useContext, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { toast } from 'sonner';
import { useClearLogs, useLogs } from '@/api/log';
import { useLocaleSelection } from '@/provider/locale';
import { useChannelStats } from '@/api/channel';
import { useGroupList } from '@/api/group';
import { defaultLogFilters, describeLogs, filterLogs, logActionCopy, type LogFilters } from './filters';

type LogState = ReturnType<typeof useLogs> & {
    filters: LogFilters;
    setFilters: Dispatch<SetStateAction<LogFilters>>;
    rows: ReturnType<typeof describeLogs>;
    filtered: ReturnType<typeof filterLogs>;
    clear: ReturnType<typeof useClearLogs>;
    clearError: boolean;
    clearOpen: boolean;
    openClear: () => void;
    closeClear: () => void;
    confirmClear: () => void;
};
const LogContext = createContext<LogState | null>(null);

export function LogProvider({ active, children }: { active: boolean; children: ReactNode }) {
    const stream = useLogs(active);
    const { data: channels } = useChannelStats(active);
    const { data: groups } = useGroupList(active);
    const { resolvedLocale } = useLocaleSelection();
    const copy = logActionCopy[resolvedLocale];
    const [filters, setFilters] = useState(defaultLogFilters);
    const [clearError, setClearError] = useState(false);
    const [clearOpen, setClearOpen] = useState(false);
    const clear = useClearLogs();
    const rows = useMemo(() => describeLogs(stream.logs, channels, groups), [stream.logs, channels, groups]);
    const filtered = useMemo(() => filterLogs(rows, filters), [rows, filters]);
    const openClear = () => { setClearError(false); setClearOpen(true); };
    const closeClear = () => { if (!clear.isPending) setClearOpen(false); };
    const confirmClear = () => {
        if (clear.isPending) return;
        setClearError(false);
        clear.mutate(undefined, {
            onSuccess: () => { setClearOpen(false); toast.success(copy.cleared); },
            onError: () => setClearError(true),
        });
    };
    return <LogContext.Provider value={{ ...stream, filters, setFilters, rows, filtered, clear, clearError, clearOpen, openClear, closeClear, confirmClear }}>{children}</LogContext.Provider>;
}

export function useLogState() {
    return useContext(LogContext);
}
