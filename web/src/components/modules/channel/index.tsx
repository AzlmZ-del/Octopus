import { useMemo, useRef } from 'react';
import { ArrowUpAZ } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useChannelStats, useChannelStatsByPeriod, useChannelBalanceCache, type ChannelStatsFormatted } from '@/api/channel';
import { PageActions, usePageActionsStore } from '@/components/common/PageActions';
import { MorphingDialogDescription } from '@/components/ui/morphing-dialog';
import { Card } from './Card';
import { ChannelForm } from './Form';
import { VirtualizedGrid } from '@/components/common/VirtualizedGrid';

const channelSortOrders = ['asc', 'desc', 'countAsc', 'countDesc', 'costAsc', 'costDesc'] as const;
type ChannelSortOrder = typeof channelSortOrders[number];
const isChannelSortOrder = (value: unknown): value is ChannelSortOrder => channelSortOrders.some(order => order === value);
const readChannelSort = (value: unknown): ChannelSortOrder => isChannelSortOrder(value) ? value : 'asc';

function compareChannels(left: ChannelStatsFormatted & { displayStats?: ChannelStatsFormatted['formatted'] }, right: ChannelStatsFormatted & { displayStats?: ChannelStatsFormatted['formatted'] }, sort: ChannelSortOrder) {
    const name = left.channel_name.localeCompare(right.channel_name);
    if (sort === 'asc' || sort === 'desc') return sort === 'desc' ? -name : name;
    const field = sort.startsWith('count') ? 'request_count' : 'total_cost';
    const delta = (left.displayStats ?? left.formatted)[field].raw - (right.displayStats ?? right.formatted)[field].raw;
    return (sort.endsWith('Desc') ? -delta : delta) || name;
}

// ChannelActions 向稳定顶栏提供渠道页面的搜索、视图选项和创建入口。
export function ChannelActions() {
    const t = useTranslations('toolbar');
    const searchTerm = usePageActionsStore((state) => state.searchTerms.channel || '');
    const layout = usePageActionsStore((state) => state.layouts.channel || 'grid');
    const sortOrder = usePageActionsStore((state) => readChannelSort(state.sortOrders.channel));
    const filter = usePageActionsStore((state) => state.channelFilter);
    const setSearchTerm = usePageActionsStore((state) => state.setSearchTerm);
    const setLayout = usePageActionsStore((state) => state.setLayout);
    const setSort = usePageActionsStore((state) => state.setSort);
    const setFilter = usePageActionsStore((state) => state.setChannelFilter);

    return (
        <PageActions
            dialogClassName="h-[31rem] w-full md:max-w-3xl"
            searchTerm={searchTerm}
            onSearchTermChange={(value) => setSearchTerm('channel', value)}
            layout={layout}
            onLayoutChange={(value) => setLayout('channel', value)}
            sortOptions={[
                { value: 'asc', label: t('popover.nameAsc'), icon: ArrowUpAZ },
                { value: 'desc', label: t('popover.nameDesc'), icon: ArrowUpAZ },
                { value: 'countAsc', label: t('popover.countAsc'), icon: ArrowUpAZ },
                { value: 'countDesc', label: t('popover.countDesc'), icon: ArrowUpAZ },
                { value: 'costAsc', label: t('popover.costAsc'), icon: ArrowUpAZ },
                { value: 'costDesc', label: t('popover.costDesc'), icon: ArrowUpAZ },
            ]}
            sortValue={sortOrder}
            onSortChange={(value) => {
                if (isChannelSortOrder(value)) setSort('channel', value);
            }}
            filterOptions={[
                { value: 'all', label: t('popover.filter.channel.all') },
                { value: 'enabled', label: t('popover.filter.channel.enabled') },
                { value: 'disabled', label: t('popover.filter.channel.disabled') },
            ]}
            filterValue={filter}
            onFilterChange={(value) => {
                if (value === 'all' || value === 'enabled' || value === 'disabled') setFilter(value);
            }}
        >
            <div className="flex min-h-0 w-full flex-1 flex-col">
                <MorphingDialogDescription disableLayoutAnimation className="min-h-0 flex-1">
                    <ChannelForm />
                </MorphingDialogDescription>
            </div>
        </PageActions>
    );
}

// Channel 渲染渠道列表正文。
export function Channel({ active = true }: { active?: boolean } = {}) {
    const { data: statsData } = useChannelStats();
    const { data: dailyStats } = useChannelStatsByPeriod(1);
    const dailyById = new Map(dailyStats?.map(channel => [channel.channel_id, channel.formatted]));
    const { data: balances } = useChannelBalanceCache();
    const baselines = useRef(new Map<number, { channel: ChannelStatsFormatted; daily?: ChannelStatsFormatted['formatted'] }>());
    const currentIds = new Set(statsData?.map(channel => channel.channel_id));
    for (const id of baselines.current.keys()) if (!currentIds.has(id)) baselines.current.delete(id);
    const displayedChannels = (statsData ?? []).map(channel => {
        const id = channel.channel_id;
        if (!channel.balance_sync_enabled) {
            baselines.current.delete(id);
            return { ...channel, dailyStats: dailyById.get(id) };
        }
        if (!baselines.current.has(id)) baselines.current.set(id, { channel, daily: dailyById.get(id) });
        const baseline = baselines.current.get(id)!;
        const paired = balances?.[id];
        return {
            ...channel,
            models: paired?.channel_stats?.models ?? baseline.channel.models,
            displayStats: paired?.channel_stats?.formatted ?? baseline.channel.formatted,
            dailyStats: paired?.daily_stats?.formatted ?? baseline.daily,
        };
    });
    const searchTerm = usePageActionsStore((state) => state.searchTerms.channel || '');
    const layout = usePageActionsStore((state) => state.layouts.channel || 'grid');
    const sortOrder = usePageActionsStore((state) => readChannelSort(state.sortOrders.channel));
    const filter = usePageActionsStore((state) => state.channelFilter);

    // 先按搜索词和启用状态过滤, 再按当前展示快照排序
    const visibleChannels = useMemo(() => {
        const term = searchTerm.toLowerCase().trim();
        const matched = displayedChannels.filter((channel) => {
            if (term && !channel.channel_name.toLowerCase().includes(term)) return false;
            if (filter === 'enabled') return channel.enabled;
            if (filter === 'disabled') return !channel.enabled;
            return true;
        });

        return matched.sort((a, b) => compareChannels(a, b, sortOrder));
    }, [displayedChannels, searchTerm, filter, sortOrder]);

    return (
        <VirtualizedGrid
            items={visibleChannels}
            layout={layout}
            columns={{ default: 1, sm: 2, md: 3, lg: 4, xl: 5, '2xl': 6 }}
            estimateItemHeight={232}
            getItemKey={(channel) => `channel-${channel.channel_id}`}
            renderItem={(channel) => (
                <Card channel={channel} active={active} dailyStats={channel.dailyStats} balance={balances?.[channel.channel_id]} />
            )}
        />
    );
}
