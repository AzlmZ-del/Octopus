import {
    MorphingDialog,
    MorphingDialogTrigger,
    MorphingDialogContainer,
    MorphingDialogContent,
    MorphingDialogDescription,
} from '@/components/ui/morphing-dialog';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, DollarSign, MessageSquare, XCircle } from 'lucide-react';
import { type ChannelBalanceState, type ChannelStatsFormatted, useEnableChannel } from '@/api/channel';
import { usePageActionsStore } from '@/components/common/PageActions';
import { ChannelStats } from './Stats';
import { ChannelForm } from './Form';
import { useTranslations } from 'use-intl';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { useState } from 'react';

// 金额展示: 参考版对本地开销与账户余额都保留两位小数。
const amountText = (value: unknown) => {
    const amount = value == null ? NaN : Number(value);
    return Number.isFinite(amount) ? amount.toFixed(2) : '—';
};

function SpendHint({ text, label }: { text: string; label: string }) {
    if (!text) return null;
    return <span aria-label={label} className="mr-2 text-[10px] font-bold tabular-nums text-destructive">{text}</span>;
}

// Card 展示单个渠道的概览; 名称, 启停与统计都在同一条统计查询里, 整份配置只在点开编辑时另取。
export function Card({ channel, balance, dailyStats }: {
    channel: ChannelStatsFormatted & { displayStats?: ChannelStatsFormatted['formatted'] };
    balance?: ChannelBalanceState;
    dailyStats?: ChannelStatsFormatted['formatted'];
}) {
    const t = useTranslations('channel.card');
    // 布局是渠道页共享的视图选项, 直接取用而不由列表层层传入。
    const layout = usePageActionsStore((state) => state.layouts.channel || 'grid');
    const enableChannel = useEnableChannel();
    // 弹窗默认展示统计, 编辑入口在统计视图的头部; 关闭后下次打开仍回到统计, 故点卡片时复位。
    const [openInEditing, setOpenInEditing] = useState(false);
    const metrics = channel.displayStats ?? channel.formatted;

    const todayCounts = [dailyStats?.request_count.raw, dailyStats?.request_success.raw, dailyStats?.request_failed.raw]
        .map(count => count !== undefined && Number.isSafeInteger(count) && count > 0 ? `+${count}` : '');
    const todayCost = dailyStats?.total_cost.raw;
    const todaySpend = todayCost !== undefined && Number.isFinite(todayCost) && Number(todayCost.toFixed(2)) > 0
        ? `-${todayCost.toFixed(2)}` : '';
    // 单次消耗: 余额侧在最近一次消费后 5 秒内提供。
    const singleUsage = Number(balance?.single_usage);
    const singleSpend = Number.isFinite(singleUsage) && singleUsage > 0 && Date.now() - Number(balance?.usage_at) < 5000
        ? `-${singleUsage.toFixed(2)}`
        : '';

    // 磁贴顺序与参考版一致: 请求次数, 成功, 失败, 本地开销, 账户余额。
    const tiles: { icon: React.ReactNode; label: string; value: string; unit?: string; hint?: string; hintLabel?: string }[] = [
        { icon: <MessageSquare className="size-4 shrink-0 text-primary" />, label: t('requestCount'), value: metrics.request_count.formatted.value, unit: metrics.request_count.formatted.unit, hint: todayCounts[0], hintLabel: t('todayRequestCount') },
        { icon: <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />, label: t('successRequests'), value: metrics.request_success.formatted.value, hint: todayCounts[1], hintLabel: t('todaySuccessRequests') },
        { icon: <XCircle className="size-4 shrink-0 text-destructive" />, label: t('failedRequests'), value: metrics.request_failed.formatted.value, hint: todayCounts[2], hintLabel: t('todayFailedRequests') },
        { icon: <DollarSign className="size-4 shrink-0 text-primary" />, label: t('localSpending'), value: amountText(metrics.total_cost.raw), hint: todaySpend, hintLabel: t('todayLocalSpending') },
        { icon: <DollarSign className="size-4 shrink-0 text-primary" />, label: t('accountBalance'), value: amountText(balance?.balance), hint: singleSpend, hintLabel: t('singleSpending') },
    ];

    const handleEnableChange = (checked: boolean) => {
        enableChannel.mutate(
            { id: channel.channel_id, enabled: checked },
            {
                onSuccess: () => {
                    toast.success(checked ? t('toast.enabled') : t('toast.disabled'));
                },
                onError: (error) => {
                    toast.error(error.message);
                },
            }
        );
    };

    return (
        <MorphingDialog>
            <MorphingDialogTrigger className="w-full">
                <article
                    onClickCapture={() => setOpenInEditing(false)}
                    className="flex flex-col gap-4 rounded-3xl border border-border bg-card text-card-foreground p-4"
                >
                    <header className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="flex min-w-0 items-baseline gap-2" style={{ flex: '1 1 6rem' }}>
                            <span className="truncate text-lg font-bold">{channel.channel_name}</span>
                            <span className="shrink-0 text-sm font-normal text-muted-foreground">{t('modelsCount', { count: channel.models.length })}</span>
                        </h3>
                        <div className="ml-auto flex shrink-0 items-center gap-2">
                            <Switch
                                checked={channel.enabled}
                                onCheckedChange={handleEnableChange}
                                disabled={enableChannel.isPending}
                                onClick={(e) => e.stopPropagation()}
                            />
                        </div>
                    </header>

                    <dl
                        className={layout === 'list' ? 'grid gap-2' : 'grid grid-cols-1 gap-3'}
                        style={layout === 'list' ? { gridTemplateColumns: 'repeat(5, minmax(0, 1fr))' } : undefined}
                    >
                        {tiles.map(({ icon, label, value, unit, hint, hintLabel }) => (
                            <div key={label} className="rounded-2xl border border-border/70 bg-background/80 p-2">
                                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    {icon}
                                    <span className="truncate">{label}</span>
                                </dt>
                                <dd className={layout === 'list' ? 'text-right text-xl font-bold' : 'mt-1 text-right text-xl font-bold'}>
                                    {hint && hintLabel && <SpendHint text={hint} label={hintLabel} />}
                                    {value}
                                    {unit && <span className="ml-1 text-xs font-normal text-muted-foreground">{unit}</span>}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </article>
            </MorphingDialogTrigger>

            <MorphingDialogContainer>
                <MorphingDialogContent
                    dismissOnClickOutside={!openInEditing}
                    className="relative w-full max-w-[calc(100vw-1rem)] md:max-w-3xl max-h-[calc(100dvh-1rem)] bg-card text-card-foreground p-3 md:p-4 rounded-2xl md:rounded-3xl overflow-hidden"
                >
                    {/* 高度固定在外层, 与表单自带的高度取同一值: 切换时两者同高, 弹窗才不会随内容缩放。
                        两个视图绝对定位重叠, 退场与入场同时进行: 串行会在两段动画之间留出谁都不在的空档。
                        重叠期间旧视图 pointer-events-none, 否则正在淡出的那份还能挡住点击。
                        位移方向表达前进与后退: 进编辑时表单自右侧推入, 返回统计时反向。 */}
                    <MorphingDialogDescription className="relative h-[min(29rem,calc(100dvh-5rem))]">
                        <AnimatePresence initial={false}>
                            {openInEditing ? (
                                <motion.div
                                    key="form"
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: 20, pointerEvents: 'none' }}
                                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                                    className="absolute inset-0"
                                >
                                    <ChannelForm
                                        channelId={channel.channel_id}
                                        onBack={() => setOpenInEditing(false)}
                                    />
                                </motion.div>
                            ) : (
                                <motion.div
                                    key="stats"
                                    initial={{ opacity: 0, x: -20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: -20, pointerEvents: 'none' }}
                                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                                    className="absolute inset-0 overflow-y-auto overscroll-contain"
                                >
                                    <ChannelStats
                                        channel={channel}
                                        balance={balance}
                                        onEdit={() => setOpenInEditing(true)}
                                    />
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </MorphingDialogDescription>
                </MorphingDialogContent>
            </MorphingDialogContainer>
        </MorphingDialog>
    );
}
