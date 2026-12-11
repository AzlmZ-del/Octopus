import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createStore, useStore } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LucideIcon } from 'lucide-react';
import { LayoutGrid, List, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { useTranslations } from 'use-intl';
import {
    MorphingDialog,
    MorphingDialogContainer,
    MorphingDialogContent,
    MorphingDialogTrigger,
} from '@/components/ui/morphing-dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { buttonVariants } from '@/components/ui/button';
import { useCurrentPageRef } from '@/stores/app';
import { cn } from '@/lib/utils';

interface PageActionOption {
    value: string; // 操作选项的稳定标识。
    label: string; // 操作选项显示的文案。
    icon?: LucideIcon; // 操作选项左侧的可选图标。
}

type PageActionPage = 'channel' | 'group' | 'model';
type PageActionLayout = 'grid' | 'list';
type PageActionSortOrder = 'asc' | 'desc' | 'countAsc' | 'countDesc' | 'costAsc' | 'costDesc';
type ChannelFilter = 'all' | 'enabled' | 'disabled';
type GroupFilter = 'all' | 'with-members' | 'empty';
type ModelFilter = 'all' | 'priced' | 'free';

interface PageActionsState {
    searchTerms: Partial<Record<PageActionPage, string>>; // 各列表页面当前的搜索内容。
    layouts: Partial<Record<PageActionPage, PageActionLayout>>; // 各列表页面选中的布局。
    sortOrders: Partial<Record<PageActionPage, PageActionSortOrder>>; // 各列表页面的排序方向。
    channelFilter: ChannelFilter; // 渠道页面的筛选条件。
    groupFilter: GroupFilter; // 分组页面的筛选条件。
    modelFilter: ModelFilter; // 模型页面的筛选条件。
    setSearchTerm: (page: PageActionPage, value: string) => void; // 更新指定页面的搜索内容。
    setLayout: (page: PageActionPage, value: PageActionLayout) => void; // 更新指定页面的布局。
    setSort: (page: PageActionPage, order: PageActionSortOrder) => void; // 更新指定页面的排序方向。
    setChannelFilter: (value: ChannelFilter) => void; // 更新渠道筛选条件。
    setGroupFilter: (value: GroupFilter) => void; // 更新分组筛选条件。
    setModelFilter: (value: ModelFilter) => void; // 更新模型筛选条件。
}

// usePageActionsStore 保存稳定顶栏与页面正文共享的视图选项。
function createPageActionsStore() { return createStore<PageActionsState>()(
    persist(
        (set) => ({
            searchTerms: {},
            layouts: {},
            sortOrders: {},
            channelFilter: 'all',
            groupFilter: 'all',
            modelFilter: 'all',
            setSearchTerm: (page, value) => set((state) => ({
                searchTerms: { ...state.searchTerms, [page]: value },
            })),
            setLayout: (page, value) => set((state) => ({
                layouts: { ...state.layouts, [page]: value },
            })),
            setSort: (page, order) => set((state) => ({
                sortOrders: { ...state.sortOrders, [page]: order },
            })),
            setChannelFilter: (value) => set({ channelFilter: value }),
            setGroupFilter: (value) => set({ groupFilter: value }),
            setModelFilter: (value) => set({ modelFilter: value }),
        }),
        {
            name: 'page-actions-storage',
            partialize: (state) => ({
                layouts: state.layouts,
                sortOrders: state.sortOrders,
                channelFilter: state.channelFilter,
                groupFilter: state.groupFilter,
                modelFilter: state.modelFilter,
            }),
        }
    )
); }

const defaultPageActionsStore = createPageActionsStore();
const PageActionsContext = createContext<ReturnType<typeof createPageActionsStore> | null>(null);

export function PageActionsProvider({ children }: { children: ReactNode }) {
    const [store] = useState(createPageActionsStore);
    return createElement(PageActionsContext.Provider, { value: store }, children);
}

export function usePageActionsStore<T>(selector: (state: PageActionsState) => T): T {
    return useStore(useContext(PageActionsContext) ?? defaultPageActionsStore, selector);
}

interface PageActionsProps {
    searchTerm: string; // 当前页面的搜索内容。
    onSearchTermChange: (value: string) => void; // 更新当前页面的搜索内容。
    layout?: PageActionLayout; // 当前页面可选的布局模式。
    onLayoutChange?: (value: PageActionLayout) => void; // 更新当前页面的布局模式。
    sortOptions: PageActionOption[]; // 当前页面支持的排序选项。
    sortValue: string; // 当前页面选中的排序标识。
    onSortChange: (value: string) => void; // 更新当前页面的排序方式。
    filterOptions: PageActionOption[]; // 当前页面支持的筛选选项。
    filterValue: string; // 当前页面选中的筛选标识。
    onFilterChange: (value: string) => void; // 更新当前页面的筛选条件。
    dialogClassName?: string; // 创建弹层的宽度覆盖, 默认与参考版一致。
    children: ReactNode; // 当前页面提供的创建表单内容。
}

// 支持 Ctrl+F 展开搜索的页面, 与参考版一致。
const SEARCH_PAGES = ['channel', 'group', 'log'];

// useSearchShortcut 在列表页按 Ctrl+F 展开搜索框并聚焦, 编辑弹层打开时不拦截。
function useSearchShortcut(input: React.RefObject<HTMLInputElement | null>, setExpanded: (value: boolean) => void) {
    const readCurrentPage = useCurrentPageRef();
    useEffect(() => {
        const doc = input.current?.ownerDocument ?? document;
        let frame = 0;
        const search = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.key.toLowerCase() !== 'f') return;
            if (!SEARCH_PAGES.includes(readCurrentPage())) return;
            const field = input.current;
            if (!field?.isConnected) return;
            // 参考版只看插件是否可见, 不看按键来自哪个节点: 点击空白处后焦点会落到
            // body, 若要求事件在插件内部就会漏掉这次快捷键。
            const surface = field.closest<HTMLElement>('[data-octopus-candidate]');
            if (!surface || surface.hidden || surface.inert) return;
            // 插件整体挂在一个 role="dialog" 的浮窗里, 不能把任何 dialog 都当成编辑弹层,
            // 只跳过真正打开的内层弹层。
            const editing = Array.from(surface.querySelectorAll('dialog[open], [role="dialog"]:not([data-state="closed"]):not([data-slot="popover-content"]), [role="alertdialog"], [role="listbox"]'))
                .some(node => !node.closest('[data-octo-dialog-state="closed"], [data-state="closed"]'));
            if (editing) return;
            event.preventDefault();
            event.stopPropagation();
            setExpanded(true);
            window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(() => {
                frame = 0;
                if (input.current !== field || !field.isConnected) return;
                field.focus({ preventScroll: true });
                field.select();
            });
        };
        doc.addEventListener('keydown', search, true);
        return () => { doc.removeEventListener('keydown', search, true); window.cancelAnimationFrame(frame); };
    }, [input, setExpanded, readCurrentPage]);
}

