import { createHostPanel } from './panel';

type Panel = ReturnType<typeof createHostPanel>;
interface PanelSlots {
    inject(key: 'main', callback: () => () => void): () => void;
    register(options: { name: 'main'; key: 'octopus' }, component: Panel): () => void;
}
export type RegisterPanelContext = Parameters<typeof createHostPanel>[0] & {
    get(name: 'slots'): PanelSlots | undefined;
};

export function registerHostPanel(
    ctx: RegisterPanelContext,
    hostReact: Parameters<typeof createHostPanel>[1],
    css: string,
): () => void {
    const slots = ctx.get('slots');
    if (!slots) throw new Error('Host slots service unavailable');
    const component = createHostPanel(ctx, hostReact, css);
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
        if (errors.length) throw new AggregateError(errors, 'Panel registration cleanup failed');
    };
    try {
        releaseInjection = slots.inject('main', () => {
            if (!alive) return () => {};
            let unregister: () => void;
            try { unregister = slots.register({ name: 'main', key: 'octopus' }, component); }
            catch (error) {
                try { dispose(); } catch { /* Keep the registration failure. */ }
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
        try { dispose(); } catch { /* Preserve registration failure after reclaiming acquired contributions. */ }
        throw error;
    }
    return dispose;
}
