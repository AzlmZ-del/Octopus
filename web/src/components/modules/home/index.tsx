import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Copy, Download, Eye, EyeOff, Loader2, Share2, Trash2, X } from 'lucide-react';
import { snapdom } from '@zumer/snapdom';
import { toast } from 'sonner';
import { useTranslations } from 'use-intl';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { buttonVariants } from '@/components/ui/button';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { apiRequest } from '@/api/client';
import Logo from '@/components/modules/logo';
import { Activity } from './activity';
import { Total } from './total';
import { StatsChart } from './chart';
import { Rank } from './rank';
import { useHomeViewStore } from './store';
import { useLocaleSelection } from '@/provider/locale';

// 清空统计的确认文案, 与参考版一致。
const clearStatsCopy = {
    zh_hans: {
        label: '清空统计记录',
        title: '清空全部统计记录？',
        description: '将重置所有时间范围的请求次数、词元和费用统计，包括渠道、密钥、模型及分组统计。渠道、密钥和分组配置保留，历史请求日志不受影响。此操作无法撤销。',
        cancel: '取消', confirm: '确认清空', pending: '清空中…',
        success: '统计记录已清空', failed: '清空失败，请重试',
    },
    zh_hant: {
        label: '清空統計記錄',
        title: '清空全部統計記錄？',
        description: '將重設所有時間範圍的請求次數、詞元和費用統計，包括渠道、金鑰、模型及分組統計。渠道、金鑰和分組設定保留，歷史請求日誌不受影響。此操作無法復原。',
        cancel: '取消', confirm: '確認清空', pending: '清空中…',
        success: '統計記錄已清空', failed: '清空失敗，請重試',
    },
    en: {
        label: 'Clear usage statistics',
        title: 'Clear all usage statistics?',
        description: 'Reset request counts, tokens and costs for every time range, including channel, key, model and group statistics. Channel, key and group settings and request logs are kept. This cannot be undone.',
        cancel: 'Cancel', confirm: 'Clear statistics', pending: 'Clearing…',
        success: 'Usage statistics cleared', failed: 'Unable to clear statistics. Please try again.',
    },
} as const;

// ClearStatsAction 清空全部统计记录, 保留渠道/密钥/分组配置与历史日志。
function ClearStatsAction() {
    const { resolvedLocale } = useLocaleSelection();
    const text = clearStatsCopy[resolvedLocale];
    const queries = useQueryClient();
    const [pending, setPending] = useState(false);
    const busy = useRef(false);
    const dialog = useRef<HTMLDialogElement>(null);
    const id = useId();

    const clear = async () => {
        if (busy.current) return;
        busy.current = true;
        setPending(true);
        const filters = { predicate: (query: { queryKey: readonly unknown[] }) => ['stats', 'channels', 'groups'].includes(String(query.queryKey[0])) };
        try {
            await queries.cancelQueries(filters);
            await apiRequest('/api/v1/stats/clear', { method: 'DELETE' });
            await queries.invalidateQueries(filters);
            await queries.invalidateQueries({ queryKey: ['channels', 'balance-cache'], exact: true });
            dialog.current?.close();
            toast.success(text.success);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : text.failed);
        } finally {
            busy.current = false;
            setPending(false);
        }
    };

    return <>
        <Tooltip>
            <TooltipTrigger asChild>
                <button
                    type="button"
                    aria-label={text.label}
                    disabled={pending}
                    onClick={() => dialog.current?.showModal()}
                    className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'octo-toolbar-action rounded-xl disabled:opacity-50' })}
                >
                    <Trash2 className="size-4 transition-colors duration-300" />
                </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="end" sideOffset={8}>{text.label}</TooltipContent>
        </Tooltip>
        <dialog
            ref={dialog}
            aria-labelledby={`${id}-title`}
            aria-describedby={`${id}-description`}
            aria-busy={pending}
            className="rounded-3xl border border-border bg-card p-6 text-card-foreground"
            style={{ margin: 'auto', maxWidth: 'min(440px, calc(100vw - 32px))' }}
            onCancel={(event) => { if (busy.current) event.preventDefault(); }}
        >
            <h2 id={`${id}-title`} className="text-lg font-bold">{text.title}</h2>
            <p id={`${id}-description`} className="mt-4 text-sm text-muted-foreground">{text.description}</p>
            <div className="mt-4 flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="sm" className="rounded-xl" disabled={pending} onClick={() => dialog.current?.close()}>{text.cancel}</Button>
                <Button type="button" variant="destructive" size="sm" className="rounded-xl" disabled={pending} onClick={clear}>{pending ? text.pending : text.confirm}</Button>
            </div>
        </dialog>
    </>;
}

// HomeSections 汇总首页各统计区块, 屏内正文与分享图舞台共用。
function HomeSections() {
    return (
        <div className="@container/home space-y-6">
            <Total />
            <Activity />
            <StatsChart />
            <Rank />
        </div>
    );
}

// Home 渲染首页统计正文。
export function Home() {
    const root = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const element = root.current;
        if (!element) return;
        element.classList.remove('octo-home-active');
        // Flush the removed animation before Activity reconnects the same DOM.
        void element.offsetWidth;
        element.classList.add('octo-home-active');
        return () => element.classList.remove('octo-home-active');
    }, []);
    return (
        <div ref={root} className="octo-home-scroll h-full min-h-0 overflow-y-auto overscroll-contain rounded-t-3xl pb-24 md:pb-4">
            <HomeSections />
        </div>
    );
}

