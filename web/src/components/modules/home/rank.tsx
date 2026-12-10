import { ArrowDown, ArrowUp, TrendingUp } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useChannelStatsByPeriod } from '@/api/channel';
import { PERIOD_DAYS, useHomeViewStore, type MetricKey, type RankSort } from './store';
import { cacheRate, useGroupStatsByPeriod, type StatsMetricsFormatted } from '@/api/stats';
import './rank.css';

// 榜单只展示这几项, 渠道可直接复用 api/channel 已算好的 formatted。
// 输入与命中词元只取其 raw: 缓存率要按累计 Tokens 重算, 直接平均各条目的百分比会算错。
type RankMetrics = Pick<
    StatsMetricsFormatted,
    'total_cost' | 'total_token' | 'request_count' | 'request_success' | 'request_failed' | 'input_token' | 'cached_token'
>;

// 榜单中的一个条目, 渠道和模型共用。
// 主标题是否被渠道名模糊开关糊掉由 blurName 决定: 渠道榜的标题本身就是渠道名, 模型榜的模型名不是。
interface RankItem {
    id: string;
    name: string; // 渠道榜为渠道名, 模型榜为模型名。
    blurName?: boolean; // 为真时模糊主标题, 仅渠道榜需要。
    formatted: RankMetrics;
}

// RANK_COLUMNS 是榜单三列的展示与排序顺序: 次数, 词元, 金额。
// 它同时是表头的排序入口 —— 表头顺序与数据列的渲染顺序必须一致。
const RANK_COLUMNS = ['count', 'tokens', 'cost'] as const;

