import { useEffect, useId, useRef, useState } from 'react';
import { Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useLocaleSelection } from '@/provider/locale';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { IconButton } from '@/components/common/IconButton';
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
        setSearchOpen(true);
        search.current?.focus({ preventScroll: true });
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
            <div className={`absolute right-0 top-0 flex h-9 items-center gap-2 overflow-hidden rounded-xl border bg-card ${searchOpen ? 'w-72 max-w-[70vw] px-3' : 'w-9 border-transparent'}`}>
                <IconButton tip={copy.search} onClick={openSearch} className="size-8 shrink-0"><Search className="size-4" /></IconButton>
                <input ref={search} type="text" aria-label={copy.search} placeholder={copy.placeholder} value={filters.query}
                    tabIndex={searchOpen ? 0 : -1} onChange={event => setFilters(old => ({ ...old, query: event.target.value }))}
                    className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
                <IconButton tip={copy.clearSearch} tabIndex={searchOpen ? 0 : -1} onClick={() => { setFilters(old => ({ ...old, query: '' })); setSearchOpen(false); }}><X className="size-3.5" /></IconButton>
            </div>
        </div>
        <Popover>
            <PopoverTrigger asChild><button type="button" aria-label={copy.filter} className={`size-9 rounded-xl ${filterCount ? 'bg-muted text-foreground' : 'text-muted-foreground'}`}><SlidersHorizontal className="mx-auto size-4" /></button></PopoverTrigger>
            <PopoverContent className="grid w-72 max-w-[calc(100vw-2rem)] gap-3 rounded-2xl" side="bottom" sideOffset={8}>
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
        <IconButton tip={copy.clear} disabled={clear.isPending || !clearable} className="size-9" onClick={() => { openClear(); dialog.current?.showModal(); }}><Trash2 className="size-4" /></IconButton>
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
