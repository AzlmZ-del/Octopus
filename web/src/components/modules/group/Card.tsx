import { memo, useState, useMemo, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { usePortalContainer } from '@/provider/portal';
import { observeGroupPanel, type GroupPanelRect } from '@/lib/group-panel';
import { Activity, Candy, Hand, HeartPulse, LoaderCircle, Shuffle, Trash2, X, Pencil, ChevronDown, ChevronUp } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { type Group, type GroupMode, type GroupUpdateRequest, useDeleteGroup, useUpdateGroup, useProbeGroup, useProbeGroupIQ, useProbeGroupItem, useProbeGroupItemIQ } from '@/api/group';
import { useMonitorGroup, useScheduledProbeList } from '@/api/scheduled-probe';
import { useTranslations } from 'use-intl';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { CopyIconButton } from '@/components/common/CopyButton';
import { IconButton } from '@/components/common/IconButton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { SelectedMember } from './ItemList';
import { MemberList } from './ItemList';
import { useGroupHoverStore } from './hover';
import { GroupEditor, type GroupEditorValues } from './Editor';
import {
    MorphingDialog,
    MorphingDialogContainer,
    MorphingDialogContent,
    MorphingDialogDescription,
    MorphingDialogTrigger,
    useMorphingDialog,
} from '@/components/ui/morphing-dialog';

interface EditDialogContentProps {
    group: Group;
    displayMembers: SelectedMember[];
    isSubmitting: boolean;
    onSubmit: (values: GroupEditorValues, onDone?: () => void) => void;
}

function EditDialogContent({ group, displayMembers, isSubmitting, onSubmit }: EditDialogContentProps) {
    const { setIsOpen } = useMorphingDialog();
    const t = useTranslations('group');
    return (
        <MorphingDialogDescription className="flex-1 min-h-0 overflow-hidden">
            <GroupEditor
                key={`edit-group-${group.id}`}
                initial={{
                    name: group.name,
                    mode: group.mode,
                    relay_config: group.relay_config,
                    members: displayMembers,
                }}
                submitText={t('detail.actions.save')}
                submittingText={t('create.submitting')}
                isSubmitting={isSubmitting}
                onCancel={() => setIsOpen(false)}
                onSubmit={(v) => onSubmit(v, () => setIsOpen(false))}
            />
        </MorphingDialogDescription>
    );
}

export const GroupCard = memo(function GroupCard({ group, now }: { group: Group; now: number }) {
    const t = useTranslations('group');
    const updateGroup = useUpdateGroup();
    const activateItem = useUpdateGroup(); // 与配置提交分开持有: 共用一个实例会让点选成员点亮编辑弹窗的提交态。
    const deleteGroup = useDeleteGroup();

    const updateMode = useUpdateGroup(); // 与配置提交和点选成员分开持有: 三者的 pending 各自驱动不同控件。

    const [confirmDelete, setConfirmDelete] = useState(false);
    const [members, setMembers] = useState<SelectedMember[]>([]);
    // 触摸设备检测: 无 hover 能力的设备改用点击展开成员列表。
    // 用 coarse pointer 作为主要判据, 同时监听变化以支持设备旋转/外接鼠标切换。
    const [isTouchDevice, setIsTouchDevice] = useState(() => {
        if (typeof window === 'undefined') return false;
        return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(pointer: fine)').matches;
    });
    useEffect(() => {
        const coarseQuery = window.matchMedia('(pointer: coarse)');
        const fineQuery = window.matchMedia('(pointer: fine)');
        const update = () => setIsTouchDevice(coarseQuery.matches && !fineQuery.matches);
        update();
        coarseQuery.addEventListener('change', update);
        fineQuery.addEventListener('change', update);
        return () => {
            coarseQuery.removeEventListener('change', update);
            fineQuery.removeEventListener('change', update);
        };
    }, []);
    // 成员区默认收起, 悬停展开: 展开态由全页面共享, 同一时间只有一张卡片展开。
    // 展开/收起各有 100ms 延迟(见 syncHover), 划过一排分组时不连环闪;
    // 而"移到另一张分组"这条路径由共享状态直接接管(那边一置位, 这张就不再是 active), 切换依旧利落。
    // 触摸设备上改为点击卡片标题栏切换展开, 与 hover 共用同一份 activeGroupID。
    const activeGroupID = useGroupHoverStore((state) => state.activeGroupID);
    const setActiveGroup = useGroupHoverStore((state) => state.setActiveGroup);
    const expanded = activeGroupID === group.id;
    const isDragging = useRef(false);
    const cardRef = useRef<HTMLElement>(null); // 浮层的定位基准: 与卡片外框严丝合缝地拼成同一张卡。
    const overlayRef = useRef<HTMLElement>(null); // 浮层自身, 量真实高度用于上下方空间判断。
    // 指针是否分别停在卡片与浮层上。用两个标志而非计数: 浮层不在卡片的 DOM 子树里, 两者各自的
    // enter/leave 由 React 分别派发, 先后顺序不定, 靠"取消计时器"去对抗顺序会出现鼠标还在浮层上却折了。
    // 每次事件只改自己那个标志再从真实状态重算, 与顺序无关。
    const overCardRef = useRef(false);
    const overOverlayRef = useRef(false);
    // Null keeps the mounted panel hidden until its local geometry is measured.
    const portalContainer = usePortalContainer();
    const [overlayRect, setOverlayRect] = useState<GroupPanelRect | null>(null);


    // syncHover 依据两个标志调度展开/收起, 两个方向各有 100ms 防抖: 快速划过一排分组时不连环闪层。
    // 唯一的例外: 已有分组正展开时"换一张"立即生效——共享状态一置位, 旧的自动收起, 卡片间切换不吃延迟。
    // 鼠标从卡片挪到相切的浮层时, 两边的 leave/enter 在同一次鼠标移动里同步派发, 后到的 enter 会取消
    // 前脚刚挂上的收起计时, 不会闪断; 拖拽成员期间不收起(拖出列表范围时 mouseleave 会先触发)。
    // 定时器只有一份且先到先得地互相取消: 同一张卡片上"进-出-进"永远以最后的事件为准。
    const hoverTimer = useRef<number | null>(null);
    const clearHoverTimer = useCallback(() => {
        if (hoverTimer.current !== null) {
            window.clearTimeout(hoverTimer.current);
            hoverTimer.current = null;
        }
    }, []);
    const syncHover = useCallback(() => {
        const hovered = overCardRef.current || overOverlayRef.current;
        clearHoverTimer();
        if (hovered) {
            if (useGroupHoverStore.getState().activeGroupID !== null) {
                setActiveGroup(group.id);
                return;
            }
            hoverTimer.current = window.setTimeout(() => {
                hoverTimer.current = null;
                setActiveGroup(group.id);
            }, 100);
            return;
        }
        if (isDragging.current) return;
        hoverTimer.current = window.setTimeout(() => {
            hoverTimer.current = null;
            // 只收自己这一次: 期间指针可能已移到别的分组, 那次的展开不能被这里误清。
            if (useGroupHoverStore.getState().activeGroupID === group.id) setActiveGroup(null);
        }, 100);
    }, [group.id, setActiveGroup, clearHoverTimer]);

    const handleCardEnter = useCallback(() => { overCardRef.current = true; syncHover(); }, [syncHover]);
    const handleCardLeave = useCallback(() => { overCardRef.current = false; syncHover(); }, [syncHover]);
    const handleOverlayEnter = useCallback(() => { overOverlayRef.current = true; syncHover(); }, [syncHover]);
    const handleOverlayLeave = useCallback(() => { overOverlayRef.current = false; syncHover(); }, [syncHover]);

    // 点击标题栏切换成员列表，悬停行为在精确指针设备上仍然保留。
    // 阻止事件冒泡到可能存在的上层链接/按钮, 同时避免与卡片上的其他交互冲突。
    const handleTitleClick = useCallback((event: React.MouseEvent) => {
        // Use the original path inside Shadow DOM rather than the retargeted host.
        const path = event.nativeEvent.composedPath();
        const target = path.find(node => typeof (node as Element).closest === 'function') as Element | undefined;
        const interactiveTarget = target?.closest('button, a, [role="button"]');
        // 标题栏自己也是 role="button", 不能把它当成内部操作按钮拦掉。
        // 但编辑触发器是 motion.div[role="button"]，仍需保留对真正内部控件的保护。
        if (interactiveTarget && interactiveTarget !== event.currentTarget) return;
        event.stopPropagation();
        clearHoverTimer();
        setActiveGroup(expanded ? null : group.id);
    }, [expanded, group.id, setActiveGroup, clearHoverTimer]);

    // 触摸设备上 hover 事件不可靠, 改为禁用 hover 计时器, 完全由点击控制。
    // 非触摸设备保持原有 hover 行为。
    const effectiveHandleCardEnter = isTouchDevice ? undefined : handleCardEnter;
    const effectiveHandleCardLeave = isTouchDevice ? undefined : handleCardLeave;

    // Reset stale hover and coordinates; each reopened observer starts below the card.
    useLayoutEffect(() => {
        if (!expanded) {
            overOverlayRef.current = false;
            setOverlayRect(null);
        }
    }, [expanded]);

    useLayoutEffect(() => {
        if (!expanded || isTouchDevice || !cardRef.current || !overlayRef.current) return;
        return observeGroupPanel(cardRef.current, overlayRef.current, portalContainer, setOverlayRect);
    }, [expanded, isTouchDevice, portalContainer]);

    useEffect(() => {
        if (!expanded) return;
        const owner = cardRef.current?.ownerDocument;
        const outside = (event: PointerEvent) => {
            const path = event.composedPath();
            if (path.includes(cardRef.current!) || path.includes(overlayRef.current!)) return;
            clearHoverTimer();
            if (useGroupHoverStore.getState().activeGroupID === group.id) setActiveGroup(null);
        };
        owner?.addEventListener('pointerdown', outside, true);
        return () => owner?.removeEventListener('pointerdown', outside, true);
    }, [expanded, group.id, setActiveGroup, clearHoverTimer]);

    useEffect(() => () => {
        // 卸载时先掐掉待触发的悬停计时器: 卡片被移除(换页/过滤)时计时器还挂着的话,
        // 100ms 后它仍会回调, 对着一个已经不在屏幕上的卡片置位或清零, 造成莫名的展开/收起。
        clearHoverTimer();
        if (useGroupHoverStore.getState().activeGroupID === group.id) setActiveGroup(null);
    }, [group.id, setActiveGroup, clearHoverTimer]);

    // 成员的名称, 所属渠道与可用性由后端随分组给出, 此处只做展示形状的转换。
    // 不可用的成员同样列出: 否则用户看不到它的存在也就无法移除。
    const displayMembers = useMemo((): SelectedMember[] =>
        (group.items || []).map((item) => ({
            id: String(item.channel_grant_id),
            channel_grant_id: item.channel_grant_id,
            name: item.model_name,
            enabled: item.available,
            channel_id: item.channel_id,
            channel_name: item.channel_name,
            key_name: item.key_name,
            protocols: item.protocols,
            item_id: item.id,
        })),
        [group.items]
    );

    useEffect(() => {
        if (!isDragging.current) setMembers([...displayMembers]);
    }, [displayMembers]);

    const onSuccess = useCallback(() => toast.success(t('toast.updated')), [t]);
    const onError = useCallback((error: Error) => toast.error(t('toast.updateFailed'), { description: error.message }), [t]);

    const handleDragStart = useCallback(() => { isDragging.current = true; }, []);
    const handleDragFinish = useCallback(() => {
        isDragging.current = false;
        // 拖拽期间指针可能在卡片外, 那时 mouseleave 已经算过一次"离开"; 在此按当前标志位重算一次。
        syncHover();
    }, [syncHover]);

    // 成员为整体替换, 拖拽与移除都直接提交当前排列, 优先级由提交顺序决定。
    const submitMembers = useCallback((next: SelectedMember[]) => {
        updateGroup.mutate(
            { id: group.id, items: next.map((m) => ({ channel_grant_id: m.channel_grant_id })) },
            { onSuccess, onError },
        );
    }, [group.id, updateGroup, onSuccess, onError]);

    const handleRemoveMember = useCallback((id: string) => {
        submitMembers(members.filter((m) => m.id !== id));
    }, [members, submitMembers]);

    // 点选成员在两种模式下语义不同: 手动模式指定当前成员, 故障转移模式强制优先使用该成员。
    // 两者都以"再点一次即取消"处理, 提交 0。
    const handleActivate = useCallback((itemId: number) => {
        if (activateItem.isPending) return;
        const payload: GroupUpdateRequest & { id: number } = { id: group.id };
        if (group.mode === 'manual') {
            payload.active_item_id = itemId === group.runtime.current_item_id ? 0 : itemId;
        } else {
            payload.pinned_item_id = itemId === group.pinned_item_id ? 0 : itemId;
        }
        activateItem.mutate(payload, { onSuccess, onError });
    }, [activateItem, group.id, group.mode, group.pinned_item_id, group.runtime.current_item_id, onError, onSuccess]);

    // 快捷切换路由模式; 点当前模式不提交。
    const handleModeChange = useCallback((value: string) => {
        if (value === group.mode || updateMode.isPending) return;
        updateMode.mutate({ id: group.id, mode: value as GroupMode }, { onSuccess, onError });
    }, [group.id, group.mode, updateMode, onSuccess, onError]);

    // 测活（体检）：拿最小的一次真实上游调用问一句"这个成员此刻通不通"。
    // 结论由后端写进路由状态并经事件流广播，前端不落本地副本 —— 单条与一键共用同一份结论展示。
    const probeOne = useProbeGroupItem();
    const probeAll = useProbeGroup();
    // 糖果测试（智商）：同一个落点、同一种结论结构，只是问的问题从"hi"换成了一道要算的题。
    // 与测活分成两个 mutation 是有意的：点心跳和点糖果是两件不同的事，
    // 共用一个 isPending 会让糖果转圈时心跳按钮也跟着变灰。
    const probeIQOne = useProbeGroupItemIQ();
    const probeIQAll = useProbeGroupIQ();

    // 开启模型监控：把本分组下的模型按 (渠道, 模型) 归并后加进「模型监控」页。
    // 标题取分组名（分组名就是它对外提供的模型名），配置取默认值：用户要的是"盯上这些通道"，
    // 间隔与时段在监控页上还能改，先按默认值起手比先弹一张表单更省事。
    const monitorGroup = useMonitorGroup();
    const { data: monitorTasks } = useScheduledProbeList();
    // 同名任务已在监控里时把图标点亮：用户一眼就能看出这个分组是不是已经被盯上了。
    const isMonitored = (monitorTasks ?? []).some((task) => task.name === group.name);
    // 正在测活的成员集合。只做按钮级反馈，不设全局串行锁：后端一条与一键是各自独立的一次调用，
    // 用户点第二个成员不应该被第一条挡住。
    const [probingItemIds, setProbingItemIds] = useState<Set<number>>(() => new Set());
    const markProbing = useCallback((itemId: number, on: boolean) => {
        setProbingItemIds((previous) => {
            const next = new Set(previous);
            if (on) next.add(itemId);
            else next.delete(itemId);
            return next;
        });
    }, []);

    const handleProbe = useCallback((itemId: number) => {
        markProbing(itemId, true);
        probeOne.mutate(
            { groupId: group.id, itemId },
            {
                onError: (error) => toast.error(t('toast.probeFailed'), { description: error.message }),
                onSettled: () => markProbing(itemId, false),
            },
        );
    }, [group.id, probeOne, markProbing, t]);

    // 正在跑糖果测试的成员集合。与测活的集合各存一份: 两条请求互不相干,
    // 合成一个集合会让"糖果转圈"顺手把心跳按钮也按下去。
    const [probingIQItemIds, setProbingIQItemIds] = useState<Set<number>>(() => new Set());
    const markProbingIQ = useCallback((itemId: number, on: boolean) => {
        setProbingIQItemIds((previous) => {
            const next = new Set(previous);
            if (on) next.add(itemId);
            else next.delete(itemId);
            return next;
        });
    }, []);

    // handleProbeIQ 问单个成员一道智商题。
    // 三档分说: 没答上话(请求失败)既不是正常也不是降智 —— 后端这时不返回判分结论,
    // 所以只有拿到 iq 才能说"它笨"; 答错用 warning, 因为这是"模型变笨了"这个观察, 不是一次失败的操作。
    const handleProbeIQ = useCallback((itemId: number) => {
        markProbingIQ(itemId, true);
        probeIQOne.mutate(
            { groupId: group.id, itemId },
            {
                onSuccess: (result) => {
                    if (!result.iq) {
                        toast.error(t('toast.probeIQFailed'), { description: result.message || undefined });
                        return;
                    }
                    const conclusion = result.iq.correct
                        ? t('card.iqNormalHint', { answer: result.iq.answer })
                        : result.iq.answer === ''
                            ? t('card.iqDumbNoAnswerHint')
                            : t('card.iqDumbHint', { answer: result.iq.answer });
                    if (result.iq.correct) toast.success(conclusion);
                    else toast.warning(conclusion);
                },
                onError: (error) => toast.error(t('toast.probeFailed'), { description: error.message }),
                onSettled: () => markProbingIQ(itemId, false),
            },
        );
    }, [group.id, probeIQOne, markProbingIQ, t]);

    // 一键糖果测试: 不传成员即问全部。
    // 分三档数而不是"通/不通": 没答上话的既不是正常也不是降智, 混进任何一档都是假结论;
    // 有降智时用 warning 而不是 error —— 降智是观察结果, 不是这次操作失败了。
    const handleProbeIQAll = useCallback(() => {
        probeIQAll.mutate({ groupId: group.id }, {
            onSuccess: (results) => {
                if (results.length === 0) return;
                const dumb = results.filter((result) => result.iq && !result.iq.correct).length;
                const normal = results.filter((result) => result.iq?.correct).length;
                const failed = results.length - normal - dumb;
                const summary = t('toast.probeIQDone', { normal, dumb });
                const description = failed > 0 ? t('toast.probeIQPartialFailed', { count: failed }) : undefined;
                if (dumb > 0) toast.warning(summary, { description });
                else if (failed > 0) toast.error(summary, { description });
                else toast.success(summary);
            },
            onError: (error) => toast.error(t('toast.probeFailed'), { description: error.message }),
        });
    }, [group.id, probeIQAll, t]);

    // 一键测活：不传成员即测全部。结论本身由后端推送，这里只汇报"几条通几条不通"。
    const handleProbeAll = useCallback(() => {
        probeAll.mutate({ groupId: group.id }, {
            onSuccess: (results) => {
                const failed = results.filter((result) => !result.ok).length;
                if (results.length === 0) return;
                if (failed === 0) toast.success(t('toast.probeAllOk', { count: results.length }));
                else toast.warning(t('toast.probeAllPartial', { ok: results.length - failed, failed }));
            },
            onError: (error) => toast.error(t('toast.probeFailed'), { description: error.message }),
        });
    }, [group.id, probeAll, t]);

    // 开启模型监控：标题取分组名，配置取默认值（间隔 10 分钟、工作日 08:00–20:00）。
    // 传成员而不是折算好的目标：折算要用到"某 (渠道, 模型) 下有哪些凭据"，那份候选列表在 hook 里取，
    // 由它算 excluded_keys 才能保证只监控分组里真正用到的那几条凭据。
    // 成功后只提示，不跳转：用户可能想连着给几个分组都点上，跳走反而打断这一串动作。
    const handleMonitor = useCallback(() => {
        monitorGroup.mutate({ name: group.name, items: group.items }, {
            onSuccess: (result) => {
                if (result.created) toast.success(t('toast.monitorCreated', { name: result.name, count: result.addedTargets }));
                else if (result.addedTargets > 0) toast.success(t('toast.monitorMerged', { name: result.name, count: result.addedTargets }));
                else if (result.narrowedTargets > 0) toast.success(t('toast.monitorNarrowed', { name: result.name, count: result.narrowedTargets }));
                else toast.info(t('toast.monitorExists', { name: result.name }));
            },
            onError: (error) => toast.error(t('toast.monitorFailed'), { description: error.message }),
        });
    }, [group.name, group.items, monitorGroup, t]);

    const handleSubmitEdit = useCallback((values: GroupEditorValues, onDone?: () => void) => {
        const payload: GroupUpdateRequest & { id: number } = { id: group.id };

        if (values.name !== group.name) payload.name = values.name;
        if (values.mode !== group.mode) payload.mode = values.mode;
        if (
            values.relay_config.member_max_attempts !== group.relay_config.member_max_attempts ||
            values.relay_config.member_retry_interval_seconds !== group.relay_config.member_retry_interval_seconds ||
            values.relay_config.member_non_stream_response_timeout_seconds !== group.relay_config.member_non_stream_response_timeout_seconds ||
            values.relay_config.member_stream_first_event_timeout_seconds !== group.relay_config.member_stream_first_event_timeout_seconds ||
            values.relay_config.member_stream_total_timeout_seconds !== group.relay_config.member_stream_total_timeout_seconds ||
            values.relay_config.member_cooldown_seconds !== group.relay_config.member_cooldown_seconds ||
            values.relay_config.member_affinity_seconds !== group.relay_config.member_affinity_seconds ||
            values.relay_config.reasoning_filter !== group.relay_config.reasoning_filter
        ) payload.relay_config = values.relay_config;
        // 成员集合与顺序有任一处不同就整体提交; 后端按授权主键匹配, 已有成员保留其主键与统计。
        const nextGrantIDs = values.members.map((m) => m.channel_grant_id);
        const currentGrantIDs = (group.items || []).map((item) => item.channel_grant_id);
        if (nextGrantIDs.length !== currentGrantIDs.length || nextGrantIDs.some((id, i) => id !== currentGrantIDs[i])) {
            payload.items = nextGrantIDs.map((channel_grant_id) => ({ channel_grant_id }));
        }

        if (Object.keys(payload).length === 1) {
            onDone?.();
            return;
        }

        updateGroup.mutate(payload, {
            onSuccess: () => {
                onSuccess();
                onDone?.();
            },
            onError,
        });
    }, [group.id, group.items, group.mode, group.name, group.relay_config, onSuccess, onError, updateGroup]);

    return (
        <>
        <article
            ref={cardRef}
            onMouseEnter={effectiveHandleCardEnter}
            onMouseLeave={effectiveHandleCardLeave}
            // 展开时把相切一侧边框设为透明并调整圆角: 浮层接着那一处生长, 同时保留卡片原有尺寸避免网格重排。
            // 触摸设备上成员列表内联渲染, 不需要切边。
            className={cn(
                'flex flex-col border border-border bg-card p-4 text-card-foreground',
                !isTouchDevice && expanded
                    ? overlayRect?.side === 'above'
                        ? 'rounded-b-3xl border-t-transparent'
                        : 'rounded-t-3xl border-b-transparent'
                    : 'rounded-3xl',
            )}
        >
            <header
                className={cn(
                    'flex items-start justify-between relative overflow-visible rounded-xl -mx-1 px-1 -my-1 py-1',
                    'mb-3',
                    isTouchDevice && 'cursor-pointer select-none active:bg-muted/50 transition-colors',
                )}
                onClick={handleTitleClick}
                role="button"
                tabIndex={0}
                aria-expanded={expanded}
                onKeyDown={(event) => {
                    if (event.defaultPrevented || event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
                    if (event.nativeEvent.composedPath()[0] !== event.currentTarget) return;
                    event.preventDefault();
                    event.stopPropagation();
                    clearHoverTimer();
                    setActiveGroup(expanded ? null : group.id);
                }}
            >
                <div className="relative flex-1 mr-0.5 min-w-0 group/title">
                    <div className="flex items-center gap-1.5">
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <h3 className="text-lg font-bold truncate">{group.name}</h3>
                            </TooltipTrigger>
                            <TooltipContent key={group.name} side="top" sideOffset={10} align="center">
                                {group.name}
                            </TooltipContent>
                        </Tooltip>
                        {/* 触摸设备上的展开指示器: 箭头方向反映当前展开状态。 */}
                        {isTouchDevice && (
                            expanded
                                ? <ChevronUp className="size-4 shrink-0 text-muted-foreground" />
                                : <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                        )}
                    </div>
                </div>

                {/* 图标排用 gap-px 而不是 gap-1: 一行五个图标按钮时, 每个间隙省下的 3px 正好变成标题的宽度。
                    实测(卡片宽 324.7px): gap-1 时标题只有 127px, 而三个最长的分组名要 138.7~139.2px,
                    于是 claude-opus-4-8 / claude-opus-5-5 / gemini-3.8-flash 都被画了省略号;
                    收到 gap-px 并压掉标题的右外边距后标题有 145px, 这三个名字都完整显示。
                    只不过差之毫厘: 差的只有 0.06~0.53px, 用整数级的 scrollWidth 比对量不出来,
                    验证时要按 Range 的小数宽度量(见 measure-precise.mjs)。
                    按钮本身保持 28px 的可点区域, 不为了省宽度把点击目标改小。 */}
                <div className="flex items-center gap-px shrink-0">
                    {/* 路由模式开关: 与右侧编辑/复制/删除同款图标按钮, 点一下即切换另一种模式。
                        图标即当前模式, 说明放在 Tooltip 里; 悬浮展开成员列表已足够表达"当前选了谁"。 */}
                    <IconButton
                        onClick={() => handleModeChange(group.mode === 'manual' ? 'failover' : 'manual')}
                        disabled={updateMode.isPending}
                        className="size-7"
                        tip={`${t(group.mode === 'manual' ? 'form.manual' : 'form.failover')} · ${t('card.modeToggleHint')}`}
                    >
                        {group.mode === 'manual'
                            ? <Hand className="size-4" />
                            : <Shuffle className="size-4" />}
                    </IconButton>

                    <IconButton
                        onClick={handleMonitor}
                        disabled={monitorGroup.isPending || group.items.length === 0}
                        className={cn('size-7', isMonitored && 'text-primary')}
                        aria-label={t('card.monitor')}
                        tip={isMonitored ? t('card.monitorOnHint') : t('card.monitorHint')}
                    >
                        {monitorGroup.isPending
                            ? <LoaderCircle className="size-4 animate-spin" />
                            : <Activity className="size-4" />}
                    </IconButton>

                    <MorphingDialog>
                        {/* trigger 自身渲染 motion.div 承担弹窗形变, 故由它出元素, IconButton 只补样式。 */}
                        <IconButton asChild className="size-7">
                            <MorphingDialogTrigger>
                                <Pencil className="size-4" />
                            </MorphingDialogTrigger>
                        </IconButton>

                        <MorphingDialogContainer>
                            <MorphingDialogContent
                                dismissOnClickOutside={false}
                                className="relative w-screen max-w-full md:max-w-4xl bg-card text-card-foreground px-4 py-3 md:px-6 md:py-4 rounded-3xl h-[calc(100dvh-2rem)] md:h-[calc(100vh-2rem)] flex flex-col overflow-hidden"
                            >
                                <EditDialogContent
                                    group={group}
                                    displayMembers={displayMembers}
                                    isSubmitting={updateGroup.isPending}
                                    onSubmit={handleSubmitEdit}
                                />
                            </MorphingDialogContent>
                        </MorphingDialogContainer>
                    </MorphingDialog>

                    {/* CopyIconButton 自带按钮元素与复制成功的图标切换, 故以 asChild 交给它渲染。 */}
                    <IconButton asChild className="size-7">
                        <CopyIconButton
                            text={group.name}
                            copyIconClassName="size-4"
                            checkIconClassName="size-4 text-primary"
                        />
                    </IconButton>
                    {/* asChild 保留 motion.button: 它与确认态共享 layoutId, 换成普通按钮会丢掉形变动画。 */}
                    {!confirmDelete && (
                        <IconButton asChild className="size-7 hover:text-destructive">
                            <motion.button layoutId={`delete-btn-group-${group.id}`} type="button" onClick={() => setConfirmDelete(true)}>
                                <Trash2 className="size-4" />
                            </motion.button>
                        </IconButton>
                    )}
                </div>

                <AnimatePresence>
                    {confirmDelete && (
                        <motion.div layoutId={`delete-btn-group-${group.id}`} className="absolute inset-0 flex items-center justify-center gap-2 bg-destructive p-2 rounded-xl" transition={{ type: 'spring', stiffness: 400, damping: 30 }}>
                            <button type="button" onClick={() => setConfirmDelete(false)} className="flex h-7 w-7 items-center justify-center rounded-lg bg-destructive-foreground/20 text-destructive-foreground transition-all hover:bg-destructive-foreground/30 active:scale-95">
                                <X className="size-4" />
                            </button>
                            <button type="button" onClick={() => deleteGroup.mutate(group.id, { onSuccess: () => toast.success(t('toast.deleted')) })} disabled={deleteGroup.isPending} className="flex-1 h-7 flex items-center justify-center gap-2 rounded-lg bg-destructive-foreground text-destructive text-sm font-semibold transition-all hover:bg-destructive-foreground/90 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed">
                                <Trash2 className="size-3.5" />
                                {t('detail.actions.confirmDelete')}
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>
            </header>

            {/* 触摸设备: 成员列表直接内联渲染在卡片内部, 展开时卡片自然变高。
                用 AnimatePresence + height auto 实现平滑展开动画。 */}
            {isTouchDevice && (
                <AnimatePresence initial={false}>
                    {expanded && (
                        <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.25, ease: 'easeInOut' }}
                            className="overflow-hidden"
                        >
                            <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
                                <span className="truncate text-[10px] font-medium text-muted-foreground">{t('form.items')}</span>
                                <div className="flex shrink-0 items-center gap-1">
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <button
                                                type="button"
                                                disabled={probeAll.isPending}
                                                onClick={(e) => { e.stopPropagation(); handleProbeAll(); }}
                                                className={cn(
                                                    'flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                                                    'text-muted-foreground hover:bg-primary/10 hover:text-primary',
                                                    probeAll.isPending && 'opacity-50 cursor-not-allowed hover:bg-transparent hover:text-muted-foreground'
                                                )}
                                            >
                                                {probeAll.isPending
                                                    ? <LoaderCircle className="size-3 animate-spin" />
                                                    : <HeartPulse className="size-3" />}
                                                {t(probeAll.isPending ? 'card.probingAll' : 'card.probeAll')}
                                            </button>
                                        </TooltipTrigger>
                                        <TooltipContent side="top" sideOffset={8} align="center">
                                            {t('card.probeAllHint')}
                                        </TooltipContent>
                                    </Tooltip>
                                    {/* 一键糖果测试与一键测活并排, 各自独立转圈: 两个按钮问的是两件事, 
                                        共用 loading 会让人以为"测活还没回来", 其实是糖果在跑。 */}
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <button
                                                type="button"
                                                disabled={probeIQAll.isPending}
                                                onClick={(e) => { e.stopPropagation(); handleProbeIQAll(); }}
                                                className={cn(
                                                    'flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                                                    'text-muted-foreground hover:bg-primary/10 hover:text-primary',
                                                    probeIQAll.isPending && 'opacity-50 cursor-not-allowed hover:bg-transparent hover:text-muted-foreground'
                                                )}
                                            >
                                                {probeIQAll.isPending
                                                    ? <LoaderCircle className="size-3 animate-spin" />
                                                    : <Candy className="size-3" />}
                                                {t(probeIQAll.isPending ? 'card.probingIQAll' : 'card.probeIQAll')}
                                            </button>
                                        </TooltipTrigger>
                                        <TooltipContent side="top" sideOffset={8} align="center">
                                            {t('card.probeIQAllHint')}
                                        </TooltipContent>
                                    </Tooltip>
                                </div>
                            </div>

                            {/* 移动端高度自适应: 内容少时不高, 内容多时限高并滚动。 */}
                            <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-border/50 bg-muted/30">
                                <MemberList
                                    members={members}
                                    onReorder={setMembers}
                                    onRemove={handleRemoveMember}
                                    onActivate={handleActivate}
                                    onProbe={handleProbe}
                                    probingItemIds={probingItemIds}
                                    onProbeIQ={handleProbeIQ}
                                    probingIQItemIds={probingIQItemIds}
                                    activeItemId={group.runtime.current_item_id}
                                    group={group}
                                    now={now}
                                    onDragStart={handleDragStart}
                                    onDrop={submitMembers}
                                    onDragFinish={handleDragFinish}
                                    autoScrollOnAdd={false}
                                    layoutScope={`card-${group.id}`}
                                />
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            )}

        </article >

        {/* Escape the virtual row stacking context while staying inside the owning portal.
            Mount hidden first so layout effects can measure the real panel before paint.
            Without a provider, retain standalone body/fixed positioning. */}
        {/* 触摸设备上不使用浮层, 成员列表已内联渲染在卡片内。 */}
        {!isTouchDevice && expanded && createPortal(
            <section
                ref={overlayRef}
                data-group-panel={group.id}
                // 浮层不在卡片的 DOM 子树里, 故需自己维系悬停: 两条热区各记各的标志, 指针停在任一处都保持展开。
                onMouseEnter={handleOverlayEnter}
                onMouseLeave={handleOverlayLeave}
                // 外层给不透明实底: bg-muted/30 只有 30% 不透明度, 直接当最外层背景会让下方卡片整个透出来,
                // 它必须像原版那样铺在卡片实底之上, 故退到内层面板。
                className={cn(
                    portalContainer ? 'absolute' : 'fixed',
                    'z-40 flex flex-col min-h-0 overflow-hidden border-border bg-card text-card-foreground',
                    (overlayRect?.side ?? 'below') === 'below'
                        ? 'rounded-b-3xl border-x border-b px-4 pb-4 pt-3'
                        : 'rounded-t-3xl border-x border-t px-4 pb-3 pt-4',
                )}
                style={{
                    top: overlayRect?.top ?? 0,
                    left: overlayRect?.left ?? 0,
                    width: overlayRect?.width ?? cardRef.current?.offsetWidth,
                    maxHeight: overlayRect?.maxHeight,
                    visibility: overlayRect ? 'visible' : 'hidden',
                    pointerEvents: overlayRect ? 'auto' : 'none',
                }}
            >
                {/* 一键测活: 把整组挨个体检一遍。放在成员列表上方而不是卡片标题栏 —— 它是"对这组做一件事",
                    与标题栏那排管理动作(切模式/编辑/复制/删除)不同层。 */}
                <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
                    <span className="truncate text-[10px] font-medium text-muted-foreground">{t('form.items')}</span>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <button
                                type="button"
                                disabled={probeAll.isPending}
                                onClick={handleProbeAll}
                                className={cn(
                                    'flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                                    'text-muted-foreground hover:bg-primary/10 hover:text-primary',
                                    probeAll.isPending && 'opacity-50 cursor-not-allowed hover:bg-transparent hover:text-muted-foreground'
                                )}
                            >
                                {probeAll.isPending
                                    ? <LoaderCircle className="size-3 animate-spin" />
                                    : <HeartPulse className="size-3" />}
                                {t(probeAll.isPending ? 'card.probingAll' : 'card.probeAll')}
                            </button>
                        </TooltipTrigger>
                        <TooltipContent side="top" sideOffset={8} align="center">
                            {t('card.probeAllHint')}
                        </TooltipContent>
                    </Tooltip>
                    {/* 浮层里没有卡片级的点击手势, 所以这里不需要 stopPropagation。 */}
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <button
                                type="button"
                                disabled={probeIQAll.isPending}
                                onClick={handleProbeIQAll}
                                className={cn(
                                    'flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                                    'text-muted-foreground hover:bg-primary/10 hover:text-primary',
                                    probeIQAll.isPending && 'opacity-50 cursor-not-allowed hover:bg-transparent hover:text-muted-foreground'
                                )}
                            >
                                {probeIQAll.isPending
                                    ? <LoaderCircle className="size-3 animate-spin" />
                                    : <Candy className="size-3" />}
                                {t(probeIQAll.isPending ? 'card.probingIQAll' : 'card.probeIQAll')}
                            </button>
                        </TooltipTrigger>
                        <TooltipContent side="top" sideOffset={8} align="center">
                            {t('card.probeIQAllHint')}
                        </TooltipContent>
                    </Tooltip>
                </div>

                <div className="h-101 min-h-0 shrink overflow-hidden rounded-xl border border-border/50 bg-muted/30">
                    <MemberList
                        members={members}
                        onReorder={setMembers}
                        onRemove={handleRemoveMember}
                        // 两种模式都可点选: 手动模式指定当前成员, 故障转移模式强制优先使用。
                        onActivate={handleActivate}
                        onProbe={handleProbe}
                        probingItemIds={probingItemIds}
                        onProbeIQ={handleProbeIQ}
                        probingIQItemIds={probingIQItemIds}
                        activeItemId={group.runtime.current_item_id}
                        group={group}
                        now={now}
                        onDragStart={handleDragStart}
                        onDrop={submitMembers}
                        onDragFinish={handleDragFinish}
                        autoScrollOnAdd={false}
                        layoutScope={`card-${group.id}`}
                    />
                </div>
            </section>,
            portalContainer ?? cardRef.current?.ownerDocument.body ?? document.body,
        )}
        </>
    );
});
