import { useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LocaleProvider } from './provider/locale';
import { ThemeProvider } from './provider/theme';
import { TooltipProvider } from './components/ui/tooltip';
import { mergeHost, type HostState } from './provider/host';
export type { HostState } from './provider/host';
import { PortalProvider } from './provider/portal';
import { ModelConfigProvider, ModelConfigPage } from './components/modules/model/config-runtime';
import { Log } from './components/modules/log';
import { SettingLog } from './components/modules/setting/Log';
import { AppNavigationProvider } from './stores/app';
import { PageActionsProvider } from './components/common/PageActions';
import { CandidateApplication } from './components/candidate-application';
import { connectHostState, type HostStateContext } from './dsh/host-state';
export { PortalProvider } from './provider/portal';
import './globals.css';

export { createOctopusModelConfigUI } from './components/modules/model/config-ui.js';
export { ModelConfigProvider, ModelConfigPage, ModelParameterButton, ModelParameterStyles } from './components/modules/model/config-runtime';

// Compiles the real upstream page graph without mounting it or starting its API effects.
export const loadUpstreamApp = () => import('./components/app');
export const loadFloatingModal = () => import('./components/floating-modal');
export const loadHostPanel = () => import('./dsh/panel');
export const loadHostIntegration = () => import('./dsh/register-panel');
export const loadHostLauncher = () => import('./dsh/launcher');
export const loadHostLauncherIntegration = () => import('./dsh/register-launcher');

export type MountOptions = { page?: 'diagnostic' | 'model' | 'log' | 'log-settings' | 'app' };
function readPage(options: unknown): 'diagnostic' | 'model' | 'log' | 'log-settings' | 'app' {
  if (options === undefined) return 'diagnostic';
  if (Object.prototype.toString.call(options) !== '[object Object]') throw new TypeError('Mount options must be an object');
  const input = options as Record<string, unknown>;
  if (Object.keys(input).some(key => key !== 'page')) throw new TypeError('Mount options only accept page');
  if (!Object.hasOwn(input, 'page')) return 'diagnostic';
  if (!['diagnostic', 'model', 'log', 'log-settings', 'app'].includes(input.page as string)) throw new TypeError('Mount page must be diagnostic, model, log, log-settings or app');
  return input.page as NonNullable<MountOptions['page']>;
}

type Instance = { root: Root; queries: QueryClient; surface: HTMLElement; portal: HTMLElement; host: HostState; page: 'diagnostic' | 'model' | 'log' | 'log-settings' | 'app'; visible: boolean; pause: object | null; disposed: boolean; hostRelease: (() => void) | null; onClose?: () => void };

function PauseCommit({ instance, token }: { instance: Instance; token: object | null }) {
  useEffect(() => {
    if (!token || instance.disposed || instance.pause !== token) return;
    instance.pause = null;
    if (instance.visible) {
      applyVisibility(instance);
      render(instance);
    }
  }, [instance, token]);
  return null;
}

function applyVisibility(instance: Instance) {
  const hidden = !instance.visible || instance.pause !== null;
  instance.surface.hidden = hidden;
  instance.surface.inert = hidden;
  instance.surface.setAttribute('aria-hidden', String(hidden));
}

const mounted = new WeakMap<HTMLElement, Instance>();

export function mount(container: HTMLElement, host?: Partial<HostState>, options?: MountOptions, onClose?: () => void): () => void {
  if (mounted.has(container)) throw new Error('Octopus candidate is already mounted in this container');
  if (onClose !== undefined && typeof onClose !== 'function') throw new TypeError('Close callback must be a function');
  const state = mergeHost(host);
  const page = readPage(options);
  const surface = container.ownerDocument.createElement('div');
  surface.setAttribute('data-octopus-candidate', '');
  surface.hidden = false;
  surface.inert = false;
  surface.setAttribute('aria-hidden', 'false');
  Object.assign(surface.style, { position: 'relative', isolation: 'isolate', height: '100%', minHeight: '0' });
  const content = container.ownerDocument.createElement('div');
  Object.assign(content.style, { height: '100%', minHeight: '0' });
  const portal = container.ownerDocument.createElement('div');
  portal.setAttribute('data-octopus-candidate-portal', '');
  Object.assign(portal.style, { position: 'absolute', inset: '0', zIndex: '50', pointerEvents: 'none' });
  surface.appendChild(content);
  surface.appendChild(portal);
  container.appendChild(surface);
  const root = createRoot(content);
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  const instance = { root, queries, surface, portal, host: state, page, visible: true, pause: null, disposed: false, hostRelease: null, onClose };
  mounted.set(container, instance);
  render(instance);
  return () => {
    if (mounted.get(container) === instance) unmount(container);
  };
}

