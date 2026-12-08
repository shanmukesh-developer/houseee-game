import React, { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, Check, RotateCcw, Crown, Bot, CircleHelp, House, Star, Flame } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import VFXOverlay from '../components/VFXOverlay';
import PortraitAvatar from '../components/Avatar';
import { adaptiveSkill } from '../utils/difficulty';
import { tsfx } from './tictactoe/sfx';
import { reportGame } from '../utils/rewards';

// ── rules ───────────────────────────────────────────────────────
const LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
];
const EMPTY = Array(9).fill(null);
const EMOJIS = ['😂', '🔥', '😎', '🤯', '👏', '😡'];
const COLORS = { X: '#22d3ee', O: '#ff4fa3' };
const SPRING = { type: 'spring', stiffness: 420, damping: 18 };
const BEST_KEY = 'ttt_best_streak';

const winLineOf = (board) => {
    for (const l of LINES) {
        const [a, b, c] = l;
        if (board[a] && board[a] === board[b] && board[a] === board[c]) return l;
    }
    return null;
};
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const other = (m) => (m === 'X' ? 'O' : 'X');
const readNum = (k) => { try { return +localStorage.getItem(k) || 0; } catch { return 0; } };
const writeNum = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* ignore */ } };

// Minimax: positive = good for the computer, faster wins score higher.
function evaluate(board, toMove, cpu, depth) {
    const w = winLineOf(board);
    if (w) return board[w[0]] === cpu ? 10 - depth : depth - 10;
    if (!board.includes(null)) return 0;
    let best = toMove === cpu ? -Infinity : Infinity;
    for (let i = 0; i < 9; i++) {
        if (board[i]) continue;
        board[i] = toMove;
        const s = evaluate(board, other(toMove), cpu, depth + 1);
        board[i] = null;
        best = toMove === cpu ? Math.max(best, s) : Math.min(best, s);
    }
    return best;
}

function cpuMove(board, cpu, level) {
    const empty = board.map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
    if (!empty.length) return -1;
    // Easy: plays casual moves often enough for a relaxed game.
    if (level === 'easy' && Math.random() < 0.45 - adaptiveSkill('/tictactoe') * 0.2) return pick(empty);
    let best = -Infinity;
    let picks = [];
    for (const i of empty) {
        const b = [...board];
        b[i] = cpu;
        const s = evaluate(b, other(cpu), cpu, 1);
        if (s > best) { best = s; picks = [i]; } else if (s === best) picks.push(i);
    }
    return pick(picks);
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
        ['✕', 'Take turns placing your mark on the 3×3 board.'],
        ['➜', 'Three in a row — across, down or diagonal — wins.'],
        ...(extra ? [['★', extra]] : []),
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div className="fixed inset-0 z-[90] grid place-items-center bg-[#050816]/80 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
                    <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-cyan-300 via-indigo-400 to-fuchsia-500 shadow-2xl">
                        <div className="rounded-[24px] bg-gradient-to-b from-[#1d2a6b] to-[#0d1338] px-5 py-5 text-white">
                            <div className="text-[11px] font-black tracking-[0.35em] text-cyan-200/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display font-extrabold text-2xl text-center">Tic Tac Toe</div>
                            <div className="mt-4 flex flex-col gap-2.5">
                                {rows.map(([ic, t]) => (
                                    <div key={t} className="flex items-start gap-3">
                                        <span className="shrink-0 w-8 h-8 rounded-xl grid place-items-center font-black text-amber-200 bg-white/10 border border-white/15">{ic}</span>
                                        <span className="text-[13px] leading-snug text-slate-200 pt-1">{t}</span>
                                    </div>
                                ))}
                            </div>
                            <button onClick={onClose} className="btn-primary w-full mt-5" style={{ background: 'linear-gradient(135deg,#22d3ee,#6366f1 55%,#d946ef)' }}>Play</button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

// ── art ─────────────────────────────────────────────────────────
function SharedDefs() {
    return (
        <svg width="0" height="0" className="absolute" aria-hidden>
            <defs>
                <linearGradient id="ttt-gx" gradientUnits="userSpaceOnUse" x1="20" y1="20" x2="80" y2="80">
                    <stop offset="0" stopColor="#a5f3fc" />
                    <stop offset="0.45" stopColor="#22d3ee" />
                    <stop offset="1" stopColor="#2563eb" />
                </linearGradient>
                <linearGradient id="ttt-go" gradientUnits="userSpaceOnUse" x1="20" y1="20" x2="80" y2="80">
                    <stop offset="0" stopColor="#ffd1e8" />
                    <stop offset="0.45" stopColor="#ff4fa3" />
                    <stop offset="1" stopColor="#c026d3" />
                </linearGradient>
                <linearGradient id="ttt-gold" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#fff7c2" />
                    <stop offset="0.5" stopColor="#fbbf24" />
                    <stop offset="1" stopColor="#d97706" />
                </linearGradient>
            </defs>
        </svg>
    );
}

const Mark = memo(function Mark({ type, animate = true, className = '' }) {
    const init = animate ? { pathLength: 0 } : false;
    const color = COLORS[type];
    const glow = { filter: `drop-shadow(0 0 5px ${color}88) drop-shadow(0 3px 3px rgba(0,0,0,0.45))` };
    if (type === 'X') {
        return (
            <svg viewBox="0 0 100 100" className={`overflow-visible ${className}`} style={glow}>
                <motion.path d="M27 27 L73 73" stroke="#0e3a63" strokeWidth="16" strokeLinecap="round" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.16, ease: 'easeOut' }} transform="translate(0 2.5)" />
                <motion.path d="M27 27 L73 73" stroke="url(#ttt-gx)" strokeWidth="14" strokeLinecap="round" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.16, ease: 'easeOut' }} />
                <motion.path d="M73 27 L27 73" stroke="#0e3a63" strokeWidth="16" strokeLinecap="round" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.16, delay: 0.13, ease: 'easeOut' }} transform="translate(0 2.5)" />
                <motion.path d="M73 27 L27 73" stroke="url(#ttt-gx)" strokeWidth="14" strokeLinecap="round" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.16, delay: 0.13, ease: 'easeOut' }} />
                <motion.path d="M31 27.5 L62 58.5" stroke="#fff" strokeOpacity="0.55" strokeWidth="3.5" strokeLinecap="round" fill="none" initial={animate ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} />
                <motion.path d="M69 27.5 L49 47.5" stroke="#fff" strokeOpacity="0.55" strokeWidth="3.5" strokeLinecap="round" fill="none" initial={animate ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} />
            </svg>
        );
    }
    return (
        <svg viewBox="0 0 100 100" className={`overflow-visible ${className}`} style={glow}>
            <g transform="rotate(-90 50 50)">
                <motion.circle cx="50" cy="52.5" r="25" stroke="#5b0d3a" strokeWidth="15" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.34, ease: 'easeInOut' }} />
                <motion.circle cx="50" cy="50" r="25" stroke="url(#ttt-go)" strokeWidth="13" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.34, ease: 'easeInOut' }} />
            </g>
            <motion.path d="M29.5 41 A22 22 0 0 1 45 27.8" stroke="#fff" strokeOpacity="0.6" strokeWidth="3.5" strokeLinecap="round" fill="none" initial={animate ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ delay: 0.32 }} />
        </svg>
    );
});