// HomeActions 向稳定顶栏提供渠道名模糊开关和分享入口, 并承载分享图舞台与预览。
export function HomeActions() {
    const t = useTranslations('toolbar');
    const tCommon = useTranslations('common');
    const isChannelNameHidden = useHomeViewStore((state) => state.isChannelNameHidden);
    const setChannelNameHidden = useHomeViewStore((state) => state.setChannelNameHidden);
    const [isStaged, setIsStaged] = useState(false); // 为真时屏外挂载正文副本供截图, 期间分享按钮转为加载态。
    const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null); // url 用于展示, blob 用于复制和下载。
    const stageRef = useRef<HTMLDivElement>(null); // 屏外副本的根节点, 截图取材于此。

    // 预览关闭或组件卸载时释放临时对象 URL。
    useEffect(() => () => {
        if (preview) URL.revokeObjectURL(preview.url);
    }, [preview]);

    // 屏外副本在自身树内按固定宽度布局, 图表和栅格都不受当前窗口宽度影响; 等其动画结束后截图。
    useEffect(() => {
        if (!isStaged) return;

        let cancelled = false;
        const timer = window.setTimeout(async () => {
            if (cancelled || !stageRef.current) return;
            try {
                const blob = await snapdom.toBlob(stageRef.current, { type: 'png', scale: 2, embedFonts: true });
                if (!cancelled) setPreview({ url: URL.createObjectURL(blob), blob });
            } catch (error) {
                if (!cancelled) toast.error(error instanceof Error ? error.message : String(error));
            } finally {
                if (!cancelled) setIsStaged(false);
            }
            // snapdom 只序列化当前 DOM, 不推进动画, 故等副本自身动画跑完: 趋势图 1500ms, 数字 800ms, 余量 300ms。
        }, 1800);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [isStaged]);

    const handleCopyImage = async () => {
        if (!preview) return;
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': preview.blob })]);
            toast.success(tCommon('copy.success'));
        } catch {
            toast.error(tCommon('copy.failed'));
        }
    };

    const handleDownloadImage = () => {
        if (!preview) return;
        const link = document.createElement('a');
        link.href = preview.url;
        link.download = `octopus-${dayjs().format('YYYYMMDD')}.png`;
        link.click();
    };

    return (
        <div className="flex items-center gap-2">
            <ClearStatsAction />

            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        onClick={() => setChannelNameHidden(!isChannelNameHidden)}
                        aria-pressed={isChannelNameHidden}
                        aria-label={t('hideChannelName')}
                        className={buttonVariants({
                            variant: 'ghost',
                            size: 'icon',
                            className: 'octo-toolbar-action rounded-xl',
                        })}
                    >
                        {isChannelNameHidden
                            ? <EyeOff className="size-4 transition-colors duration-300" />
                            : <Eye className="size-4 transition-colors duration-300" />}
                    </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="end" sideOffset={8}>{t('hideChannelName')}</TooltipContent>
            </Tooltip>

            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        onClick={() => setIsStaged(true)}
                        disabled={isStaged}
                        aria-label={t('share')}
                        className={buttonVariants({
                            variant: 'ghost',
                            size: 'icon',
                            className: 'octo-toolbar-action rounded-xl disabled:opacity-50',
                        })}
                    >
                        {isStaged
                            ? <Loader2 className="size-4 animate-spin" />
                            : <Share2 className="size-4 transition-colors duration-300" />}
                    </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="end" sideOffset={8}>{t('share')}</TooltipContent>
            </Tooltip>

            {isStaged && (
                <div
                    ref={stageRef}
                    aria-hidden="true"
                    className="fixed top-0 rounded-3xl bg-background p-4 text-foreground"
                    // 宽度固定, 使截图不随窗口宽度变化。1002 是热力图恰好铺满且不横向溢出的宽度:
                    // 网格 54 列 × 14px + 53 × 4px 间隙 = 968px, 加滚动容器 p-4 的左右 16px, 再加卡片左右各 1px 边框。
                    // content-box 使该宽度落在正文上, 内边距向外扩展; 定位到屏外避免闪动。
                    style={{ left: '-10000px', boxSizing: 'content-box', width: '1002px' }}
                >
                    {/* 分享图抬头, 与应用顶栏一致的标识和名称。 */}
                    <div className="mb-4 flex items-center gap-x-2 px-2">
                        <Logo size={48} />
                        <span className="text-3xl font-bold">Octopus</span>
                    </div>
                    <HomeSections />
                </div>
            )}

            {preview && (
                <div className="fixed inset-0 z-60 flex flex-col items-center justify-center gap-3 bg-background/95 p-4 backdrop-blur-sm">
                    <img
                        src={preview.url}
                        alt=""
                        className="max-h-[75vh] min-h-0 w-auto max-w-full rounded-2xl border border-border object-contain"
                    />
                    <div className="flex shrink-0 items-center gap-2">
                        <button
                            type="button"
                            onClick={handleCopyImage}
                            className="flex size-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground active:scale-95"
                        >
                            <Copy className="size-4" />
                        </button>
                        <button
                            type="button"
                            onClick={handleDownloadImage}
                            className="flex size-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground active:scale-95"
                        >
                            <Download className="size-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => setPreview(null)}
                            className="flex size-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground active:scale-95"
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
