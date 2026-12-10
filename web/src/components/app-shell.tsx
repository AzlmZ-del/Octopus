import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslations } from 'use-intl';
import Logo from '@/components/modules/logo';
import { NAV_ITEMS, useAppStore } from '@/stores/app';
import { preloadPage } from '@/lib/page-preload';
import { cn } from '@/lib/utils';
import { Moon, Sun, X } from 'lucide-react';
import { useLocale } from 'use-intl';
import { useTheme } from '@/provider/theme';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

const shellStyles = `
.octo-theme-switch{box-sizing:border-box;position:relative;isolation:isolate;display:grid;grid-template-columns:1fr 1fr;align-items:center;width:4.625rem;height:2.875rem;padding:4px;border-radius:1.4375rem;border:1px solid var(--sidebar-border);background:var(--sidebar);color:var(--sidebar-foreground);cursor:pointer;user-select:none}
.octo-theme-switch:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.octo-theme-switch:hover{border-color:color-mix(in oklab,var(--primary) 34%,var(--sidebar-border))}
.octo-theme-thumb{position:absolute;top:4px;left:4px;width:calc(50% - 4px);height:calc(100% - 8px);border-radius:1.125rem;background:linear-gradient(180deg,color-mix(in oklab,var(--primary) 10%,var(--card)),color-mix(in oklab,var(--primary) 18%,var(--card)));border:1px solid color-mix(in oklab,var(--primary) 26%,var(--sidebar-border));transition:transform .32s cubic-bezier(.22,1,.36,1)}
.octo-theme-switch[data-mode=dark] .octo-theme-thumb{transform:translateX(100%);background:linear-gradient(180deg,color-mix(in oklab,var(--primary) 24%,var(--card)),color-mix(in oklab,var(--primary) 14%,var(--card)));border-color:color-mix(in oklab,var(--primary) 38%,var(--sidebar-border))}
.octo-theme-glyph{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:color-mix(in oklab,var(--sidebar-foreground) 46%,transparent)}
.octo-theme-glyph svg{width:1rem;height:1rem}
.octo-theme-switch[data-mode=light] .octo-theme-glyph-sun,.octo-theme-switch[data-mode=dark] .octo-theme-glyph-moon{color:color-mix(in oklab,var(--primary) 78%,var(--foreground))}
@media(prefers-reduced-motion:reduce){.octo-theme-thumb{transition:none}}
`;

function NavigationTooltip({ children, label }: { children: ReactNode; label: string }) {
    const [open, setOpen] = useState(false);
    const allowed = useRef(false);
    useEffect(() => {
        const close = () => { allowed.current = false; setOpen(false); };
        const key = (event: KeyboardEvent) => {
            allowed.current = event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey;
            if (!allowed.current) setOpen(false);
        };
        window.addEventListener('blur', close);
        document.addEventListener('visibilitychange', close);
        document.addEventListener('keydown', key, true);
        return () => {
            window.removeEventListener('blur', close);
            document.removeEventListener('visibilitychange', close);
            document.removeEventListener('keydown', key, true);
        };
    }, []);
    return <Tooltip open={open} onOpenChange={value => setOpen(value && allowed.current && document.hasFocus())}>
        <TooltipTrigger asChild
            onFocus={event => { if (!allowed.current) event.preventDefault(); }}
            onPointerMove={event => { if (event.pointerType !== 'touch' && document.hasFocus()) allowed.current = true; }}
            onPointerLeave={() => { allowed.current = false; setOpen(false); }}>
            {children}
        </TooltipTrigger>
        <TooltipContent side="right" align="center" sideOffset={12}>{label}</TooltipContent>
    </Tooltip>;
}

