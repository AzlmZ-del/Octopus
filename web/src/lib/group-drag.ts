import type { CSSProperties } from 'react';

export function groupDragStyle<T extends CSSProperties | undefined>(style: T, root: Element | DocumentFragment | null | undefined): T {
    if (!style || !root) return style;
    const geometry = 'getBoundingClientRect' in root ? root : 'host' in root ? (root as ShadowRoot).host : null;
    if (!geometry?.clientWidth || !geometry.clientHeight) return style;
    const bounds = geometry.getBoundingClientRect();
    const sx = bounds.width / geometry.clientWidth || 1;
    const sy = bounds.height / geometry.clientHeight || 1;
    const result: CSSProperties = { ...style, position: 'absolute' };
    if (typeof style.left === 'number') result.left = (style.left - bounds.left) / sx;
    if (typeof style.top === 'number') result.top = (style.top - bounds.top) / sy;
    if (typeof style.width === 'number') result.width = style.width / sx;
    if (typeof style.height === 'number') result.height = style.height / sy;
    result.transform = style.transform?.replace(/translate\(\s*([-+\d.eE]+)px,\s*([-+\d.eE]+)px\s*\)/, (_match, x, y) => `translate(${Number(x) / sx}px, ${Number(y) / sy}px)`);
    return result as T;
}
