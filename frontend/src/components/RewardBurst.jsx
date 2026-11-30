import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Flame, Sparkles, Zap, Clover } from 'lucide-react';
import { playSound } from '../utils/audio';
import { installRewardListener } from '../utils/rewards';

// Hexagon tier badge with the player's level
export function LevelBadge({ level, tier, size = 44 }) {
    const id = `lb-${tier.name}`;
    return (
        <svg viewBox="0 0 48 52" width={size} height={size * 52 / 48} style={{ overflow: 'visible' }}>
            <defs>
                <linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={tier.from} /><stop offset="1" stopColor={tier.to} /></linearGradient>
            </defs>
            <path d="M24 2 L45 14 L45 38 L24 50 L3 38 L3 14 Z" fill="rgba(0,0,0,0.35)" transform="translate(0 2)" />
            <path d="M24 2 L45 14 L45 38 L24 50 L3 38 L3 14 Z" fill={`url(#${id})`} stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M24 6 L41 16 L41 26 Q24 20 7 26 L7 16 Z" fill="#fff" opacity="0.22" />
            <text x="24" y="33" textAnchor="middle" fontSize={level >= 100 ? 15 : 19} fontWeight="900" fill="#fff" fontFamily="Outfit, sans-serif"
                style={{ paintOrder: 'stroke', stroke: 'rgba(0,0,0,0.3)', strokeWidth: 2.5 }}>{level}</text>
        </svg>
    );
}

