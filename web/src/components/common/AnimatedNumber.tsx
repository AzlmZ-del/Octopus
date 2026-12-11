import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { animate } from 'motion/react';

interface AnimatedNumberProps {
    value: string | number | null | undefined;
    duration?: number;
    grouping?: boolean;
    updatesOnly?: boolean;
    active?: boolean;
    replayOnReveal?: boolean;
}

export function AnimatedNumber({ value, duration = 800, grouping = true, updatesOnly = false, active = true, replayOnReveal = false }: AnimatedNumberProps) {
    const target = typeof value === 'string' ? parseFloat(value.replace(/,/g, '')) : value;
    const valid = target != null && Number.isFinite(target);
    const initial = updatesOnly && valid ? target : 0;
    const [displayValue, setDisplayValue] = useState(initial);
    const current = useRef(initial);
    const element = useRef<HTMLSpanElement>(null);
    const previous = useRef({ active: false, valid: false });
    const precision = typeof value === 'string' && value.includes('.') ? 2 : 0;
    const formatter = useMemo(() => new Intl.NumberFormat('en-US', {
        minimumFractionDigits: precision,
        maximumFractionDigits: precision,
        useGrouping: grouping,
    }), [precision, grouping]);

    useLayoutEffect(() => {
        if (!replayOnReveal || updatesOnly) return;
        current.current = 0;
        setDisplayValue(0);
    }, [replayOnReveal, updatesOnly]);

    useEffect(() => () => {
        previous.current = { active: false, valid: false };
    }, []);

    useEffect(() => {
        if (updatesOnly) {
            const shouldAnimate = active && valid && previous.current.active && previous.current.valid;
            previous.current = { active, valid };
            if (!shouldAnimate) {
                current.current = valid ? target : 0;
                setDisplayValue(current.current);
                return;
            }
        } else if (!active || !valid) {
            current.current = 0;
            setDisplayValue(0);
            return;
        }
        if (!valid) return;
        if (current.current === target) {
            setDisplayValue(target);
            return;
        }
        const animation = animate(current.current, target, {
            duration: duration / 1000,
            ease: 'easeOut',
            onUpdate: latest => {
                current.current = latest;
                if (element.current) element.current.textContent = formatter.format(latest);
                if (latest === target) setDisplayValue(latest);
            },
        });
        return () => animation.stop();
    }, [value, duration, active, updatesOnly, valid, target, formatter]);

    if (value == null) return <span>-</span>;
    if (!valid) return <span>{value}</span>;
    const displayed = updatesOnly && (!active || !previous.current.active || !previous.current.valid) ? target : displayValue;
    return <span ref={element}>{formatter.format(displayed)}</span>;
}