// AppShell 作为普通用户界面的稳定布局层，统一渲染导航、顶栏和页面内容。
export function AppShell({ children, actions, embedded = false, onClose, version }: { children: ReactNode; actions?: ReactNode; embedded?: boolean; onClose?: () => void; version?: string }) {
    const currentPage = useAppStore((state) => state.currentPage);
    const direction = useAppStore((state) => state.direction);
    const setCurrentPage = useAppStore((state) => state.setCurrentPage);
    const t = useTranslations('navbar');
    const locale = useLocale();
    const { resolvedTheme, setTheme } = useTheme();
    const dark = resolvedTheme === 'dark';
    const themeLabel = locale === 'en' ? (dark ? 'Switch to light theme' : 'Switch to dark theme') : (dark ? '切换浅色主题' : '切换深色主题');
    const closeLabel = locale === 'en' ? 'Close Octopus' : '关闭 Octopus 网关';
    // 价格页没有自己的导航按钮(主导航固定六个), 它从设置进入, 高亮就归到设置项。
    // 不这样归一, findIndex 会返回 -1, 指示块会被推到导航栏外。
    const activeIndex = NAV_ITEMS.findIndex((route) => route.id === (currentPage === 'model' ? 'setting' : currentPage)); // activeIndex 表示选中项在 Dock 中的位置。
    const [hoveredIndex, setHoveredIndex] = useState<number | null>(null); // hoveredIndex 表示当前悬浮项的位置。
    const [isNavHovered, setIsNavHovered] = useState(false); // isNavHovered 表示悬浮背景是否显示。
    const hoverIndicatorRef = useRef<HTMLSpanElement>(null); // hoverIndicatorRef 用于在淡入前确认悬浮背景的新位置。

    return (
        <div className={cn('mx-auto flex max-w-6xl animate-in flex-col overflow-hidden px-3 fade-in duration-300 md:grid md:grid-cols-[auto_1fr] md:grid-rows-[auto_minmax(0,1fr)] md:gap-x-6 md:px-6', embedded ? 'relative h-full min-h-0' : 'h-dvh')}>
            <style>{shellStyles}</style>
            <div className="static z-50 md:relative md:row-span-2 md:grid md:grid-rows-subgrid md:min-h-0">
                <div className="hidden h-17 items-center justify-center self-center md:flex">
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <button type="button" role="switch" aria-checked={dark} aria-label={themeLabel} data-mode={resolvedTheme} onClick={() => setTheme(dark ? 'light' : 'dark')} className="octo-theme-switch">
                                <span aria-hidden="true" className="octo-theme-thumb" />
                                <span aria-hidden="true" className="octo-theme-glyph octo-theme-glyph-sun"><Sun strokeWidth={2} /></span>
                                <span aria-hidden="true" className="octo-theme-glyph octo-theme-glyph-moon"><Moon strokeWidth={2} /></span>
                            </button>
                        </TooltipTrigger>
                        <TooltipContent side="right" align="center" sideOffset={12}>{themeLabel}</TooltipContent>
                    </Tooltip>
                </div>
                <div className="contents md:sticky md:top-0 md:flex md:flex-col md:gap-3 md:self-start">
                <nav
                    aria-label="Main Navigation"
                    className={cn(
                        embedded ? 'absolute bottom-2 left-1/2 isolate -translate-x-1/2 flex animate-in items-center gap-1 p-3 fade-in zoom-in-95 duration-300' : 'fixed bottom-6 left-1/2 isolate -translate-x-1/2 flex animate-in items-center gap-1 p-3 fade-in zoom-in-95 duration-300',
                        'md:sticky md:top-0 md:self-start md:left-auto md:bottom-auto md:translate-x-0 md:flex-col md:gap-3',
                        'bg-sidebar text-sidebar-foreground border border-sidebar-border rounded-3xl',
                    )}
                    onMouseLeave={() => setIsNavHovered(false)}
                >
                    <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3 top-3 z-10 size-10 rounded-2xl bg-sidebar-primary transition-transform duration-300 ease-out [transform:translateX(var(--nav-offset-x))] md:size-12 md:[transform:translateY(var(--nav-offset-y))]"
                        style={{
                            '--nav-offset-x': `${activeIndex * 2.75}rem`,
                            '--nav-offset-y': `${activeIndex * 3.75}rem`,
                        } as CSSProperties}
                    />
                    <span
                        ref={hoverIndicatorRef}
                        aria-hidden="true"
                        className={cn(
                            'pointer-events-none absolute left-3 top-3 z-0 size-10 [transform:translateX(var(--nav-offset-x))] md:size-12 md:[transform:translateY(var(--nav-offset-y))]',
                            isNavHovered ? 'transition-transform duration-300 ease-out' : 'transition-none',
                        )}
                        style={{
                            '--nav-offset-x': `${(hoveredIndex ?? activeIndex) * 2.75}rem`,
                            '--nav-offset-y': `${(hoveredIndex ?? activeIndex) * 3.75}rem`,
                        } as CSSProperties}
                    >
                        <span
                            className="absolute inset-0 rounded-2xl bg-sidebar-accent transition-opacity duration-350 ease-linear"
                            style={{ opacity: isNavHovered ? 1 : 0 }}
                        />
                    </span>
                    {NAV_ITEMS.map((route, index) => {
                        const isActive = (currentPage === 'model' ? 'setting' : currentPage) === route.id;

                        return (
                            <NavigationTooltip key={route.id} label={t(route.id)}>
                            <button
                                type="button"
                                aria-label={t(route.id)}
                                aria-current={isActive ? 'page' : undefined}
                                onMouseEnter={() => {
                                    // 首次进入先在不可见状态下定位，避免背景从上一次位置移动过来。
                                    if (isNavHovered) {
                                        setHoveredIndex(index);
                                    } else {
                                        flushSync(() => setHoveredIndex(index));
                                        hoverIndicatorRef.current?.getBoundingClientRect();
                                        setIsNavHovered(true);
                                    }
                                    preloadPage(route.id);
                                }}
                                onFocus={() => preloadPage(route.id)}
                                onTouchStart={() => preloadPage(route.id)}
                                onClick={() => {
                                    preloadPage(route.id);
                                    setCurrentPage(route.id);
                                }}
                                className={cn(
                                    'relative z-20 flex size-10 items-center justify-center rounded-2xl p-2 transition-[color,scale] duration-150 ease-linear hover:z-30 hover:scale-110 active:scale-95 md:size-12 md:p-3',
                                    isActive ? 'text-sidebar-primary-foreground' : 'text-sidebar-foreground/60',
                                )}
                            >
                                <span className="relative z-10">
                                    <route.icon strokeWidth={2} />
                                </span>
                            </button>
                            </NavigationTooltip>
                        );
                    })}
                </nav>
                <div className="hidden min-h-10 items-center justify-center rounded-2xl border border-sidebar-border bg-sidebar px-1 py-2 text-base font-bold leading-tight tabular-nums text-sidebar-foreground md:flex" title={version ? `Octopus v${version}` : 'Octopus'}>{version ? `v${version}` : '—'}</div>
                </div>
            </div>

            <header className="my-3 flex flex-none items-center gap-x-2 px-2">
                <Logo size={48} />
                <div className="min-w-0 flex-1 overflow-hidden">
                    <AnimatePresence mode="wait" custom={direction}>
                        <motion.div
                            key={currentPage}
                            custom={direction}
                            variants={{
                                initial: (value: number) => ({ y: 32 * value, opacity: 0 }),
                                animate: { y: 0, opacity: 1 },
                                exit: (value: number) => ({ y: -32 * value, opacity: 0 }),
                            }}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            transition={{ duration: 0.3 }}
                            className="flex items-center"
                        >
                            <span className="mt-1 truncate text-3xl font-bold">
                                {t(currentPage)}
                            </span>
                        </motion.div>
                    </AnimatePresence>
                </div>
                {(actions || onClose) && <div className="ml-auto flex items-center gap-2">
                    {actions}
                    {onClose && <button type="button" onClick={onClose} title={`${closeLabel} (Esc)`} aria-label={closeLabel} className="octo-modal-close flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-card/80 text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><X className="size-4" /></button>}
                </div>}
            </header>

            <main className="relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
                {children}
            </main>
        </div>
    );
}
