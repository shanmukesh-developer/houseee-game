import React, { useEffect, useRef } from 'react';

// Lightweight 60fps ambient aurora & floating starfield backdrop for SV Game Zone.
// Pre-renders radial aura orbs onto offscreen sprites so every frame is pure drawImage/arc.
// Pauses automatically when the tab is hidden to save battery on phones.
export default function AmbientBackdrop({ transparent = false }) {
    const canvasRef = useRef(null);

    useEffect(() => {
        const cv = canvasRef.current;
        if (!cv) return undefined;
        const ctx = cv.getContext('2d');
        if (!ctx) return undefined;

        let width = 0;
        let height = 0;
        let rafId = 0;

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
            width = window.innerWidth;
            height = window.innerHeight;
            cv.width = Math.floor(width * dpr);
            cv.height = Math.floor(height * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        resize();

        const orbPalette = [
            'rgba(16, 185, 129, 0.14)',
            'rgba(59, 130, 246, 0.14)',
            'rgba(168, 85, 247, 0.13)',
            'rgba(245, 158, 11, 0.10)',
        ];

        const makeOrbSprite = (r, color) => {
            const size = r * 2;
            const c = document.createElement('canvas');
            c.width = size;
            c.height = size;
            const ox = c.getContext('2d');
            if (ox) {
                const g = ox.createRadialGradient(r, r, 0, r, r, r);
                g.addColorStop(0, color);
                g.addColorStop(1, 'rgba(7, 11, 24, 0)');
                ox.fillStyle = g;
                ox.fillRect(0, 0, size, size);
            }
            return c;
        };

        const orbs = orbPalette.map((color, i) => {
            const r = 160 + i * 35;
            return {
                x: (width || 400) * ((i + 0.5) / orbPalette.length),
                y: (height || 800) * (0.15 + (i % 3) * 0.3),
                r,
                vx: (i % 2 === 0 ? 1 : -1) * (0.14 + i * 0.03),
                vy: (i % 2 === 0 ? -1 : 1) * (0.11 + i * 0.02),
                sprite: makeOrbSprite(r, color),
            };
        });

        const motes = Array.from({ length: 32 }, (_, i) => ({
            x: Math.random() * (width || 400),
            y: Math.random() * (height || 800),
            size: 1 + (i % 3) * 0.7,
            vy: -0.15 - Math.random() * 0.25,
            vx: (Math.random() - 0.5) * 0.15,
            phase: Math.random() * Math.PI * 2,
            tint: i % 3 === 0 ? '251, 191, 36' : i % 3 === 1 ? '167, 139, 250' : '56, 189, 248',
        }));

        const draw = (t) => {
            if (document.hidden) {
                rafId = requestAnimationFrame(draw);
                return;
            }
            ctx.clearRect(0, 0, width, height);

            for (let i = 0; i < orbs.length; i++) {
                const o = orbs[i];
                o.x += o.vx;
                o.y += o.vy;
                if (o.x < -o.r) o.x = width + o.r;
                if (o.x > width + o.r) o.x = -o.r;
                if (o.y < -o.r) o.y = height + o.r;
                if (o.y > height + o.r) o.y = -o.r;
                ctx.drawImage(o.sprite, o.x - o.r, o.y - o.r, o.r * 2, o.r * 2);
            }

            for (let i = 0; i < motes.length; i++) {
                const p = motes[i];
                p.y += p.vy;
                p.x += p.vx + Math.sin(t * 0.0009 + p.phase) * 0.1;
                if (p.y < -8) {
                    p.y = height + 8;
                    p.x = Math.random() * width;
                }
                if (p.x < -8) p.x = width + 8;
                if (p.x > width + 8) p.x = -8;
                const alpha = 0.22 + 0.32 * (0.5 + 0.5 * Math.sin(t * 0.0025 + p.phase));
                ctx.fillStyle = `rgba(${p.tint}, ${alpha})`;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                ctx.fill();
            }

            rafId = requestAnimationFrame(draw);
        };

        window.addEventListener('resize', resize);
        rafId = requestAnimationFrame(draw);

        return () => {
            cancelAnimationFrame(rafId);
            window.removeEventListener('resize', resize);
        };
    }, []);

    return (
        <div
            className={`pointer-events-none fixed inset-0 overflow-hidden ${transparent ? 'z-0 opacity-75' : '-z-10 hub-backdrop'}`}
            style={{ transform: 'translateZ(0)', contain: 'strict' }}
        >
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" aria-hidden="true" />
        </div>
    );
}