function Confetti({ run }) {
    const ref = useRef(null);
    useEffect(() => {
        if (!run) return;
        const cv = ref.current;
        if (!cv) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const W = window.innerWidth, H = window.innerHeight;
        cv.width = W * dpr; cv.height = H * dpr;
        const ctx = cv.getContext('2d');
        ctx.scale(dpr, dpr);
        const colors = ['#fbbf24', '#f472b6', '#38bdf8', '#a78bfa', '#34d399', '#fb7185'];
        const ps = Array.from({ length: 90 }, (_, i) => ({
            x: W / 2 + (Math.random() - 0.5) * 60, y: H * 0.42,
            vx: (Math.random() - 0.5) * 11, vy: -Math.random() * 13 - 4,
            r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
            w: 6 + Math.random() * 6, h: 3 + Math.random() * 4, c: colors[i % colors.length],
        }));
        let raf, t0 = performance.now();
        const tick = (t) => {
            const k = Math.min(2, (t - t0) / 16.7); t0 = t;
            ctx.clearRect(0, 0, W, H);
            let alive = 0;
            ps.forEach(p => {
                p.vy += 0.32 * k; p.vx *= Math.pow(0.99, k); p.x += p.vx * k; p.y += p.vy * k; p.r += p.vr * k;
                if (p.y < H + 20) alive++;
                ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
                ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
                ctx.restore();
            });
            if (alive) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [run]);
    return <canvas ref={ref} className="fixed inset-0 pointer-events-none" style={{ width: '100vw', height: '100vh', zIndex: 2 }} />;
}

function CountUp({ to, ms = 900 }) {
    const [v, setV] = useState(0);
    useEffect(() => {
        let raf; const t0 = performance.now();
        const step = (t) => { const k = Math.min(1, (t - t0) / ms); setV(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
        raf = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf);
    }, [to, ms]);
    return <>{v}</>;
}

const partIcon = (label) => label.startsWith('Hot') ? <Flame size={12} className="text-orange-300" /> : label.startsWith('Daily') ? <Sparkles size={12} className="text-sky-300" />
    : label.startsWith('Lucky') ? <Clover size={12} className="text-emerald-300" /> : <Zap size={12} className="text-yellow-300" />;

// small drawn coin (gold disc with a rim), matches the wallet chip on Home
const CoinDot = () => (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className="shrink-0">
        <circle cx="6" cy="6" r="5.5" fill="#b45309" />
        <circle cx="6" cy="5.6" r="4.6" fill="#fbbf24" />
        <circle cx="6" cy="5.6" r="2.6" fill="none" stroke="#b45309" strokeWidth="1" opacity="0.7" />
    </svg>
);

export default function RewardBurst() {
    const [queue, setQueue] = useState([]);
    const cur = queue[0];
    const timer = useRef(null);

    useEffect(() => {
        installRewardListener();
        const on = (e) => setQueue(q => [...q, { ...e.detail, id: Date.now() + Math.random() }]);
        window.addEventListener('sv:reward', on);
        return () => window.removeEventListener('sv:reward', on);
    }, []);

    const next = () => { clearTimeout(timer.current); setQueue(q => q.slice(1)); };

    useEffect(() => {
        if (!cur) return;
        if (cur.levelUp) playSound('ladder', { shakeScreen: false });
        else if (cur.lucky) playSound('coin', { shakeScreen: false });
        if (!cur.levelUp) timer.current = setTimeout(next, cur.lucky ? 4600 : 3800);
        return () => clearTimeout(timer.current);
    }, [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    const newTier = cur?.levelUp && cur.after.tier.name !== cur.before.tier.name;

    return (
        <AnimatePresence>
            {cur && !cur.levelUp && (
                <motion.div key={cur.id} onClick={next}
                    initial={{ y: -140, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -140, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                    className="fixed left-0 right-0 top-0 z-[400] px-3 pt-[max(env(safe-area-inset-top),10px)] flex justify-center">
                    <div className="w-full max-w-sm rounded-[22px] p-[1.5px] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.85)]"
                        style={{ background: cur.lucky ? 'linear-gradient(120deg,#fde68a,#f59e0b,#fde68a)' : `linear-gradient(120deg,${cur.after.tier.from},${cur.after.tier.to})` }}>
                        <div className="rounded-[21px] bg-[#0b1029]/95 px-3.5 py-3 flex items-center gap-3">
                            <motion.div initial={{ scale: 0.4, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 14, delay: 0.1 }}>
                                <LevelBadge level={cur.after.level} tier={cur.after.tier} size={42} />
                            </motion.div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-baseline gap-2">
                                    <span className="font-display text-2xl font-black text-white">+<CountUp to={cur.gain} /></span>
                                    <span className="text-xs font-black text-yellow-300 tracking-wider">XP</span>
                                    {cur.coins != null && (
                                        <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] font-black ${cur.coins > 0 ? 'bg-amber-400/20 text-amber-200' : 'bg-white/10 text-slate-300'}`}>
                                            <CoinDot />{cur.coins > 0 ? '+' : ''}{cur.coins}
                                        </span>
                                    )}
                                    <span className="ml-auto text-[11px] font-semibold text-slate-400 truncate">{cur.game}</span>
                                </div>
                                <div className="mt-1.5 h-2 rounded-full bg-white/10 overflow-hidden">
                                    <motion.div className="h-full rounded-full" style={{ background: `linear-gradient(90deg,${cur.after.tier.from},${cur.after.tier.to})` }}
                                        initial={{ width: `${cur.before.pct * 100}%` }} animate={{ width: `${cur.after.pct * 100}%` }} transition={{ duration: 0.9, delay: 0.2, ease: 'easeOut' }} />
                                </div>
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                    {cur.parts.map((p, i) => (
                                        <motion.span key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 + i * 0.12 }}
                                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${p.label.startsWith('Lucky') ? 'bg-amber-400/20 text-amber-200 border border-amber-300/40' : 'bg-white/8 text-slate-200 border border-white/10'}`}>
                                            {partIcon(p.label)}{p.label} +{p.xp}
                                        </motion.span>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </motion.div>
            )}
            {cur && cur.levelUp && (
                <motion.div key={cur.id} className="fixed inset-0 z-[400] grid place-items-center bg-black/70 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={next}>
                    <Confetti run={cur.id} />
                    <motion.div initial={{ scale: 0.6, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 16 }}
                        className="relative z-[3] w-full max-w-xs text-center">
                        <div className="relative mx-auto w-40 h-40 grid place-items-center">
                            <div className="absolute inset-0 rounded-full sv-badge-rays" style={{ background: `repeating-conic-gradient(${cur.after.tier.from}55 0deg 10deg, transparent 10deg 24deg)` }} />
                            <motion.div initial={{ scale: 0, rotate: -120 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 220, damping: 12, delay: 0.15 }}>
                                <LevelBadge level={cur.after.level} tier={cur.after.tier} size={104} />
                            </motion.div>
                        </div>
                        <div className="mt-2 text-[11px] font-black tracking-[0.4em] text-yellow-300">LEVEL UP</div>
                        <div className="font-display text-4xl font-black text-white">Level {cur.after.level}</div>
                        {newTier
                            ? <div className="mt-2 inline-block px-3 py-1 rounded-full text-sm font-black text-white" style={{ background: `linear-gradient(90deg,${cur.after.tier.from},${cur.after.tier.to})` }}>New tier · {cur.after.tier.name}</div>
                            : <div className="mt-1 text-sm font-semibold text-slate-300">{cur.after.tier.name} tier · +{cur.gain} XP</div>}
                        <button className="mt-6 w-full py-3.5 rounded-2xl font-display text-lg font-black text-[#1a1033] bg-gradient-to-b from-yellow-200 to-amber-400 shadow-[0_5px_0_#b45309] active:translate-y-1 active:shadow-[0_1px_0_#b45309]">
                            Awesome!
                        </button>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
