import type { RelayLogOverview } from '@/api/log';

export type LogStatusFilter = 'inProgress' | 'failed' | 'notFailed' | 'success' | 'canceled';
export interface LogFilters {
    query: string;
    channels: string[];
    groups: string[];
    statuses: LogStatusFilter[];
    order: 'newest' | 'oldest';
    labels: { channel: Record<string, string>; group: Record<string, string> };
}
export const defaultLogFilters: LogFilters = { query: '', channels: [], groups: [], statuses: [], order: 'newest', labels: { channel: {}, group: {} } };

export function describeLogs(logs: RelayLogOverview[], channels: { channel_id: number; channel_name: string }[] = [], groups: { id: number; name: string }[] = []) {
    const channelById = new Map(channels.map(({ channel_id, channel_name }) => [channel_id, channel_name]));
    const prefixes = [...channelById].sort((a, b) => b[1].length - a[1].length);
    const groupById = new Map(groups.map(({ id, name }) => [id, name]));
    return logs.map(log => {
        const groupName = log.group_name || groupById.get(log.group_id) || log.model?.split(' / ')[0] || '';
        const group = { id: log.group_id ? String(log.group_id) : groupName, name: groupName };
        const attempts = [log, ...(log.retry_errors ?? [])];
        const routes = attempts.flatMap(attempt => {
            const key = attempt.target_channel_key || '';
            const legacy = !attempt.target_channel_id && !attempt.target_channel_name && key
                ? prefixes.find(([, name]) => key === name || key.startsWith(`${name} `)) : undefined;
            const id = attempt.target_channel_id || legacy?.[0];
            const name = attempt.target_channel_name || (id ? channelById.get(id) : undefined) || key;
            return name ? [{ id: id ? String(id) : `name:${name}`, name }] : [];
        });
        const terms = [groupName, groupById.get(log.group_id), log.model, ...routes.map(route => route.name), ...attempts.map(attempt => attempt.target_model)];
        return { log, group, routes, terms: terms.filter((term): term is string => Boolean(term)).map(term => term.toLowerCase()) };
    });
}

export function filterLogs(rows: ReturnType<typeof describeLogs>, filters: LogFilters) {
    const query = filters.query.trim().toLowerCase();
    return rows.filter(({ log, group, routes, terms }) =>
        (!query || terms.some(term => term.includes(query))) &&
        (!filters.channels.length || routes.some(route => filters.channels.includes(route.id))) &&
        (!filters.groups.length || filters.groups.includes(group.id)) &&
        (!filters.statuses.length || filters.statuses.some(status => status === 'inProgress' ? ['running', 'committed'].includes(log.status)
            : status === 'notFailed' ? ['success', 'canceled'].includes(log.status) : log.status === status))
    ).map(({ log }) => log).sort((a, b) => filters.order === 'oldest' ? a.id - b.id : b.id - a.id);
}

export function logOptions(values: { id: string; name: string }[], selected: string[], labels: Record<string, string>) {
    const options = new Map<string, string>();
    for (const { id, name } of values) if (id && name && !options.has(id)) options.set(id, name);
    for (const id of selected) if (!options.has(id) && labels[id]) options.set(id, labels[id]);
    return [...options].sort((a, b) => a[1].localeCompare(b[1]));
}

export const logActionCopy = {
    zh_hans: {
        search: '搜索日志', placeholder: '渠道名称、分组名称或模型名称', clearSearch: '清除搜索', clear: '清空日志', filter: '筛选排序',
        channel: '渠道', allChannels: '全部渠道', group: '分组', allGroups: '全部分组', status: '请求结果', allStatuses: '全部结果',
        inProgress: '正在进行', failed: '请求失败', notFailed: '未失败（成功或取消）', success: '请求成功', canceled: '已取消', order: '时间排序', newest: '最新在前', oldest: '最早在前',
        reset: '重置筛选排序', noMatches: '没有符合条件的日志', resetAll: '清除搜索和筛选',
        clearTitle: '清空已完成的日志？', clearDescription: '只清空日志，不影响主页统计或正在进行的请求。',
        cancel: '取消', confirm: '确认清空', pending: '清空中…', cleared: '已清空已完成的日志', clearFailed: '清空日志失败，请重试',
    },
    zh_hant: {
        search: '搜尋日誌', placeholder: '渠道名稱、分組名稱或模型名稱', clearSearch: '清除搜尋', clear: '清空日誌', filter: '篩選排序',
        channel: '渠道', allChannels: '全部渠道', group: '分組', allGroups: '全部分組', status: '請求結果', allStatuses: '全部結果',
        inProgress: '進行中', failed: '請求失敗', notFailed: '未失敗（成功或取消）', success: '請求成功', canceled: '已取消', order: '時間排序', newest: '最新在前', oldest: '最早在前',
        reset: '重設篩選排序', noMatches: '沒有符合條件的日誌', resetAll: '清除搜尋和篩選',
        clearTitle: '清空已完成的日誌？', clearDescription: '只清空日誌，不影響首頁統計或進行中的請求。',
        cancel: '取消', confirm: '確認清空', pending: '清空中…', cleared: '已清空已完成的日誌', clearFailed: '清空日誌失敗，請重試',
    },
    en: {
        search: 'Search logs', placeholder: 'Channel, group, or model name', clearSearch: 'Clear search', clear: 'Clear logs', filter: 'Filter and sort',
        channel: 'Channel', allChannels: 'All channels', group: 'Group', allGroups: 'All groups', status: 'Request result', allStatuses: 'All results',
        inProgress: 'In progress', failed: 'Failed', notFailed: 'Not failed (succeeded or canceled)', success: 'Succeeded', canceled: 'Canceled', order: 'Time order', newest: 'Newest first', oldest: 'Oldest first',
        reset: 'Reset filters and sort', noMatches: 'No matching logs', resetAll: 'Clear search and filters',
        clearTitle: 'Clear completed logs?', clearDescription: 'This clears logs only. Usage statistics and in-progress requests are kept.',
        cancel: 'Cancel', confirm: 'Clear logs', pending: 'Clearing…', cleared: 'Completed logs cleared', clearFailed: 'Could not clear logs. Try again.',
    },
};
