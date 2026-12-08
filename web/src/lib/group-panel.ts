export interface GroupPanelRect {
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    side: 'below' | 'above';
}

type Bounds = { left: number; top: number; width: number; height: number };
type AnchorRect = { left: number; top: number; bottom: number; width: number };

export function groupPanelPlacement(card: AnchorRect, bounds: Bounds, size: { width: number; height: number }, panelHeight = 0, side: GroupPanelRect['side'] = 'below'): GroupPanelRect {
    const scaleX = bounds.width / size.width || 1, scaleY = bounds.height / size.height || 1;
    const width = card.width / scaleX;
    const left = Math.max(0, Math.min((card.left - bounds.left) / scaleX, size.width - width));
    const top = (card.top - bounds.top) / scaleY, bottom = (card.bottom - bounds.top) / scaleY;
    const above = Math.max(0, top - 12), below = Math.max(0, size.height - bottom - 12);
    if (side === 'below' && panelHeight > below && above > below) side = 'above';
    else if (side === 'above' && panelHeight > above && below > above) side = 'below';
    const maxHeight = side === 'above' ? above : below;
    return { top: side === 'above' ? top - Math.min(panelHeight, maxHeight) : bottom, left, width, maxHeight, side };
}

export function observeGroupPanel(card: HTMLElement, panel: HTMLElement, root: Element | DocumentFragment | null | undefined, publish: (rect: GroupPanelRect) => void): () => void {
    const view = card.ownerDocument.defaultView;
    if (!view) return () => {};
    // Fragment portals have no box; their host provides the local containing bounds.
    const geometry = root && 'getBoundingClientRect' in root ? root as Element : root && 'host' in root ? (root as ShadowRoot).host : null;
    const scope = card.getRootNode();
    let alive = true, frame: number | null = null, side: GroupPanelRect['side'] = 'below', naturalHeight = 0;
    let previous: GroupPanelRect | undefined;
    const measure = () => {
        frame = null;
        if (!alive) return;
        const bounds = geometry?.getBoundingClientRect() ?? { left: 0, top: 0, width: view.innerWidth, height: view.innerHeight };
        const rect = card.getBoundingClientRect();
        const size = geometry ? { width: geometry.clientWidth, height: geometry.clientHeight } : { width: view.innerWidth, height: view.innerHeight };
        if (!size.width || !size.height) return;
        naturalHeight = Math.max(naturalHeight, panel.scrollHeight, panel.offsetHeight);
        const next = groupPanelPlacement(rect, bounds, size, naturalHeight, side);
        side = next.side;
        if (!previous || (Object.keys(next) as (keyof GroupPanelRect)[]).some(key => next[key] !== previous![key])) {
            previous = next;
            publish(next);
        }
    };
    const schedule = (event?: Event) => {
        if (!alive) return;
        if (event?.type === 'scroll' && (event.composedPath?.().includes(panel) || (event.target && 'nodeType' in event.target && panel.contains(event.target as Node)))) return;
        if (frame === null) frame = view.requestAnimationFrame(measure);
    };
    measure();
    const observer = new view.ResizeObserver(() => schedule());
    observer.observe(card); observer.observe(panel);
    if (geometry) observer.observe(geometry);
    scope.addEventListener('scroll', schedule, true);
    view.addEventListener('resize', schedule);
    return () => {
        alive = false;
        observer.disconnect();
        if (frame !== null) view.cancelAnimationFrame(frame);
        scope.removeEventListener('scroll', schedule, true);
        view.removeEventListener('resize', schedule);
    };
}
