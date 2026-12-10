import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { mount, updateHost, setVisible, type HostState, type MountOptions } from '../client';

export interface CandidateFloatingModalProps {
  host?: Partial<HostState>;
  options?: MountOptions;
  open?: boolean;
  onClose: () => void;
  triggerRef?: RefObject<HTMLElement | null>;
}

const styles = `
.candidate-floating-overlay:not([open]){display:none}
.candidate-floating-overlay::backdrop{background:transparent}
.candidate-floating-overlay{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;overflow:hidden;overscroll-behavior:contain;color:inherit;z-index:2147482900;-webkit-app-region:no-drag;display:flex;align-items:center;justify-content:center;padding:max(20px,var(--dsh-windows-titlebar-height,0px)) 20px 20px;box-sizing:border-box;background:var(--dsw-alias-bg-mask-1,rgba(12,18,15,.36));backdrop-filter:blur(4px);animation:candidate-overlay-fade 160ms ease-out both}
.candidate-floating-window{position:relative;width:min(1180px,calc(100vw - 40px));height:min(820px,calc(100dvh - max(40px,var(--dsh-windows-titlebar-height,0px) + 24px)));min-height:420px;display:flex;flex-direction:column;border-radius:24px;border:1px solid var(--dsw-alias-border-l1,rgba(120,128,120,.26));box-shadow:0 24px 68px rgba(0,0,0,.26),0 4px 16px rgba(0,0,0,.1);overflow:hidden;overscroll-behavior:contain;isolation:isolate;animation:candidate-window-pop 200ms cubic-bezier(.22,1,.36,1) both}
@keyframes candidate-overlay-fade{from{opacity:0}to{opacity:1}}
@keyframes candidate-window-pop{from{opacity:0;transform:translateY(8px) scale(.985)}to{opacity:1;transform:translateY(0) scale(1)}}
@media(max-width:640px){.candidate-floating-overlay{padding:max(10px,var(--dsh-windows-titlebar-height,0px)) 8px 8px}.candidate-floating-window{width:calc(100vw - 16px);height:calc(100dvh - max(18px,var(--dsh-windows-titlebar-height,0px) + 10px));border-radius:18px}}
@media(prefers-reduced-motion:reduce){.candidate-floating-overlay,.candidate-floating-window{animation:none!important}}
`;

function innerRoot(host: HTMLElement) {
  return host.shadowRoot ?? host.firstElementChild?.shadowRoot ?? host;
}

// 浮窗盖在宿主页面上: 滚到内容边界时滚轮/触摸仍会链式传给宿主, 把宿主界面滚歪。
// 只要事件发生在浮窗内且当前滚动容器无法再滚, 就阻止默认行为。
export function isAtScrollBoundary(target: EventTarget | null, deltaY: number): boolean {
    let node = target instanceof Element ? target : null;
    while (node) {
        const style = node.ownerDocument.defaultView?.getComputedStyle(node);
        const scrollable = node.scrollHeight > node.clientHeight
            && style?.overflowY !== 'visible' && style?.overflowY !== 'hidden';
        if (scrollable) {
            if (deltaY < 0) return node.scrollTop <= 0;
            if (deltaY > 0) return Math.ceil(node.scrollTop + node.clientHeight) >= node.scrollHeight;
        }
        node = node.parentElement;
    }
    return true;
}

function hasInnerOverlay(host: HTMLElement | null): boolean {
  if (!host) return false;
  const root = innerRoot(host);
  if (root.querySelector('dialog[open]')) return true;
  const portal = root.querySelector('[data-octopus-candidate-portal]');
  if (!portal || portal.childElementCount === 0) return false;
  return Array.from(portal.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"], [data-slot="popover-content"]')).some(node => {
    const dialog = node.querySelector('[data-octo-dialog-state]') ?? node;
    return !dialog.closest('[data-octo-dialog-state="closed"], [data-state="closed"]');
  });
}

const focusRestorations = new WeakMap<HTMLElement, () => void>();

function restoreTriggerFocus(trigger: HTMLElement) {
  focusRestorations.get(trigger)?.();
  const properties = ['outline', 'box-shadow'];
  const previous = properties.map(name => [name, trigger.style.getPropertyValue(name), trigger.style.getPropertyPriority(name)]);
  trigger.setAttribute('data-octo-restored-focus', '');
  for (const name of properties) trigger.style.setProperty(name, 'none', 'important');
  const clear = () => {
    focusRestorations.delete(trigger);
    trigger.removeAttribute('data-octo-restored-focus');
    for (const [name, value, priority] of previous) {
      if (value) trigger.style.setProperty(name, value, priority);
      else trigger.style.removeProperty(name);
    }
    for (const event of ['blur', 'keydown', 'pointerdown']) trigger.removeEventListener(event, clear);
  };
  focusRestorations.set(trigger, clear);
  for (const event of ['blur', 'keydown', 'pointerdown']) trigger.addEventListener(event, clear);
  try { trigger.focus({ preventScroll: true }); } catch { clear(); }
}

function ownsFocus(dialog: HTMLDialogElement) {
  const root = dialog.getRootNode() as Document | ShadowRoot;
  const focused = root.activeElement;
  return focused === dialog || (focused !== null && dialog.contains(focused));
}

