import {
    MorphingDialog,
    MorphingDialogTrigger,
    MorphingDialogContainer,
    MorphingDialogContent,
    MorphingDialogDescription,
    useMorphingDialog,
} from '@/components/ui/morphing-dialog';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckCircle2, Copy, DollarSign, Download, Eye, EyeOff, MessageSquare, Pencil, Share2, Trash2, X, XCircle } from 'lucide-react';
import { snapdom } from '@zumer/snapdom';
import { createPortal } from 'react-dom';
import { IconButton } from '@/components/common/IconButton';
import { usePortalContainer } from '@/provider/portal';
import { type ChannelBalanceState, type ChannelStatsFormatted, useDeleteChannel, useEnableChannel } from '@/api/channel';
import { usePageActionsStore } from '@/components/common/PageActions';
import { ChannelStats } from './Stats';
import { ChannelForm } from './Form';
import { useTranslations } from 'use-intl';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatedNumber } from '@/components/common/AnimatedNumber';
import { LocalSpend, SingleSpend } from './Spend';

// 金额展示: 参考版对本地开销与账户余额都保留两位小数。
const amountText = (value: unknown) => {
    const amount = value == null ? NaN : Number(value);
    return Number.isFinite(amount) ? amount.toFixed(2) : '—';
};

function SpendHint({ text, label, color, local = false }: { text: string; label: string; color?: string; local?: boolean }) {
    if (!text) return null;
    return <span aria-label={label} title={label}
        className={local ? 'text-destructive font-bold tabular-nums octo-today-local-spend' : 'font-bold tabular-nums octo-today-request-count'}
        style={{ color, fontSize: 10, lineHeight: 1.4, marginRight: 8, whiteSpace: 'nowrap' }}>{text}</span>;
}

// Card 展示单个渠道的概览; 名称, 启停与统计都在同一条统计查询里, 整份配置只在点开编辑时另取。
type CardProps = {
    channel: ChannelStatsFormatted & { displayStats?: ChannelStatsFormatted['formatted'] };
    balance?: ChannelBalanceState;
    dailyStats?: ChannelStatsFormatted['formatted'];
    active?: boolean;
};

export function Card(props: CardProps) {
    return <MorphingDialog><CardBody {...props} /></MorphingDialog>;
}

