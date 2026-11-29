import React, { useState } from 'react';
import { playSound } from '../utils/audio';

// Paper Tambola ticket. Marks (dabs) live in the parent so the claim buttons
// can read every ticket at once; this component only draws and reports taps.
const THEMES = [
    { head: 'linear-gradient(135deg,#f43f5e 0%,#be123c 60%,#881337 100%)', ink: '#e11d48', inkLight: '#fb7185', tint: 'rgba(225,29,72,0.07)', line: '#e9c9b8' },
    { head: 'linear-gradient(135deg,#3b82f6 0%,#1d4ed8 60%,#1e3a8a 100%)', ink: '#2563eb', inkLight: '#60a5fa', tint: 'rgba(37,99,235,0.07)', line: '#cfd3d9' },
    { head: 'linear-gradient(135deg,#10b981 0%,#047857 60%,#064e3b 100%)', ink: '#059669', inkLight: '#34d399', tint: 'rgba(5,150,105,0.07)', line: '#cfdcc8' },
];

const PAPER = '#fbf3de';

export default function Ticket({ ticketData, index = 0, drawnNumbers = [], marks = [], onDab, autoMark = false }) {
    const [wiggle, setWiggle] = useState({ cell: null, n: 0 });

    if (!ticketData || !ticketData.numbers) return null;
    const t = THEMES[index % THEMES.length];
    const marked = new Set(marks);
    const drawn = new Set(drawnNumbers);
    const total = ticketData.numbers.flat().filter(n => n !== 0).length;

    const tap = (n, cell) => {
        if (!n || marked.has(n)) return;
        if (autoMark) return;
        if (drawn.has(n)) {
            playSound('mark', { shakeScreen: false });
            onDab?.(n);
        } else {
            playSound('error', { shakeScreen: false });
            setWiggle(w => ({ cell, n: w.n + 1 }));
        }
    };

    return (
        <div className="relative w-full select-none" style={{ filter: 'drop-shadow(0 14px 18px rgba(0,0,0,0.45))' }}>
            <style>{`
                @keyframes tambolaDabIn { 0% { transform: scale(1.75) rotate(-12deg); opacity: 0; } 55% { transform: scale(0.9) rotate(4deg); opacity: 0.95; } 100% { transform: scale(1) rotate(0); opacity: 0.9; } }
                @keyframes tambolaSplat { 0% { transform: scale(0.7); opacity: 0.55; } 100% { transform: scale(1.55); opacity: 0; } }
                @keyframes tambolaWiggle { 0%,100% { transform: translateX(0); } 20% { transform: translateX(-3px); } 50% { transform: translateX(3px); } 80% { transform: translateX(-2px); } }
                .tambola-dab { animation: tambolaDabIn 0.32s cubic-bezier(.2,.9,.3,1.2) both; }
                .tambola-splat { animation: tambolaSplat 0.45s ease-out both; }
                .tambola-wiggle { animation: tambolaWiggle 0.32s ease-in-out; }
            `}</style>

            {/* Paper body */}
            <div className="relative rounded-t-2xl overflow-hidden" style={{ background: PAPER }}>
                {/* Coloured header strip */}
                <div className="relative flex items-center gap-2 px-3 py-2 text-white" style={{ background: t.head }}>
                    <span className="absolute inset-x-2 top-0.5 h-1/2 rounded-xl bg-white/15 pointer-events-none" />
                    <span className="relative grid place-items-center w-7 h-7 rounded-full bg-white/95 font-display font-black text-sm shadow" style={{ color: t.ink }}>{index + 1}</span>
                    <div className="relative leading-none min-w-0">
                        <div className="font-display font-extrabold text-[13px] tracking-[0.18em]">TAMBOLA</div>
                        <div className="text-[10px] font-mono opacity-85 mt-0.5 truncate">{ticketData.ticketId || `Ticket ${index + 1}`}</div>
                    </div>
                    <span className="relative ml-auto flex items-center gap-1 rounded-full bg-black/25 border border-white/25 px-2.5 py-1 text-[11px] font-black tabular-nums">
                        {marks.length}<span className="opacity-70">/{total}</span>
                    </span>
                </div>

                {/* 3 x 9 grid */}
                <div className="p-2 pb-2.5" style={{ backgroundImage: 'repeating-linear-gradient(0deg, rgba(120,90,40,0.025) 0 2px, transparent 2px 4px)' }}>
                    <div className="grid grid-cols-9 rounded-md overflow-hidden" style={{ border: `1.5px solid ${t.line}`, gap: 1.5, background: t.line }}>
                        {ticketData.numbers.map((row, r) => row.map((n, c) => {
                            const key = `${r}-${c}`;
                            const isMarked = n !== 0 && marked.has(n);
                            if (n === 0) {
                                return (
                                    <div key={key} className="aspect-[1/1.08]" style={{ background: `repeating-linear-gradient(135deg, ${t.tint} 0 4px, transparent 4px 8px), ${PAPER}` }} />
                                );
                            }
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    data-fx="off"
                                    onClick={() => tap(n, key)}
                                    aria-label={`Number ${n}${isMarked ? ', marked' : ''}`}
                                    className="relative aspect-[1/1.08] grid place-items-center active:brightness-95"
                                    style={{ background: PAPER, touchAction: 'manipulation' }}
                                >
                                    {isMarked && (
                                        <>
                                            <span className="tambola-splat absolute inset-[8%] rounded-full pointer-events-none" style={{ border: `2px solid ${t.inkLight}` }} />
                                            <span
                                                className="tambola-dab absolute inset-[9%] pointer-events-none"
                                                style={{
                                                    borderRadius: '46% 54% 50% 50% / 53% 46% 54% 47%',
                                                    background: `radial-gradient(circle at 38% 32%, ${t.inkLight} 0%, ${t.ink} 62%, color-mix(in srgb, ${t.ink} 75%, #000) 100%)`,
                                                    boxShadow: `inset 0 -2px 3px rgba(0,0,0,0.25)`,
                                                }}
                                            />
                                        </>
                                    )}
                                    <span
                                        key={wiggle.cell === key ? `w${wiggle.n}` : 'n'}
                                        className={`relative font-display font-black tabular-nums text-[15px] leading-none ${wiggle.cell === key ? 'tambola-wiggle' : ''}`}
                                        style={{ color: isMarked ? '#fff' : '#2b2118', textShadow: isMarked ? '0 1px 1px rgba(0,0,0,0.35)' : 'none' }}
                                    >
                                        {n}
                                    </span>
                                </button>
                            );
                        }))}
                    </div>
                </div>
            </div>

            {/* Torn / scalloped bottom edge */}
            <div
                aria-hidden
                className="h-2 w-full"
                style={{ background: `radial-gradient(circle at 6px 8px, transparent 5px, ${PAPER} 5.5px) 0 0 / 12px 8px repeat-x` }}
            />
        </div>
    );
}
