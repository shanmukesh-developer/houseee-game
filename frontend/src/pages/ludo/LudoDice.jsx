import React, { useEffect, useLayoutEffect, useRef } from 'react';

// Carnival dice: tumbles freely (rAF, transform only), then decelerates into the
// rolled face with a slow last spin and a little bounce. phase: 'idle' | 'tumble' | 'land'.
const PIPS = {
    1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[26, 26], [50, 50], [74, 74]],
    4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
    6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};
const FACE_ROT = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
const FACE_T = (h) => ({ 1: `translateZ(${h}px)`, 6: `rotateY(180deg) translateZ(${h}px)`, 3: `rotateY(90deg) translateZ(${h}px)`, 4: `rotateY(-90deg) translateZ(${h}px)`, 2: `rotateX(90deg) translateZ(${h}px)`, 5: `rotateX(-90deg) translateZ(${h}px)` });
const easeOutBack = (t) => { const c1 = 1.25, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const nextAngle = (cur, target, minSpin) => { let a = target; while (a < cur + minSpin) a += 360; return a; };

export default function LudoDice({ value = 1, phase = 'idle', size = 40, tint = '#ffffff', onClick, disabled, landMs = 620 }) {
    const cube = useRef(null), hopEl = useRef(null), shadow = useRef(null);
    const st = useRef({ x: FACE_ROT[value][0], y: FACE_ROT[value][1], raf: 0 });

    useLayoutEffect(() => {
        const s = st.current;
        if (cube.current) cube.current.style.transform = `rotateX(${s.x}deg) rotateY(${s.y}deg)`;
    }, []);

    useEffect(() => {
        const s = st.current;
        cancelAnimationFrame(s.raf);
        const apply = (x, y, hop) => {
            if (cube.current) cube.current.style.transform = `rotateX(${x}deg) rotateY(${y}deg)`;
            if (hopEl.current) hopEl.current.style.transform = `translateY(${-hop}px)`;
            if (shadow.current) shadow.current.style.transform = `scale(${1 - hop / (size * 1.4)})`;
        };
        if (phase === 'tumble') {
            let last = performance.now(); const t0 = last;
            const loop = (now) => {
                const dt = Math.min(0.05, (now - last) / 1000); last = now;
                s.x += 760 * dt; s.y += 1130 * dt;
                const hop = Math.abs(Math.sin((now - t0) / 140)) * size * 0.28;
                apply(s.x, s.y, hop);
                s.raf = requestAnimationFrame(loop);
            };
            s.raf = requestAnimationFrame(loop);
        } else {
            const [tx, ty] = FACE_ROT[value] || [0, 0];
            const fromX = s.x, fromY = s.y;
            const toX = phase === 'land' ? nextAngle(fromX, tx, 300) : nextAngle(fromX, tx, 0);
            const toY = phase === 'land' ? nextAngle(fromY, ty, 420) : nextAngle(fromY, ty, 0);
            const dur = phase === 'land' ? landMs : 1;
            const t0 = performance.now();
            const loop = (now) => {
                const t = Math.min(1, (now - t0) / dur);
                const e = easeOutBack(t);
                s.x = fromX + (toX - fromX) * e; s.y = fromY + (toY - fromY) * e;
                const hop = phase === 'land' ? Math.max(0, Math.sin(t * Math.PI * 2.2) * (1 - t)) * size * 0.22 : 0;
                apply(s.x, s.y, hop);
                if (t < 1) s.raf = requestAnimationFrame(loop);
                else { s.x = ((toX % 360) + 360) % 360; s.y = ((toY % 360) + 360) % 360; apply(s.x, s.y, 0); }
            };
            s.raf = requestAnimationFrame(loop);
        }
        return () => cancelAnimationFrame(s.raf);
    }, [phase, value, size, landMs]);

    const h = size / 2, faces = FACE_T(h);
    return (
        <button type="button" onClick={onClick} disabled={disabled} data-fx="off" aria-label={`Dice showing ${value}`}
            className="relative grid place-items-center disabled:cursor-default" style={{ width: size * 1.45, height: size * 1.45, perspective: size * 6 }}>
            <span ref={shadow} className="absolute rounded-[50%]" style={{ width: size * 0.95, height: size * 0.24, bottom: size * 0.02, background: 'radial-gradient(closest-side, rgba(0,0,0,.5), transparent)' }} />
            <div ref={hopEl} style={{ willChange: 'transform' }}>
                <div ref={cube} className="relative" style={{ width: size, height: size, transformStyle: 'preserve-3d', willChange: 'transform' }}>
                    {[1, 2, 3, 4, 5, 6].map(f => (
                        <div key={f} className="absolute inset-0" style={{
                            transform: faces[f], borderRadius: size * 0.22, backfaceVisibility: 'hidden',
                            background: f === 6 ? 'radial-gradient(circle at 30% 25%, #fffbe6 0%, #fde68a 55%, #d97706 100%)' : `radial-gradient(circle at 30% 25%, #fff 0%, ${tint} 60%, color-mix(in srgb, ${tint} 70%, #000) 100%)`,
                            boxShadow: `inset 0 0 ${size * 0.1}px rgba(0,0,0,.28), inset 0 ${size * 0.05}px ${size * 0.05}px rgba(255,255,255,.75)`,
                        }}>
                            {PIPS[f].map(([x, y], i) => (
                                <span key={i} className="absolute rounded-full" style={{
                                    left: `${x}%`, top: `${y}%`, width: size * (f === 1 ? 0.26 : 0.18), height: size * (f === 1 ? 0.26 : 0.18), transform: 'translate(-50%,-50%)',
                                    background: f === 1 ? 'radial-gradient(circle at 35% 30%, #fb7185, #9f1239)' : f === 6 ? 'radial-gradient(circle at 35% 30%, #92400e, #451a03)' : 'radial-gradient(circle at 35% 30%, #475569, #0f172a)',
                                    boxShadow: 'inset 0 2px 2px rgba(0,0,0,.6), 0 1px 0 rgba(255,255,255,.6)',
                                }} />
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        </button>
    );
}
