import * as HostReact from 'react';
import { act, createElement, StrictMode } from 'react';
import { createHostPanel } from '../src/dsh/panel';
import { FormBalance } from '../src/components/modules/channel/FormBalance';
import { LocaleProvider } from '../src/provider/locale';
import { createRoot } from 'react-dom/client';
import { CandidateFloatingModal } from '../src/components/floating-modal';
import { mount, setVisible, unmount, bindHostState } from '../src/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const check = (condition: unknown, message: string) => { if (!condition) throw Error(message); };
(globalThis as any).runRetainedTest = async () => {
  const requests: string[] = [], reactErrors: string[] = [];
  const originalError = console.error;
  console.error = (...args) => { reactErrors.push(args.map(String).join(' ')); };
  globalThis.fetch = async input => {
    requests.push(String(input));
    return new Response(JSON.stringify({ data: [] }), { headers: { 'Content-Type': 'application/json' } });
  };
  const container = document.createElement('div');
  container.style.height = '700px'; document.body.append(container);
  try {
    await act(async () => { mount(container, undefined, { page: 'model' }); });
    const surface = container.firstElementChild as HTMLElement;
    const add = [...container.querySelectorAll('button')].find(node => node.textContent?.includes('添加模型'));
    check(add, 'Real model Page did not render');
    await act(async () => { add!.click(); });
    check(container.querySelector('[role="dialog"]'), 'Create editor did not open');
    await act(async () => { setVisible(container, false); setVisible(container, true); });
    check(!surface.hidden && !surface.inert, 'Resume acknowledgment did not reveal surface');
    check(!container.querySelector('[role="dialog"]'), 'Coalesced resume retained old editor');
    check(container.firstElementChild === surface, 'Surface was replaced');
    check(requests.some(path => path.endsWith('/api/v1/model/configs')), 'Real factory data effect did not run');
    await act(async () => { setVisible(container, false); });
    check(surface.hidden && surface.inert, 'Park did not hide instance');
    await act(async () => { setVisible(container, true); });
    check(container.firstElementChild === surface && !surface.hidden, 'Ordinary resume replaced instance');
    const modalOwner = document.createElement('div'); document.body.append(modalOwner);
    const modalRoot = createRoot(modalOwner);
    const renderModal = (open: boolean) => modalRoot.render(createElement(StrictMode, null, createElement(CandidateFloatingModal, { open, onClose() {}, options: { page: 'model' } })));
    try {
      await act(async () => { renderModal(false); });
      check(!modalOwner.querySelector('[data-octopus-candidate]'), 'Closed modal mounted prematurely');
      await act(async () => { renderModal(true); });
      const dialog = modalOwner.querySelector('dialog')!;
      const retained = modalOwner.querySelector('[data-octopus-candidate]') as HTMLElement;
      check(dialog.open && retained, 'Native modal failed to open');
      await act(async () => { renderModal(false); });
      check(!dialog.open && retained.hidden, 'Native modal failed to park');
      await act(async () => { renderModal(true); });
      check(dialog.open && !retained.hidden && modalOwner.querySelector('[data-octopus-candidate]') === retained, 'Native modal did not reuse surface');
      await act(async () => { modalRoot.render(null); });
      await act(async () => { renderModal(true); });
      check(modalOwner.querySelector('dialog')?.open && modalOwner.querySelector('[data-octopus-candidate]'), 'Initially open StrictMode modal failed');
    } finally { await act(async () => { modalRoot.unmount(); }); modalOwner.remove(); }
    check(reactErrors.length === 0, 'React lifecycle warnings: ' + reactErrors.join('\n'));
    const sources: any[] = [];
    class OfflineSource {
      listeners = new Map<string, (event: any) => void>(); closed = false;
      onopen: (() => void) | null = null; onerror: (() => void) | null = null;
      constructor(public url: string) { sources.push(this); }
      addEventListener(name: string, fn: (event: any) => void) { this.listeners.set(name, fn); }
      close() { this.closed = true; }
      emit(name: string, value: unknown) { this.listeners.get(name)?.({ data: JSON.stringify(value) }); }
    }
    const originalSource = globalThis.EventSource;
    globalThis.EventSource = OfflineSource as any;
    const logOwner = document.createElement('div'); document.body.append(logOwner);
    try {
      await act(async () => { mount(logOwner, { locale: 'en' }, { page: 'log' }); });
      check(sources.length === 1 && sources[0].url === '/__dsh-octopus/api/v1/log/overview/stream', 'Log page did not subscribe');
      await act(async () => { sources[0].emit('retention', 250); sources[0].emit('snapshot', []); });
      check(logOwner.textContent?.includes('No logs'), 'Log snapshot did not render empty state');
      await act(async () => { setVisible(logOwner, false); });
      check(sources[0].closed, 'Hidden log subscription remained open');
      await act(async () => { sources[0].onerror?.(); setVisible(logOwner, true); });
      check(sources.length === 2, 'Log resume did not resubscribe');
      await act(async () => { sources[1].emit('snapshot', []); });
    } finally { await act(async () => { unmount(logOwner); }); logOwner.remove(); globalThis.EventSource = originalSource; }
    check(sources.every(source => source.closed), 'Log final cleanup left an open source');
    check(reactErrors.length === 0, 'Log React lifecycle warnings');
    const settingOwner = document.createElement('div'); document.body.append(settingOwner);
    const originalFetch = globalThis.fetch;
    const savedSettings: { key: string; value: string }[] = [];
    const settings = new Map([['log_retention_limit', '250'], ['failure_archive_retention_days', '30']]);
    let failSave = false;
    globalThis.fetch = async (input, init) => {
      const path = String(input);
      check(path.startsWith('/__dsh-octopus/api/v1/setting/'), 'Unexpected settings request');
      if (path.endsWith('/set')) {
        const data = JSON.parse(String(init?.body)); savedSettings.push(data);
        if (failSave) return new Response(JSON.stringify({ message: 'offline failure' }), { status: 500 });
        settings.set(data.key, data.value);
        return new Response(JSON.stringify({ data }));
      }
      return new Response(JSON.stringify({ data: [...settings].map(([key, value]) => ({ key, value })) }));
    };
    const waitFor = async (predicate: () => boolean, message: string) => {
      for (let i = 0; i < 30 && !predicate(); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
      check(predicate(), message);
    };
    const enterValue = async (input: HTMLInputElement, value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    };
    try {
      await act(async () => { mount(settingOwner, { locale: 'en' }, { page: 'log-settings' }); });
      const fields = settingOwner.querySelectorAll<HTMLInputElement>('input');
      await waitFor(() => fields[0]?.value === '250' && fields[1]?.value === '30', 'Settings initial values did not load');
      await enterValue(fields[0], '');
      await waitFor(() => !fields[0].disabled && settings.get('log_retention_limit') === '100', 'Blank log limit did not save default');
      check(fields[0].value === '' && fields[0].placeholder.includes('100'), 'Default limit was not shown as placeholder');
      failSave = true; await enterValue(fields[1], '45');
      await waitFor(() => fields[1].getAttribute('aria-invalid') === 'true' && !fields[1].disabled, 'Failed setting did not retain retry state');
      check(fields[1].value === '45', 'Failed setting discarded draft');
      failSave = false;
      await act(async () => { fields[1].dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
      await waitFor(() => settings.get('failure_archive_retention_days') === '45' && !fields[1].disabled, 'Setting retry did not save');
      check(savedSettings.length === 3, 'Setting commit was duplicated');
    } finally {
      await act(async () => { unmount(settingOwner); }); settingOwner.remove(); globalThis.fetch = originalFetch;
    }
    check(reactErrors.length === 0, 'Settings React lifecycle warnings');
    const appOwners = [document.createElement('div'), document.createElement('div')];
    const originalNav = localStorage.getItem('nav-storage');
    localStorage.setItem('nav-storage', JSON.stringify({ state: { currentPage: 'log' }, version: 0 }));
    globalThis.EventSource = OfflineSource as any;
    appOwners.forEach(owner => { owner.style.height = '700px'; document.body.append(owner); });
    try {
      await act(async () => { for (const owner of appOwners) mount(owner, { locale: 'en' }, { page: 'app' }); });
      await waitFor(() => sources.filter(source => !source.closed).length === 2, 'Application log pages did not subscribe independently');
      await waitFor(() => appOwners.every(owner => Boolean(owner.querySelector('input[aria-label="Search logs"]'))), 'Log toolbars did not mount');
      const logSearch = appOwners[0].querySelector<HTMLInputElement>('input[aria-label="Search logs"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(logSearch, 'first-log-only');
        logSearch.dispatchEvent(new Event('input', { bubbles: true }));
      });
      check(appOwners[1].querySelector<HTMLInputElement>('input[aria-label="Search logs"]')!.value === '', 'Log filters crossed instance boundary');
      check(sources.filter(source => !source.closed).length === 2, 'Log toolbar duplicated subscriptions');
      const firstLog = appOwners[0].querySelector('[data-octopus-page="log"]');
      const navigate = async (owner: HTMLElement, label: string) => {
        const button = owner.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
        check(button, 'Application navigation missing ' + label);
        await act(async () => { button!.click(); });
      };
      await navigate(appOwners[0], 'Group');
      await waitFor(() => appOwners[0].querySelector('button[aria-label="Group"]')?.getAttribute('aria-current') === 'page', 'First navigation failed');
      check(appOwners[1].querySelector('button[aria-label="Log"]')?.getAttribute('aria-current') === 'page', 'Navigation crossed instance boundary');
      check(sources.filter(source => !source.closed && source.url.endsWith('/log/overview/stream')).length === 1, 'Inactive log page retained its stream');
      await navigate(appOwners[0], 'Log');
      await waitFor(() => sources.filter(source => !source.closed && source.url.endsWith('/log/overview/stream')).length === 2, 'Returning log page failed to resume');
      check(appOwners[0].querySelector('[data-octopus-page="log"]') === firstLog, 'Activity replaced retained page nodes');
      check(appOwners[0].querySelector<HTMLInputElement>('input[aria-label="Search logs"]')?.value === 'first-log-only', 'Log filters did not survive navigation');
      await navigate(appOwners[0], 'Setting');
      const retentionInput = () => {
        const label = [...appOwners[0].querySelectorAll('label')].find(node => node.textContent === 'Failure archive retention days');
        return label ? appOwners[0].querySelector<HTMLInputElement>(`[id="${label.htmlFor}"]`) : null;
      };
      await waitFor(() => Boolean(retentionInput() && !retentionInput()!.disabled), 'Application settings did not load');
      const retainedInput = retentionInput()!;
      await enterValue(retainedInput, '0');
      check(retainedInput.getAttribute('aria-invalid') === 'true', 'Invalid settings draft was not retained');
      await navigate(appOwners[0], 'Group');
      await navigate(appOwners[0], 'Setting');
      await waitFor(() => Boolean(retentionInput() && !retentionInput()!.disabled), 'Application settings did not resume');
      check(retentionInput() === retainedInput && retainedInput.value === '0' && retainedInput.getAttribute('aria-invalid') === 'true', 'Navigation replaced settings input or discarded invalid draft');
      for (const owner of appOwners) await navigate(owner, 'Group');
      await waitFor(() => appOwners.every(owner => Boolean(owner.querySelector('header input[type="text"]'))), 'Group toolbar search did not mount');
      const search = appOwners[0].querySelector<HTMLInputElement>('header input[type="text"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'first-window-only');
        search.dispatchEvent(new Event('input', { bubbles: true }));
      });
      check(appOwners[1].querySelector<HTMLInputElement>('header input[type="text"]')!.value === '', 'Search draft crossed instance boundary');
      await navigate(appOwners[0], 'Log'); await navigate(appOwners[0], 'Group');
      await waitFor(() => appOwners[0].querySelector<HTMLInputElement>('header input[type="text"]')?.value === 'first-window-only', 'Owned search draft did not survive navigation');
      for (const owner of appOwners) await navigate(owner, 'Log');
      await waitFor(() => sources.filter(source => !source.closed && source.url.endsWith('/log/overview/stream')).length === 2, 'Log streams did not resume after isolated search');
      await act(async () => { setVisible(appOwners[0], false); });
      check(sources.filter(source => !source.closed && source.url.endsWith('/log/overview/stream')).length === 1, 'Hidden application retained its log stream');
      await act(async () => { setVisible(appOwners[0], true); });
      await waitFor(() => sources.filter(source => !source.closed && source.url.endsWith('/log/overview/stream')).length === 2, 'Application resume failed');
    } finally {
      await act(async () => { appOwners.forEach(owner => unmount(owner)); });
      appOwners.forEach(owner => owner.remove()); globalThis.EventSource = originalSource;
      if (originalNav === null) localStorage.removeItem('nav-storage'); else localStorage.setItem('nav-storage', originalNav);
    }
    check(sources.every(source => source.closed), 'Application disposal leaked streams');
    check(reactErrors.length === 0, 'Application React lifecycle warnings: ' + reactErrors.join('\n'));
    const hostOwner = document.createElement('div'); document.body.append(hostOwner);
    const preferences = ['octopus-theme', 'octopus-settings'].map(key => [key, localStorage.getItem(key)] as const);
    localStorage.setItem('octopus-theme', 'system'); localStorage.removeItem('octopus-settings');
    let scheme: 'light' | 'dark' = 'dark', language = 'zh-HK';
    const hostListeners = new Set<() => void>();
    const listen = (fn: () => void) => { const subscription = () => fn(); hostListeners.add(subscription); return () => { hostListeners.delete(subscription); }; };
    const hostContext: any = {
      get: (name: string) => name === 'theme' ? { getTheme: () => ({ active: { colorScheme: scheme } }) }
        : { getSnapshot: () => ({ active: language }), subscribe: listen },
      on: (_name: string, fn: () => void) => listen(fn),
    };
    try {
      await act(async () => { mount(hostOwner); bindHostState(hostOwner, hostContext); });
      const hostSurface = hostOwner.firstElementChild as HTMLElement;
      check(hostSurface.classList.contains('dark') && hostSurface.lang === 'zh-Hant', 'Host binding did not reach real providers');
      await act(async () => { setVisible(hostOwner, false); scheme = 'light'; language = 'en-US'; hostListeners.forEach(fn => fn()); });
      check(hostSurface.hidden && !hostSurface.classList.contains('dark') && hostSurface.lang === 'en', 'Parked host state did not synchronize');
      await act(async () => { setVisible(hostOwner, true); });
      check(!hostSurface.hidden && hostOwner.firstElementChild === hostSurface, 'Host update replaced surface');
    } finally {
      await act(async () => { unmount(hostOwner); }); hostOwner.remove();
      for (const [key, value] of preferences) { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); }
    }
    check(hostListeners.size === 0, 'Host subscriptions survived disposal');
    check(reactErrors.length === 0, 'Host binding React lifecycle warnings');
    const panelOwner = document.createElement('div'); document.body.append(panelOwner);
    const panelRoot = createRoot(panelOwner);
    const panelNav = localStorage.getItem('nav-storage');
    localStorage.setItem('nav-storage', JSON.stringify({ state: { currentPage: 'log' }, version: 0 }));
    globalThis.EventSource = OfflineSource as any;
    const HostPanel = createHostPanel(hostContext, HostReact, ':host{display:block;height:700px}');
    try {
      await act(async () => { panelRoot.render(createElement(StrictMode, null, createElement(HostPanel))); });
      const panel = panelOwner.querySelector('[data-octopus-host-panel]') as HTMLElement;
      await waitFor(() => Boolean(panel.shadowRoot?.querySelector('[data-octopus-page="log"]')), 'Host panel failed to mount app inside shadow');
      check(panel.shadowRoot?.querySelector('style')?.textContent?.includes(':host'), 'Host panel CSS missing');
      check(hostListeners.size === 2, 'StrictMode panel duplicated host subscriptions');
      await act(async () => { panelRoot.render(null); });
      check(hostListeners.size === 0, 'Host panel leaked subscriptions');
      check(!panel.shadowRoot?.querySelector('[data-octopus-candidate]'), 'Host panel leaked nested root');
    } finally {
      await act(async () => { panelRoot.unmount(); }); panelOwner.remove(); globalThis.EventSource = originalSource;
      if (panelNav === null) localStorage.removeItem('nav-storage'); else localStorage.setItem('nav-storage', panelNav);
    }
    check(sources.every(source => source.closed), 'Host panel leaked streams');
    check(reactErrors.length === 0, 'Host panel React lifecycle warnings: ' + reactErrors.join('\n'));
    const balanceOwner = document.createElement('div'); document.body.append(balanceOwner);
    const balanceRoot = createRoot(balanceOwner), balanceFetch = globalThis.fetch;
    const balanceCalls: { kind: string; body?: any }[] = [];
    let failToken = true;
    const balanceConfig = { url: 'https://balance.example/api/user/self', json_path: '$.data.quota', key_source: 'access_token' as const, key_name: '', divisor: 500000 };
    globalThis.fetch = async (input, init) => {
      const path = String(input);
      check(path.startsWith('/__dsh-octopus/api/v1/channel/balance'), 'Unexpected balance request');
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const kind = path.includes('balance-token') ? body ? 'token' : 'status' : 'query';
      balanceCalls.push({ kind, body });
      if (kind === 'token' && failToken) return new Response(JSON.stringify({ message: 'balance_token_save_failed' }), { status: 503 });
      return new Response(JSON.stringify({ data: kind === 'query' ? { balance: '12.5' } : { configured: true, available: true } }));
    };
    const balancePreference = localStorage.getItem('octopus-settings'); localStorage.removeItem('octopus-settings');
    try {
      await act(async () => { balanceRoot.render(createElement(LocaleProvider, { host: { scheme: 'light', locale: 'en' }, children: createElement(FormBalance, {
        channelId: 7, baseUrl: 'https://balance.example', keys: [{ name: 'primary', key: 'fixture-saved-key', enabled: true }], config: balanceConfig,
        onSaveConfig: async config => { balanceCalls.push({ kind: 'config', body: config }); return { id: 7, balance_config: config } as any; },
      }) })); });
      const field = (name: string) => balanceOwner.querySelector<HTMLInputElement>(`[data-balance-field="${name}"]`)!;
      const change = async (name: string, value: string) => { await act(async () => {
        const node = field(name);
        Object.getOwnPropertyDescriptor(node.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(node, value);
        node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      }); };
      const saveBalance = async () => { await act(async () => { balanceOwner.querySelector<HTMLButtonElement>('[data-balance-save]')!.click(); }); };
      await waitFor(() => balanceCalls.some(call => call.kind === 'status'), 'Token status not requested');
      check(field('token').value === '', 'Stored token was echoed');
      await change('token', 'fixture-draft-token'); await saveBalance();
      await waitFor(() => !balanceOwner.querySelector<HTMLButtonElement>('[data-balance-save]')!.disabled && Boolean(balanceOwner.textContent?.includes('token save failed')), 'Token failure phase missing');
      check(field('token').value === 'fixture-draft-token', 'Token failure discarded draft');
      check(!balanceCalls.some(call => call.kind === 'query'), 'Query ran after failed token save');
      failToken = false; balanceCalls.length = 0; await saveBalance();
      await waitFor(() => Boolean(balanceOwner.textContent?.includes('12.5')), 'Balance retry did not complete');
      check(balanceCalls.filter(call => call.kind !== 'status').map(call => call.kind).join(',') === 'config,token,query', 'Balance save order changed');
      check(!JSON.stringify(balanceCalls.filter(call => call.kind !== 'token')).includes('fixture-draft-token'), 'Token escaped credential request');
      check(field('token').value === '', 'Successful token draft was retained');
      await change('key_source', 'manual'); await change('manual', 'fixture-manual-key'); balanceCalls.length = 0; await saveBalance();
      await waitFor(() => !balanceOwner.querySelector<HTMLButtonElement>('[data-balance-save]')!.disabled, 'Manual query remained pending');
      check(balanceCalls.find(call => call.kind === 'query')?.body.key === 'fixture-manual-key', 'Manual key missing from query');
      check(!JSON.stringify(balanceCalls.filter(call => call.kind === 'config')).includes('fixture-manual-key'), 'Manual key persisted in configuration');
    } finally {
      await act(async () => { balanceRoot.unmount(); }); balanceOwner.remove(); globalThis.fetch = balanceFetch;
      if (balancePreference === null) localStorage.removeItem('octopus-settings'); else localStorage.setItem('octopus-settings', balancePreference);
    }
    check(reactErrors.length === 0, 'Balance React lifecycle warnings: ' + reactErrors.join('\n'));
    return { balanceSaveOrderAndRetry: true, hostPanelShadowLifecycle: true, hostBindingProvidersSynchronized: true, applicationNavigationIsolated: true, activityPageRetained: true, realSettingsSaveAndRetry: true, logSubscriptionReleased: true, realReact: true, realModelFactory: true, coalescedEditorCleared: true, surfaceRetained: true, nativeDialogReused: true, requests: requests.length, reactErrors };
  } finally { await act(async () => { unmount(container); }); container.remove(); console.error = originalError; }
};
