import type * as React from 'react';
import { mount, bindHostState, setVisible } from '../client';
import type { HostStateContext } from './host-state';

type HostReact = Pick<typeof React, 'createElement' | 'useRef' | 'useLayoutEffect'>;

// Host hooks belong to the caller's React; candidate hooks stay behind its DOM root.
export function createHostPanel(ctx: HostStateContext, hostReact: HostReact, css: string) {
    return function OctopusHostPanel() {
        const nodeRef = hostReact.useRef<HTMLDivElement>(null);
        const instanceRef = hostReact.useRef<{ node: HTMLElement; style: HTMLStyleElement; dispose: () => void } | null>(null);
        const releaseRef = hostReact.useRef<object | null>(null);
        hostReact.useLayoutEffect(() => {
            releaseRef.current = null;
            const host = nodeRef.current;
            if (!host) return;
            if (instanceRef.current) {
                setVisible(instanceRef.current.node, true);
            } else {
                const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
                const style = host.ownerDocument.createElement('style');
                style.textContent = css;
                const node = host.ownerDocument.createElement('div');
                Object.assign(node.style, { height: '100%', minHeight: '0', overflow: 'hidden' });
                shadow.append(style, node);
                let dispose: (() => void) | undefined;
                try {
                    dispose = mount(node, undefined, { page: 'app' });
                    instanceRef.current = { node, style, dispose };
                    bindHostState(node, ctx);
                } catch (error) {
                    instanceRef.current = null;
                    queueMicrotask(() => { try { dispose?.(); } finally { node.remove(); style.remove(); } });
                    throw error;
                }
            }
            return () => {
                const release = {};
                releaseRef.current = release;
                try {
                    if (instanceRef.current) setVisible(instanceRef.current.node, false);
                } finally {
                    // StrictMode replay cancels disposal; nested roots release after the host commit.
                    queueMicrotask(() => {
                        if (releaseRef.current !== release) return;
                        const instance = instanceRef.current;
                        instanceRef.current = null;
                        if (!instance) return;
                        try { instance.dispose(); }
                        finally { instance.node.remove(); instance.style.remove(); }
                    });
                }
            };
        }, []);
        return hostReact.createElement('div', {
            ref: nodeRef,
            'data-octopus-host-panel': '',
            style: { height: '100%', width: '100%', minHeight: 0, minWidth: 0, overflow: 'hidden' },
        });
    };
}
