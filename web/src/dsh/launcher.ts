import { createElement, type RefObject } from 'react';
import type * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { CandidateFloatingModal } from '../components/floating-modal';
import { connectHostState, type HostStateContext } from './host-state';
import { defaultHost, type HostState } from '../provider/host';

type HostReact = Pick<typeof React, 'useState' | 'useRef' | 'useLayoutEffect' | 'createElement'>;
type FloatingRoot = { root: Root; host: HTMLElement };
const footerCss = `
[data-slot="sidebar.footer.action"]>.candidate-footer-entry{flex:none;min-width:0}
.candidate-footer-entry{box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;height:42px;margin:4px 0;padding:0 9px;border:0;border-inline:var(--dsh-sidebar-paint-inset,3px) solid transparent;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:14px;line-height:22px;cursor:pointer;overflow:hidden;transition:background-color 140ms ease,color 140ms ease}
.candidate-footer-entry:hover,.candidate-footer-entry[data-active="true"]{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}
.candidate-footer-entry[data-active="true"]{color:var(--dsw-alias-brand-primary,#4a7c59)}
.candidate-footer-entry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4a7c59);outline-offset:-2px}
.candidate-footer-entry svg{flex:none;width:17px;height:17px}
.candidate-footer-entry span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.candidate-footer-entry.rail{width:36px;height:36px;margin:6px auto;padding:0;border-inline:0;justify-content:center;border-radius:50%;gap:0}
.candidate-footer-entry.rail svg{width:18px;height:18px}
`;

// Host hooks and candidate elements must never cross React renderers.
export function createHostLauncher(ctx: HostStateContext, hostReact: HostReact, css: string) {
    return function OctopusHostLauncher({ wide = false }: { wide?: boolean }) {
        const [open, setOpen] = hostReact.useState(false);
        const [hostState, setHostState] = hostReact.useState<HostState>(defaultHost);
        const triggerRef = hostReact.useRef<HTMLButtonElement>(null);
        const floating = hostReact.useRef<FloatingRoot | null>(null);
        const styleRef = hostReact.useRef<HTMLStyleElement | null>(null);
        const disconnectRef = hostReact.useRef<(() => void) | null>(null);
        const subscriptionVersion = hostReact.useRef(0);
        const releaseRef = hostReact.useRef<object | null>(null);
        const alive = hostReact.useRef(false);
        const snapshot = hostReact.useRef(defaultHost);
        const latest = hostReact.useRef({ open });
        latest.current = { open };

        const renderFloating = (visible: boolean) => {
            floating.current?.root.render(createElement(CandidateFloatingModal, {
                host: snapshot.current, options: { page: 'app' }, open: visible,
                triggerRef: triggerRef as RefObject<HTMLElement | null>,
                onClose: () => { if (alive.current) setOpen(false); },
            }));
        };
        const releaseOwned = () => {
            const errors: unknown[] = [];
            const disconnect = disconnectRef.current;
            disconnectRef.current = null;
            subscriptionVersion.current++;
            try { disconnect?.(); } catch (error) { errors.push(error); }
            const instance = floating.current;
            floating.current = null;
            try { instance?.root.unmount(); } catch (error) { errors.push(error); }
            // The floating component queues disposal of its nested app root during unmount.
            if (instance) queueMicrotask(() => instance.host.remove());
            styleRef.current?.remove();
            styleRef.current = null;
            if (errors.length) throw new AggregateError(errors, 'Host launcher cleanup failed');
        };

        hostReact.useLayoutEffect(() => {
            releaseRef.current = null;
            alive.current = true;
            try {
                if (!styleRef.current) {
                    const owner = triggerRef.current!.ownerDocument;
                    const style = owner.createElement('style');
                    style.textContent = footerCss;
                    owner.head.appendChild(style);
                    styleRef.current = style;
                }
                if (!disconnectRef.current) {
                    const version = ++subscriptionVersion.current;
                    disconnectRef.current = connectHostState(ctx, state => {
                        if (subscriptionVersion.current !== version) return;
                        snapshot.current = state;
                        if (alive.current) setHostState(state);
                    });
                }
                setHostState(snapshot.current);
                renderFloating(latest.current.open);
            } catch (error) {
                alive.current = false;
                try { releaseOwned(); } catch { /* Preserve the setup failure. */ }
                throw error;
            }
            return () => {
                alive.current = false;
                const token = {};
                releaseRef.current = token;
                try { renderFloating(false); }
                finally {
                    queueMicrotask(() => {
                        if (releaseRef.current === token) releaseOwned();
                    });
                }
            };
        }, []);

        hostReact.useLayoutEffect(() => {
            if (!alive.current) return;
            if (open && !floating.current) {
                const owner = triggerRef.current!.ownerDocument;
                const host = owner.createElement('div');
                host.setAttribute('data-octopus-launcher-host', '');
                Object.assign(host.style, { position: 'fixed', inset: '0', width: '0', height: '0', overflow: 'visible' });
                let root: Root | undefined;
                try {
                    owner.body.appendChild(host);
                    const shadow = host.attachShadow({ mode: 'open' });
                    const style = owner.createElement('style');
                    style.textContent = css;
                    const container = owner.createElement('div');
                    shadow.append(style, container);
                    root = createRoot(container);
                    floating.current = { root, host };
                    renderFloating(true);
                } catch (error) {
                    floating.current = null;
                    try { root?.unmount(); } finally { host.remove(); }
                    throw error;
                }
            } else renderFloating(open);
        }, [open, hostState]);

        const h = hostReact.createElement;
        const title = hostState.locale === 'en' ? 'Octopus Gateway' : 'Octopus 网关';
        const icon = h('svg', { width: 18, height: 18, viewBox: '0 0 36 36', fill: 'none', stroke: 'currentColor', strokeWidth: 2.35, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M8.4 30Q11.6 30 11.6 27.76Q11.6 26.8 10.92 26.12C10 25.2 6.8 22 6.8 17.2C6.8 10.8 11.6 6 18 6C24.4 6 29.2 10.8 29.2 17.2C29.2 22 26 25.2 25.08 26.12Q24.4 26.8 24.4 27.76Q24.4 30 27.6 30' }),
            h('path', { d: 'M15.76 25.84V28.4C15.76 29.28 15.04 30 14.16 30' }),
            h('path', { d: 'M20.24 25.84V28.4C20.24 29.28 20.96 30 21.84 30' }));
        return h('button', {
            ref: triggerRef, type: 'button',
            className: wide ? 'candidate-footer-entry' : 'candidate-footer-entry rail',
            title, 'aria-label': title, 'aria-haspopup': 'dialog', 'aria-expanded': open,
            'data-active': open ? 'true' : undefined,
            onClick: (event: { stopPropagation(): void }) => { event.stopPropagation(); if (alive.current) setOpen(value => !value); },
        }, icon, wide ? h('span', null, title) : null);
    };
}
