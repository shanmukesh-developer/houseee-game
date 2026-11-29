import React, { useEffect, useRef, useState } from 'react';

// A real CSS 3D cube. `value` = face to show (1-6), `rolling` = tumble.
// Faces use the classic layout: opposite sides add up to 7.
const PIPS = {
    1: [[50, 50]],
    2: [[28, 28], [72, 72]],
    3: [[26, 26], [50, 50], [74, 74]],
    4: [[28, 28], [72, 28], [28, 72], [72, 72]],
    5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
    6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

// rotation that brings each face to the front
const FACE_ROT = {
    1: [0, 0],
    2: [-90, 0],
    3: [0, -90],
    4: [0, 90],
    5: [90, 0],
    6: [0, 180],
};

const FACE_TRANSFORM = (half) => ({
    1: `translateZ(${half}px)`,
    6: `rotateY(180deg) translateZ(${half}px)`,
    3: `rotateY(90deg) translateZ(${half}px)`,
    4: `rotateY(-90deg) translateZ(${half}px)`,
    2: `rotateX(90deg) translateZ(${half}px)`,
    5: `rotateX(-90deg) translateZ(${half}px)`,
});

export default function Dice3D({ value = 1, rolling = false, size = 84, color = '#ffffff', pip = '#111827', glow, onClick, disabled }) {
    const spins = useRef(0);
    const [rot, setRot] = useState(FACE_ROT[value] || [0, 0]);

    useEffect(() => {
        if (rolling) {
            spins.current += 1;
            const r = spins.current * 360;
            setRot([r * 2 + 45, r * 3 + 30]);
        } else {
            spins.current += 1;
            const base = spins.current * 720;
            const [x, y] = FACE_ROT[value] || [0, 0];
            setRot([base + x, base + y]);
        }
    }, [rolling, value]);

    const half = size / 2;
    const faces = FACE_TRANSFORM(half);

    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="relative grid place-items-center disabled:cursor-not-allowed"
            style={{ width: size * 1.5, height: size * 1.5, perspective: size * 6 }}
            aria-label={`Dice showing ${value}`}
        >
            {glow && <span className="absolute inset-0 rounded-full blur-2xl animate-pulse" style={{ background: glow, opacity: 0.45 }} />}
            <span className="absolute rounded-[50%] bg-black/45 blur-md" style={{ width: size * 0.9, height: size * 0.22, bottom: size * 0.08 }} />
            <div
                className="relative"
                style={{
                    width: size, height: size,
                    transformStyle: 'preserve-3d',
                    transform: `rotateX(${rot[0]}deg) rotateY(${rot[1]}deg)`,
                    transition: rolling ? 'transform 0.6s linear' : 'transform 0.75s cubic-bezier(.17,.89,.32,1.15)',
                }}
            >
                {[1, 2, 3, 4, 5, 6].map(f => (
                    <div
                        key={f}
                        className="absolute inset-0"
                        style={{
                            transform: faces[f],
                            borderRadius: size * 0.2,
                            background: `radial-gradient(circle at 30% 25%, #fff 0%, ${color} 55%, color-mix(in srgb, ${color} 70%, #000) 100%)`,
                            boxShadow: `inset 0 0 ${size * 0.12}px rgba(0,0,0,0.25), inset 0 ${size * 0.04}px ${size * 0.05}px rgba(255,255,255,0.7)`,
                            backfaceVisibility: 'hidden',
                        }}
                    >
                        {PIPS[f].map(([x, y], i) => (
                            <span
                                key={i}
                                className="absolute rounded-full"
                                style={{
                                    left: `${x}%`, top: `${y}%`,
                                    width: size * (f === 1 ? 0.24 : 0.17), height: size * (f === 1 ? 0.24 : 0.17),
                                    transform: 'translate(-50%,-50%)',
                                    background: f === 1 ? 'radial-gradient(circle at 35% 30%, #f87171, #b91c1c)' : `radial-gradient(circle at 35% 30%, #4b5563, ${pip})`,
                                    boxShadow: 'inset 0 2px 3px rgba(0,0,0,0.6), 0 1px 0 rgba(255,255,255,0.6)',
                                }}
                            />
                        ))}
                    </div>
                ))}
            </div>
        </button>
    );
}