function StarGem({ size = 34 }) {
    return (
        <svg viewBox="0 0 40 40" width={size} height={size} className="overflow-visible" aria-hidden>
            <path d="M20 3 L25 14.5 L37.5 15.6 L28 24 L30.8 36.4 L20 29.8 L9.2 36.4 L12 24 L2.5 15.6 L15 14.5 Z" fill="#7c2d12" transform="translate(0 1.6)" />
            <path d="M20 3 L25 14.5 L37.5 15.6 L28 24 L30.8 36.4 L20 29.8 L9.2 36.4 L12 24 L2.5 15.6 L15 14.5 Z" fill="url(#ttt-gold)" stroke="#fff7d6" strokeOpacity="0.8" strokeWidth="1" strokeLinejoin="round" />
            <path d="M15.5 15.5 L20 6.5 L22.2 12" stroke="#fff" strokeOpacity="0.85" strokeWidth="2" strokeLinecap="round" fill="none" />
        </svg>
    );
}

// Stable pseudo-random 0..1 (keeps render pure).
const jitter = (k, s) => { const v = Math.sin(k * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); };

// Particle burst: glossy sparks flying outward (transform + opacity only).
function Burst({ x, y, color, count = 12, spread = 70, delay = 0 }) {
    const parts = useMemo(() => Array.from({ length: count }, (_, k) => {
        const a = (k / count) * Math.PI * 2 + jitter(k, 1) * 0.5;
        const d = spread * (0.55 + jitter(k, 2) * 0.6);
        return { dx: Math.cos(a) * d, dy: Math.sin(a) * d, s: 5 + jitter(k, 3) * 6, round: k % 3 !== 0 };
    }), [count, spread]);
    return (
        <div className="absolute pointer-events-none" style={{ left: x, top: y }}>
            {parts.map((p, k) => (
                <motion.span key={k} className="absolute block"
                    style={{ width: p.s, height: p.s, marginLeft: -p.s / 2, marginTop: -p.s / 2, borderRadius: p.round ? '50%' : 2, background: k % 4 === 0 ? '#fff' : color, boxShadow: `0 0 6px ${color}`, willChange: 'transform, opacity' }}
                    initial={{ x: 0, y: 0, scale: 0.4, opacity: 1, rotate: 0 }}
                    animate={{ x: p.dx, y: p.dy, scale: [0.4, 1.2, 0], opacity: [1, 1, 0], rotate: 140 }}
                    transition={{ duration: 0.75, delay, ease: [0.15, 0.8, 0.3, 1] }} />
            ))}
        </div>
    );
}

function Pop({ x, y, text, color, delay = 0 }) {
    return (
        <motion.div className="absolute pointer-events-none font-display font-black text-xl whitespace-nowrap"
            style={{ left: x, top: y, color, textShadow: `0 2px 0 rgba(0,0,0,0.5), 0 0 14px ${color}`, willChange: 'transform, opacity' }}
            initial={{ x: '-50%', y: 0, scale: 0.4, opacity: 0 }}
            animate={{ y: -46, scale: [0.4, 1.25, 1], opacity: [0, 1, 1, 0] }}
            transition={{ duration: 1.3, delay, times: [0, 0.2, 0.75, 1], ease: 'easeOut' }}>
            {text}
        </motion.div>
    );
}