function render(instance: Instance) {
  const { root, queries, surface, portal, host, page, visible, pause } = instance;
  root.render(
    <ThemeProvider scope={surface} host={host}>
      <QueryClientProvider client={queries}>
        <LocaleProvider scope={surface} host={host}>
          <PortalProvider container={portal}>
            <TooltipProvider>
              <style>{'[data-octopus-candidate-portal]:empty{display:none}[data-octopus-candidate-portal]>:not(.pointer-events-none){pointer-events:auto}'}</style>
              <AppNavigationProvider>
              <PageActionsProvider>
              {page === 'app' ? (
                <CandidateApplication active={visible && pause === null} portal={portal} onClose={instance.onClose} />
              ) : page === 'model' ? (
                <ModelConfigProvider portal={portal}>
                  <ModelConfigPage active={visible && pause === null} />
                </ModelConfigProvider>
              ) : page === 'log' ? (
                <Log active={visible && pause === null} />
              ) : page === 'log-settings' ? (
                <SettingLog active={visible && pause === null} />
              ) : (
                <section role="status" className="rounded-lg border bg-card p-6 text-card-foreground">
                  <h1 className="text-xl font-semibold">Octopus 源码构建候选</h1>
                  <p>模块已挂载。宿主桥接和业务行为迁回完成前，此候选不连接后端。</p>
                </section>
              )}
              </PageActionsProvider>
              </AppNavigationProvider>
              <PauseCommit instance={instance} token={pause} />
            </TooltipProvider>
          </PortalProvider>
        </LocaleProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

export function setVisible(container: HTMLElement, visible: boolean): void {
  if (typeof visible !== 'boolean') throw new TypeError('Visible must be a boolean');
  const instance = mounted.get(container);
  if (!instance || instance.visible === visible) return;
  instance.visible = visible;
  if (!visible) instance.pause = {};
  applyVisibility(instance);
  render(instance);
}

export function updateHost(container: HTMLElement, state: Partial<HostState>): void {
  const instance = mounted.get(container);
  if (!instance) return;
  const next = mergeHost(state, instance.host);
  if (next.scheme === instance.host.scheme && next.locale === instance.host.locale) return;
  instance.host = next;
  render(instance);
}

export function bindHostState(container: HTMLElement, ctx: HostStateContext): () => void {
  const instance = mounted.get(container);
  if (!instance) throw new Error('Octopus candidate is not mounted in this container');
  instance.hostRelease?.();
  let active = true;
  let disconnect: (() => void) | undefined;
  const release = () => {
    if (!active) return;
    active = false;
    if (instance.hostRelease === release) instance.hostRelease = null;
    disconnect?.();
  };
  instance.hostRelease = release;
  try {
    disconnect = connectHostState(ctx, state => {
      if (active && mounted.get(container) === instance && instance.hostRelease === release) updateHost(container, state);
    });
    if (!active) disconnect();
  } catch (error) {
    release();
    throw error;
  }
  return release;
}

export function unmount(container: HTMLElement): void {
  const instance = mounted.get(container);
  if (!instance) return;
  instance.disposed = true;
  mounted.delete(container);
  try { instance.hostRelease?.(); }
  finally {
    try { instance.root.unmount(); }
    finally {
      try { instance.queries.clear(); }
      finally { instance.surface.remove(); }
    }
  }
}
