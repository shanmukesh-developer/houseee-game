import React, { memo, useState } from 'react';
import { playSound } from '../utils/audio';

// Paper Tambola ticket. Marks (dabs) live in the parent so the claim buttons
// can read every ticket at once; this component only draws and reports taps.
const THEMES = [
    { head: 'linear-gradient(135deg,#fb7185 0%,#e11d48 45%,#9f1239 100%)', ink: '#e11d48', inkLight: '#fb7185', tint: 'rgba(225,29,72,0.06)', line: '#ecd2c2', edge: '#be123c' },
    { head: 'linear-gradient(135deg,#60a5fa 0%,#2563eb 45%,#1e3a8a 100%)', ink: '#2563eb', inkLight: '#7cb4ff', tint: 'rgba(37,99,235,0.06)', line: '#d3d8e2', edge: '#1d4ed8' },
    { head: 'linear-gradient(135deg,#34d399 0%,#059669 45%,#064e3b 100%)', ink: '#059669', inkLight: '#4ade9b', tint: 'rgba(5,150,105,0.06)', line: '#d2dfcf', edge: '#047857' },
];

const PAPER = '#fdf6e3';
const PAPER_DARK = '#f6ead0';

// Tiny ink droplets thrown out by a dab (pure transform animation).
const DROPS = [[-1, -0.9], [1, -0.8], [1.1, 0.6], [-1.05, 0.7], [0.1, -1.2], [-0.2, 1.15]];

