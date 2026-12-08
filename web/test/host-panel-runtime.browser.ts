import * as React from 'react';
import { createRoot } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const check = (value: unknown, message: string) => { if (!value) throw Error(message); };
(globalThis as any).runRetainedTest = async () => {
    const base = '/candidate/';
    const api = await import(/* @vite-ignore */ base + 'client.js');
    const { registerHostPanel } = await api.loadHostIntegration();
    const css = await (await fetch(base + 'octopus.css')).text();
    const originalFetch = globalThis.fetch, originalSource = globalThis.EventSource, originalError = console.error;
    const errors: string[] = [], sources: { closed: boolean }[] = [];
    const listeners = new Set<() => void>();
    const listen = (fn: () => void) => { const callback = () => fn(); listeners.add(callback); return () => { listeners.delete(callback); }; };
    let scheme = 'dark', Panel: React.ComponentType | undefined, contribution: (() => void) | undefined;
    let registered = 0, unregistered = 0, injectionReleased = 0;
    const slots = {
        inject(name: string, callback: () => () => void) {
            check(this === slots && name === 'main', 'Incorrect injection receiver or slot');
            contribution = callback();
            return () => { injectionReleased++; contribution?.(); };
        },
        register(options: { name: string; key: string }, component: React.ComponentType) {
            check(this === slots && options.name === 'main' && options.key === 'octopus', 'Incorrect panel registration');
            registered++; Panel = component;
            return () => { unregistered++; Panel = undefined; };
        },
    };
    const ctx = {
        get: (name: string) => name === 'slots' ? slots : name === 'theme' ? { getTheme: () => ({ active: { colorScheme: scheme } }) }
            : { getSnapshot: () => ({ active: 'en' }), subscribe: listen },
        on: (_name: string, fn: () => void) => listen(fn),
    };
    class Source {
        closed = false;
        constructor() { sources.push(this); }
        addEventListener() {}
        close() { this.closed = true; }
    }
    const owner = document.createElement('div'); document.body.append(owner);
    const root = createRoot(owner);
    const keys = ['nav-storage', 'octopus-theme', 'octopus-settings'];
    const stored = keys.map(key => localStorage.getItem(key));
    localStorage.setItem('nav-storage', JSON.stringify({ state: { currentPage: 'log' }, version: 0 }));
    localStorage.setItem('octopus-theme', 'system'); localStorage.removeItem('octopus-settings');
    globalThis.EventSource = Source as any;
    globalThis.fetch = async (input, init) => {
        const path = String(input);
        if (path.startsWith(base)) return originalFetch(input, init);
        check(path.startsWith('/__dsh-octopus/'), 'Unexpected network request: ' + path);
        const group = { id: 1, name: 'fixture', mode: 'manual', pinned_item_id: 0, items: [],
            relay_config: { member_max_attempts: 2, member_retry_interval_seconds: 1, member_non_stream_response_timeout_seconds: 120, member_stream_first_event_timeout_seconds: 30, member_stream_total_timeout_seconds: 180, member_cooldown_seconds: 60, member_affinity_seconds: 0, reasoning_filter: false },
            runtime: { group_id: 1, current_item_id: 0, probe_item_id: 0, affinity_until: 0, cooldowns: {}, scores: {}, score_at: {}, probes: {} } };
        return new Response(JSON.stringify({ data: path.endsWith('/api/v1/group/list') ? [group] : [] }));
    };
    console.error = (...args) => errors.push(args.map(String).join(' '));
    const waitFor = async (predicate: () => boolean, message: string) => {
        for (let i = 0; i < 100 && !predicate(); i++) await new Promise(resolve => setTimeout(resolve, 20));
        check(predicate(), message);
    };
    let hostHooks = 0;
    const hostReact = { ...React, useRef: ((value: unknown) => { hostHooks++; return React.useRef(value); }) as typeof React.useRef };
    const unregisterPanel = registerHostPanel(ctx, hostReact, ':host{display:block;height:700px}' + css);
    let releaseFooter = () => {};
    try {
        check(registered === 1 && Panel, 'Slot did not receive the candidate panel');
        await React.act(async () => root.render(React.createElement(React.StrictMode, null, React.createElement(Panel!))));
        const panel = owner.querySelector('[data-octopus-host-panel]')!;
        await waitFor(() => Boolean(panel.shadowRoot?.querySelector('[data-octopus-page="log"]')), 'Production candidate did not mount');
        const surface = panel.shadowRoot!.querySelector<HTMLElement>('[data-octopus-candidate]')!;
        check(hostHooks > 0 && listeners.size === 2, 'Host hooks or subscriptions missing');
        await waitFor(() => sources.filter(source => !source.closed).length === 1, 'Production log subscription did not start');
        check(sources.filter(source => !source.closed).length === 1, 'Production log subscriptions duplicated');
        check(surface.classList.contains('dark') && surface.lang === 'en', 'Host state did not reach production candidate');
        check(getComputedStyle(surface).getPropertyValue('--background').trim(), 'Production CSS missing inside shadow');
        scheme = 'light'; listeners.forEach(fn => fn());
        await waitFor(() => !surface.classList.contains('dark'), 'Production candidate did not follow host state');
        await React.act(async () => root.render(null));
        await waitFor(() => listeners.size === 0 && sources.every(source => source.closed), 'Production candidate cleanup leaked resources');
        check(!panel.shadowRoot!.querySelector('[data-octopus-candidate]'), 'Nested production root survived');
        check(errors.length === 0, 'React errors: ' + errors.join('\n'));
        unregisterPanel(); unregisterPanel();
        check(unregistered === 1 && injectionReleased === 1 && !Panel, 'Slot registration cleanup was not idempotent');
        const { registerHostLauncher } = await api.loadHostLauncherIntegration();
        let Launcher: React.ComponentType<{ wide?: boolean }> | undefined;
        let footerReleased = 0, footerInjectionReleased = 0;
        const footerSlots = {
            inject(name: string, callback: () => () => void) {
                check(this === footerSlots && name === 'sidebar.footer.action', 'Incorrect footer injection');
                const release = callback();
                return () => { footerInjectionReleased++; release(); };
            },
            register(options: { name: string; id: string; order: number; label: () => string }, component: React.ComponentType<{ wide?: boolean }>) {
                check(this === footerSlots && options.name === 'sidebar.footer.action' && options.id === 'octopus' && options.order === 8 && options.label() === 'Octopus Gateway', 'Incorrect footer registration');
                Launcher = component;
                return () => { footerReleased++; Launcher = undefined; };
            },
        };
        const footerContext = { ...ctx, get: (name: string) => name === 'slots' ? footerSlots : ctx.get(name) };
        const unregisterLauncher = registerHostLauncher(footerContext, hostReact, css);
        releaseFooter = unregisterLauncher;
        const renderLauncher = (wide: boolean) => root.render(React.createElement(React.StrictMode, null, React.createElement(Launcher!, { wide })));
        await React.act(async () => renderLauncher(true));
        const button = owner.querySelector('button')!;
        check(button.querySelector('span') && button.getAttribute('aria-expanded') === 'false', 'Wide launcher not rendered closed');
        check(!document.querySelector('[data-octopus-launcher-host]'), 'Closed launcher allocated a floating root');
        await React.act(async () => button.click());
        const floatingHost = document.querySelector('[data-octopus-launcher-host]')!;
        await waitFor(() => Boolean(floatingHost.shadowRoot?.querySelector('dialog[open]')), 'Launcher did not open native dialog');
        const dialog = floatingHost.shadowRoot!.querySelector('dialog')!;
        await waitFor(() => Boolean(floatingHost.shadowRoot?.querySelector('[data-octopus-page="log"]')), 'Launcher application did not mount');
        const retained = floatingHost.shadowRoot!.querySelector<HTMLElement>('[data-octopus-candidate]')!;
        await waitFor(() => sources.filter(source => !source.closed).length === 1, 'Floating log stream did not start');
        const portal = floatingHost.shadowRoot!.querySelector('[data-octopus-candidate-portal]')!;
        const inner = document.createElement('div'); inner.setAttribute('role', 'dialog'); portal.append(inner);
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        check(dialog.open, 'Inner overlay failed to protect the floating dialog'); inner.remove();
        await React.act(async () => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true })); });
        await waitFor(() => !dialog.open && retained.hidden, 'Escape did not park floating candidate');
        await waitFor(() => sources.every(source => source.closed), 'Parked launcher retained log stream');
        await React.act(async () => { scheme = 'dark'; listeners.forEach(fn => fn()); });
        await waitFor(() => retained.classList.contains('dark'), 'Closed floating candidate did not follow host state');
        check(!dialog.open, 'Host update reopened closed launcher');
        await React.act(async () => { renderLauncher(false); });
        check(!owner.querySelector('button span'), 'Rail launcher retained wide text');
        await React.act(async () => owner.querySelector<HTMLButtonElement>('button')!.click());
        await waitFor(() => dialog.open && !retained.hidden, 'Launcher failed to reopen');
        check(floatingHost.shadowRoot!.querySelector('[data-octopus-candidate]') === retained, 'Reopen replaced retained surface');
        await waitFor(() => sources.filter(source => !source.closed).length === 1, 'Reopened launcher did not resume log stream');
        const groupNav = floatingHost.shadowRoot!.querySelector<HTMLButtonElement>('button[aria-label="Group"]')!;
        groupNav.click();
        await waitFor(() => Boolean(floatingHost.shadowRoot!.querySelector('article h3')), 'Group card did not load');
        const title = floatingHost.shadowRoot!.querySelector<HTMLElement>('article h3')!;
        const card = title.closest('article')!;
        const memberPanel = () => floatingHost.shadowRoot!.querySelector<HTMLElement>('[data-group-panel="1"]');
        title.click();
        await waitFor(() => Boolean(memberPanel() && getComputedStyle(memberPanel()!).visibility === 'visible'), 'Group members did not open');
        check(memberPanel()!.parentElement === portal, 'Group panel escaped its owning portal');
        memberPanel()!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        check(Boolean(memberPanel()), 'Group panel internal pointer was treated as outside');
        const aligned = () => {
            const panel = memberPanel(); if (!panel) return false;
            const a = card.getBoundingClientRect(), b = panel.getBoundingClientRect(), bounds = portal.getBoundingClientRect();
            return Math.abs(a.left - b.left) < 2 && Math.abs(a.width - b.width) < 2
                && (Math.abs(a.bottom - b.top) < 2 || Math.abs(a.top - b.bottom) < 2)
                && b.top >= bounds.top - 2 && b.bottom <= bounds.bottom + 2;
        };
        await waitFor(aligned, 'Offset member panel does not align with its card');
        retained.style.transformOrigin = 'top left'; retained.style.transform = 'scale(.8)';
        window.dispatchEvent(new Event('resize'));
        await waitFor(aligned, 'Scaled member panel lost local alignment');
        retained.style.height = '300px'; window.dispatchEvent(new Event('resize'));
        await waitFor(aligned, 'Short member panel exceeded local bounds');
        check(Number.parseFloat(memberPanel()!.style.maxHeight) < 300, 'Short member panel lacks height cap');
        title.click(); await waitFor(() => !memberPanel(), 'Second title click did not close members');
        title.click(); await waitFor(() => Boolean(memberPanel()), 'Member panel did not reopen');
        const titleHeader = title.closest('header')!;
        check(titleHeader.getAttribute('role') === 'button' && titleHeader.tabIndex === 0 && titleHeader.getAttribute('aria-expanded') === 'true', 'Group title keyboard entry missing');
        titleHeader.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
        await waitFor(() => !memberPanel() && titleHeader.getAttribute('aria-expanded') === 'false', 'Enter did not close group members');
        titleHeader.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true, cancelable: true }));
        await waitFor(() => Boolean(memberPanel()) && titleHeader.getAttribute('aria-expanded') === 'true', 'Space did not reopen group members');
        floatingHost.shadowRoot!.querySelector('header')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        await waitFor(() => !memberPanel(), 'Outside pointer did not close members');
        await React.act(async () => root.render(null));
        await waitFor(() => !document.querySelector('[data-octopus-launcher-host]') && listeners.size === 0 && sources.every(source => source.closed), 'Launcher disposal leaked roots or subscriptions');
        check(errors.length === 0, 'Launcher React errors: ' + errors.join('\n'));
        unregisterLauncher(); unregisterLauncher();
        check(footerReleased === 1 && footerInjectionReleased === 1 && !Launcher, 'Footer cleanup was not idempotent');
        return { footerRegistrationLifecycle: true, launcherRetainedLifecycle: true, slotRegistrationLifecycle: true, independentBundles: true, productionCandidate: true, hostHooks, shadowCss: true, subscriptionsReleased: true, reactErrors: errors };
    } finally {
        try { await React.act(async () => root.unmount()); }
        finally { try { releaseFooter(); } finally { unregisterPanel(); owner.remove(); } }
        globalThis.fetch = originalFetch; globalThis.EventSource = originalSource; console.error = originalError;
        keys.forEach((key, i) => { if (stored[i] === null) localStorage.removeItem(key); else localStorage.setItem(key, stored[i]!); });
    }
};
