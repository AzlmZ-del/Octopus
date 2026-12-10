import { Fragment, useMemo, useState, type ReactNode, type RefObject } from 'react';
import { Activity, CheckCircle2, Clock, DollarSign, FileText, MessageSquare } from 'lucide-react';
import { useTranslations } from 'use-intl';
import type { ChannelStatsFormatted } from '@/api/channel';
import type { StatsMetricsFormatted } from '@/api/stats';

type FormattedMetric = StatsMetricsFormatted['request_count'];

// 模型统计的排序维度
type ModelSortKey = 'cost' | 'count' | 'tokens';

// 成功率百分比, 无请求时按 0 处理
const successRate = (success: number, failed: number) => {
    const total = success + failed;
    return total > 0 ? (success / total) * 100 : 0;
};

// MetricValue 统一渲染数值与单位
function MetricValue({ metric }: { metric: FormattedMetric }) {
    return (
        <span>
            {metric.formatted.value}
            <span className="ml-0.5 text-xs font-normal text-muted-foreground">{metric.formatted.unit}</span>
        </span>
    );
}

export function ChannelStats({ channel, hidden = false, actions, contentRef }: {
    channel: ChannelStatsFormatted & { displayStats?: ChannelStatsFormatted['formatted'] };
    hidden?: boolean;
    actions?: ReactNode;
    contentRef?: RefObject<HTMLDivElement | null>;
}) {
    const t = useTranslations('channel.stats');
    const [modelSort, setModelSort] = useState<ModelSortKey>('cost');
    const metrics = channel.displayStats ?? channel.formatted;

    // 渠道汇总指标, 次要行承载成功率与输入/输出明细
    const summary: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: React.ReactNode }[] = [
        {
            icon: <Activity className="size-3.5 text-chart-1" />,
            label: t('totalRequests'),
            value: <MetricValue metric={metrics.request_count} />,
            sub: (
                <>
                    <span className="text-accent">{metrics.request_success.formatted.value}</span>
                    <span className="text-muted-foreground/40">/</span>
                    <span className="text-destructive">{metrics.request_failed.formatted.value}</span>
                    <span className="text-muted-foreground/40">·</span>
                    <span>{successRate(metrics.request_success.raw, metrics.request_failed.raw).toFixed(1)}%</span>
                </>
            ),
        },
        {
            icon: <FileText className="size-3.5 text-chart-3" />,
            label: t('totalToken'),
            value: <MetricValue metric={metrics.total_token} />,
            sub: (
                <>
                    <span>↓ {metrics.input_token.formatted.value}{metrics.input_token.formatted.unit}</span>
                    <span>↑ {metrics.output_token.formatted.value}{metrics.output_token.formatted.unit}</span>
                </>
            ),
        },
        {
            icon: <DollarSign className="size-3.5 text-chart-5" />,
            label: t('totalCost'),
            value: <MetricValue metric={metrics.total_cost} />,
            sub: (
                <>
                    <span>↓ {metrics.input_cost.formatted.value}{metrics.input_cost.formatted.unit}</span>
                    <span>↑ {metrics.output_cost.formatted.value}{metrics.output_cost.formatted.unit}</span>
                </>
            ),
        },
        {
            icon: <Clock className="size-3.5 text-primary" />,
            label: t('avgWaitTime'),
            value: <MetricValue metric={metrics.wait_time} />,
        },
    ];

    // 模型级统计: 按当前维度排序并计算占比, 各项格式化已由查询层完成
    const modelStats = useMemo(() => {
        const items = channel.models.map((channelModel) => {
            const { formatted } = channelModel;
            return {
                id: channelModel.model_id,
                name: channelModel.model_name,
                weight: modelSort === 'cost'
                    ? formatted.total_cost.raw
                    : modelSort === 'tokens' ? formatted.total_token.raw : formatted.request_count.raw,
                rate: successRate(formatted.request_success.raw, formatted.request_failed.raw),
                count: formatted.request_count,
                tokens: formatted.total_token,
                cost: formatted.total_cost,
            };
        });

        const total = items.reduce((sum, item) => sum + item.weight, 0);
        return items
            .sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name))
            .map((item) => ({ ...item, share: total > 0 ? (item.weight / total) * 100 : 0 }));
    }, [channel.models, modelSort]);

    const sortOptions: { key: ModelSortKey; label: string }[] = [
        { key: 'cost', label: t('sortByCost') },
        { key: 'count', label: t('sortByCount') },
        { key: 'tokens', label: t('sortByTokens') },
    ];

    return (
        // 撑满弹窗给定的高度, 两列各自拉伸填满; 内容更高时(窄屏堆成一列)继续增长, 由外层滚动。
        // 高度不能写成 @2xl/stats:h-full: 容器查询只能由祖先容器回答, 这里自己声明了 @container/stats, 查不到自己。
        // min-h-full 在分享用的屏外容器里取不到确定高度, 退化为 0, 不影响分享图。
        <div ref={contentRef} className="@container/stats cursor-default flex min-h-full w-full flex-col">
            <div className="grid flex-1 gap-4 @2xl/stats:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
                {/* 左列: 渠道汇总 */}
                <section className="flex min-h-0 flex-col gap-2">
                    <div className="flex min-h-7 items-center gap-2">
                        <h3 className={`min-w-0 truncate text-xs font-semibold tracking-wider text-muted-foreground ${hidden ? 'select-none blur-[3px]' : ''}`}>
                            {channel.channel_name}
                        </h3>
                        {actions}
                    </div>
                    {/* 宽屏下四项各占四分之一列高: 行数与 summary 的项数一致, 等分由 grid-rows-4 表达。 */}
                    <dl className="grid grid-cols-2 gap-2 @md/stats:grid-cols-4 @2xl/stats:flex-1 @2xl/stats:grid-cols-1 @2xl/stats:grid-rows-4">
                        {summary.map(({ icon, label, value, sub }) => (
                            <div key={label} className="flex flex-col rounded-2xl border bg-card p-3">
                                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    {icon}
                                    <span className="truncate">{label}</span>
                                </dt>
                                <dd className="mt-auto pt-2 text-right">
                                    <span className="block text-lg font-bold tabular-nums text-card-foreground">{value}</span>
                                    {sub && (
                                        <span className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 text-[11px] tabular-nums text-muted-foreground">
                                            {sub}
                                        </span>
                                    )}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </section>

                {/* 右列: 模型统计, 仅列出当前维度下的前五名 */}
                <section className="flex min-h-0 flex-col gap-2">
                    <div className="flex min-h-6 items-center justify-between gap-2">
                        <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            {t('models')}
                            <span className="tabular-nums">({channel.models.length})</span>
                        </h4>
                        <div className="flex shrink-0 items-center text-xs">
                            {sortOptions.map(({ key, label }, index) => (
                                <Fragment key={key}>
                                    {index > 0 && <span aria-hidden="true" className="mx-1 text-muted-foreground/40">/</span>}
                                    <button
                                        type="button"
                                        onClick={() => setModelSort(key)}
                                        aria-pressed={modelSort === key}
                                        className={`transition-colors ${modelSort === key
                                            ? 'font-medium text-foreground'
                                            : 'text-muted-foreground/50 hover:text-muted-foreground'}`}
                                    >
                                        {label}
                                    </button>
                                </Fragment>
                            ))}
                        </div>
                    </div>

                    {/* 宽屏下五项等分右列剩余高度, 与左列同为 grid 等分; 窄屏按内容取高。
                        行数固定为 5 而不是随模型数变化: 不足 5 个时行高仍按五等分, 两列的卡片高度才一致;
                        超出的模型不显示, 这里是排行摘要而非完整列表。 */}
                    {modelStats.length === 0 ? (
                        <div className="flex items-center justify-center rounded-2xl border bg-card p-6 text-center text-xs text-muted-foreground @2xl/stats:flex-1">
                            {t('noModels')}
                        </div>
                    ) : (
                        <ul className="grid gap-2 @2xl/stats:flex-1 @2xl/stats:grid-rows-5">
                            {modelStats.slice(0, 5).map((model) => (
                                <li
                                    key={model.id}
                                    className="grid gap-2 rounded-2xl border bg-card p-3 @md/stats:grid-cols-[minmax(0,1fr)_auto] @md/stats:items-center @md/stats:gap-4"
                                >
                                    <div className="min-w-0 space-y-1.5">
                                        <span className="block truncate text-sm font-medium text-card-foreground">{model.name}</span>
                                        <div className="flex items-center gap-2">
                                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                                                <div className="h-full rounded-full bg-primary" style={{ width: `${model.share}%` }} />
                                            </div>
                                            <span className="w-8 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">
                                                {model.share.toFixed(0)}%
                                            </span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular-nums @md/stats:w-64 @md/stats:grid-cols-4 @md/stats:gap-x-2">
                                        <div className="flex items-center gap-1">
                                            <MessageSquare className="size-3.5 shrink-0 text-chart-1" />
                                            <MetricValue metric={model.count} />
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <CheckCircle2 className="size-3.5 shrink-0 text-accent" />
                                            <span>{model.rate.toFixed(0)}%</span>
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <FileText className="size-3.5 shrink-0 text-chart-3" />
                                            <MetricValue metric={model.tokens} />
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <DollarSign className="size-3.5 shrink-0 text-chart-5" />
                                            <MetricValue metric={model.cost} />
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>
        </div>
    );
}
