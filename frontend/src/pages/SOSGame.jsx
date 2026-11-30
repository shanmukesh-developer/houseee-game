import React, { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, Check, RotateCcw, Crown, Bot, ZoomIn, ZoomOut, CircleHelp, House, Flame, Trophy } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import VFXOverlay from '../components/VFXOverlay';
import PortraitAvatar from '../components/Avatar';
import { adaptiveSkill } from '../utils/difficulty';
import { tsfx } from './tictactoe/sfx';
import { reportGame } from '../utils/rewards';

// ── rules (same as the server: an SOS scores and you go again) ──
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const CPU_N = 6;
const EMOJIS = ['😂', '🔥', '😎', '🤯', '👏', '😡'];
const P_COLORS = ['#38bdf8', '#4ade80'];
const NEUTRAL = '#fde68a';
const BEST_KEY = 'sos_best_points';
const SPRING = { type: 'spring', stiffness: 420, damping: 18 };

// Every SOS that uses the letter at idx: [startIdx, middleIdx, endIdx].
function sosAt(board, n, idx) {
    const r = Math.floor(idx / n), c = idx % n;
    const get = (rr, cc) => (rr < 0 || rr >= n || cc < 0 || cc >= n ? null : board[rr * n + cc]);
    const id = (rr, cc) => rr * n + cc;
    const out = [];
    const L = board[idx];
    for (const [dr, dc] of DIRS) {
        if (L === 'S') {
            if (get(r + dr, c + dc) === 'O' && get(r + dr * 2, c + dc * 2) === 'S') out.push([idx, id(r + dr, c + dc), id(r + dr * 2, c + dc * 2)]);
            if (get(r - dr, c - dc) === 'O' && get(r - dr * 2, c - dc * 2) === 'S') out.push([idx, id(r - dr, c - dc), id(r - dr * 2, c - dc * 2)]);
        } else if (L === 'O') {
            if (get(r + dr, c + dc) === 'S' && get(r - dr, c - dc) === 'S') out.push([id(r - dr, c - dc), idx, id(r + dr, c + dc)]);
        }
    }
    return out;
}
const keyOf = (t) => `${Math.min(t[0], t[2])}-${t[1]}-${Math.max(t[0], t[2])}`;
// Every SOS on the board (each one has exactly one middle O).
function allSOS(board, n) {
    const out = [];
    board.forEach((v, i) => { if (v === 'O') out.push(...sosAt(board, n, i)); });
    return out;
}
const gainIf = (board, n, i, L) => {
    board[i] = L;
    const k = sosAt(board, n, i).length;
    board[i] = null;
    return k;
};
const EMPTY_CACHE = {};
const emptyBoard = (n) => (EMPTY_CACHE[n] ||= Array(n * n).fill(null));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const readNum = (k) => { try { return +localStorage.getItem(k) || 0; } catch { return 0; } };
const writeNum = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* ignore */ } };
// Stable pseudo-random 0..1 (keeps render pure).
const jitter = (k, s) => { const v = Math.sin(k * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); };

// Greedy computer: score if possible, otherwise avoid setting one up, else least risky.
function sosCpuMove(board, n) {
    const b = [...board];
    const empties = b.map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
    if (!empties.length) return null;
    let best = 0, scoring = [];
    for (const i of empties) for (const L of ['S', 'O']) {
        const k = gainIf(b, n, i, L);
        if (k > best) { best = k; scoring = [{ i, L }]; } else if (k && k === best) scoring.push({ i, L });
    }
    const skill = adaptiveSkill('/sos');
    if (scoring.length && Math.random() < 0.6 + skill * 0.4) return pick(scoring);
    if (Math.random() > 0.55 + skill * 0.45) return { i: pick(empties), L: Math.random() < 0.5 ? 'S' : 'O' };
    let low = Infinity, safest = [];
    for (const i of empties) for (const L of ['S', 'O']) {
        b[i] = L;
        let risk = 0;
        for (const j of empties) {
            if (j === i) continue;
            if (gainIf(b, n, j, 'S')) risk++;
            if (gainIf(b, n, j, 'O')) risk++;
        }
        b[i] = null;
        if (risk < low) { low = risk; safest = [{ i, L }]; } else if (risk === low) safest.push({ i, L });
    }
    return pick(safest);
}

// ── shared bits ─────────────────────────────────────────────────
function Face({ player, fallback = '?', size = 28 }) {
    const a = player?.avatar;
    if (typeof a === 'string' && /^a\d+$/.test(a)) return <PortraitAvatar id={a} size={size} />;
    if (a && a.length <= 2) return <span>{a}</span>;
    return <span>{(player?.name?.[0] || fallback).toUpperCase()}</span>;
}

const useHowTo = (key) => {
    const [open, setOpen] = useState(() => { try { return !localStorage.getItem(key); } catch { return false; } });
    const close = () => { setOpen(false); try { localStorage.setItem(key, '1'); } catch { /* ignore */ } };
    return [open, () => setOpen(true), close];
};