function CardBody({ channel, balance, dailyStats, active = true }: CardProps) {
    const t = useTranslations('channel.card');
    const statsText = useTranslations('channel.stats');
    const common = useTranslations('common');
    const { setIsOpen } = useMorphingDialog();
    const portal = usePortalContainer();
    const deleteChannel = useDeleteChannel();
    const [hidden, setHidden] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const [isSharing, setIsSharing] = useState(false);
    const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const snapshotRef = useRef<HTMLDivElement>(null);
    useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

    const handleShare = async (isCurrent = () => true) => {
        const content = snapshotRef.current ?? contentRef.current;
        if (!content) return;
        const stage = content.ownerDocument.createElement('div');
        stage.className = 'rounded-3xl bg-card px-4 py-2 text-card-foreground';
        Object.assign(stage.style, { position: 'fixed', top: '0', left: '-10000px', width: '768px' });
        stage.appendChild(content.cloneNode(true));
        (content.closest('[data-octopus-candidate]') ?? content.parentElement)!.appendChild(stage);
        setIsSharing(true);
        try {
            const blob = await snapdom.toBlob(stage, { type: 'png', scale: 2, embedFonts: true, exclude: ['[data-share-exclude]'], excludeMode: 'remove' });
            if (isCurrent()) setPreview({ url: URL.createObjectURL(blob), blob });
        } catch (error) {
            if (isCurrent()) toast.error(error instanceof Error ? error.message : String(error));
        } finally {
            stage.remove();
            if (isCurrent()) setIsSharing(false);
        }
    };

    const handleCopyImage = async () => {
        if (!preview) return;
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': preview.blob })]);
            toast.success(common('copy.success'));
        } catch { toast.error(common('copy.failed')); }
    };

    const handleDownloadImage = () => {
        if (!preview) return;
        const link = document.createElement('a');
        link.href = preview.url;
        link.download = `channel-${channel.channel_id}.png`;
        link.click();
    };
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
        ? `+${todayCost.toFixed(2)}` : '';
    const balanceToday = Number(balance?.today_usage);
    const todayBalanceSpend = Number.isFinite(balanceToday) && Number(balanceToday.toFixed(2)) > 0 ? `-${balanceToday.toFixed(2)}` : '';
    const tiles: { key: string; icon: ReactNode; label: string; value: string; unit?: string; hint?: string; hintLabel?: string; color?: string; local?: boolean }[] = [
        { key: 'requests', icon: <MessageSquare className="size-4 shrink-0 text-primary" />, label: t('requestCount'), value: metrics.request_count.formatted.value, unit: metrics.request_count.formatted.unit, hint: todayCounts[0], hintLabel: t('todayRequestCount'), color: '#7C3AED' },
        { key: 'success', icon: <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />, label: t('successRequests'), value: metrics.request_success.formatted.value, hint: todayCounts[1], hintLabel: t('todaySuccessRequests'), color: 'var(--color-emerald-500)' },
        { key: 'failed', icon: <XCircle className="size-4 shrink-0 text-destructive" />, label: t('failedRequests'), value: metrics.request_failed.formatted.value, hint: todayCounts[2], hintLabel: t('todayFailedRequests'), color: 'var(--destructive)' },
        { key: 'local', icon: <DollarSign className="size-4 shrink-0 text-primary" />, label: t('localSpending'), value: amountText(metrics.total_cost.raw), hint: todaySpend, hintLabel: t('todayLocalSpending'), local: true },
        { key: 'balance', icon: <DollarSign className="size-4 shrink-0 text-primary" />, label: t('accountBalance'), value: amountText(balance?.balance) },
    ];
    const visibleTiles = layout === 'list' ? tiles : [tiles[0], tiles[3], tiles[4]];
    useEffect(() => {
        if (!isSharing) return;
        let current = true;
        void handleShare(() => current);
        return () => { current = false; };
    }, [isSharing]);
    const actions = <div data-share-exclude className="flex shrink-0 items-center gap-1.5">
        <IconButton className="size-7" tip={statsText(hidden ? 'showName' : 'hideName')} aria-pressed={hidden} onClick={() => setHidden(!hidden)}>
            {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </IconButton>
        <IconButton className="size-7" tip={statsText('share')} disabled={isSharing} onClick={() => setIsSharing(true)}><Share2 className="size-4" /></IconButton>
        {confirmingDelete ? <>
            <IconButton className="size-7" tip={statsText('cancel')} disabled={deleteChannel.isPending} onClick={() => setConfirmingDelete(false)}><X className="size-4" /></IconButton>
            <IconButton className="size-7 text-destructive hover:text-destructive/70" tip={statsText('confirmDelete')} disabled={deleteChannel.isPending}
                onClick={() => deleteChannel.mutate(channel.channel_id, { onSuccess: () => { setConfirmingDelete(false); setIsOpen(false); } })}><Check className="size-4" /></IconButton>
        </> : <>
            <IconButton className="size-7" tip={statsText('edit')} onClick={() => { setOpenInEditing(true); setIsOpen(true); }}><Pencil className="size-4" /></IconButton>
            <IconButton className="size-7 hover:text-destructive" tip={statsText('delete')} onClick={() => setConfirmingDelete(true)}><Trash2 className="size-4" /></IconButton>
        </>}
    </div>;

    const handleEnableChange = (checked: boolean) => {
        enableChannel.mutate(
            { id: channel.channel_id, enabled: checked },
            {
                onSuccess: () => {
                    toast.success(checked ? t('toast.enabled') : t('toast.disabled'), {
                        toasterId: 'channel-switch',
                        icon: checked ? <CheckCircle2 className="size-4 shrink-0 text-emerald-500" /> : <XCircle className="size-4 shrink-0 text-destructive" />,
                    });
                },
                onError: (error) => {
                    toast.error(error.message);
                },
            }
        );
    };

    return (
        <>
            <MorphingDialogTrigger className="w-full">
                <article
                    onClickCapture={event => { if (!(event.target as Element).closest('[data-channel-actions]')) setOpenInEditing(false); }}
                    className="flex flex-col gap-4 rounded-3xl border border-border bg-card text-card-foreground p-4"
                >
                    <header className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className={`flex min-w-0 items-baseline gap-2 ${hidden ? 'select-none blur-[3px]' : ''}`} style={{ flex: '1 1 6rem' }}>
                            <span className="truncate text-lg font-bold">{channel.channel_name}</span>
                            <span className="shrink-0 text-sm font-normal text-muted-foreground">{t('modelsCount', { count: channel.models.length })}</span>
                        </h3>
                        <div data-channel-actions className="ml-auto flex shrink-0 items-center gap-2" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                            {actions}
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
                        {visibleTiles.map(({ key, icon, label, value, unit, hint, hintLabel, color, local }) => (
                            <div key={key} data-channel-metric={key} className="rounded-2xl border border-border/70 bg-background/80 p-2">
                                <dt className={`${layout === 'list' ? 'mb-1 ' : ''}flex items-center gap-1.5 text-xs text-muted-foreground`}>
                                    {icon}
                                    <span className="truncate">{label}</span>
                                    {local ? <LocalSpend amount={metrics.total_cost.raw} /> : key === 'balance' && todayBalanceSpend && <SingleSpend balance={balance} label={t('singleSpending')} />}
                                </dt>
                                <dd className={layout === 'list' ? 'text-right text-xl font-bold' : 'mt-1 text-right text-xl font-bold'}
                                    style={key === 'balance' && todayBalanceSpend ? { whiteSpace: 'nowrap' } : undefined}>
                                    {key === 'balance' && todayBalanceSpend && <span aria-label={t('todayBalanceSpending')} title={t('todayBalanceSpending')}
                                        className="text-destructive font-bold" style={{ fontSize: 10, lineHeight: 1.4, marginRight: 8 }}>
                                        <AnimatedNumber value={todayBalanceSpend} grouping={false} updatesOnly active={active} />
                                    </span>}
                                    {hint && hintLabel && <SpendHint text={hint} label={hintLabel} color={color} local={local} />}
                                    {value !== '—' && (key !== 'balance' || todayBalanceSpend)
                                        ? <AnimatedNumber value={value} grouping={false} updatesOnly active={active} /> : value}
                                    {unit && <span className="ml-1 text-xs font-normal text-muted-foreground">{unit}</span>}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </article>
            </MorphingDialogTrigger>

            <MorphingDialogContainer>
                <MorphingDialogContent
                    dismissOnClickOutside
                    className="relative flex h-[30.5rem] w-full max-w-[calc(100vw-1rem)] flex-col md:h-[31rem] md:max-w-3xl max-h-[calc(100dvh-1rem)] bg-card text-card-foreground p-3 md:p-4 rounded-2xl md:rounded-3xl overflow-hidden"
                >
                    {/* 高度固定在外层, 正文随可用空间收缩: 切换时两者同高, 弹窗才不会随内容缩放。
                        两个视图绝对定位重叠, 退场与入场同时进行: 串行会在两段动画之间留出谁都不在的空档。
                        重叠期间旧视图 pointer-events-none, 否则正在淡出的那份还能挡住点击。
                        位移方向表达前进与后退: 进编辑时表单自右侧推入, 返回统计时反向。 */}
                    <MorphingDialogDescription className="relative min-h-0 flex-1">
                        <AnimatePresence initial={false}>
                            {openInEditing ? (
                                <motion.div
                                    key="form"
                                    initial={{ opacity: 0, x: 20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: 20, pointerEvents: 'none' }}
                                    transition={{ type: 'tween', duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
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
                                    transition={{ type: 'tween', duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                                    className="absolute inset-0 overflow-y-auto overscroll-contain"
                                >
                                    <ChannelStats
                                        channel={channel}
                                        hidden={hidden}
                                        actions={actions}
                                        contentRef={contentRef}
                                    />
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </MorphingDialogDescription>
                </MorphingDialogContent>
            </MorphingDialogContainer>
            {isSharing && <div aria-hidden="true" inert className="fixed top-0 rounded-3xl bg-card px-4 py-2 text-card-foreground" style={{ left: '-10000px', width: 768, pointerEvents: 'none' }}>
                <ChannelStats channel={channel} hidden={hidden} contentRef={snapshotRef} />
            </div>}
            {preview && portal && createPortal(<div className="absolute inset-0 z-60 flex flex-col items-center justify-center gap-3 rounded-3xl bg-card/95 p-4 backdrop-blur-sm">
                <img src={preview.url} alt="" className="max-h-[70vh] min-h-0 w-auto max-w-full rounded-2xl border border-border object-contain" />
                <div className="flex shrink-0 items-center gap-2">
                    <button type="button" aria-label={common('copy.success')} onClick={handleCopyImage} className="flex size-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground active:scale-95"><Copy className="size-4" /></button>
                    <button type="button" onClick={handleDownloadImage} className="flex size-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground active:scale-95"><Download className="size-4" /></button>
                    <button type="button" aria-label={statsText('cancel')} onClick={() => setPreview(null)} className="flex size-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground active:scale-95"><X className="size-4" /></button>
                </div>
            </div>, portal)}
        </>
    );
}