// Keep this component mounted while closed to retain its candidate instance.
export function CandidateFloatingModal({ host, options, open = true, onClose, triggerRef }: CandidateFloatingModalProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const latest = useRef({ host, options, open, onClose, triggerRef });
  const disposeRef = useRef<(() => void) | null>(null);
  const releaseRef = useRef<object | null>(null);
  latest.current = { host, options, open, onClose, triggerRef };

  const closeDialog = (restore = true) => {
    const node = hostRef.current, dialog = dialogRef.current;
    if (!node || !dialog?.open) return;
    const errors: unknown[] = [];
    const attempt = (action: () => void) => { try { action(); } catch (error) { errors.push(error); } };
    const restoreFocus = ownsFocus(dialog);
    attempt(() => setVisible(node, false));
    attempt(() => {
      for (const inner of innerRoot(node).querySelectorAll<HTMLDialogElement>('dialog[open]')) attempt(() => inner.close());
    });
    attempt(() => dialog.close());
    const trigger = latest.current.triggerRef?.current;
    if (restore && restoreFocus && trigger?.isConnected) attempt(() => restoreTriggerFocus(trigger));
    if (errors.length) throw new AggregateError(errors, 'Floating modal cleanup failed');
  };

  useLayoutEffect(() => {
    releaseRef.current = null;
    return () => {
      const release = {};
      releaseRef.current = release;
      const errors: unknown[] = [];
      const dialog = dialogRef.current;
      const trigger = latest.current.triggerRef?.current;
      const restore = dialog?.open && ownsFocus(dialog);
      try { closeDialog(false); } catch (error) { errors.push(error); }
      // Effect replay cancels release; actual unmount waits for the outer commit.
      queueMicrotask(() => {
        if (releaseRef.current !== release) return;
        const dispose = disposeRef.current;
        disposeRef.current = null;
        try { dispose?.(); } catch (error) { errors.push(error); }
        if (restore && trigger?.isConnected) {
          try { restoreTriggerFocus(trigger); } catch (error) { errors.push(error); }
        }
        if (errors.length) throw new AggregateError(errors, 'Floating modal cleanup failed');
      });
    };
  }, []);

  useLayoutEffect(() => {
    const node = hostRef.current, dialog = dialogRef.current;
    if (!node || !dialog) return;
    if (!open) { closeDialog(); return; }
    if (!dialog.open) dialog.showModal();
    try {
      if (!disposeRef.current) disposeRef.current = mount(node, latest.current.host, latest.current.options, () => {
        if (latest.current.open && dialogRef.current?.open) latest.current.onClose();
      });
      else setVisible(node, true);
    } catch (error) {
      dialog.close();
      throw error;
    }
  }, [open]);

  useEffect(() => {
    if (hostRef.current) updateHost(hostRef.current, host ?? {});
  }, [host?.scheme, host?.locale]);

  const onKeyDown = useCallback((event: { key: string; defaultPrevented: boolean; preventDefault(): void; stopPropagation(): void }) => {
    if (!latest.current.open || !dialogRef.current?.open || event.key !== 'Escape' || event.defaultPrevented || hasInnerOverlay(hostRef.current)) return;
    event.preventDefault();
    event.stopPropagation();
    latest.current.onClose();
  }, []);

  useEffect(() => {
    const view = dialogRef.current?.ownerDocument.defaultView;
    const fallback = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const path = event.composedPath();
      if (path.length ? !path.includes(dialog) : !ownsFocus(dialog)) return;
      onKeyDown(event);
    };
    view?.addEventListener('keydown', fallback);
    return () => view?.removeEventListener('keydown', fallback);
  }, [onKeyDown]);

  return (
    <dialog ref={dialogRef} className="candidate-floating-overlay" role="dialog" aria-modal="true"
      aria-label={host?.locale === 'en' ? 'Octopus Gateway' : 'Octopus 网关'}
      onCancel={event => {
        if (!latest.current.open || !dialogRef.current?.open || event.target !== event.currentTarget) return;
        event.preventDefault(); event.stopPropagation();
        if (!hasInnerOverlay(hostRef.current)) latest.current.onClose();
      }}
      onPointerDownCapture={event => {
        if (!latest.current.open || !dialogRef.current?.open) return;
        const panel = event.currentTarget.firstElementChild;
        const inside = panel && (event.nativeEvent.composedPath().includes(panel) || panel.contains(event.target as Node));
        if (!inside) { event.preventDefault(); event.stopPropagation(); latest.current.onClose(); }
      }}
      onClick={event => event.stopPropagation()}
      onWheel={event => {
        // 滚到边界后不再把滚动交给宿主页面。
        if (isAtScrollBoundary(event.target, event.deltaY) && event.cancelable) event.preventDefault();
      }}
      onTouchMove={event => {
        const touch = event.touches[0], previous = event.changedTouches[0];
        if (!touch || !previous) return;
        const deltaY = previous.clientY - touch.clientY;
        if (isAtScrollBoundary(event.target, deltaY) && event.cancelable) event.preventDefault();
      }}
      onKeyDown={event => { onKeyDown(event); event.stopPropagation(); }}>
      <div className="candidate-floating-window">
        <style>{styles}</style>
        <div ref={hostRef} data-octopus-host="" style={{ height: '100%', width: '100%', minHeight: 0, minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }} />
      </div>
    </dialog>
  );
}