const Cell = memo(function Cell({ i, v, open, isWin, dim, star, onCell }) {
    return (
        <motion.button
            type="button"
            data-fx="off"
            style={{ willChange: 'transform' }}
            onPointerDown={open ? () => onCell(i) : undefined}
            onClick={e => { if (open && e.detail === 0) onCell(i); }}
            disabled={!open}
            whileTap={open ? { scale: 0.92 } : undefined}
            className={`relative grid place-items-center rounded-[18px] border transition-colors duration-300 touch-manipulation ${isWin ? 'bg-white/[0.16] border-white/45' : 'bg-white/[0.05] border-white/10'} shadow-[inset_0_1px_0_rgba(255,255,255,0.14),inset_0_-10px_18px_rgba(0,0,0,0.35)]`}
            aria-label={v ? `Square ${i + 1}: ${v}` : `Square ${i + 1}: empty${star ? ', star square' : ''}`}
        >
            <span className="pointer-events-none absolute inset-x-[10%] top-[6%] h-[30%] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.10),transparent_70%)]" />
            {open && <span className="ttt-ready absolute inset-1.5 rounded-[14px] border border-cyan-200/25" />}
            {star && !v && <span className="ttt-star absolute"><StarGem size={30} /></span>}
            {star && v && <span className="absolute top-1.5 right-1.5 opacity-90"><StarGem size={14} /></span>}
            {v && (
                <>
                    <motion.span className="pointer-events-none absolute inset-2 rounded-[14px] border-2" style={{ borderColor: COLORS[v], willChange: 'transform, opacity' }}
                        initial={{ scale: 0.55, opacity: 0.9 }} animate={{ scale: 1.15, opacity: 0 }} transition={{ duration: 0.5, ease: 'easeOut' }} />
                    <motion.div
                        className="w-[74%] h-[74%]"
                        style={{ willChange: 'transform' }}
                        initial={{ scale: 0.5 }}
                        animate={isWin ? { scale: [1, 1.12, 1] } : { scale: 1, opacity: dim ? 0.3 : 1 }}
                        transition={isWin ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut', delay: 0.8 } : SPRING}
                    >
                        <Mark type={v} className="w-full h-full" />
                    </motion.div>
                </>
            )}
        </motion.button>
    );
});

function Board({ board, size, canPlay, onCell, finished, star = -1, pop }) {
    const gap = Math.round(size * 0.035);
    const cell = (size - gap * 2) / 3;
    const line = winLineOf(board);
    const center = (i) => ({ x: (i % 3) * (cell + gap) + cell / 2, y: Math.floor(i / 3) * (cell + gap) + cell / 2 });
    let seg = null;
    if (line) {
        const a = center(line[0]);
        const c = center(line[2]);
        const dx = c.x - a.x, dy = c.y - a.y;
        const k = 0.17;
        seg = { x1: a.x - dx * k, y1: a.y - dy * k, x2: c.x + dx * k, y2: c.y + dy * k, color: COLORS[board[line[0]]] };
    }
    const pad = Math.round(size * 0.04);
    const draw = { initial: { pathLength: 0 }, animate: { pathLength: 1 }, transition: { duration: 0.4, delay: 0.35, ease: 'easeOut' } };
    const mid = line ? center(line[1]) : null;
    return (
        <div className="relative rounded-[30px] p-[2px] bg-gradient-to-br from-cyan-300/80 via-indigo-400/30 to-fuchsia-400/80 shadow-[0_0_40px_-6px_rgba(34,211,238,0.45),0_24px_50px_-16px_rgba(0,0,0,0.9)]">
            <div className="relative rounded-[28px] bg-[linear-gradient(160deg,rgba(30,41,99,0.96),rgba(10,13,40,0.98))] overflow-hidden" style={{ padding: pad }}>
                <span className="pointer-events-none absolute -top-1/3 -left-1/4 w-[90%] h-[70%] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.09),transparent_68%)]" />
                <span className="pointer-events-none absolute -bottom-1/3 -right-1/4 w-[80%] h-[60%] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(217,70,239,0.12),transparent_68%)]" />
                <div className="relative grid" style={{ width: size, height: size, gap, gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gridTemplateRows: 'repeat(3, minmax(0, 1fr))' }}>
                    {board.map((v, i) => (
                        <Cell key={i} i={i} v={v} open={!v && canPlay} isWin={!!line?.includes(i)} dim={finished && !!line && !line.includes(i)} star={i === star} onCell={onCell} />
                    ))}
                    {seg && (
                        <svg className="absolute inset-0 pointer-events-none overflow-visible" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                            <motion.line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke={seg.color} strokeOpacity="0.18" strokeWidth={cell * 0.42} strokeLinecap="round" {...draw} />
                            <motion.line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke={seg.color} strokeOpacity="0.35" strokeWidth={cell * 0.24} strokeLinecap="round" {...draw} />
                            <motion.line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke={seg.color} strokeWidth={cell * 0.11} strokeLinecap="round" {...draw} />
                            <motion.line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke="#fff" strokeWidth={cell * 0.045} strokeLinecap="round" {...draw} />
                        </svg>
                    )}
                    {line && line.map((i, k) => {
                        const c = center(i);
                        return <Burst key={`b${i}`} x={c.x} y={c.y} color={COLORS[board[line[0]]]} delay={0.45 + k * 0.08} spread={cell * 0.75} />;
                    })}
                    {line && pop && mid && <Pop x={mid.x} y={mid.y - cell * 0.2} text={pop} color={pop.includes('★') ? '#fde68a' : COLORS[board[line[0]]]} delay={0.6} />}
                </div>
            </div>
        </div>
    );
}

function PlayerChip({ face, mark, score, active, host, mirror, waiting, name }) {
    const color = COLORS[mark];
    return (
        <div className={`relative flex-1 min-w-0 rounded-2xl p-[1.5px] transition-[transform,opacity] duration-300 ${active ? 'scale-[1.03]' : 'opacity-80'}`}
            style={{ background: active ? `linear-gradient(135deg, ${color}, transparent 70%)` : 'rgba(255,255,255,0.12)' }}>
            {active && <span className="ttt-breathe pointer-events-none absolute -inset-1 rounded-[20px]" style={{ boxShadow: `0 0 22px 2px ${color}88` }} />}
            <div className={`relative flex items-center gap-1.5 rounded-[15px] bg-[#0d1236]/95 px-1.5 py-2 ${mirror ? 'flex-row-reverse text-right' : ''}`}>
                <span className="relative shrink-0 w-9 h-9 rounded-full grid place-items-center text-sm font-black text-white border-2 border-white/80 overflow-hidden"
                    style={{ background: `radial-gradient(circle at 32% 28%, #ffffffaa 0%, ${color} 45%, color-mix(in srgb, ${color} 55%, #000) 100%)`, boxShadow: '0 3px 8px rgba(0,0,0,0.5)' }}>
                    {waiting ? '…' : face}
                </span>
                {host && <Crown size={12} className={`absolute top-0.5 ${mirror ? 'right-1' : 'left-1'} text-yellow-300 drop-shadow`} />}
                <div className="min-w-0 flex-1 leading-tight">
                    <div className="text-[13px] font-bold truncate">{name}</div>
                    <div className={`mt-0.5 flex items-center gap-1 ${mirror ? 'justify-end' : ''}`}>
                        <Mark type={mark} animate={false} className="w-3.5 h-3.5" />
                        <span className="text-[11px] uppercase tracking-wider text-slate-300/80">{active ? 'Turn' : 'Score'}</span>
                    </div>
                </div>
                <motion.span key={score} initial={{ scale: 1.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={SPRING}
                    className="shrink-0 font-display font-extrabold text-xl tabular-nums pr-0.5" style={{ color, textShadow: `0 0 12px ${color}99` }}>
                    {score}
                </motion.span>
            </div>
        </div>
    );
}

// Faint marks drifting slowly behind everything (transform-only CSS animation).
const FLOATERS = [
    { t: 'X', x: '6%', y: '14%', s: 54, d: 19, r: -12 },
    { t: 'O', x: '80%', y: '9%', s: 46, d: 23, r: 8 },
    { t: 'O', x: '12%', y: '72%', s: 64, d: 26, r: 0 },
    { t: 'X', x: '84%', y: '62%', s: 50, d: 21, r: 18 },
    { t: 'X', x: '46%', y: '88%', s: 40, d: 24, r: -24 },
    { t: 'O', x: '58%', y: '30%', s: 34, d: 28, r: 0 },
];
const Backdrop = memo(function Backdrop() {
    return (
        <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden style={{ transform: 'translateZ(0)', contain: 'strict' }}>
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,#2a3a8f_0%,#0e1440_52%,#060818_100%)]" />
            <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[140%] h-72 bg-[radial-gradient(ellipse_at_center,rgba(34,211,238,0.16),transparent_65%)]" />
            <div className="absolute bottom-0 inset-x-0 h-64 bg-[radial-gradient(ellipse_at_bottom,rgba(217,70,239,0.14),transparent_70%)]" />
            {FLOATERS.map((f, k) => (
                <span key={k} className="ttt-float absolute" style={{ left: f.x, top: f.y, width: f.s, height: f.s, animationDuration: `${f.d}s`, animationDelay: `-${k * 3}s`, '--r': `${f.r}deg` }}>
                    <svg viewBox="0 0 100 100" className="w-full h-full" style={{ opacity: 0.09 }}>
                        {f.t === 'X'
                            ? <path d="M25 25 L75 75 M75 25 L25 75" stroke={COLORS.X} strokeWidth="12" strokeLinecap="round" />
                            : <circle cx="50" cy="50" r="27" stroke={COLORS.O} strokeWidth="12" fill="none" />}
                    </svg>
                </span>
            ))}
        </div>
    );
});

function Shell({ sub, onBack, right, onHelp, children }) {
    return (
        <div className="relative isolate min-h-screen flex flex-col items-center overflow-x-hidden bg-[#060818] pb-[max(env(safe-area-inset-bottom),10px)] text-white">
            <style>{`
                @keyframes ttt-breathe { 0%,100% { opacity: .35; transform: scale(1); } 50% { opacity: 1; transform: scale(1.02); } }
                .ttt-breathe { animation: ttt-breathe 1.8s ease-in-out infinite; }
                @keyframes ttt-ready { 0%,100% { opacity: .15; } 50% { opacity: .7; } }
                .ttt-ready { animation: ttt-ready 2.2s ease-in-out infinite; will-change: opacity; }
                @keyframes ttt-dot { 0%,80%,100% { opacity: .2; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
                .ttt-dot { display:inline-block; animation: ttt-dot 1.1s ease-in-out infinite; }
                @keyframes ttt-float { 0%,100% { transform: translate3d(0,0,0) rotate(var(--r)); } 50% { transform: translate3d(10px,-22px,0) rotate(calc(var(--r) + 14deg)); } }
                .ttt-float { animation: ttt-float 20s ease-in-out infinite; will-change: transform; }
                @keyframes ttt-star { 0%,100% { transform: scale(.92) rotate(-6deg); opacity: .8; } 50% { transform: scale(1.08) rotate(6deg); opacity: 1; } }
                .ttt-star { animation: ttt-star 2.4s ease-in-out infinite; }
                @keyframes ttt-shine { 0% { transform: translateX(-120%) skewX(-20deg); } 60%,100% { transform: translateX(260%) skewX(-20deg); } }
                .ttt-shine { animation: ttt-shine 3.2s ease-in-out infinite; }
            `}</style>
            <Backdrop />
            <SharedDefs />
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={onBack} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none flex items-center gap-1.5">
                        <span className="bg-gradient-to-r from-cyan-200 via-white to-pink-200 bg-clip-text text-transparent">Tic Tac Toe</span>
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
    const cls = tone === 'go' ? 'text-emerald-300' : tone === 'warn' ? 'text-amber-200' : 'text-slate-300';
    return (
        <div className="h-7 mt-3 flex items-center justify-center">
            <AnimatePresence mode="wait">
                <motion.div key={text} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }} className={`text-sm font-bold ${cls}`}>
                    {text}
                    {dots && <span className="ml-0.5"><span className="ttt-dot">.</span><span className="ttt-dot" style={{ animationDelay: '.15s' }}>.</span><span className="ttt-dot" style={{ animationDelay: '.3s' }}>.</span></span>}
                </motion.div>
            </AnimatePresence>
        </div>
    );
}

// Consistent end card: title, big session score, best streak (crown), Next-Goal nudge, Home + Play again.
function EndCard({ outcome, title, left, right, best, newBest, note, goal, onHome, onAgain, waitText }) {
    const [, text = title, icon] = title.match(/^(.*?)\s*(\p{Extended_Pictographic}\S*)?$/u) || [];
    const grad = outcome === 'win' ? 'from-amber-200 via-yellow-300 to-orange-400' : outcome === 'lose' ? 'from-rose-200 via-pink-300 to-fuchsia-400' : 'from-slate-100 via-sky-200 to-indigo-300';
    const frame = outcome === 'win' ? 'from-amber-200 via-orange-400 to-fuchsia-500' : outcome === 'lose' ? 'from-rose-300 via-fuchsia-500 to-indigo-500' : 'from-sky-200 via-indigo-400 to-fuchsia-400';
    return (
        <motion.div initial={{ opacity: 0, y: 30, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 0.55 }}
            className={`relative w-full max-w-sm rounded-[24px] p-[2px] bg-gradient-to-b ${frame} shadow-[0_18px_40px_-12px_rgba(0,0,0,0.9)]`}>
            <div className="relative overflow-hidden rounded-[22px] bg-gradient-to-b from-[#1f2b6e] to-[#0c1236] px-4 pt-3 pb-4 text-center">
                <span className="ttt-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                <div className="text-[11px] font-black tracking-[0.35em] text-cyan-200/80">{newBest ? 'NEW BEST STREAK' : 'ROUND OVER'}</div>
                <div className="mt-0.5 font-display font-extrabold text-[26px] leading-tight flex items-center justify-center gap-2">
                    <span className={`bg-gradient-to-br ${grad} bg-clip-text text-transparent`}>{text}</span>
                    {icon && <span>{icon}</span>}
                </div>
                <div className="mt-1 flex items-center justify-center gap-4 font-display font-black text-4xl tabular-nums">
                    <span style={{ color: COLORS.X, textShadow: `0 0 16px ${COLORS.X}88` }}>{left}</span>
                    <span className="text-slate-500 text-2xl">–</span>
                    <span style={{ color: COLORS.O, textShadow: `0 0 16px ${COLORS.O}88` }}>{right}</span>
                </div>
                {note && <div className="mt-1 text-[12px] font-bold text-amber-200">{note}</div>}
                {best != null && (
                    <div className="mt-1 flex items-center justify-center gap-1.5 text-[13px] font-bold text-amber-200">
                        <Crown size={15} className="fill-amber-300 text-amber-400" /> Best win streak {best}
                    </div>
                )}
                {goal && (
                    <div className="mt-2 mx-auto max-w-[270px] rounded-xl px-3 py-1.5 bg-amber-300/10 border border-amber-300/25 text-[12px] font-bold text-amber-100 leading-snug">
                        🎯 {goal}
                    </div>
                )}
                <div className="mt-3 flex gap-2">
                    <button onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><House size={17} /> Home</button>
                    {onAgain ? (
                        <button onClick={onAgain} className="flex-[1.5] min-h-[48px] rounded-2xl font-display text-lg font-black text-[#1a1033] bg-gradient-to-b from-cyan-200 to-sky-400 shadow-[0_4px_0_#0369a1] flex items-center justify-center gap-1.5 active:translate-y-[2px] active:shadow-[0_2px_0_#0369a1]">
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

const useBoardSize = () => {
    const calc = () => Math.floor(Math.max(220, Math.min(window.innerWidth - 40, window.innerHeight - 400, 400)));
    const [size, setSize] = useState(calc);
    useEffect(() => {
        const fit = () => setSize(calc());
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, []);
    return size;
};

const randomStar = () => Math.floor(Math.random() * 9);
const starForRound = (code, round) => {
    const s = `${code || 'sv'}:${round}`;
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 9;
};
const PASS_P2 = { name: 'Player 2', avatar: 'a9' };

// ── offline: vs computer OR pass & play 2P ──────────────────────
function TicTacToeLocal({ pass = false }) {
    const { user } = useContext(AppContext);
    const navigate = useNavigate();
    const size = useBoardSize();
    const [howOpen, openHow, closeHow] = useHowTo('sv_seen_tictactoe');
    const [board, setBoard] = useState(EMPTY);
    const [turn, setTurn] = useState('X');
    const [starter, setStarter] = useState('X');
    const [level, setLevel] = useState(() => {
        try { return localStorage.getItem('ttt_cpu_level') || 'hard'; } catch { return 'hard'; }
    });
    const [score, setScore] = useState({ you: 0, cpu: 0, draw: 0 });
    const [star, setStar] = useState(randomStar);
    const [streak, setStreak] = useState(0);
    const [best, setBest] = useState(() => readNum(BEST_KEY));
    const [endInfo, setEndInfo] = useState(null);
    const [vfx, setVfx] = useState(0);
    const ME = 'X', CPU = 'O';

    const p1Name = pass ? (user?.name && user.name !== 'You' ? user.name : 'Player 1') : (user?.name || 'You');
    const p2Name = pass ? 'Player 2' : 'Computer';

    const line = winLineOf(board);
    const full = !board.includes(null);
    const winnerMark = line ? board[line[0]] : null;
    const result = winnerMark ? (pass ? (winnerMark === 'X' ? 'p1' : 'p2') : (winnerMark === ME ? 'win' : 'lose')) : full ? 'draw' : null;

    const timers = useRef([]);
    useEffect(() => () => timers.current.forEach(clearTimeout), []);

    // Place a mark; settle the round (score, streak, rewards, sounds) right here.
    const apply = (i, mark) => {
        const n = [...board];
        n[i] = mark;
        setBoard(n);
        const moveNo = n.filter(Boolean).length - 1;
        tsfx(mark, moveNo);
        if (i === star) timers.current.push(setTimeout(() => tsfx('star', 0, { haptic: false }), 120));
        const w = winLineOf(n);
        const wm = w ? n[w[0]] : null;
        const end = wm ? (pass ? (wm === 'X' ? 'p1' : 'p2') : (wm === ME ? 'win' : 'lose')) : !n.includes(null) ? 'draw' : null;
        if (!end) {
            setTurn(other(mark));
            if (pass || mark === CPU) timers.current.push(setTimeout(() => tsfx('turn', 0, { haptic: false }), 420));
            return;
        }
        if (w) timers.current.push(setTimeout(() => tsfx('line'), 330));
        const starWin = !!w && w.includes(star);
        const pts = starWin ? 2 : 1;
        const key = end === 'draw' ? 'draw' : wm === 'X' ? 'you' : 'cpu';
        setScore(s => ({ ...s, [key]: s[key] + (end === 'draw' ? 1 : pts) }));
        let newBest = false;
        if (!pass) {
            if (end === 'win') {
                const ns = streak + 1;
                setStreak(ns);
                if (ns > best) { setBest(ns); writeNum(BEST_KEY, ns); newBest = true; }
            } else if (end === 'lose') setStreak(0);
            reportGame(end, { bonus: end === 'win' ? (starWin ? 15 : 0) + (level === 'hard' ? 10 : 0) : 0 });
        }
        setEndInfo({ starWin, newBest, pop: end === 'draw' ? null : starWin ? '★ STAR WIN +2' : '+1' });
        timers.current.push(setTimeout(() => {
            if (end === 'win' || end === 'p1' || end === 'p2') { tsfx('win'); setVfx(v => v + 1); }
            else if (end === 'lose') tsfx('lose');
            else tsfx('draw');
        }, end === 'draw' ? 250 : 900));
    };

    // Computer move (waits while the how-to card is open).
    useEffect(() => {
        if (pass || result || turn !== CPU || howOpen) return;
        const t = setTimeout(() => {
            const i = cpuMove(board, CPU, level);
            if (i >= 0) apply(i, CPU);
        }, 480 + Math.random() * 340);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pass, turn, board, result, level, howOpen]);

    const tap = (i) => {
        if (result || board[i] || (!pass && turn !== ME)) return;
        apply(i, pass ? turn : ME);
    };

    const newRound = (nextStarter = other(starter)) => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        setBoard(EMPTY);
        setStarter(nextStarter);
        setTurn(nextStarter);
        setStar(randomStar());
        setEndInfo(null);
        if (pass || nextStarter === ME) tsfx('turn', 0, { haptic: false });
    };

    const setDifficulty = (l) => {
        if (l === level) return;
        setLevel(l);
        try { localStorage.setItem('ttt_cpu_level', l); } catch { /* ignore */ }
        if (board.some(Boolean) && !result) newRound(starter);
    };

    const nextStarter = other(starter);
    const nextStarterName = nextStarter === 'X' ? p1Name : p2Name;
    const status = result ? ''
        : pass ? `${turn === 'X' ? p1Name : p2Name} (${turn}) — tap a square`
            : turn === ME ? 'Your turn — tap a square' : 'Computer is thinking';

    const nextGoal = (() => {
        if (!result) return null;
        if (pass) return `Next round: ${nextStarterName} (${nextStarter}) goes first!`;
        if (result === 'win') {
            if (level === 'easy') {
                if (streak >= 2) return 'On a roll! Try Hard mode!';
                if (endInfo?.newBest) return `New best streak of ${streak}! Try Hard mode!`;
                return best > 1 ? `Beat your best streak of ${best} — or try Hard mode!` : 'Try Hard mode!';
            }
            if (endInfo?.newBest) return `New best streak of ${streak}! Keep it going!`;
            return best > 0 ? `Beat your best streak of ${best}!` : 'Win again to build a streak!';
        }
        if (result === 'draw') {
            if (level === 'hard') return 'Held Hard mode! Can you trap a win next round?';
            return best > 0 ? `Beat your best streak of ${best}!` : 'Try Hard mode!';
        }
        if (best > 0) return `Beat your best streak of ${best}!`;
        return level === 'easy' ? 'Grab the ★ star square and go for the win!' : 'Try Easy mode or block the corner fork!';
    })();

    const endOutcome = pass ? (result === 'draw' ? 'draw' : 'win') : result;
    const endTitle = pass
        ? (result === 'draw' ? "It's a draw" : result === 'p1' ? `${p1Name} wins! 🎉` : `${p2Name} wins! 🎉`)
        : (result === 'win' ? 'You won!' : result === 'lose' ? 'Computer wins' : "It's a draw");
    const vfxMessage = pass ? `${(result === 'p1' ? p1Name : p2Name).toUpperCase()} WINS` : 'VICTORY';

    return (
        <Shell
            onBack={() => navigate('/')}
            onHelp={openHow}
            sub={<div className="mt-1 text-xs text-cyan-100/80 font-semibold">{pass ? 'Pass & Play · offline' : 'You vs Computer'}</div>}
            right={!pass ? (
                <div className="flex p-1 rounded-xl bg-white/10 border border-white/15">
                    {['easy', 'hard'].map(l => (
                        <button key={l} onClick={() => setDifficulty(l)}
                            className={`px-2.5 py-2 rounded-lg text-xs font-bold capitalize transition-colors ${level === l ? (l === 'easy' ? 'bg-gradient-to-br from-emerald-300 to-emerald-600 text-white shadow' : 'bg-gradient-to-br from-fuchsia-400 to-rose-600 text-white shadow') : 'text-slate-300'}`}>
                            {l}
                        </button>
                    ))}
                </div>
            ) : null}
        >
            <HowToCard open={howOpen} onClose={closeHow} extra={pass ? 'Pass & Play: alternate turns on one phone — who goes first swaps every round. Win through the gold ★ star square for 2 points!' : 'Twist: win with a line through the gold ★ star square for a Star Win worth 2 points.'} />
            <VFXOverlay type="victory" trigger={vfx} message={vfxMessage} />
            <div className="w-full max-w-xl px-4 flex items-center gap-2 mb-3">
                <PlayerChip name={p1Name} face={<Face player={user} fallback={pass ? '1' : 'Y'} size={32} />} mark={ME} score={score.you} active={!result && turn === ME} />
                <div className="shrink-0 flex flex-col items-center">
                    <span className="font-display font-extrabold text-xs text-slate-400">VS</span>
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">Draw {score.draw}</span>
                </div>
                <PlayerChip name={p2Name} face={pass ? <Face player={PASS_P2} fallback="2" size={32} /> : <Bot size={18} />} mark={CPU} score={score.cpu} active={!result && turn === CPU} mirror />
            </div>

            <Board board={board} size={size} canPlay={!result && (pass || turn === ME)} onCell={tap} finished={!!result} star={star} pop={endInfo?.pop} />

            {!result && <StatusLine text={status} tone={pass || turn === ME ? 'go' : 'muted'} dots={!pass && turn === CPU} />}

            <div className="w-full max-w-xl px-4 flex flex-col items-center justify-center py-3 min-h-[120px]">
                {result ? (
                    <EndCard
                        outcome={endOutcome}
                        title={endTitle}
                        left={score.you} right={score.cpu}
                        best={!pass && best > 0 ? best : null} newBest={!pass && endInfo?.newBest}
                        note={endInfo?.starWin
                            ? (pass ? `★ Star Win by ${result === 'p1' ? p1Name : p2Name} — double points!` : result === 'win' ? '★ Star Win — double points!' : '★ Computer took the star line')
                            : (!pass && streak > 1 && result === 'win' ? `${streak} wins in a row` : pass && score.draw > 0 ? `Draws ${score.draw}` : null)}
                        goal={nextGoal}
                        onHome={() => navigate('/')} onAgain={() => newRound()}
                    />
                ) : (
                    <div className="flex flex-col items-center gap-1.5">
                        <div className="flex items-center gap-1.5 text-[12px] font-bold text-amber-200">
                            <Star size={14} className="fill-amber-300 text-amber-400" /> Win through the star for double points
                        </div>
                        <div className="text-[11px] text-slate-400 text-center">
                            {pass
                                ? `${starter === 'X' ? p1Name : p2Name} started this round · ${nextStarterName} opens the next`
                                : level === 'hard' ? 'Hard: the computer never makes a mistake. Can you hold a draw?' : 'Easy: the computer slips up sometimes. Go for the win!'}
                        </div>
                        {!pass && streak > 0 && <div className="flex items-center gap-1 text-[11px] font-bold text-orange-300"><Flame size={13} className="fill-orange-400 text-orange-300" /> Win streak {streak} · Best {best}</div>}
                    </div>
                )}
            </div>
        </Shell>
    );
}

// ── online: two players over the server ─────────────────────────
function TicTacToeOnline() {
    const { user, gameState, socket, roomCode, gameType, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const size = useBoardSize();
    const [howOpen, openHow, closeHow] = useHowTo('sv_seen_tictactoe');
    const [copied, setCopied] = useState(false);
    const [vfx, setVfx] = useState(0);
    const [tally, setTally] = useState({});
    const [round, setRound] = useState(1);

    useEffect(() => {
        if (!user || !roomCode || gameType !== 'tictactoe') navigate('/');
    }, [user, roomCode, gameType, navigate]);

    const gs = gameState || {};
    const players = gs.players || [];
    const board = useMemo(() => (Array.isArray(gs.board) && gs.board.length === 9 ? gs.board : EMPTY), [gs.board]);
    const winner = gs.winner || null;
    const finished = gs.status === 'finished' || !!winner;
    const ready = players.length >= 2;
    const isMyTurn = gs.turn === user?.id && !finished;
    const markOf = (id) => (id === gs.hostId ? 'X' : 'O');
    const star = useMemo(() => starForRound(roomCode, round), [roomCode, round]);
    const winLine = winLineOf(board);
    const starWin = !!winner && winner !== 'draw' && !!winLine?.includes(star);

    const latestRef = useRef({ board, star });
    useEffect(() => { latestRef.current = { board, star }; }, [board, star]);

    // Sounds for moves + star square + turn.
    const filled = board.filter(Boolean).length;
    const prevFilled = useRef(filled);
    const prevBoard = useRef(board);
    useEffect(() => {
        const before = prevBoard.current;
        prevBoard.current = board;
        const ts = [];
        if (filled > prevFilled.current) {
            const idx = board.findIndex((v, k) => v && !before[k]);
            tsfx(idx >= 0 ? board[idx] : 'X', filled - 1);
            if (idx === star) ts.push(setTimeout(() => tsfx('star', 0, { haptic: false }), 120));
            if (winLineOf(board)) ts.push(setTimeout(() => tsfx('line'), 330));
            else if (gs.turn === user?.id && !finished) ts.push(setTimeout(() => tsfx('turn', 0, { haptic: false }), 420));
        }
        prevFilled.current = filled;
        return () => ts.forEach(clearTimeout);
    }, [filled, board, star, gs.turn, user?.id, finished]);

    // Round end + rematch reset: session tally, rewards, sounds & round counter.
    const prevWinner = useRef(winner);
    const moveLock = useRef(0);
    useEffect(() => {
        const prev = prevWinner.current;
        prevWinner.current = winner;
        if (!prev && winner) {
            const { board: b, star: s } = latestRef.current;
            const sw = !!winLineOf(b)?.includes(s);
            const res = winner === user?.id ? 'win' : winner === 'draw' ? 'draw' : 'lose';
            reportGame(res, { bonus: res === 'win' && sw ? 15 : 0 });
            const t0 = setTimeout(() => {
                setTally(t => ({ ...t, [winner]: (t[winner] || 0) + 1 }));
            }, 0);
            const t1 = setTimeout(() => {
                if (winner === user?.id) { tsfx('win'); setVfx(v => v + 1); }
                else if (winner === 'draw') tsfx('draw');
                else tsfx('lose');
            }, winner === 'draw' ? 250 : 900);
            return () => { clearTimeout(t0); clearTimeout(t1); };
        }
        if (prev && !winner) {
            const t0 = setTimeout(() => setRound(r => r + 1), 0);
            return () => clearTimeout(t0);
        }
    }, [winner, user?.id]);

    if (!user || !roomCode) return null;

    const leave = () => { setRoomCode(null); setGameType(null); navigate('/'); };
    const copyCode = async () => {
        try { await navigator.clipboard.writeText(roomCode); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
    };
    const handleMove = (i) => {
        const now = Date.now();
        if (!ready || !isMyTurn || board[i] !== null || now - moveLock.current < 350) return;
        moveLock.current = now;
        socket.emit('tictactoeMove', { roomCode, userId: user.id, index: i });
    };

    const p1 = players[0];
    const p2 = players[1];
    const chip = (p, mirror, fallbackMark) => {
        const mark = p ? markOf(p.id) : fallbackMark;
        return (
            <PlayerChip
                key={p?.id || fallbackMark}
                name={p ? (p.id === user.id ? 'You' : p.name) : 'Waiting…'}
                face={<Face player={p} size={32} />}
                mark={mark}
                score={p ? tally[p.id] || 0 : 0}
                active={!!p && ready && !finished && gs.turn === p.id}
                host={p?.id === gs.hostId}
                mirror={mirror}
                waiting={!p}
            />
        );
    };
    const turnName = players.find(p => p.id === gs.turn)?.name || 'Opponent';
    const outcome = winner === 'draw' ? 'draw' : winner === user.id ? 'win' : 'lose';
    const winnerName = players.find(p => p.id === winner)?.name || 'Opponent';
    const isHost = gs.hostId === user.id;
    // End card shows X on the left, O on the right.
    const xp = players.find(p => markOf(p.id) === 'X');
    const op = players.find(p => markOf(p.id) === 'O');
    const onlineGoal = outcome === 'win'
        ? (starWin ? '★ Star Win! Win again to stretch your lead!' : 'Claim the ★ star square next round!')
        : outcome === 'draw' ? 'Deadlocked! Break the tie on the rematch!'
            : 'Take the ★ star square on the rematch!';

    return (
        <Shell
            onBack={leave}
            onHelp={openHow}
            sub={
                <button onClick={copyCode} className="mt-1 inline-flex items-center gap-1.5 text-xs text-cyan-100/90 font-mono tracking-[0.25em]">
                    {roomCode} {copied ? <Check size={12} /> : <Copy size={12} />}
                </button>
            }
            right={<VoiceChat />}
        >
            <HowToCard open={howOpen} onClose={closeHow} extra="Win through the gold ★ star square for a Star Win celebration! The host plays ✕ and starts." />
            <EmojiOverlay />
            <VFXOverlay type="victory" trigger={vfx} message={starWin && outcome === 'win' ? 'STAR WIN!' : 'VICTORY'} />

            <div className="w-full max-w-xl px-4 flex items-center gap-2 mb-3">
                {chip(p1, false, 'X')}
                <div className="shrink-0 flex flex-col items-center">
                    <span className="font-display font-extrabold text-xs text-slate-400">VS</span>
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">Draw {tally.draw || 0}</span>
                </div>
                {chip(p2, true, 'O')}
            </div>

            <Board board={board} size={size} canPlay={ready && isMyTurn} onCell={handleMove} finished={finished} star={star} pop={winner && winner !== 'draw' ? (starWin ? '★ STAR WIN!' : '+1') : null} />

            {!finished && (
                <StatusLine
                    text={!ready ? `Share code ${roomCode} to start` : isMyTurn ? `Your turn — tap a square` : `${turnName}'s turn`}
                    tone={!ready ? 'warn' : isMyTurn ? 'go' : 'muted'}
                />
            )}

            <div className="w-full max-w-xl px-4 flex flex-col items-center justify-center gap-3 py-3 min-h-[120px]">
                {finished ? (
                    <EndCard
                        outcome={outcome}
                        title={outcome === 'win' ? 'You won!' : outcome === 'draw' ? "It's a draw" : `${winnerName} wins`}
                        left={xp ? tally[xp.id] || 0 : 0} right={op ? tally[op.id] || 0 : 0}
                        note={starWin ? `★ Star Win · Draws ${tally.draw || 0}` : `Draws ${tally.draw || 0}`}
                        goal={onlineGoal}
                        onHome={leave}
                        onAgain={isHost ? () => socket.emit('restartGame', { roomCode, userId: user.id }) : null}
                        waitText="Waiting for the host to start the next round…"
                    />
                ) : (
                    <>
                        <div className="flex items-center gap-1.5 text-[12px] font-bold text-amber-200">
                            <Star size={14} className="fill-amber-300 text-amber-400" /> Win through the ★ star for a Star Win!
                        </div>
                        <div className="flex gap-1.5 p-1.5 rounded-2xl bg-white/5 border border-white/10">
                            {EMOJIS.map(e => (
                                <motion.button key={e} whileTap={{ scale: 0.85 }} onClick={() => socket.emit('sendEmoji', { roomCode, userId: user.id, emoji: e })}
                                    className="w-11 h-11 grid place-items-center text-2xl rounded-xl active:bg-white/10" aria-label={`Send ${e}`}>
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

export default function TicTacToe() {
    const { search } = useLocation();
    const mode = new URLSearchParams(search).get('mode');
    if (mode === 'cpu' || mode === 'pass') return <TicTacToeLocal pass={mode === 'pass'} />;
    return <TicTacToeOnline />;
}