// RankCard 渲染单个排行榜。三个指标(次数 / 词元 / 金额)一行全展示, 点表头按该列排序, 再点同一列翻转方向。
function RankCard({
    title,
    hint,
    items,
    sort,
    onSortChange,
    hideChannelName,
}: {
    title: string;
    hint?: string;
    items: RankItem[];
    sort: RankSort;
    onSortChange: (value: RankSort) => void;
    hideChannelName?: boolean;
}) {
    const t = useTranslations('home.rank');
    const tMetric = useTranslations('home.metric');
    const sortField = sort.key === 'cost' ? 'total_cost' : sort.key === 'count' ? 'request_count' : 'total_token';
    const ranked = [...items].sort((a, b) => {
        const diff = b.formatted[sortField].raw - a.formatted[sortField].raw;
        return sort.desc ? diff : -diff;
    });

    const total = ranked.reduce((sum, item) => sum + Math.max(0, item.formatted[sortField].raw), 0);
    const toggleSort = (key: MetricKey) => {
        onSortChange(sort.key === key ? { key, desc: !sort.desc } : { key, desc: true });
    };
    const sortButtons = RANK_COLUMNS.map((key) => {
        const active = sort.key === key;
        return (
            <button
                key={key}
                type="button"
                data-active={active || undefined}
                aria-pressed={active}
                onClick={() => toggleSort(key)}
                className={`octo-rank-sort tabular-nums transition-colors ${active ? 'is-active' : ''}`}
            >
                {tMetric(key)}
                <span className="octo-rank-sort-icon" aria-hidden>
                    {active ? (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />) : null}
                </span>
            </button>
        );
    });

    return (
        <div className="octo-rank-card rounded-3xl bg-card text-card-foreground border-border border">
            <div className="octo-rank-topbar">
                <div className="octo-rank-title-wrap">
                    <div className="octo-rank-title-line">
                        <h3 className="font-semibold text-base">{title}</h3>
                        {ranked.length > 0 && <span className="octo-rank-total-count tabular-nums">{ranked.length}</span>}
                    </div>
                    {hint ? <p className="text-xs text-muted-foreground mt-0.5">{hint}</p> : null}
                </div>
                {ranked.length > 0 && <div className="octo-rank-compact-sorts">{sortButtons}</div>}
            </div>
            {ranked.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                    <TrendingUp className="w-12 h-12 mb-3 opacity-30" />
                    <p className="text-sm">{t('noData')}</p>
                </div>
            ) : (
                <div className="octo-rank-table">
                    <div className="octo-rank-row octo-rank-header">
                        <div />
                        <div />
                        {sortButtons}
                    </div>
                    <div className="octo-rank-body">
                        {ranked.map((item, index) => {
                            const hitRate = cacheRate(item.formatted.input_token.raw, item.formatted.cached_token.raw);
                            const count = item.formatted.request_count.raw;
                            const successRate = count > 0 ? item.formatted.request_success.raw / count * 100 : 0;
                            const share = total > 0 ? Math.min(100, Math.max(0, item.formatted[sortField].raw / total * 100)) : 0;
                            const hasErrors = item.formatted.request_failed.raw > 0;

                            return (
                                <div key={item.id} className="octo-rank-row" data-rank={index < 3 ? index + 1 : undefined}>
                                    <div className="octo-rank-badge tabular-nums">{index + 1}</div>
                                    <div className="octo-rank-entity min-w-0">
                                        <div className="octo-rank-name-row">
                                            <p
                                                className={`octo-rank-name font-semibold text-sm truncate ${hideChannelName && item.blurName ? 'select-none blur-[3px]' : ''}`}
                                                title={hideChannelName && item.blurName ? undefined : item.name}
                                            >
                                                {item.name}
                                            </p>
                                            <span className="octo-rank-share tabular-nums">{share.toFixed(share >= 10 || share === 0 ? 0 : 1)}%</span>
                                        </div>
                                        <div className="octo-rank-bar" aria-hidden>
                                            <div className="octo-rank-bar-fill" style={{ width: `${share}%` }} />
                                        </div>
                                        <div className="octo-rank-meta">
                                            <span className="octo-rank-chip">{t('cacheRate')} <strong className="tabular-nums">{hitRate.toFixed(1)}%</strong></span>
                                            {count > 0 && <span className="octo-rank-chip">{t('successRate')} <strong className="tabular-nums">{successRate.toFixed(1)}%</strong></span>}
                                        </div>
                                    </div>
                                    <div className="octo-rank-cell octo-rank-cell-count" data-active={sort.key === 'count' || undefined}>
                                        <span className="octo-rank-cell-label">{tMetric('count')}</span>
                                        <div className="octo-rank-count-main tabular-nums">
                                            <span className="octo-rank-num">
                                                {item.formatted.request_count.formatted.value}
                                                {item.formatted.request_count.formatted.unit && <span className="octo-rank-unit">{item.formatted.request_count.formatted.unit}</span>}
                                            </span>
                                            <span className="octo-rank-count-sub">
                                                <span className="octo-rank-ok">{item.formatted.request_success.formatted.value}{item.formatted.request_success.formatted.unit}</span>
                                                <span className="octo-rank-sep">/</span>
                                                <span className={hasErrors ? 'octo-rank-err' : 'octo-rank-zero'}>{item.formatted.request_failed.formatted.value}{item.formatted.request_failed.formatted.unit}</span>
                                            </span>
                                        </div>
                                    </div>
                                    <div className="octo-rank-cell" data-active={sort.key === 'tokens' || undefined}>
                                        <span className="octo-rank-cell-label">{tMetric('tokens')}</span>
                                        <div className="octo-rank-metric tabular-nums">
                                            <span className="octo-rank-num">{item.formatted.total_token.formatted.value}</span>
                                            {item.formatted.total_token.formatted.unit && <span className="octo-rank-unit">{item.formatted.total_token.formatted.unit}</span>}
                                        </div>
                                    </div>
                                    <div className="octo-rank-cell" data-active={sort.key === 'cost' || undefined}>
                                        <span className="octo-rank-cell-label">{tMetric('cost')}</span>
                                        <div className="octo-rank-metric tabular-nums">
                                            <span className="octo-rank-num">{item.formatted.total_cost.formatted.value}</span>
                                            {item.formatted.total_cost.formatted.unit && <span className="octo-rank-unit">{item.formatted.total_cost.formatted.unit}</span>}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}

// Rank 并列渠道榜和分组榜, 两榜各自独立排序, 统计范围跟随首页共用的时间周期。
export function Rank() {
    const period = useHomeViewStore((state) => state.chartPeriod);
    const { data: channelStats } = useChannelStatsByPeriod(PERIOD_DAYS[period]);
    const { data: groupStats } = useGroupStatsByPeriod(PERIOD_DAYS[period]);
    const t = useTranslations('home.rank');
    const isChannelNameHidden = useHomeViewStore((state) => state.isChannelNameHidden);
    const channelRankSort = useHomeViewStore((state) => state.channelRankSort);
    const setChannelRankSort = useHomeViewStore((state) => state.setChannelRankSort);
    const groupRankSort = useHomeViewStore((state) => state.groupRankSort);
    const setGroupRankSort = useHomeViewStore((state) => state.setGroupRankSort);

    const channelItems: RankItem[] = (channelStats ?? []).map((channel) => ({
        id: `channel-${channel.channel_id}`,
        name: channel.channel_name,
        blurName: true,
        formatted: channel.formatted,
    }));

    // 分组榜直接读按请求归属的分组统计: 同一渠道同一模型多把 Key 只记实际打到该组的请求,
    // 同一上游模型被多个分组引用时各记各的, 不再按成员复制渠道模型总量。
    const groupItems: RankItem[] = (groupStats ?? []).map((group) => ({
        id: `group-${group.group_id}`,
        name: group.group_name,
        formatted: group.formatted,
    }));

    return (
        <div className="grid grid-cols-1 @3xl/home:grid-cols-2 gap-4">
            <RankCard
                title={t('channel')}
                items={channelItems}
                sort={channelRankSort}
                onSortChange={setChannelRankSort}
                hideChannelName={isChannelNameHidden}
            />
            <RankCard
                title={t('group')}
                items={groupItems}
                sort={groupRankSort}
                onSortChange={setGroupRankSort}
            />
        </div>
    );
}
