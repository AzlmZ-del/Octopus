import { registerHostPanel } from './register-panel';
import { registerHostLauncher } from './register-launcher';

export function apply(
    ctx: Parameters<typeof registerHostPanel>[0] & Parameters<typeof registerHostLauncher>[0] & { effect(setup: () => () => void): void },
    hostReact: Parameters<typeof registerHostLauncher>[1],
    css: string,
) {
    ctx.effect(() => registerHostPanel(ctx, hostReact, css));
    ctx.effect(() => registerHostLauncher(ctx, hostReact, css));
}
