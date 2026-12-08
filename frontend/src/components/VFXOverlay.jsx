import { useEffect, useRef } from 'react';
import { burst, popText, comboSound, ringBurst } from '../utils/rush';

// Big-moment effects (victory / defeat / KO / snake / ladder) on the shared rush layer:
// springy outlined text + particle bursts, transform/opacity only. The old version used
// full-screen blurs, blend modes and 50 px glowing 12rem text, which stalled phones at 120 Hz.
// Same props as before, so every game keeps working unchanged.
const CONFETTI = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#ec4899', '#ffffff'];

export default function VFXOverlay({ trigger, type, onComplete, message = '' }) {
    const last = useRef(trigger);
    const done = useRef(onComplete);
    useEffect(() => { done.current = onComplete; });

    useEffect(() => {
        if (!trigger || trigger === last.current) { last.current = trigger; return undefined; }
        last.current = trigger;
        const W = window.innerWidth, H = window.innerHeight;
        const text = String(message || '').trim();
        const timers = [];
        const later = (fn, ms) => timers.push(setTimeout(fn, ms));

        if (type === 'victory') {
            const lost = /defeat|lose|lost/i.test(text);
            if (lost) {
                popText(text || 'DEFEAT', { y: H * 0.38, size: 48, tone: 'cyan', duration: 1.4 });
            } else {
                popText(text || 'VICTORY!', { y: H * 0.36, size: 54, tone: 'gold', duration: 1.5 });
                ringBurst(W / 2, H * 0.38, { color: '#fde047', size: 64, scale: 4.2, duration: 0.75 });
                comboSound(9, { base: 659.25 });
                [0.2, 0.5, 0.8].forEach((fx, i) => later(() => burst(W * fx, H * 0.38, { count: 32, spread: 150, colors: CONFETTI }), i * 150));
            }
        } else if (type === 'kill') {
            popText(text || 'KO!', { y: H * 0.4, size: 50, tone: 'red', duration: 1.1 });
            ringBurst(W / 2, H * 0.42, { color: '#ef4444', size: 56, scale: 3.6, duration: 0.55 });
            burst(W / 2, H * 0.42, { count: 26, spread: 130, colors: ['#ef4444', '#f97316', '#fde047', '#ffffff'] });
        } else if (type === 'snake') {
            popText(text || 'OUCH!', { y: H * 0.4, size: 40, tone: 'red', duration: 1 });
        } else if (type === 'ladder') {
            popText(text || 'CLIMB!', { y: H * 0.4, size: 40, tone: 'green', duration: 1 });
            ringBurst(W / 2, H * 0.42, { color: '#4ade80', size: 52, scale: 3.2, duration: 0.55 });
            burst(W / 2, H * 0.42, { count: 20, spread: 110, colors: ['#fde68a', '#f59e0b', '#4ade80', '#ffffff'] });
        }
        later(() => done.current?.(), 1600);
        return () => timers.forEach(clearTimeout);
    }, [trigger, type, message]);

    return null;
}
