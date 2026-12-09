import type { ComponentType } from 'react';
import type { HostState } from '../provider/host';

interface ThemeSnapshot {
    active: { colorScheme: 'light' | 'dark' };
}
interface ThemeService {
    getTheme(): ThemeSnapshot;
}
interface LocaleService {
    getSnapshot(): { active: string };
    subscribe(listener: () => void): () => void;
}
interface SlotsService {
    inject(key: 'main' | 'sidebar.footer.action', callback: () => () => void): () => void;
    register(options: { name: 'main'; key: 'octopus' } | { name: 'sidebar.footer.action'; id: 'octopus'; order: number; label: () => string }, component: ComponentType<any>): () => void;
}
export interface HostStateContext {
    get(name: 'theme'): ThemeService | undefined;
    get(name: 'locale'): LocaleService | undefined;
    get(name: 'slots'): SlotsService | undefined;
    on(name: 'theme/change', listener: (snapshot: ThemeSnapshot) => void): () => void;
}

export function mapHostLocale(id: string): HostState['locale'] {
    const value = id.toLowerCase();
    if (value.startsWith('zh')) return /hant|tw|hk|mo/.test(value) ? 'zh_hant' : 'zh_hans';
    return 'en';
}

export function connectHostState(ctx: HostStateContext, publish: (state: HostState) => void): () => void {
    const theme = ctx.get('theme');
    const locale = ctx.get('locale');
    const cleanups: (() => void)[] = [];
    let alive = true;
    let ready = false;
    let previous: HostState | undefined;
    const dispose = () => {
        if (!alive) return;
        alive = false;
        const errors: unknown[] = [];
        for (const cleanup of cleanups.splice(0).reverse()) {
            try { cleanup(); } catch (error) { errors.push(error); }
        }
        if (errors.length) throw new AggregateError(errors, 'Host state subscription cleanup failed');
    };
    const sync = () => {
        if (!alive || !ready) return;
        const scheme = theme?.getTheme().active.colorScheme ?? 'light';
        const state: HostState = Object.freeze({
            scheme,
            locale: locale ? mapHostLocale(locale.getSnapshot().active) : 'zh_hans',
        });
        if (previous?.scheme === state.scheme && previous.locale === state.locale) return;
        previous = state;
        publish(state);
    };
    try {
        // Subscribe before reading so changes during setup cannot be missed.
        if (theme) cleanups.push(ctx.on('theme/change', sync));
        if (locale) cleanups.push(locale.subscribe(sync));
        ready = true;
        sync();
    } catch (error) {
        try { dispose(); } catch { /* Preserve the setup failure after attempting every cleanup. */ }
        throw error;
    }
    return dispose;
}
