import { createHostLauncher } from './launcher';
import { mapHostLocale } from './host-state';

type Launcher = ReturnType<typeof createHostLauncher>;
interface LauncherSlots {
    inject(key: 'sidebar.footer.action', callback: () => () => void): () => void;
    register(options: { name: 'sidebar.footer.action'; id: 'octopus'; order: number; label: () => string }, component: Launcher): () => void;
}
export type RegisterLauncherContext = Parameters<typeof createHostLauncher>[0] & {
    get(name: 'slots'): LauncherSlots | undefined;
};

export function registerHostLauncher(
    ctx: RegisterLauncherContext,
    hostReact: Parameters<typeof createHostLauncher>[1],
    css: string,
): () => void {
    const slots = ctx.get('slots');
    if (!slots) throw new Error('Host slots service unavailable');
    const component = createHostLauncher(ctx, hostReact, css);
    const label = () => {
        const locale = ctx.get('locale');
        return locale && mapHostLocale(locale.getSnapshot().active) === 'en' ? 'Octopus Gateway' : 'Octopus 网关';
    };
    const contributions = new Set<() => void>();
    let alive = true;
    let releaseInjection: (() => void) | undefined;
    const dispose = () => {
        if (!alive) return;
        alive = false;
        const errors: unknown[] = [];
        try { releaseInjection?.(); } catch (error) { errors.push(error); }
        for (const release of [...contributions]) {
            try { release(); } catch (error) { errors.push(error); }
        }
        if (errors.length) throw new AggregateError(errors, 'Launcher registration cleanup failed');
    };
    try {
        releaseInjection = slots.inject('sidebar.footer.action', () => {
            if (!alive) return () => {};
            let unregister: () => void;
            try { unregister = slots.register({ name: 'sidebar.footer.action', id: 'octopus', order: 8, label }, component); }
            catch (error) {
                try { dispose(); } catch { /* Preserve the registration failure. */ }
                throw error;
            }
            let released = false;
            const release = () => {
                if (released) return;
                released = true;
                contributions.delete(release);
                unregister();
            };
            contributions.add(release);
            return release;
        });
    } catch (error) {
        try { dispose(); } catch { /* Preserve setup failure after reclaiming acquired contributions. */ }
        throw error;
    }
    return dispose;
}
