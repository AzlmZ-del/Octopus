import { useEffect, useRef, useState } from 'react';
import type { ChannelBalanceState } from '@/api/channel';

function spendDissolve(host: HTMLSpanElement | null, text: string) {
    if (!host || !text) return () => {};
    const doc = host.ownerDocument;
    const view = doc.defaultView;
    if (!view || view.document.hidden) return () => {};
    const style = view.getComputedStyle(host);
    const layer = doc.createElement('span');
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, { position: 'absolute', right: '0', top: '0', pointerEvents: 'none', color: style.color, font: style.font, whiteSpace: 'nowrap' });
    host.appendChild(layer);
    let frame = 0;
    let animation: Animation | undefined;
    let finished = false;
    const cleanup = () => {
        if (finished) return;
        finished = true;
        view.cancelAnimationFrame(frame);
        animation?.cancel();
        layer.remove();
    };
    try {
        if (view.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            layer.textContent = text;
            animation = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-out', fill: 'forwards' });
            animation.finished.then(cleanup, cleanup);
            return cleanup;
        }
        const fontSize = parseFloat(style.fontSize) || 10;
        const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.4;
        const sample = doc.createElement('canvas');
        const ink = sample.getContext('2d', { willReadFrequently: true });
        if (!ink) { cleanup(); return () => {}; }
        const font = style.font || `${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
        ink.font = font;
        const width = Math.ceil(ink.measureText(text).width) + 2;
        const height = Math.ceil(lineHeight);
        sample.width = width * 2;
        sample.height = height * 2;
        ink.scale(2, 2);
        ink.font = font;
        ink.textBaseline = 'middle';
        ink.fillText(text, 1, height / 2);
        const pixels = ink.getImageData(0, 0, sample.width, sample.height).data;
        const points = [];
        for (let y = 0; y < sample.height; y += 2) for (let x = 0; x < sample.width; x += 2) {
            if (pixels[(y * sample.width + x) * 4 + 3] > 70) points.push({ x: x / 2, y: y / 2 });
        }
        const particles = points.filter((_, i) => i % Math.max(1, Math.ceil(points.length / 180)) === 0).map((point, i) => {
            const seed = ((i * 73 + 19) % 101) / 100;
            return { ...point, dx: 8 + seed * 22, dy: 9 + ((i * 37) % 23), sway: 2 + (i % 4), delay: (point.x / width) * .12, size: .55 + (i % 3) * .2, phase: i * .7 };
        });
        const canvas = doc.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) { cleanup(); return () => {}; }
        const pad = 36;
        const scale = Math.min(view.devicePixelRatio || 1, 2);
        canvas.width = Math.ceil((width + pad * 2) * scale);
        canvas.height = Math.ceil((height + pad * 2) * scale);
        Object.assign(canvas.style, { position: 'absolute', right: `-${pad}px`, top: `-${pad}px`, width: `${width + pad * 2}px`, height: `${height + pad * 2}px` });
        layer.appendChild(canvas);
        ctx.scale(scale, scale);
        ctx.fillStyle = style.color;
        let started: number | undefined;
        const draw = (now: number) => {
            if (finished) return;
            started ??= now;
            const elapsed = (now - started) / 560;
            ctx.clearRect(0, 0, width + pad * 2, height + pad * 2);
            for (const particle of particles) {
                const t = Math.max(0, Math.min(1, (elapsed - particle.delay) / (1 - particle.delay)));
                const drift = 1 - Math.pow(1 - t, 2);
                ctx.globalAlpha = Math.pow(1 - t, 1.35);
                const x = pad + particle.x + particle.dx * drift + Math.sin(t * 5 + particle.phase) * particle.sway * t;
                const y = pad + particle.y + particle.dy * t * t - 5 * Math.sin(t * Math.PI);
                ctx.fillRect(x, y, particle.size, particle.size);
            }
            if (elapsed >= 1) cleanup();
            else frame = view.requestAnimationFrame(draw);
        };
        frame = view.requestAnimationFrame(draw);
    } catch { cleanup(); }
    return cleanup;
}

export function LocalSpend({ amount }: { amount: number | null | undefined }) {
    const total = amount == null ? NaN : Number(amount);
    const previous = useRef<number | null>(null);
    const nextEvent = useRef(0);
    const [event, setEvent] = useState<ChannelBalanceState | null>(null);
    useEffect(() => {
        if (!Number.isFinite(total)) { previous.current = null; setEvent(null); return; }
        const prior = previous.current;
        previous.current = total;
        if (prior === null) { setEvent(null); return; }
        const delta = total - prior;
        setEvent(delta > 0 ? { usage_event: ++nextEvent.current, usage_at: Date.now(), single_usage: String(delta) } : null);
    }, [total]);
    return <SingleSpend balance={event} prefix="+" />;
}

type ShownSpend = { event: number; text: string };

export function SingleSpend({ balance, prefix = '-', label }: { balance?: ChannelBalanceState | null; prefix?: string; label?: string }) {
    const event = balance?.usage_event;
    const at = balance?.usage_at;
    const amount = Number(balance?.single_usage);
    const [shown, setShown] = useState<ShownSpend | null>(null);
    const host = useRef<HTMLSpanElement>(null);
    const current = useRef<ShownSpend | null>(null);
    const effects = useRef(new Set<() => void>());
    const dissolve = (value: ShownSpend) => {
        if (effects.current.size >= 3) {
            const first = effects.current.values().next().value!;
            first();
            effects.current.delete(first);
        }
        effects.current.add(spendDissolve(host.current, value.text));
    };
    useEffect(() => () => {
        for (const stop of effects.current) stop();
        effects.current.clear();
    }, []);
    useEffect(() => {
        const age = Date.now() - Number(at);
        const previous = current.current;
        if (previous) { dissolve(previous); current.current = null; }
        if (!event || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(age) || age >= 5000) { setShown(null); return; }
        const value = { event, text: prefix + amount.toFixed(2) };
        current.current = value;
        setShown(value);
        const timer = window.setTimeout(() => {
            if (current.current !== value) return;
            dissolve(value);
            current.current = null;
            setShown(null);
        }, 5000);
        return () => window.clearTimeout(timer);
    }, [event, at, amount, prefix]);
    return <span ref={host} aria-label={label} className="text-destructive font-bold" style={{ position: 'relative', display: 'inline-block', marginLeft: 'auto', fontSize: 10, lineHeight: 1.4, whiteSpace: 'nowrap' }}><span>{shown?.text || null}</span></span>;
}