// useToolbarPopover 让弹层在鼠标点外部时关闭, 键盘操作时把焦点还给触发按钮。
export function useToolbarPopover() {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement | null>(null);
    const content = useRef<HTMLDivElement | null>(null);
    const keyboard = useRef(false);
    const inside = (event: Event) => {
        const path = (event as Event & { composedPath?: () => EventTarget[] }).composedPath?.() ?? [];
        return [trigger.current, content.current].some(node => node && (path.includes(node) || node.contains(event.target as Node)));
    };
    useEffect(() => {
        const doc = trigger.current?.ownerDocument ?? document;
        const pointer = (event: Event) => { keyboard.current = false; if (open && !inside(event)) setOpen(false); };
        const focus = (event: Event) => { if (open && !inside(event)) { keyboard.current = false; setOpen(false); } };
        const key = (event: KeyboardEvent) => { if (!event.altKey && !event.ctrlKey && !event.metaKey) keyboard.current = true; };
        doc.addEventListener('pointerdown', pointer, true);
        doc.addEventListener('focusin', focus, true);
        doc.addEventListener('keydown', key, true);
        return () => {
            doc.removeEventListener('pointerdown', pointer, true);
            doc.removeEventListener('focusin', focus, true);
            doc.removeEventListener('keydown', key, true);
        };
    }, [open]);
    return {
        root: { open, onOpenChange: setOpen },
        trigger: {
            ref: trigger,
            onPointerDown: () => { keyboard.current = false; },
            onKeyDown: (event: React.KeyboardEvent) => { if (!event.altKey && !event.ctrlKey && !event.metaKey) keyboard.current = true; },
            onFocus: (event: React.FocusEvent) => { if (!keyboard.current) event.preventDefault(); },
        },
        content: {
            ref: content,
            style: { animation: 'none' },
            onOpenAutoFocus: (event: Event) => {
                if (!keyboard.current) event.preventDefault();
            },
            onInteractOutside: (event: Event & { detail?: { originalEvent?: Event } }) => {
                if (event.detail?.originalEvent && inside(event.detail.originalEvent)) event.preventDefault();
            },
            onCloseAutoFocus: (event: Event) => {
                event.preventDefault();
                if (keyboard.current) trigger.current?.focus({ preventScroll: true });
            },
        },
    };
}