function Ticket({ ticketData, index = 0, drawnNumbers = [], marks = [], onDab, autoMark = false, current = null, previewNums = null }) {
    const [wiggle, setWiggle] = useState({ cell: null, n: 0 });

    if (!ticketData || !ticketData.numbers) return null;
    const t = THEMES[index % THEMES.length];
    const marked = new Set(marks);
    const drawn = new Set(drawnNumbers);
    const all = ticketData.numbers.flat().filter(n => n !== 0);
    const total = all.length;
    const done = marks.length;
    const left = total - done;
    const full = total > 0 && left === 0;
    const rowFull = ticketData.numbers.map(row => {
        const nums = row.filter(n => n !== 0);
        return nums.length > 0 && nums.every(n => marked.has(n));
    });

    const tap = (n, cell) => {
        if (!n || marked.has(n) || autoMark) return;
        if (drawn.has(n)) {
            playSound('mark', { shakeScreen: false });
            onDab?.(n);
        } else {
            playSound('error', { shakeScreen: false, haptic: true });
            setWiggle(w => ({ cell, n: w.n + 1 }));
        }
    };

    const pct = total ? done / total : 0;

    return (
        <div className={`tkt-wrap relative w-full select-none ${full ? 'tkt-full' : ''}`}>
            <style>{`
                @keyframes tktDabIn { 0% { transform: scale(1.9) rotate(-18deg); opacity: 0; } 55% { transform: scale(0.86) rotate(5deg); opacity: 1; } 78% { transform: scale(1.06) rotate(-1deg); } 100% { transform: scale(1) rotate(0); opacity: 1; } }
                @keyframes tktSplat { 0% { transform: scale(0.6); opacity: 0.7; } 100% { transform: scale(1.7); opacity: 0; } }
                @keyframes tktDrop { 0% { transform: translate(0,0) scale(1); opacity: 1; } 100% { transform: translate(var(--dx), var(--dy)) scale(0.2); opacity: 0; } }
                @keyframes tktWiggle { 0%,100% { transform: translateX(0); } 20% { transform: translateX(-4px) rotate(-4deg); } 50% { transform: translateX(4px) rotate(3deg); } 80% { transform: translateX(-2px); } }
                @keyframes tktCall { 0%,100% { transform: scale(0.82); opacity: 0.9; } 50% { transform: scale(1.02); opacity: 0.35; } }
                @keyframes tktSweep { 0% { transform: translateX(-110%); opacity: 0; } 15% { opacity: 1; } 100% { transform: translateX(110%); opacity: 0; } }
                @keyframes tktLine { 0% { transform: scaleX(0); } 100% { transform: scaleX(1); } }
                @keyframes tktOneLeft { 0%,100% { transform: scale(1); } 50% { transform: scale(1.08); } }
                .tkt-dab { animation: tktDabIn 0.42s cubic-bezier(.2,1.4,.4,1) both; }
                .tkt-splat { animation: tktSplat 0.5s ease-out both; }
                .tkt-drop { animation: tktDrop 0.48s cubic-bezier(.15,.7,.3,1) both; }
                .tkt-wiggle { animation: tktWiggle 0.34s ease-in-out; }
                .tkt-call { animation: tktCall 1.1s ease-in-out infinite; }
                .tkt-sweep { animation: tktSweep 0.9s cubic-bezier(.3,.7,.4,1) both; }
                .tkt-line { transform-origin: left center; animation: tktLine 0.45s cubic-bezier(.2,1,.3,1) both; }
                .tkt-oneleft { animation: tktOneLeft 1s ease-in-out infinite; }
                .tkt-wrap { filter: drop-shadow(0 12px 16px rgba(0,0,0,0.42)); }
                .tkt-full { filter: drop-shadow(0 0 14px rgba(251,191,36,0.55)) drop-shadow(0 12px 16px rgba(0,0,0,0.42)); }
            `}</style>

            <div className="relative rounded-t-[18px] overflow-hidden" style={{ background: PAPER, boxShadow: full ? 'inset 0 0 0 2px #fbbf24' : 'none' }}>
                {/* Coloured header strip */}
                <div className="relative flex items-center gap-2.5 px-3 py-2 text-white" style={{ background: t.head }}>
                    <span className="absolute inset-x-2 top-0.5 h-[45%] rounded-xl bg-white/15 pointer-events-none" />
                    {/* progress ring around the ticket number */}
                    <span className="relative w-8 h-8 shrink-0 grid place-items-center">
                        <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
                            <circle cx="18" cy="18" r="15.5" fill="none" stroke="rgba(0,0,0,0.25)" strokeWidth="3" />
                            <circle cx="18" cy="18" r="15.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round"
                                strokeDasharray={97.4} strokeDashoffset={97.4 * (1 - pct)} style={{ transition: 'stroke-dashoffset .5s cubic-bezier(.2,1,.3,1)' }} />
                        </svg>
                        <span className="relative grid place-items-center w-6 h-6 rounded-full bg-white font-display font-black text-[13px]" style={{ color: t.ink }}>{index + 1}</span>
                    </span>
                    <div className="relative leading-none min-w-0">
                        <div className="font-display font-extrabold text-[13px] tracking-[0.2em]">TAMBOLA</div>
                        <div className="text-[11px] font-mono opacity-85 mt-1 truncate">{ticketData.ticketId || `Ticket ${index + 1}`}</div>
                    </div>
                    <span className={`relative ml-auto flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-black tabular-nums border ${full ? 'bg-amber-300 text-amber-950 border-amber-100' : left === 1 ? 'tkt-oneleft bg-white text-rose-600 border-white' : 'bg-black/25 border-white/25'}`}>
                        {full ? 'FULL HOUSE' : left === 1 ? '1 TO GO!' : <>{done}<span className="opacity-70">/{total}</span></>}
                    </span>
                </div>

                {/* 3 x 9 grid */}
                <div className="p-2 pb-2.5" style={{ background: `linear-gradient(180deg, ${PAPER} 0%, ${PAPER_DARK} 100%)` }}>
                    <div className="relative">
                        <div className="grid grid-cols-9 rounded-lg overflow-hidden" style={{ border: `1.5px solid ${t.line}`, gap: 1.5, background: t.line }}>
                            {ticketData.numbers.map((row, r) => row.map((n, c) => {
                                const key = `${r}-${c}`;
                                if (n === 0) {
                                    return (
                                        <div key={key} className="aspect-[1/1.1]" style={{ background: `repeating-linear-gradient(135deg, ${t.tint} 0 4px, transparent 4px 8px), ${PAPER}` }} />
                                    );
                                }
                                const isMarked = marked.has(n);
                                const isCalledNow = !isMarked && !autoMark && n === current && drawn.has(n);
                                const isPreview = !!previewNums && previewNums.has(n);
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        data-fx="off"
                                        onClick={() => tap(n, key)}
                                        aria-label={`Number ${n}${isMarked ? ', marked' : ''}`}
                                        className="relative aspect-[1/1.1] grid place-items-center"
                                        style={{ background: isPreview ? 'rgba(56, 189, 248, 0.2)' : PAPER, boxShadow: isPreview ? 'inset 0 0 0 2px #0284c7' : 'none', touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}
                                    >
                                        {isCalledNow && (
                                            <span className="tkt-call absolute inset-[6%] rounded-full pointer-events-none" style={{ border: `2.5px solid ${t.ink}` }} />
                                        )}
                                        {isMarked && (
                                            <>
                                                <span className="tkt-splat absolute inset-[6%] rounded-full pointer-events-none" style={{ border: `2px solid ${t.inkLight}`, animationDelay: `${c * 18}ms` }} />
                                                {DROPS.map(([dx, dy], k) => (
                                                    <span key={k} className="tkt-drop absolute left-1/2 top-1/2 w-1.5 h-1.5 -ml-[3px] -mt-[3px] rounded-full pointer-events-none"
                                                        style={{ background: t.ink, '--dx': `${dx * 17}px`, '--dy': `${dy * 17}px`, animationDelay: `${c * 18 + 40}ms` }} />
                                                ))}
                                                <span
                                                    className="tkt-dab absolute inset-[9%] pointer-events-none"
                                                    style={{
                                                        animationDelay: `${c * 18}ms`,
                                                        borderRadius: '46% 54% 50% 50% / 53% 46% 54% 47%',
                                                        background: `radial-gradient(circle at 36% 30%, ${t.inkLight} 0%, ${t.ink} 58%, color-mix(in srgb, ${t.ink} 72%, #000) 100%)`,
                                                        boxShadow: 'inset 0 -2px 3px rgba(0,0,0,0.25), inset 0 2px 2px rgba(255,255,255,0.35)',
                                                    }}
                                                />
                                            </>
                                        )}
                                        <span
                                            key={wiggle.cell === key ? `w${wiggle.n}` : 'n'}
                                            className={`relative font-display font-black tabular-nums text-[16px] leading-none ${wiggle.cell === key ? 'tkt-wiggle' : ''}`}
                                            style={{ color: isMarked ? '#fff' : '#2b2118', textShadow: isMarked ? '0 1px 1px rgba(0,0,0,0.35)' : 'none' }}
                                        >
                                            {n}
                                        </span>
                                    </button>
                                );
                            }))}
                        </div>

                        {/* Completed line: gold underline + one-time shine sweep */}
                        {rowFull.map((ok, r) => ok && (
                            <div key={`row${r}`} className="absolute inset-x-0 overflow-hidden pointer-events-none rounded-md" style={{ top: `${(r * 100) / 3}%`, height: `${100 / 3}%` }}>
                                <span className="tkt-sweep absolute inset-y-0 w-1/2" style={{ background: 'linear-gradient(90deg, transparent, rgba(255,236,170,0.75), transparent)' }} />
                                <span className="tkt-line absolute left-1 right-1 bottom-[3px] h-[3px] rounded-full" style={{ background: 'linear-gradient(90deg,#fde68a,#f59e0b,#fde68a)' }} />
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Scalloped bottom edge */}
            <div
                aria-hidden
                className="h-2 w-full"
                style={{ background: `radial-gradient(circle at 6px 8px, transparent 5px, ${PAPER_DARK} 5.5px) 0 0 / 12px 8px repeat-x` }}
            />
        </div>
    );
}

export default memo(Ticket);
