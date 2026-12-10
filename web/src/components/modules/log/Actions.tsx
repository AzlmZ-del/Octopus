import { useEffect, useId, useRef, useState } from 'react';
import { Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useLocaleSelection } from '@/provider/locale';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { buttonVariants } from '@/components/ui/button';
import { useToolbarPopover } from '@/components/common/PageActions';
import { useLogState } from './state';
import { defaultLogFilters, logActionCopy, logOptions, type LogStatusFilter } from './filters';

export function LogActions() {
    const state = useLogState()!;
    const { filters, setFilters, logs, rows, clear, clearError, clearOpen, openClear, closeClear, confirmClear } = state;
    const { resolvedLocale } = useLocaleSelection();
    const copy = logActionCopy[resolvedLocale];
    const dialog = useRef<HTMLDialogElement>(null);
    const search = useRef<HTMLInputElement>(null);
    const [searchOpen, setSearchOpen] = useState(Boolean(filters.query));
    const id = useId();
    const view = useToolbarPopover();
    const ghost = buttonVariants({ variant: 'ghost', size: 'icon', className: 'rounded-xl transition-none hover:bg-transparent text-muted-foreground hover:text-foreground disabled:opacity-50' });
    const channelOptions = logOptions(rows.flatMap(row => row.routes), filters.channels, filters.labels.channel);
    const groupOptions = logOptions(rows.map(row => row.group), filters.groups, filters.labels.group);
    const filterCount = filters.channels.length + filters.groups.length + filters.statuses.length + Number(filters.order !== 'newest');
    const clearable = logs.some(log => log.status !== 'running' && log.status !== 'committed');

    useEffect(() => {
        const field = search.current;
        const surface = field?.closest<HTMLElement>('[data-octopus-candidate]');
        if (!field || !surface) return;
        const owner = field.ownerDocument;
        const view = owner.defaultView!;
        let frame: number | undefined;
        const focus = () => {
            frame = undefined;
            if (!field.isConnected || surface.hidden || surface.inert) return;
            field.focus({ preventScroll: true }); field.select();
        };
        const keydown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || event.ctrlKey === event.metaKey || event.key.toLowerCase() !== 'f') return;
            // 只看插件是否可见, 不看按键来源: 点击空白处后焦点落在 body, 要求事件在
            // 插件内部会漏掉这次快捷键。
            if (surface.hidden || surface.inert) return;
            if (surface.querySelector('dialog[open], [role="dialog"]:not([data-state="closed"]):not([data-slot="popover-content"])')) return;
            event.preventDefault(); event.stopPropagation();
            setSearchOpen(true);
            if (frame !== undefined) view.cancelAnimationFrame(frame);
            frame = view.requestAnimationFrame(focus);
        };
        owner.addEventListener('keydown', keydown, true);
        return () => { owner.removeEventListener('keydown', keydown, true); if (frame !== undefined) view.cancelAnimationFrame(frame); };
    }, []);

    useEffect(() => {
        if (clearOpen && !dialog.current?.open) dialog.current?.showModal();
        else if (!clearOpen && dialog.current?.open) dialog.current.close();
    }, [clearOpen]);

    const openSearch = () => {
        if (searchOpen) return;
        setSearchOpen(true);
        search.current?.ownerDocument.defaultView?.requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
    };
    const section = (title: string, kind: 'channel' | 'group' | 'status', options: [string, string][], all: string) => {
        const field = kind === 'channel' ? 'channels' : kind === 'group' ? 'groups' : 'statuses';
        const selected: string[] = filters[field];
        return <fieldset className="grid gap-2">
            <legend className="mb-2 text-xs font-medium text-muted-foreground">{title}</legend>
            <div className="grid max-h-40 grid-cols-2 gap-2 overflow-y-auto">
                <button type="button" aria-pressed={!selected.length} className="rounded-lg border px-2 py-1 text-xs" onClick={() => setFilters(old => ({ ...old, [field]: [] }))}>{all}</button>
                {options.map(([value, label]) => <button type="button" key={value} aria-pressed={selected.includes(value)}
                    className="rounded-lg border px-2 py-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                    onClick={() => setFilters(old => {
                        const current: string[] = old[field];
                        const removing = current.includes(value);
                        return { ...old, [field]: removing ? current.filter(item => item !== value) : [...current, value],
                            labels: kind === 'status' || removing ? old.labels : { ...old.labels, [kind]: { ...old.labels[kind], [value]: label } } };
                    })}>{label}</button>)}
            </div>
        </fieldset>;
    };
    const statuses: LogStatusFilter[] = ['inProgress', 'failed', 'notFailed', 'success', 'canceled'];
    return <div className="flex items-center gap-2">
        <div className="relative h-9 w-9">
            <div className={`absolute right-0 top-0 flex h-9 items-center gap-2 overflow-hidden rounded-xl border transition-[width,padding,border-color] duration-200 ease-linear ${searchOpen ? 'w-72 border-border px-3' : 'w-9 border-transparent px-0'}`}>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <button type="button" aria-label={copy.search} onClick={openSearch}
                            className={`flex h-full shrink-0 items-center justify-center text-muted-foreground transition-[width,color] duration-200 ease-linear hover:text-foreground ${searchOpen ? 'w-4 cursor-default' : 'w-9'}`}>
                            <Search className="size-4" />
                        </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" align="end" sideOffset={8}>{copy.search}</TooltipContent>
                </Tooltip>
                <input ref={search} type="text" aria-label={copy.search} placeholder={copy.placeholder} value={filters.query}
                    tabIndex={searchOpen ? 0 : -1} onChange={event => setFilters(old => ({ ...old, query: event.target.value }))}
                    className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
                <button type="button" aria-label={copy.clearSearch} tabIndex={searchOpen ? 0 : -1}
                    className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                    onClick={() => { setFilters(old => ({ ...old, query: '' })); setSearchOpen(false); }}><X className="size-3.5" /></button>
            </div>
        </div>
        <Popover {...view.root}>
            <Tooltip>
                <PopoverTrigger asChild>
                    <TooltipTrigger asChild>
                        <button type="button" aria-label={copy.filter} {...view.trigger} className={`${ghost} ${filterCount ? 'bg-muted text-foreground' : ''}`}>
                            <SlidersHorizontal className="size-4 transition-colors duration-300" />
                        </button>
                    </TooltipTrigger>
                </PopoverTrigger>
                <TooltipContent side="bottom" align="end" sideOffset={8}>{copy.filter}</TooltipContent>
            </Tooltip>
            <PopoverContent {...view.content} className="grid w-64 max-w-[calc(100vw-2rem)] gap-3 rounded-2xl border border-border/60 bg-card p-3 shadow-xl" align="center" side="bottom" sideOffset={8}>
                {section(copy.channel, 'channel', channelOptions, copy.allChannels)}
                {section(copy.group, 'group', groupOptions, copy.allGroups)}
                {section(copy.status, 'status', statuses.map(value => [value, copy[value]]), copy.allStatuses)}
                <fieldset className="grid gap-2">
                    <legend className="mb-2 text-xs font-medium text-muted-foreground">{copy.order}</legend>
                    <div className="grid grid-cols-2 gap-2">{(['newest', 'oldest'] as const).map(order => <button key={order} type="button" aria-pressed={filters.order === order}
                        className="rounded-lg border px-2 py-1 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                        onClick={() => setFilters(old => ({ ...old, order }))}>{copy[order]}</button>)}</div>
                </fieldset>
                <button type="button" className="text-xs text-muted-foreground disabled:opacity-50" disabled={!filterCount}
                    onClick={() => setFilters(old => ({ ...defaultLogFilters, query: old.query }))}>{copy.reset}</button>
            </PopoverContent>
        </Popover>
        <Tooltip>
            <TooltipTrigger asChild>
                <button type="button" aria-label={copy.clear} disabled={clear.isPending || !clearable} className={ghost}
                    onClick={() => { openClear(); dialog.current?.showModal(); }}><Trash2 className="size-4 transition-colors duration-300" /></button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="end" sideOffset={8}>{copy.clear}</TooltipContent>
        </Tooltip>
        <dialog ref={dialog} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} aria-busy={clear.isPending}
            className="m-auto max-w-[min(420px,calc(100vw-32px))] rounded-3xl border border-border bg-card p-5 text-card-foreground"
            onCancel={event => { if (clear.isPending) event.preventDefault(); }}>
            <h2 id={`${id}-title`} className="text-lg font-semibold">{copy.clearTitle}</h2>
            <p id={`${id}-description`} className="mt-2 text-sm text-muted-foreground">{copy.clearDescription}</p>
            {clearError && <p role="alert" className="mt-2 text-sm text-destructive">{copy.clearFailed}</p>}
            <div className="mt-4 flex justify-end gap-3">
                <button type="button" disabled={clear.isPending} onClick={closeClear}>{copy.cancel}</button>
                <button type="button" disabled={clear.isPending} onClick={confirmClear} className="rounded-xl bg-destructive px-3 py-2 text-white">{clear.isPending ? copy.pending : copy.confirm}</button>
            </div>
        </dialog>
    </div>;
}