// PageActions 渲染不感知具体页面的搜索、视图选项和创建入口。
export function PageActions({
    searchTerm,
    onSearchTermChange,
    layout,
    onLayoutChange,
    sortOptions,
    sortValue,
    onSortChange,
    filterOptions,
    filterValue,
    onFilterChange,
    dialogClassName = 'w-full md:max-w-3xl',
    children,
}: PageActionsProps) {
    const t = useTranslations('toolbar');
    const [searchExpanded, setSearchExpanded] = useState(false);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const view = useToolbarPopover();
    useSearchShortcut(searchInputRef, setSearchExpanded);

    return (
        <div className="flex items-center gap-2">
            {/* 搜索按钮/展开框 */}
            <div className="relative h-9 w-9">
                <div
                    data-expanded={searchExpanded}
                    className={cn(
                        'octo-toolbar-search absolute right-0 top-0 flex h-9 items-center gap-2 overflow-hidden rounded-xl border transition-[width,padding,border-color] duration-200 ease-linear',
                        searchExpanded ? 'w-72 border-border px-3' : 'w-9 border-transparent px-0',
                    )}
                >
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <button
                                type="button"
                                aria-label={t('search')}
                                onClick={() => {
                                    if (searchExpanded) return;
                                    setSearchExpanded(true);
                                    window.requestAnimationFrame(() => searchInputRef.current?.focus());
                                }}
                                className={cn(
                                    'flex h-full shrink-0 items-center justify-center text-muted-foreground transition-[width,color] duration-200 ease-linear hover:text-foreground',
                                    searchExpanded ? 'w-4 cursor-default' : 'octo-toolbar-action w-9',
                                )}
                            >
                                <Search className="size-4" />
                            </button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" align="end" sideOffset={8}>{t('search')}</TooltipContent>
                    </Tooltip>
                    <input
                        ref={searchInputRef}
                        type="text"
                        value={searchTerm}
                        onChange={(event) => onSearchTermChange(event.target.value)}
                        tabIndex={searchExpanded ? 0 : -1}
                        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                    />
                    <button
                        type="button"
                        tabIndex={searchExpanded ? 0 : -1}
                        onClick={() => {
                            onSearchTermChange('');
                            setSearchExpanded(false);
                        }}
                        className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <X className="size-3.5" />
                    </button>
                </div>
            </div>

            <Popover {...view.root}>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                aria-label={t('popover.ariaLabel')}
                                {...view.trigger}
                                className={buttonVariants({
                                    variant: 'ghost',
                                    size: 'icon',
                                    className: 'octo-toolbar-action rounded-xl',
                                })}
                            >
                                <SlidersHorizontal className="size-4 transition-colors duration-300" />
                            </button>
                        </PopoverTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" align="end" sideOffset={8}>{t('popover.ariaLabel')}</TooltipContent>
                </Tooltip>
                <PopoverContent
                    {...view.content}
                    align="center"
                    side="bottom"
                    sideOffset={8}
                    className="w-64 rounded-2xl border border-border/60 bg-card p-3 shadow-xl"
                >
                    <div className="grid gap-3">
                        {layout !== undefined && onLayoutChange && (
                            <div className="grid gap-2">
                                <p className="text-xs font-medium text-muted-foreground">{t('popover.layout')}</p>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => onLayoutChange('grid')}
                                        className={cn(
                                            'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors',
                                            layout === 'grid'
                                                ? 'border-primary/30 bg-primary text-primary-foreground'
                                                : 'border-border bg-muted/20 text-foreground hover:bg-muted/30'
                                        )}
                                    >
                                        <LayoutGrid className="size-3.5" />
                                        {t('popover.grid')}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => onLayoutChange('list')}
                                        className={cn(
                                            'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors',
                                            layout === 'list'
                                                ? 'border-primary/30 bg-primary text-primary-foreground'
                                                : 'border-border bg-muted/20 text-foreground hover:bg-muted/30'
                                        )}
                                    >
                                        <List className="size-3.5" />
                                        {t('popover.list')}
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="grid gap-2">
                            <p className="text-xs font-medium text-muted-foreground">{t('popover.sort')}</p>
                            <div className="grid grid-cols-2 gap-2">
                                {sortOptions.map((option) => {
                                    const Icon = option.icon;
                                    return (
                                        <button
                                            key={option.value}
                                            type="button"
                                            onClick={() => onSortChange(option.value)}
                                            className={cn(
                                                'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors',
                                                sortValue === option.value
                                                    ? 'border-primary/30 bg-primary text-primary-foreground'
                                                    : 'border-border bg-muted/20 text-foreground hover:bg-muted/30'
                                            )}
                                        >
                                            {Icon && <Icon className="size-3.5" />}
                                            {option.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="grid gap-2">
                            <p className="text-xs font-medium text-muted-foreground">{t('popover.filter.title')}</p>
                            <div className="grid gap-2">
                                {filterOptions.map((option) => (
                                    <button
                                        key={option.value}
                                        type="button"
                                        onClick={() => onFilterChange(option.value)}
                                        className={cn(
                                            'h-8 rounded-lg border px-2 text-left text-xs font-medium transition-colors',
                                            filterValue === option.value
                                                ? 'border-primary/30 bg-primary text-primary-foreground'
                                                : 'border-border bg-muted/20 text-foreground hover:bg-muted/30'
                                        )}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </PopoverContent>
            </Popover>

            {/* 创建按钮 */}
            <MorphingDialog>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <span className="inline-flex">
                            <MorphingDialogTrigger className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'octo-toolbar-action rounded-xl' })}>
                                <Plus className="size-4 transition-colors duration-300" />
                            </MorphingDialogTrigger>
                        </span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" align="end" sideOffset={8}>{t('create')}</TooltipContent>
                </Tooltip>
                <MorphingDialogContainer>
                    <MorphingDialogContent
                        dismissOnClickOutside={false}
                        className={cn('flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-3xl bg-card px-6 py-4 text-card-foreground', dialogClassName)}
                    >
                        {children}
                    </MorphingDialogContent>
                </MorphingDialogContainer>
            </MorphingDialog>
        </div>
    );
}
