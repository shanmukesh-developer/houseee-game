import React, { useEffect, useRef } from 'react';

const DRUM_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#6366f1', '#a855f7', '#ec4899'];
const ballHex = (n) => DRUM_COLORS[Math.min(8, Math.floor((n === 90 ? 89 : n) / 10))];

// 3D Glass Tambola Mixing Drum with physics-tumbling balls.
export default function TambolaDrum({ active = false, current = null, size = 102 }) {
    const canvasRef = useRef(null);
    const burstRef = useRef(0);
    const activeRef = useRef(active);

    useEffect(() => {
        activeRef.current = active;
    }, [active]);

    useEffect(() => {
        if (current != null) {
            burstRef.current = 1.0;
        }
    }, [current]);

    useEffect(() => {
        const cv = canvasRef.current;
        if (!cv) return undefined;
        const ctx = cv.getContext('2d');
        if (!ctx) return undefined;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        cv.width = size * dpr;
        cv.height = size * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const cx = size / 2;
        const cy = size / 2;
        const drumR = size * 0.42;

        const balls = Array.from({ length: 16 }, (_, i) => {
            const num = ((i * 5 + 3) % 90) + 1;
            const a = (i / 16) * Math.PI * 2;
            const dist = 8 + (i % 4) * 6;
            return {
                num,
                col: ballHex(num),
                x: cx + Math.cos(a) * dist,
                y: cy + Math.sin(a) * dist,
                vx: (Math.random() - 0.5) * 1.8,
                vy: (Math.random() - 0.5) * 1.8,
                r: size * 0.072 + (i % 2) * 1.1,
            };
        });

        let rotation = 0;
        let rafId = 0;

        const tick = () => {
            const isSpinning = activeRef.current || burstRef.current > 0.05;
            if (isSpinning) {
                rotation += 0.024 + burstRef.current * 0.075;
                if (burstRef.current > 0.85) {
                    for (let i = 0; i < balls.length; i++) {
                        balls[i].vx += (Math.random() - 0.5) * 2.2;
                        balls[i].vy -= 1.2 + Math.random() * 1.8;
                    }
                }
                burstRef.current *= 0.93;

                for (let i = 0; i < balls.length; i++) {
                    const b = balls[i];
                    const dx = b.x - cx;
                    const dy = b.y - cy;
                    const swirl = 0.05 + burstRef.current * 0.11;
                    b.vx += (-dy * swirl * 0.04) + (Math.random() - 0.5) * (0.2 + burstRef.current * 0.5);
                    b.vy += (dx * swirl * 0.04) + 0.08 + (Math.random() - 0.5) * (0.2 + burstRef.current * 0.5);
                    b.vx *= 0.96;
                    b.vy *= 0.96;
                    b.x += b.vx;
                    b.y += b.vy;

                    const ndx = b.x - cx;
                    const ndy = b.y - cy;
                    const dist = Math.hypot(ndx, ndy);
                    const maxD = drumR - b.r - 1;
                    if (dist > maxD && dist > 0) {
                        const nx = ndx / dist;
                        const ny = ndy / dist;
                        b.x = cx + nx * maxD;
                        b.y = cy + ny * maxD;
                        const dot = b.vx * nx + b.vy * ny;
                        b.vx -= 1.65 * dot * nx;
                        b.vy -= 1.65 * dot * ny;
                    }
                }
            }

            ctx.clearRect(0, 0, size, size);

            // Outer ambient glow
            const halo = ctx.createRadialGradient(cx, cy, drumR * 0.7, cx, cy, drumR + 8);
            halo.addColorStop(0, 'rgba(244, 114, 182, 0.25)');
            halo.addColorStop(1, 'rgba(244, 114, 182, 0)');
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(cx, cy, drumR + 8, 0, Math.PI * 2);
            ctx.fill();

            // Interior glass bowl
            const bowl = ctx.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, drumR);
            bowl.addColorStop(0, '#3b1246');
            bowl.addColorStop(1, '#15061c');
            ctx.fillStyle = bowl;
            ctx.beginPath();
            ctx.arc(cx, cy, drumR, 0, Math.PI * 2);
            ctx.fill();

            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, drumR - 1, 0, Math.PI * 2);
            ctx.clip();

            // Rotating brass wire cage ribs
            ctx.strokeStyle = 'rgba(253, 230, 138, 0.18)';
            ctx.lineWidth = 1.1;
            for (let i = 0; i < 4; i++) {
                const a = rotation + (i * Math.PI) / 4;
                const rx = Math.max(3, Math.abs(Math.cos(a)) * drumR);
                ctx.beginPath();
                ctx.ellipse(cx, cy, rx, drumR, 0, 0, Math.PI * 2);
                ctx.stroke();
            }

            // Balls
            for (let i = 0; i < balls.length; i++) {
                const b = balls[i];
                const bg = ctx.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, 0.5, b.x, b.y, b.r);
                bg.addColorStop(0, '#ffffff');
                bg.addColorStop(0.35, b.col);
                bg.addColorStop(1, '#090d16');
                ctx.fillStyle = bg;
                ctx.beginPath();
                ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = 'rgba(255,255,255,0.9)';
                ctx.beginPath();
                ctx.arc(b.x, b.y, b.r * 0.48, 0, Math.PI * 2);
                ctx.fill();
            }

            // Specular glass highlight
            const shine = ctx.createLinearGradient(cx - drumR, cy - drumR, cx + 6, cy + 6);
            shine.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
            shine.addColorStop(0.4, 'rgba(255, 255, 255, 0.04)');
            shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = shine;
            ctx.beginPath();
            ctx.arc(cx, cy, drumR, 0, Math.PI * 2);
            ctx.fill();

            ctx.restore();

            // Gold bezel ring
            const rim = ctx.createLinearGradient(cx - drumR, cy - drumR, cx + drumR, cy + drumR);
            rim.addColorStop(0, '#fde68a');
            rim.addColorStop(0.5, '#f59e0b');
            rim.addColorStop(1, '#f472b6');
            ctx.strokeStyle = rim;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(cx, cy, drumR, 0, Math.PI * 2);
            ctx.stroke();

            rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [size]);

    return (
        <div className="relative flex flex-col items-center shrink-0">
            <canvas ref={canvasRef} style={{ width: size, height: size }} aria-label="Live Tambola Mixing Drum" />
            <span className="-mt-1.5 px-2 py-0.5 rounded-full text-[9px] font-black tracking-[0.2em] uppercase bg-black/70 border border-amber-300/35 text-amber-200">
                {active ? 'MIXING' : 'DRUM'}
            </span>
        </div>
    );
}