function HowToCard({ open, onClose, extra }) {
    const rows = [
        ['S', 'Pick S or O below, then tap any empty square.'],
        ['O', 'Spell S-O-S in a line (across, down or diagonal) to score — and you go again.'],
        [<Trophy key="t" size={15} />, 'When the board is full, most points wins.'],
        ...(extra ? [[<Flame key="f" size={15} />, extra]] : []),
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div className="fixed inset-0 z-[90] grid place-items-center bg-[#12040f]/80 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
                    <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-rose-300 via-fuchsia-500 to-amber-400 shadow-2xl">
                        <div className="rounded-[24px] bg-gradient-to-b from-[#4a1640] to-[#1c0820] px-5 py-5 text-white">
                            <div className="text-[11px] font-black tracking-[0.35em] text-rose-200/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display font-extrabold text-2xl text-center">S·O·S</div>
                            <div className="mt-4 flex flex-col gap-2.5">
                                {rows.map(([ic, t]) => (
                                    <div key={t} className="flex items-start gap-3">
                                        <span className="shrink-0 w-8 h-8 rounded-xl grid place-items-center font-display font-black text-amber-200 bg-white/10 border border-white/15">{ic}</span>
                                        <span className="text-[13px] leading-snug text-slate-200 pt-1">{t}</span>
                                    </div>
                                ))}
                            </div>
                            <button onClick={onClose} className="btn-primary w-full mt-5" style={PLAY_BTN}>Play</button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

// ── art ─────────────────────────────────────────────────────────
const TILE = {
    S: { top: '#ffb3c0', mid: '#ff4d6d', bot: '#b4123a' },
    O: { top: '#fff1b8', mid: '#fbbf24', bot: '#c2700a' },
};

const LetterTile = memo(function LetterTile({ letter, size, fresh, dim, style }) {
    const t = TILE[letter];
    return (
        <motion.div
            initial={fresh ? { scale: 0.3, opacity: 0, y: -size * 0.3 } : false}
            animate={{ scale: 1, opacity: dim ? 0.5 : 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 20 }}
            className="relative w-full h-full grid place-items-center font-display font-black text-white select-none"
            style={{
                willChange: 'transform',
                borderRadius: Math.max(3, size * 0.22),
                fontSize: Math.max(10, size * 0.6),
                lineHeight: 1,
                background: `linear-gradient(180deg, ${t.top} 0%, ${t.mid} 48%, ${t.bot} 100%)`,
                boxShadow: `inset 0 -${Math.max(2, size * 0.08)}px 0 rgba(0,0,0,0.25), inset 0 ${Math.max(1, size * 0.04)}px 0 rgba(255,255,255,0.35), 0 ${Math.max(1, size * 0.06)}px ${Math.max(2, size * 0.12)}px rgba(0,0,0,0.5)`,
                textShadow: '0 1px 2px rgba(0,0,0,0.45)',
                ...style,
            }}
        >
            <span className="pointer-events-none absolute left-[12%] top-[8%] w-[55%] h-[32%] rounded-[50%] bg-white/40" />
            <span className="relative">{letter}</span>
        </motion.div>
    );
});

function Burst({ x, y, color, count = 12, spread = 60 }) {
    const parts = useMemo(() => Array.from({ length: count }, (_, k) => {
        const a = (k / count) * Math.PI * 2 + jitter(k, 1) * 0.5;
        const d = spread * (0.55 + jitter(k, 2) * 0.6);
        return { dx: Math.cos(a) * d, dy: Math.sin(a) * d, s: 4 + jitter(k, 3) * 5, round: k % 3 !== 0 };
    }), [count, spread]);
    return (
        <div className="absolute pointer-events-none z-10" style={{ left: x, top: y }}>
            {parts.map((p, k) => (
                <motion.span key={k} className="absolute block"
                    style={{ width: p.s, height: p.s, marginLeft: -p.s / 2, marginTop: -p.s / 2, borderRadius: p.round ? '50%' : 2, background: k % 4 === 0 ? '#fff' : color, boxShadow: `0 0 6px ${color}` }}
                    initial={{ x: 0, y: 0, scale: 0.4, opacity: 1, rotate: 0 }}
                    animate={{ x: p.dx, y: p.dy, scale: [0.4, 1.2, 0], opacity: [1, 1, 0], rotate: 140 }}
                    transition={{ duration: 0.7, delay: 0.15, ease: [0.15, 0.8, 0.3, 1] }} />
            ))}
        </div>
    );
}

function Pop({ x, y, text, color, big }) {
    return (
        <motion.div className={`absolute pointer-events-none z-20 font-display font-black whitespace-nowrap ${big ? 'text-2xl' : 'text-lg'}`}
            style={{ left: x, top: y, color, textShadow: `0 2px 0 rgba(0,0,0,0.55), 0 0 14px ${color}` }}
            initial={{ x: '-50%', y: 0, scale: 0.4, opacity: 0 }}
            animate={{ y: -44, scale: [0.4, 1.25, 1], opacity: [0, 1, 1, 0] }}
            transition={{ duration: 1.25, delay: 0.15, times: [0, 0.2, 0.75, 1], ease: 'easeOut' }}>
            {text}
        </motion.div>
    );
}

const SOSCell = memo(function SOSCell({ i, v, cell, open, fresh, dim, ring, onCell }) {
    return (
        <button
            type="button"
            data-fx="off"
            onPointerDown={open ? () => onCell(i) : undefined}
            onClick={e => { if (open && e.detail === 0) onCell(i); }}
            disabled={!open}
            className={`relative p-0 touch-manipulation ${v ? '' : 'bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_0_-4px_8px_rgba(0,0,0,0.3)]'} ${open ? 'active:bg-white/20' : ''}`}
            style={{ borderRadius: Math.max(3, cell * 0.22), width: cell, height: cell }}
            aria-label={v ? `Cell ${i + 1}: ${v}` : `Cell ${i + 1}: empty`}
        >
            {v && <LetterTile letter={v} size={cell} fresh={fresh} dim={dim} />}
            {ring && <span className="sos-ring pointer-events-none absolute -inset-[2px] border-2 border-white/90" style={{ borderRadius: Math.max(4, cell * 0.26) }} />}
        </button>
    );
});

function SOSBoard({ board, n, size, lines, last, canPlay, onCell, finished, fx = [] }) {
    const gap = n > 8 ? Math.max(1, Math.round(size / 220)) : Math.round(size * 0.018);
    const cell = (size - gap * (n - 1)) / n;
    const pad = n > 8 ? 5 : 10;
    const center = (i) => ({ x: (i % n) * (cell + gap) + cell / 2, y: Math.floor(i / n) * (cell + gap) + cell / 2 });
    const inLine = useMemo(() => {
        const s = new Set();
        lines.forEach(l => { s.add(l.t[0]); s.add(l.t[1]); s.add(l.t[2]); });
        return s;
    }, [lines]);
    const many = lines.length > 6;
    return (
        <div className="relative rounded-[24px] p-[2px] bg-gradient-to-br from-rose-300/80 via-fuchsia-500/30 to-amber-300/80 shadow-[0_0_40px_-8px_rgba(255,77,109,0.45),0_24px_50px_-16px_rgba(0,0,0,0.9)] shrink-0">
            <div className="relative rounded-[22px] bg-[linear-gradient(160deg,rgba(72,22,64,0.96),rgba(22,8,28,0.98))] overflow-hidden" style={{ padding: pad }}>
                <span className="pointer-events-none absolute -top-1/3 -left-1/4 w-[90%] h-[70%] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.08),transparent_68%)]" />
                <span className="pointer-events-none absolute -bottom-1/3 -right-1/4 w-[80%] h-[60%] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(251,191,36,0.10),transparent_68%)]" />
                <div className="relative grid" style={{ width: size, height: size, gap, gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${n}, minmax(0, 1fr))` }}>
                    {board.map((v, i) => (
                        <SOSCell key={i} i={i} v={v} cell={cell} open={!v && canPlay} fresh={i === last} dim={finished && !inLine.has(i)} ring={!!v && i === last && !finished} onCell={onCell} />
                    ))}
                    <svg className="absolute inset-0 pointer-events-none overflow-visible" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                        {lines.map(l => {
                            const a = center(l.t[0]);
                            const c = center(l.t[2]);
                            const dx = (c.x - a.x) * 0.1, dy = (c.y - a.y) * 0.1;
                            const p = { x1: a.x - dx, y1: a.y - dy, x2: c.x + dx, y2: c.y + dy };
                            // Always keep animate={pathLength:1}: dropping it mid-draw would freeze a half-drawn line.
                            const anim = { initial: l.fresh ? { pathLength: 0 } : false, animate: { pathLength: 1 }, transition: { duration: 0.4, delay: l.fresh ? 0.12 : 0, ease: 'easeOut' } };
                            return (
                                <g key={l.key}>
                                    <motion.line {...p} {...anim} stroke={l.color} strokeOpacity={many ? 0.12 : 0.22} strokeWidth={cell * 0.5} strokeLinecap="round" />
                                    <motion.line {...p} {...anim} stroke={l.color} strokeWidth={Math.max(3, cell * 0.2)} strokeLinecap="round" />
                                    <motion.line {...p} {...anim} stroke="#fff" strokeOpacity="0.9" strokeWidth={Math.max(1.2, cell * 0.07)} strokeLinecap="round" />
                                </g>
                            );
                        })}
                    </svg>
                    {fx.map(f => {
                        const c = center(f.idx);
                        return (
                            <React.Fragment key={f.key}>
                                <Burst x={c.x} y={c.y} color={f.color} spread={Math.max(34, cell * 1.4)} count={f.big ? 16 : 10} />
                                <Pop x={c.x} y={c.y - cell * 0.3} text={f.text} color={f.big ? '#fde68a' : f.color} big={f.big} />
                            </React.Fragment>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

function PlayerChip({ name, face, color, score, rounds, active, host, mirror, waiting }) {
    return (
        <div className={`relative flex-1 min-w-0 rounded-2xl p-[1.5px] transition-[transform,opacity] duration-300 ${active ? 'scale-[1.03]' : 'opacity-80'}`}
            style={{ background: active ? `linear-gradient(135deg, ${color}, transparent 70%)` : 'rgba(255,255,255,0.12)' }}>
            {active && <span className="sos-breathe pointer-events-none absolute -inset-1 rounded-[20px]" style={{ boxShadow: `0 0 22px 2px ${color}88` }} />}
            <div className={`relative flex items-center gap-1.5 rounded-[15px] bg-[#1c0a20]/95 px-1.5 py-2 ${mirror ? 'flex-row-reverse text-right' : ''}`}>
                <span className="relative shrink-0 w-9 h-9 rounded-full grid place-items-center text-sm font-black text-white border-2 border-white/80 overflow-hidden"
                    style={{ background: `radial-gradient(circle at 32% 28%, #ffffffaa 0%, ${color} 45%, color-mix(in srgb, ${color} 55%, #000) 100%)`, boxShadow: '0 3px 8px rgba(0,0,0,0.5)' }}>
                    {waiting ? '…' : face}
                </span>
                {host && <Crown size={12} className={`absolute top-0.5 ${mirror ? 'right-1' : 'left-1'} text-yellow-300 drop-shadow`} />}
                <div className="min-w-0 flex-1 leading-tight">
                    <div className="text-[13px] font-bold truncate">{name}</div>
                    <div className="mt-0.5 text-[11px] uppercase tracking-wider text-slate-300/80 truncate">{active ? 'Turn' : `Rounds ${rounds}`}</div>
                </div>
                <motion.span key={score} initial={{ scale: 1.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={SPRING}
                    className="shrink-0 font-display font-extrabold text-xl tabular-nums pr-0.5" style={{ color, textShadow: `0 0 12px ${color}99` }}>
                    {score}
                </motion.span>
            </div>
        </div>
    );
}

// Combo meter (the twist): chain SOS in one turn.
function ComboMeter({ n, color, bonus }) {
    return (
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/25 border border-white/10">
            <Flame size={15} className={n ? 'text-orange-300 fill-orange-400' : 'text-slate-500'} />
            <span className="text-[11px] font-black tracking-[0.2em] text-slate-300">COMBO</span>
            <div className="flex gap-1">
                {[1, 2, 3, 4].map(k => (
                    <motion.span key={k} className="block w-3.5 h-3.5 rounded-full border border-white/20"
                        animate={{ scale: n >= k ? [1.5, 1] : 1, opacity: n >= k ? 1 : 0.35 }}
                        transition={SPRING}
                        style={{ background: n >= k ? `radial-gradient(circle at 35% 30%, #fff 0%, ${k >= 2 ? '#fbbf24' : color} 45%, ${k >= 2 ? '#c2410c' : color} 100%)` : 'rgba(255,255,255,0.08)' }} />
                ))}
            </div>
            <span className="text-[11px] font-bold text-amber-200 min-w-[54px]">{n >= 2 ? (bonus ? `×${n} +1` : `×${n}`) : bonus ? 'chain +1' : ''}</span>
        </div>
    );
}

const FLOATERS = [
    { t: 'S', x: '5%', y: '12%', s: 46, d: 21, r: -12 },
    { t: 'O', x: '82%', y: '8%', s: 40, d: 24, r: 10 },
    { t: 'S', x: '10%', y: '70%', s: 54, d: 27, r: 6 },
    { t: 'O', x: '86%', y: '58%', s: 44, d: 22, r: -16 },
    { t: 'S', x: '48%', y: '90%', s: 36, d: 25, r: 20 },
];
const Backdrop = memo(function Backdrop() {
    return (
        <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden style={{ transform: 'translateZ(0)', contain: 'strict' }}>
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,#6a2154_0%,#2a0c2c_52%,#0f0512_100%)]" />
            <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[140%] h-72 bg-[radial-gradient(ellipse_at_center,rgba(255,77,109,0.16),transparent_65%)]" />
            <div className="absolute bottom-0 inset-x-0 h-64 bg-[radial-gradient(ellipse_at_bottom,rgba(251,191,36,0.12),transparent_70%)]" />
            {FLOATERS.map((f, k) => (
                <span key={k} className="sos-float absolute grid place-items-center font-display font-black text-white rounded-[22%]"
                    style={{ left: f.x, top: f.y, width: f.s, height: f.s, fontSize: f.s * 0.6, opacity: 0.07, background: TILE[f.t].mid, animationDuration: `${f.d}s`, animationDelay: `-${k * 4}s`, '--r': `${f.r}deg` }}>
                    {f.t}
                </span>
            ))}
        </div>
    );
});

function Shell({ sub, onBack, right, onHelp, children }) {
    return (
        <div className="relative isolate min-h-screen flex flex-col items-center overflow-x-hidden bg-[#0f0512] pb-[max(env(safe-area-inset-bottom),10px)] text-white">
            <style>{`
                @keyframes sos-breathe { 0%,100% { opacity: .35; transform: scale(1); } 50% { opacity: 1; transform: scale(1.02); } }
                .sos-breathe { animation: sos-breathe 1.8s ease-in-out infinite; }
                @keyframes sos-ring { 0%,100% { opacity: .9; } 50% { opacity: .3; } }
                .sos-ring { animation: sos-ring 1.6s ease-in-out infinite; }
                @keyframes sos-dot { 0%,80%,100% { opacity: .2; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
                .sos-dot { display:inline-block; animation: sos-dot 1.1s ease-in-out infinite; }
                @keyframes sos-float { 0%,100% { transform: translate3d(0,0,0) rotate(var(--r)); } 50% { transform: translate3d(-8px,-24px,0) rotate(calc(var(--r) + 12deg)); } }
                .sos-float { animation: sos-float 22s ease-in-out infinite; will-change: transform; }
                @keyframes sos-shine { 0% { transform: translateX(-120%) skewX(-20deg); } 60%,100% { transform: translateX(260%) skewX(-20deg); } }
                .sos-shine { animation: sos-shine 3.2s ease-in-out infinite; }
            `}</style>
            <Backdrop />
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={onBack} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">
                        <span className="bg-gradient-to-r from-rose-200 via-white to-amber-200 bg-clip-text text-transparent">S·O·S</span>
                    </div>
                    {sub}
                </div>
                {right}
                <button onClick={onHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><CircleHelp size={20} /></button>
            </header>
            {/* game area centres itself vertically so the board fills the middle of the phone, not the top */}
            <main className="flex-1 w-full flex flex-col items-center justify-center">{children}</main>
        </div>
    );
}

function StatusLine({ text, tone = 'muted', dots }) {
    const cls = tone === 'go' ? 'text-emerald-300' : tone === 'hot' ? 'text-amber-300' : tone === 'warn' ? 'text-amber-200' : 'text-slate-300';
    return (
        <div className="h-7 mt-2 flex items-center justify-center">
            <AnimatePresence mode="wait">
                <motion.div key={text} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }} className={`text-sm font-bold text-center ${cls}`}>
                    {text}
                    {dots && <span className="ml-0.5"><span className="sos-dot">.</span><span className="sos-dot" style={{ animationDelay: '.15s' }}>.</span><span className="sos-dot" style={{ animationDelay: '.3s' }}>.</span></span>}
                </motion.div>
            </AnimatePresence>
        </div>
    );
}

function LetterPicker({ value, onChange, disabled }) {
    return (
        <div className={`flex items-center gap-4 transition-opacity ${disabled ? 'opacity-50' : ''}`}>
            {['S', 'O'].map(L => {
                const on = value === L;
                return (
                    <motion.button key={L} onPointerDown={() => onChange(L)} onClick={e => { if (e.detail === 0) onChange(L); }} whileTap={{ scale: 0.9 }}
                        animate={{ y: on ? -4 : 0, scale: on ? 1.06 : 1 }} transition={SPRING}
                        className="relative flex flex-col items-center gap-1 touch-manipulation" aria-pressed={on} aria-label={`Use letter ${L}`}>
                        <span className={`relative block w-16 h-16 rounded-[20px] p-[3px] ${on ? 'bg-white shadow-[0_0_24px_rgba(255,255,255,0.45)]' : 'bg-white/10'}`}>
                            <LetterTile letter={L} size={58} dim={!on} />
                        </span>
                        <span className={`text-[11px] font-bold tracking-wider ${on ? 'text-white' : 'text-slate-400'}`}>{on ? 'SELECTED' : `Use ${L}`}</span>
                    </motion.button>
                );
            })}
        </div>
    );
}

// Consistent end card: title, big score, best (crown), Home + Play again.
function EndCard({ outcome, title, left, right, best, newBest, note, onHome, onAgain, waitText }) {
    const [, text = title, icon] = title.match(/^(.*?)\s*(\p{Extended_Pictographic}\S*)?$/u) || [];
    const grad = outcome === 'win' ? 'from-amber-200 via-yellow-300 to-orange-400' : outcome === 'lose' ? 'from-rose-200 via-pink-300 to-fuchsia-400' : 'from-slate-100 via-sky-200 to-indigo-300';
    const frame = outcome === 'win' ? 'from-amber-200 via-orange-400 to-rose-500' : outcome === 'lose' ? 'from-rose-300 via-fuchsia-500 to-indigo-500' : 'from-sky-200 via-indigo-400 to-fuchsia-400';
    return (
        <motion.div initial={{ opacity: 0, y: 30, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.45 }}
            className={`relative w-full max-w-sm rounded-[24px] p-[2px] bg-gradient-to-b ${frame} shadow-[0_18px_40px_-12px_rgba(0,0,0,0.9)]`}>
            <div className="relative overflow-hidden rounded-[22px] bg-gradient-to-b from-[#4a1640] to-[#1c0820] px-4 pt-3 pb-4 text-center">
                <span className="sos-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                <div className="text-[11px] font-black tracking-[0.35em] text-rose-200/80">{newBest ? 'NEW BEST SCORE' : 'BOARD FULL'}</div>
                <div className="mt-0.5 font-display font-extrabold text-[26px] leading-tight flex items-center justify-center gap-2">
                    <span className={`bg-gradient-to-br ${grad} bg-clip-text text-transparent`}>{text}</span>
                    {icon && <span>{icon}</span>}
                </div>
                <div className="mt-1 flex items-center justify-center gap-4 font-display font-black text-4xl tabular-nums">
                    <span style={{ color: P_COLORS[0], textShadow: `0 0 16px ${P_COLORS[0]}88` }}>{left}</span>
                    <span className="text-slate-500 text-2xl">–</span>
                    <span style={{ color: P_COLORS[1], textShadow: `0 0 16px ${P_COLORS[1]}88` }}>{right}</span>
                </div>
                {note && <div className="mt-1 text-[12px] font-bold text-amber-200">{note}</div>}
                {best != null && (
                    <div className="mt-1 flex items-center justify-center gap-1.5 text-[13px] font-bold text-amber-200">
                        <Crown size={15} className="fill-amber-300 text-amber-400" /> Best score {best}
                    </div>
                )}
                <div className="mt-3 flex gap-2">
                    <button onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><House size={17} /> Home</button>
                    {onAgain ? (
                        <button onClick={onAgain} className="flex-[1.5] min-h-[48px] rounded-2xl font-display text-lg font-black text-[#2a0b1a] bg-gradient-to-b from-amber-200 to-orange-400 shadow-[0_4px_0_#b45309] flex items-center justify-center gap-1.5 active:translate-y-[2px] active:shadow-[0_2px_0_#b45309]">
                            <RotateCcw size={18} /> Play again
                        </button>
                    ) : (
                        <div className="flex-[1.5] min-h-[48px] px-2 rounded-2xl bg-white/5 border border-white/10 grid place-items-center text-[12px] text-slate-300 leading-tight">{waitText}</div>
                    )}
                </div>
            </div>
        </motion.div>
    );
}

const useFitSize = (reserve) => {
    const calc = () => Math.floor(Math.max(230, Math.min(window.innerWidth - 36, window.innerHeight - reserve, 560)));
    const [size, setSize] = useState(calc);
    useEffect(() => {
        const fit = () => setSize(calc());
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return size;
};

const PLAY_BTN = { background: 'linear-gradient(135deg,#ff4d6d,#f59e0b)' };

// ── offline: you vs computer ────────────────────────────────────
function SOSCpu() {
    const { user } = useContext(AppContext);
    const navigate = useNavigate();
    const size = useFitSize(460);
    const [howOpen, openHow, closeHow] = useHowTo('sv_seen_sos');
    const n = CPU_N;
    const empty = emptyBoard(n);
    const [board, setBoard] = useState(empty);
    const [turn, setTurn] = useState('me');
    const [starter, setStarter] = useState('me');
    const [letter, setLetter] = useState('S');
    const [lines, setLines] = useState([]);
    const [last, setLast] = useState(null);
    const [points, setPoints] = useState({ me: 0, cpu: 0 });
    const [rounds, setRounds] = useState({ me: 0, cpu: 0, draw: 0 });
    const [chain, setChain] = useState({ who: null, n: 0 }); // scoring placements this turn
    const [fx, setFx] = useState([]);
    const [best, setBest] = useState(() => readNum(BEST_KEY));
    const [endInfo, setEndInfo] = useState(null);
    const [vfx, setVfx] = useState(0);
    const fxSeq = useRef(0);
    const timers = useRef([]);
    useEffect(() => () => timers.current.forEach(clearTimeout), []);

    const full = !board.includes(null);
    const result = full ? (points.me > points.cpu ? 'win' : points.me < points.cpu ? 'lose' : 'draw') : null;

    const apply = (i, L, who) => {
        const b = [...board];
        b[i] = L;
        const made = sosAt(b, n, i);
        const gained = made.length;
        const color = who === 'me' ? P_COLORS[0] : P_COLORS[1];
        // Twist: every extra SOS you chain in the same turn earns +1 bonus.
        const chainNow = gained ? (chain.who === who ? chain.n : 0) + 1 : 0;
        const bonus = gained && chainNow >= 2 ? 1 : 0;
        setBoard(b);
        setLast(i);
        setLines(ls => [...ls.map(l => ({ ...l, fresh: false })), ...made.map(t => ({ t, key: keyOf(t), color, fresh: true }))]);
        const np = { ...points, [who]: points[who] + gained + bonus };
        if (gained) {
            setPoints(np);
            fxSeq.current += 1;
            const f = { key: fxSeq.current, idx: made[0][1], color, big: !!bonus || gained > 1, text: bonus ? `COMBO +${gained + bonus}` : gained > 1 ? `DOUBLE +${gained}` : '+1' };
            setFx(list => [...list.slice(-2), f]);
        }
        tsfx(L, b.filter(Boolean).length - 1);
        if (gained) timers.current.push(setTimeout(() => tsfx('score', chainNow + gained - 2), 170));
        setChain(gained ? { who, n: chainNow } : { who: null, n: 0 });
        if (b.includes(null)) {
            if (!gained) setTurn(who === 'me' ? 'cpu' : 'me');
            return;
        }
        const end = np.me > np.cpu ? 'win' : np.me < np.cpu ? 'lose' : 'draw';
        const key = end === 'win' ? 'me' : end === 'lose' ? 'cpu' : 'draw';
        setRounds(r => ({ ...r, [key]: r[key] + 1 }));
        const newBest = np.me > best;
        if (newBest) { setBest(np.me); writeNum(BEST_KEY, np.me); }
        setEndInfo({ newBest });
        reportGame(end, { bonus: end === 'win' ? Math.min(40, np.me * 3) : 0 });
        timers.current.push(setTimeout(() => {
            if (end === 'win') { tsfx('win'); setVfx(v => v + 1); } else if (end === 'lose') tsfx('lose'); else tsfx('draw');
        }, 750));
    };

    useEffect(() => {
        if (result || turn !== 'cpu' || howOpen) return;
        const t = setTimeout(() => {
            const m = sosCpuMove(board, n);
            if (m) apply(m.i, m.L, 'cpu');
        }, 560 + Math.random() * 380);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [turn, board, result, howOpen]);

    const tap = (i) => {
        if (result || turn !== 'me' || board[i]) return;
        apply(i, letter, 'me');
    };

    const newRound = () => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        const next = starter === 'me' ? 'cpu' : 'me';
        setBoard(empty);
        setLines([]);
        setLast(null);
        setPoints({ me: 0, cpu: 0 });
        setChain({ who: null, n: 0 });
        setFx([]);
        setEndInfo(null);
        setStarter(next);
        setTurn(next);
        if (next === 'me') tsfx('turn', 0, { haptic: false });
    };

    const streak = chain.n ? chain.who : null;
    const status = turn === 'me'
        ? (streak === 'me' ? `SOS! Go again — chain one more for +1` : `Your turn — tap a square to place ${letter}`)
        : (streak === 'cpu' ? 'Computer scored — going again' : 'Computer is thinking');

    return (
        <Shell onBack={() => navigate('/')} onHelp={openHow} sub={<div className="mt-1 text-xs text-rose-100/80 font-semibold">You vs Computer</div>}
            right={<div className="text-[11px] text-right text-slate-300 leading-tight">Rounds<br /><b className="text-white">{rounds.me}</b> – <b className="text-white">{rounds.cpu}</b></div>}>
            <HowToCard open={howOpen} onClose={closeHow} extra="Combo twist: score again in the same turn and every extra SOS gives +1 bonus." />
            <VFXOverlay type="victory" trigger={vfx} message="VICTORY" />
            <div className="w-full max-w-xl px-4 flex items-center gap-2 mb-3">
                <PlayerChip name={user?.name || 'You'} face={<Face player={user} fallback="Y" size={32} />} color={P_COLORS[0]} score={points.me} rounds={rounds.me} active={!result && turn === 'me'} />
                <div className="shrink-0 flex flex-col items-center">
                    <span className="font-display font-extrabold text-xs text-slate-400">VS</span>
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">Draw {rounds.draw}</span>
                </div>
                <PlayerChip name="Computer" face={<Bot size={18} />} color={P_COLORS[1]} score={points.cpu} rounds={rounds.cpu} active={!result && turn === 'cpu'} mirror />
            </div>

            <SOSBoard board={board} n={n} size={size} lines={lines} last={last} canPlay={!result && turn === 'me'} onCell={tap} finished={!!result} fx={fx} />

            {!result && <StatusLine text={status} tone={streak ? 'hot' : turn === 'me' ? 'go' : 'muted'} dots={turn === 'cpu'} />}

            <div className="w-full max-w-xl px-4 flex flex-col items-center justify-center gap-3 py-2 min-h-[150px]">
                {result ? (
                    <EndCard
                        outcome={result}
                        title={result === 'win' ? 'You won!' : result === 'lose' ? 'Computer wins' : "It's a draw"}
                        left={points.me} right={points.cpu}
                        best={best > 0 ? best : null} newBest={endInfo?.newBest}
                        note={`Rounds ${rounds.me} – ${rounds.cpu}${rounds.draw ? ` · Draws ${rounds.draw}` : ''}`}
                        onHome={() => navigate('/')} onAgain={newRound}
                    />
                ) : (
                    <>
                        <ComboMeter n={chain.n} color={chain.who === 'cpu' ? P_COLORS[1] : P_COLORS[0]} bonus />
                        <LetterPicker value={letter} onChange={setLetter} disabled={turn !== 'me'} />
                    </>
                )}
            </div>
        </Shell>
    );
}

// ── online: two players over the server ─────────────────────────
function SOSOnline() {
    const { user, gameState, socket, roomCode, gameType, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const fit = useFitSize(500);
    const [howOpen, openHow, closeHow] = useHowTo('sv_seen_sos');
    const [letter, setLetter] = useState('S');
    const [copied, setCopied] = useState(false);
    const [zoom, setZoom] = useState(false);
    const [vfx, setVfx] = useState(0);
    const [tally, setTally] = useState({});

    useEffect(() => {
        if (!user || !roomCode || gameType !== 'sos') navigate('/');
    }, [user, roomCode, gameType, navigate]);

    const gs = gameState || {};
    const players = gs.players || [];
    const rawBoard = Array.isArray(gs.board) ? gs.board : null;
    const n = rawBoard && Number.isInteger(Math.sqrt(rawBoard.length)) && rawBoard.length >= 9 ? Math.sqrt(rawBoard.length) : 16;
    const fallback = emptyBoard(n);
    const board = rawBoard && rawBoard.length === n * n ? rawBoard : fallback;
    const scores = gs.scores || {};
    const winner = gs.winner || null;
    const finished = gs.status === 'finished' || !!winner;
    const ready = players.length >= 2;
    const isMyTurn = gs.turn === user?.id && !finished;

    // Work out who made each SOS by watching board changes (server only sends the board).
    const [track, setTrack] = useState(() => ({ board, turn: gs.turn, owners: {}, last: null, seq: 0, scored: 0, mover: null, chain: 0, chainBy: null }));
    if (track.board !== board) {
        const added = [];
        board.forEach((v, i) => { if (v && !track.board[i]) added.push(i); });
        const owners = board.some(Boolean) ? { ...track.owners } : {};
        let scored = 0, last = null, mid = null;
        if (added.length === 1) {
            last = added[0];
            const made = sosAt(board, n, last);
            scored = made.length;
            if (made.length) mid = made[0][1];
            made.forEach(t => { owners[keyOf(t)] = { id: track.turn, seq: track.seq + 1 }; });
        }
        const mover = added.length === 1 ? track.turn : null;
        const chain = scored ? (track.chainBy === mover ? track.chain + 1 : 1) : 0;
        setTrack({ board, turn: gs.turn, owners, last, mid, seq: added.length ? track.seq + 1 : track.seq, scored, mover, chain, chainBy: scored ? mover : null });
    } else if (track.turn !== gs.turn) {
        setTrack({ ...track, turn: gs.turn });
    }

    const colorOf = (id) => {
        const k = players.findIndex(p => p.id === id);
        return k >= 0 ? P_COLORS[k % 2] : NEUTRAL;
    };
    const lines = allSOS(board, n).map(t => {
        const k = keyOf(t);
        const o = track.owners[k];
        return { t, key: k, color: o ? colorOf(o.id) : NEUTRAL, fresh: !!o && o.seq === track.seq };
    });
    const fx = track.scored && track.mid != null
        ? [{ key: track.seq, idx: track.mid, color: colorOf(track.mover), big: track.scored > 1 || track.chain > 1, text: track.chain > 1 ? `CHAIN ×${track.chain}` : track.scored > 1 ? `DOUBLE +${track.scored}` : '+1' }]
        : [];

    // Sounds for every move + your turn.
    const lastSeq = useRef(track.seq);
    useEffect(() => {
        if (track.seq <= lastSeq.current) return;
        lastSeq.current = track.seq;
        const placed = track.last != null ? board[track.last] : null;
        tsfx(placed === 'S' || placed === 'O' ? placed : 'O', board.filter(Boolean).length - 1);
        if (track.scored) {
            const t = setTimeout(() => tsfx('score', (track.chain || 1) + track.scored - 2), 170);
            return () => clearTimeout(t);
        }
        if (gs.turn === user?.id && !finished) {
            const t = setTimeout(() => tsfx('turn', 0, { haptic: false }), 420);
            return () => clearTimeout(t);
        }
    }, [track.seq, track.scored, track.last, track.chain, board, gs.turn, user?.id, finished]);

    // Round end: session tally (derived while rendering), then rewards + sounds + confetti.
    const [seenWinner, setSeenWinner] = useState(winner);
    if (seenWinner !== winner) {
        setSeenWinner(winner);
        if (!seenWinner && winner) setTally(t => ({ ...t, [winner]: (t[winner] || 0) + 1 }));
    }
    const prevWinner = useRef(winner);
    useEffect(() => {
        if (!prevWinner.current && winner) {
            reportGame(winner === user?.id ? 'win' : winner === 'draw' ? 'draw' : 'lose');
            const t = setTimeout(() => {
                if (winner === user?.id) { tsfx('win'); setVfx(v => v + 1); } else if (winner === 'draw') tsfx('draw'); else tsfx('lose');
            }, 750);
            prevWinner.current = winner;
            return () => clearTimeout(t);
        }
        prevWinner.current = winner;
    }, [winner, user?.id]);

    if (!user || !roomCode) return null;

    const leave = () => { setRoomCode(null); setGameType(null); navigate('/'); };
    const copyCode = async () => {
        try { await navigator.clipboard.writeText(roomCode); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
    };
    const handleMove = (i) => {
        if (!ready || !isMyTurn || board[i] !== null) return;
        socket.emit('sosMove', { roomCode, userId: user.id, index: i, letter });
    };

    const p1 = players[0];
    const p2 = players[1];
    const chip = (p, k, mirror) => (
        <PlayerChip
            key={p?.id || k}
            name={p ? (p.id === user.id ? 'You' : p.name) : 'Waiting…'}
            face={<Face player={p} size={32} />}
            color={P_COLORS[k]}
            score={p ? scores[p.id] || 0 : 0}
            rounds={p ? tally[p.id] || 0 : 0}
            active={!!p && ready && !finished && gs.turn === p.id}
            host={p?.id === gs.hostId}
            mirror={mirror}
            waiting={!p}
        />
    );

    const big = n > 8;
    const zoomSize = Math.max(fit, n * 34);
    const size = big && zoom ? zoomSize : fit;
    const turnName = players.find(p => p.id === gs.turn)?.name || 'Opponent';
    const justScoredMe = track.scored && track.mover === user.id && isMyTurn;
    const status = !ready ? `Share code ${roomCode} to start`
        : isMyTurn ? (justScoredMe ? `SOS! Go again — place ${letter}` : `Your turn — tap a square to place ${letter}`)
            : `${turnName}'s turn`;
    const outcome = winner === 'draw' ? 'draw' : winner === user.id ? 'win' : 'lose';
    const winnerName = players.find(p => p.id === winner)?.name || 'Opponent';
    const isHost = gs.hostId === user.id;
    const chainNow = track.chain && players.some(p => p.id === track.chainBy) && gs.turn === track.chainBy ? track.chain : 0;

    return (
        <Shell
            onBack={leave}
            onHelp={openHow}
            sub={
                <button onClick={copyCode} className="mt-1 inline-flex items-center gap-1.5 text-xs text-rose-100/90 font-mono tracking-[0.25em]">
                    {roomCode} {copied ? <Check size={12} /> : <Copy size={12} />}
                </button>
            }
            right={<VoiceChat />}
        >
            <HowToCard open={howOpen} onClose={closeHow} extra="Chain meter: keep scoring in one turn to light up the flames. Use the zoom button on the big board." />
            <EmojiOverlay />
            <VFXOverlay type="victory" trigger={vfx} message="VICTORY" />

            <div className="w-full max-w-xl px-4 flex items-center gap-2 mb-3">
                {chip(p1, 0, false)}
                <span className="shrink-0 font-display font-extrabold text-xs text-slate-400">VS</span>
                {chip(p2, 1, true)}
            </div>

            <div className={`max-w-full ${big && zoom ? 'overflow-auto no-scrollbar px-3' : ''}`} style={big && zoom ? { maxHeight: fit + 24 } : undefined}>
                <SOSBoard board={board} n={n} size={size} lines={lines} last={track.last} canPlay={ready && isMyTurn} onCell={handleMove} finished={finished} fx={fx} />
            </div>

            {!finished && (
                <div className="w-full max-w-xl px-4 flex items-center justify-center gap-2">
                    <StatusLine text={status} tone={!ready ? 'warn' : justScoredMe ? 'hot' : isMyTurn ? 'go' : 'muted'} />
                    {big && (
                        <button onClick={() => setZoom(z => !z)} className="mt-2 p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label={zoom ? 'Fit board' : 'Zoom board'}>
                            {zoom ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
                        </button>
                    )}
                </div>
            )}

            <div className="w-full max-w-xl px-4 flex flex-col items-center justify-center gap-2.5 py-2 min-h-[150px]">
                {finished ? (
                    <EndCard
                        outcome={outcome}
                        title={outcome === 'win' ? 'You won!' : outcome === 'draw' ? "It's a draw" : `${winnerName} wins`}
                        left={p1 ? scores[p1.id] || 0 : 0} right={p2 ? scores[p2.id] || 0 : 0}
                        note={`Rounds ${p1 ? tally[p1.id] || 0 : 0} – ${p2 ? tally[p2.id] || 0 : 0}`}
                        onHome={leave}
                        onAgain={isHost ? () => socket.emit('restartGame', { roomCode, userId: user.id }) : null}
                        waitText="Waiting for the host to start the next round…"
                    />
                ) : (
                    <>
                        {ready && <ComboMeter n={chainNow} color={colorOf(track.chainBy)} />}
                        <LetterPicker value={letter} onChange={setLetter} disabled={!isMyTurn} />
                        <div className="flex gap-1 p-1 rounded-2xl bg-white/5 border border-white/10">
                            {EMOJIS.map(e => (
                                <motion.button key={e} whileTap={{ scale: 0.85 }} onClick={() => socket.emit('sendEmoji', { roomCode, userId: user.id, emoji: e })}
                                    className="w-11 h-11 grid place-items-center text-xl rounded-xl active:bg-white/10" aria-label={`Send ${e}`}>
                                    {e}
                                </motion.button>
                            ))}
                        </div>
                    </>
                )}
            </div>
        </Shell>
    );
}

export default function SOSGame() {
    const { search } = useLocation();
    const cpu = new URLSearchParams(search).get('mode') === 'cpu';
    return cpu ? <SOSCpu /> : <SOSOnline />;
}
