import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { RotateCcw, Home } from 'lucide-react';

// Carnival ticket-style end card: trophy token on a podium, this-game stats,
// your record, one tantalising next goal, and a huge Play again.
function CountUp({ to, ms = 900, delay = 0 }) {
    const el = useRef(null);
    useEffect(() => {
        let raf; const t0 = performance.now() + delay;
        const loop = (now) => {
            const t = Math.max(0, Math.min(1, (now - t0) / ms));
            if (el.current) el.current.textContent = Math.round(to * (1 - Math.pow(1 - t, 3)));
            if (t < 1) raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(raf);
    }, [to, ms, delay]);
    return <span ref={el}>0</span>;
}

const Token = ({ hex, size = 64 }) => (
    <svg viewBox="0 0 20 25" width={size} height={size * 1.25} className="overflow-visible">
        <ellipse cx="10" cy="23.5" rx="7" ry="1.8" fill="#000" opacity="0.35" />
        <path d="M10 24 C4 17 2.5 13 2.5 9.5 A7.5 7.5 0 0 1 17.5 9.5 C17.5 13 16 17 10 24 Z" fill={hex} stroke="#fff" strokeWidth="1.2" />
        <circle cx="10" cy="9.5" r="4.2" fill="#fff" />
        <circle cx="10" cy="9.5" r="2.8" fill={hex} />
        <ellipse cx="7.3" cy="5.6" rx="2.6" ry="1.4" fill="#fff" opacity="0.6" transform="rotate(-30 7.3 5.6)" />
    </svg>
);

export default function LudoEndCard({ headline, sub, winnerHex, won, stats, ranks, record, goal, quote, onAgain, onHome, againLabel = 'Play again' }) {
    return (
        <motion.div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-black/55 px-3 pb-[max(env(safe-area-inset-bottom),12px)]"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <motion.div initial={{ y: 260, scale: 0.9 }} animate={{ y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 22, delay: 0.15 }}
                className="relative w-full max-w-sm rounded-[28px] overflow-hidden text-white ludo-end"
                style={{ background: 'linear-gradient(170deg,#4a1d6b 0%,#2a0f45 55%,#170a2b 100%)', boxShadow: `0 30px 60px -20px rgba(0,0,0,.8), 0 0 0 2px ${winnerHex}66, inset 0 1px 0 rgba(255,255,255,.15)` }}>
                {/* carnival bulbs */}
                <div className="absolute inset-x-0 top-0 h-3 flex justify-around px-3">
                    {Array.from({ length: 11 }, (_, i) => <span key={i} className="ludo-bulb w-2.5 h-2.5 rounded-full mt-1.5" style={{ animationDelay: `${i * 0.18}s` }} />)}
                </div>
                {/* sunburst behind the trophy token */}
                <div className="relative pt-8 pb-2 grid place-items-center">
                    <div className="absolute top-2 w-56 h-56 ludo-rays" style={{ background: `repeating-conic-gradient(${winnerHex}33 0 12deg, transparent 12deg 24deg)`, maskImage: 'radial-gradient(closest-side, #000 40%, transparent)', WebkitMaskImage: 'radial-gradient(closest-side, #000 40%, transparent)' }} />
                    <motion.div initial={{ y: -120, rotate: -25, scale: 0.6 }} animate={{ y: 0, rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 12, delay: 0.35 }} className="relative">
                        <Token hex={winnerHex} size={70} />
                        <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-3xl drop-shadow">👑</span>
                    </motion.div>
                    <div className="relative -mt-1 w-28 h-5 rounded-t-lg" style={{ background: `linear-gradient(180deg, ${winnerHex}, color-mix(in srgb, ${winnerHex} 55%, #000))` }} />
                    <div className="relative w-40 h-3 rounded-t-md bg-amber-200/80" />
                </div>
                <div className="px-5 text-center">
                    <div className="font-display font-black italic text-[34px] leading-none tracking-tight" style={{ background: won ? 'linear-gradient(180deg,#fff,#fde68a 50%,#f59e0b)' : 'linear-gradient(180deg,#fff,#c4b5fd 60%,#8b5cf6)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>{headline}</div>
                    {sub && <div className="mt-1 text-sm text-violet-200">{sub}</div>}
                    {quote && <div className="mt-2 inline-block text-[13px] px-3 py-1.5 rounded-2xl bg-white/10 border border-white/10">{quote}</div>}
                </div>

                {ranks?.length > 1 && (
                    <div className="mx-5 mt-3 flex justify-center gap-2">
                        {ranks.map((r, i) => (
                            <div key={r.id} className="flex items-center gap-1.5 px-2 py-1 rounded-full text-[12px] font-bold" style={{ background: `${r.hex}33`, border: `1px solid ${r.hex}88` }}>
                                <span className="text-amber-200">{['1st', '2nd', '3rd', '4th'][i]}</span>
                                <span className="truncate max-w-[64px]">{r.name}</span>
                            </div>
                        ))}
                    </div>
                )}

                {stats && (
                    <div className="mx-4 mt-4 grid grid-cols-4 gap-2">
                        {[['💥', 'Captures', stats.captures], ['🎲', 'Sixes', stats.sixes], ['🏁', 'Home', stats.home], ['⭐', 'Points', stats.points]].map(([ic, label, v], i) => (
                            <div key={label} className="rounded-2xl py-2 bg-white/[0.07] border border-white/10 text-center">
                                <div className="text-base leading-none">{ic}</div>
                                <div className="font-display font-extrabold text-xl mt-1"><CountUp to={v} delay={500 + i * 120} /></div>
                                <div className="text-[11px] text-violet-200/80">{label}</div>
                            </div>
                        ))}
                    </div>
                )}

                {record && (
                    <div className="mx-5 mt-3 flex items-center justify-center gap-3 text-[12px] text-violet-100/90">
                        <span>🏆 Wins <b className="text-white">{record.wins}</b></span>
                        <span>🔥 Streak <b className="text-white">{record.streak}</b></span>
                        <span>👑 Best <b className="text-white">{record.bestStreak}</b></span>
                    </div>
                )}

                {goal && (
                    <div className="mx-4 mt-3 rounded-2xl px-3 py-2.5 text-[13px] font-semibold text-center ludo-goal" style={{ background: 'linear-gradient(90deg,#f59e0b22,#ec489922)', border: '1px dashed #fbbf2499' }}>
                        🎯 {goal}
                    </div>
                )}

                <div className="p-4 pt-4 flex flex-col gap-2">
                    <motion.button onClick={onAgain} whileTap={{ scale: 0.95 }} className="w-full h-14 rounded-2xl font-display font-black text-xl flex items-center justify-center gap-2 ludo-again"
                        style={{ background: 'linear-gradient(180deg,#fde047,#f59e0b 60%,#d97706)', color: '#3b0a0a', boxShadow: '0 6px 0 #92400e, 0 12px 24px -6px rgba(245,158,11,.6), inset 0 2px 0 rgba(255,255,255,.6)' }}>
                        <RotateCcw size={22} strokeWidth={3} /> {againLabel}
                    </motion.button>
                    <button onClick={onHome} className="w-full h-11 rounded-2xl font-bold text-sm bg-white/10 border border-white/15 flex items-center justify-center gap-2"><Home size={16} /> Home</button>
                </div>
            </motion.div>
        </motion.div>
    );
}
