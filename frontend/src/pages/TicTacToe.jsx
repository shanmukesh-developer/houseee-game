import React, { useContext, useEffect, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, Check, RotateCcw, Crown, Bot } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import VFXOverlay from '../components/VFXOverlay';
import { adaptiveSkill } from '../utils/difficulty';
import { playSound } from '../utils/audio';

// ── rules ───────────────────────────────────────────────────────
const LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
];
const EMPTY = Array(9).fill(null);
const EMOJIS = ['😂', '🔥', '😎', '🤯', '👏', '😡'];
const COLORS = { X: '#22d3ee', O: '#ff4fa3' };

const winLineOf = (board) => {
    for (const l of LINES) {
        const [a, b, c] = l;
        if (board[a] && board[a] === board[b] && board[a] === board[c]) return l;
    }
    return null;
};
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const other = (m) => (m === 'X' ? 'O' : 'X');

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
    // Easy: sometimes plays a casual move so you can win.
    if (level === 'easy' && Math.random() < 0.35 - adaptiveSkill('/tictactoe') * 0.23) return pick(empty);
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

const avatarOf = (p, fallback = '?') => (p?.avatar && !/^a\d+$/.test(p.avatar) && p.avatar.length <= 2 ? p.avatar : (p?.name?.[0] || fallback).toUpperCase());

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
            </defs>
        </svg>
    );
}

function Mark({ type, animate = true, className = '' }) {
    const init = animate ? { pathLength: 0 } : false;
    const color = COLORS[type];
    const glow = { filter: `drop-shadow(0 0 6px ${color}99) drop-shadow(0 3px 3px rgba(0,0,0,0.45))` };
    if (type === 'X') {
        return (
            <svg viewBox="0 0 100 100" className={`overflow-visible ${className}`} style={glow}>
                <motion.path d="M27 27 L73 73" stroke="#0e3a63" strokeWidth="16" strokeLinecap="round" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.2, ease: 'easeOut' }} transform="translate(0 2.5)" />
                <motion.path d="M27 27 L73 73" stroke="url(#ttt-gx)" strokeWidth="14" strokeLinecap="round" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.2, ease: 'easeOut' }} />
                <motion.path d="M73 27 L27 73" stroke="#0e3a63" strokeWidth="16" strokeLinecap="round" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.2, delay: 0.18, ease: 'easeOut' }} transform="translate(0 2.5)" />
                <motion.path d="M73 27 L27 73" stroke="url(#ttt-gx)" strokeWidth="14" strokeLinecap="round" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.2, delay: 0.18, ease: 'easeOut' }} />
                <motion.path d="M31 27.5 L62 58.5" stroke="#fff" strokeOpacity="0.55" strokeWidth="3.5" strokeLinecap="round" fill="none" initial={animate ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ delay: 0.38 }} />
                <motion.path d="M69 27.5 L49 47.5" stroke="#fff" strokeOpacity="0.55" strokeWidth="3.5" strokeLinecap="round" fill="none" initial={animate ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ delay: 0.38 }} />
            </svg>
        );
    }
    return (
        <svg viewBox="0 0 100 100" className={`overflow-visible ${className}`} style={glow}>
            <g transform="rotate(-90 50 50)">
                <motion.circle cx="50" cy="52.5" r="25" stroke="#5b0d3a" strokeWidth="15" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.42, ease: 'easeInOut' }} />
                <motion.circle cx="50" cy="50" r="25" stroke="url(#ttt-go)" strokeWidth="13" fill="none" initial={init} animate={{ pathLength: 1 }} transition={{ duration: 0.42, ease: 'easeInOut' }} />
            </g>
            <motion.path d="M29.5 41 A22 22 0 0 1 45 27.8" stroke="#fff" strokeOpacity="0.6" strokeWidth="3.5" strokeLinecap="round" fill="none" initial={animate ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ delay: 0.4 }} />
        </svg>
    );
}

function Board({ board, size, canPlay, onCell, finished }) {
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
    return (
        <div className="relative rounded-[30px] p-[2px] bg-gradient-to-br from-cyan-300/80 via-indigo-400/30 to-fuchsia-400/80 shadow-[0_0_40px_-6px_rgba(34,211,238,0.45),0_24px_50px_-16px_rgba(0,0,0,0.9)]">
            <div className="relative rounded-[28px] bg-[linear-gradient(160deg,rgba(30,41,99,0.92),rgba(10,13,40,0.96))] backdrop-blur-md overflow-hidden" style={{ padding: pad }}>
                <span className="pointer-events-none absolute -top-1/3 -left-1/4 w-[90%] h-[70%] rounded-full bg-white/[0.07] blur-2xl" />
                <div className="relative grid" style={{ width: size, height: size, gap, gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gridTemplateRows: 'repeat(3, minmax(0, 1fr))' }}>
                    {board.map((v, i) => {
                        const isWin = line?.includes(i);
                        const open = !v && canPlay;
                        return (
                            <motion.button
                                key={i}
                                type="button"
                                data-fx="off"
                                onClick={() => onCell(i)}
                                disabled={!open}
                                whileTap={open ? { scale: 0.92 } : undefined}
                                className={`relative grid place-items-center rounded-[18px] border transition-colors duration-300 ${isWin ? 'bg-white/[0.14] border-white/40' : 'bg-white/[0.05] border-white/10'} shadow-[inset_0_1px_0_rgba(255,255,255,0.12),inset_0_-10px_18px_rgba(0,0,0,0.35)]`}
                                aria-label={v ? `Square ${i + 1}: ${v}` : `Square ${i + 1}: empty`}
                            >
                                {open && <span className="ttt-ready absolute inset-1.5 rounded-[14px] border border-cyan-200/20" />}
                                {v && (
                                    <motion.div
                                        className="w-[74%] h-[74%]"
                                        animate={isWin ? { scale: [1, 1.12, 1] } : { scale: 1, opacity: finished && line && !isWin ? 0.35 : 1 }}
                                        transition={isWin ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut', delay: 0.8 } : { duration: 0.4 }}
                                    >
                                        <Mark type={v} className="w-full h-full" />
                                    </motion.div>
                                )}
                            </motion.button>
                        );
                    })}
                    {seg && (
                        <svg className="absolute inset-0 pointer-events-none overflow-visible" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                            <motion.line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke={seg.color} strokeOpacity="0.55" strokeWidth={cell * 0.2} strokeLinecap="round"
                                style={{ filter: 'blur(6px)' }} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.4, ease: 'easeOut' }} />
                            <motion.line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke={seg.color} strokeWidth={cell * 0.11} strokeLinecap="round"
                                initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.4, ease: 'easeOut' }} />
                            <motion.line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke="#fff" strokeWidth={cell * 0.045} strokeLinecap="round"
                                initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.4, ease: 'easeOut' }} />
                        </svg>
                    )}
                </div>
            </div>
        </div>
    );
}

function PlayerChip({ name, avatar, mark, score, active, host, mirror, waiting }) {
    const color = COLORS[mark];
    return (
        <div className={`relative flex-1 min-w-0 rounded-2xl p-[1.5px] transition-transform duration-300 ${active ? 'scale-[1.03]' : 'opacity-80'}`}
            style={{ background: active ? `linear-gradient(135deg, ${color}, transparent 70%)` : 'rgba(255,255,255,0.12)' }}>
            {active && <span className="ttt-breathe pointer-events-none absolute -inset-1 rounded-[20px]" style={{ boxShadow: `0 0 22px 2px ${color}88` }} />}
            <div className={`relative flex items-center gap-1.5 rounded-[15px] bg-[#0d1236]/95 px-1.5 py-2 ${mirror ? 'flex-row-reverse text-right' : ''}`}>
                <span className="relative shrink-0 w-8 h-8 rounded-full grid place-items-center text-sm font-black text-white border-2 border-white/80"
                    style={{ background: `radial-gradient(circle at 32% 28%, #ffffffaa 0%, ${color} 45%, color-mix(in srgb, ${color} 55%, #000) 100%)`, boxShadow: '0 3px 8px rgba(0,0,0,0.5)' }}>
                    {waiting ? '…' : avatar}
                    {host && <Crown size={12} className="absolute -top-2 -right-1 text-yellow-300 drop-shadow" />}
                </span>
                <div className="min-w-0 flex-1 leading-tight">
                    <div className="text-[13px] font-bold truncate">{name}</div>
                    <div className={`mt-0.5 flex items-center gap-1 ${mirror ? 'justify-end' : ''}`}>
                        <Mark type={mark} animate={false} className="w-3.5 h-3.5" />
                        <span className="text-[10px] uppercase tracking-wider text-slate-300/80">{active ? 'Turn' : 'Wins'}</span>
                    </div>
                </div>
                <motion.span key={score} initial={{ scale: 1.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                    className="shrink-0 font-display font-extrabold text-xl tabular-nums pr-0.5" style={{ color, textShadow: `0 0 12px ${color}99` }}>
                    {score}
                </motion.span>
            </div>
        </div>
    );
}

function Shell({ sub, onBack, right, children }) {
    return (
        <div className="min-h-screen flex flex-col items-center overflow-x-hidden bg-[radial-gradient(ellipse_at_top,#23307a_0%,#0e1440_52%,#060818_100%)] pb-[max(env(safe-area-inset-bottom),10px)] text-white">
            <style>{`
                @keyframes ttt-breathe { 0%,100% { opacity: .35; transform: scale(1); } 50% { opacity: 1; transform: scale(1.02); } }
                .ttt-breathe { animation: ttt-breathe 1.8s ease-in-out infinite; }
                @keyframes ttt-ready { 0%,100% { opacity: .15; } 50% { opacity: .7; } }
                .ttt-ready { animation: ttt-ready 2.2s ease-in-out infinite; }
                @keyframes ttt-dot { 0%,80%,100% { opacity: .2; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
                .ttt-dot { display:inline-block; animation: ttt-dot 1.1s ease-in-out infinite; }
            `}</style>
            <SharedDefs />
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={onBack} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none flex items-center gap-1.5">
                        Tic Tac Toe
                    </div>
                    {sub}
                </div>
                {right}
            </header>
            {children}
        </div>
    );
}

function StatusLine({ text, tone = 'muted', dots }) {
    const cls = tone === 'go' ? 'text-emerald-300' : tone === 'warn' ? 'text-amber-200' : 'text-slate-300';
    return (
        <div className="h-7 mt-3 flex items-center justify-center">
            <AnimatePresence mode="wait">
                <motion.div key={text} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} className={`text-sm font-bold ${cls}`}>
                    {text}
                    {dots && <span className="ml-0.5"><span className="ttt-dot">.</span><span className="ttt-dot" style={{ animationDelay: '.15s' }}>.</span><span className="ttt-dot" style={{ animationDelay: '.3s' }}>.</span></span>}
                </motion.div>
            </AnimatePresence>
        </div>
    );
}

function ResultCard({ outcome, title, children }) {
    // Keep the emoji out of the gradient text so it shows in its own colours.
    const [, text = title, icon] = title.match(/^(.*?)\s*(\p{Extended_Pictographic}\S*)?$/u) || [];
    const grad = outcome === 'win' ? 'from-amber-200 via-yellow-300 to-orange-400' : outcome === 'lose' ? 'from-rose-200 via-pink-300 to-fuchsia-400' : 'from-slate-100 via-sky-200 to-indigo-300';
    return (
        <motion.div initial={{ opacity: 0, y: 16, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.5 }}
            className="w-full flex flex-col items-center gap-3">
            <div className="font-display font-extrabold text-3xl text-center flex items-center justify-center gap-2">
                <span className={`bg-gradient-to-br ${grad} bg-clip-text text-transparent drop-shadow-[0_2px_12px_rgba(0,0,0,0.5)]`}>{text}</span>
                {icon && <span>{icon}</span>}
            </div>
            {children}
        </motion.div>
    );
}

const useBoardSize = () => {
    const calc = () => Math.floor(Math.max(220, Math.min(window.innerWidth - 40, window.innerHeight - 390, 400)));
    const [size, setSize] = useState(calc);
    useEffect(() => {
        const fit = () => setSize(calc());
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, []);
    return size;
};

// ── offline: you vs computer ────────────────────────────────────
function TicTacToeCpu() {
    const { user } = useContext(AppContext);
    const navigate = useNavigate();
    const size = useBoardSize();
    const [board, setBoard] = useState(EMPTY);
    const [turn, setTurn] = useState('X');
    const [starter, setStarter] = useState('X');
    const [level, setLevel] = useState(() => {
        try { return localStorage.getItem('ttt_cpu_level') || 'hard'; } catch { return 'hard'; }
    });
    const [score, setScore] = useState({ you: 0, cpu: 0, draw: 0 });
    const [vfx, setVfx] = useState(0);
    const ME = 'X', CPU = 'O';

    const line = winLineOf(board);
    const full = !board.includes(null);
    const result = line ? (board[line[0]] === ME ? 'win' : 'lose') : full ? 'draw' : null;

    const timers = useRef([]);
    useEffect(() => () => timers.current.forEach(clearTimeout), []);

    // Place a mark; settle the round (score + sounds) right here.
    const apply = (i, mark) => {
        const n = [...board];
        n[i] = mark;
        setBoard(n);
        playSound('place');
        const w = winLineOf(n);
        const end = w ? (n[w[0]] === ME ? 'win' : 'lose') : !n.includes(null) ? 'draw' : null;
        if (!end) { setTurn(other(mark)); return; }
        const key = end === 'win' ? 'you' : end === 'lose' ? 'cpu' : 'draw';
        setScore(s => ({ ...s, [key]: s[key] + 1 }));
        timers.current.push(setTimeout(() => {
            if (end === 'win') { playSound('win'); setVfx(v => v + 1); } else if (end === 'lose') playSound('lose'); else playSound('pop');
        }, 650));
    };

    // Computer move.
    useEffect(() => {
        if (result || turn !== CPU) return;
        const t = setTimeout(() => {
            const i = cpuMove(board, CPU, level);
            if (i >= 0) apply(i, CPU);
        }, 520 + Math.random() * 380);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [turn, board, result, level]);

    const tap = (i) => {
        if (result || turn !== ME || board[i]) return;
        apply(i, ME);
    };

    const newRound = (nextStarter = other(starter)) => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        setBoard(EMPTY);
        setStarter(nextStarter);
        setTurn(nextStarter);
        if (nextStarter === ME) playSound('turn', { haptic: false });
    };

    const setDifficulty = (l) => {
        if (l === level) return;
        setLevel(l);
        try { localStorage.setItem('ttt_cpu_level', l); } catch { /* ignore */ }
        if (board.some(Boolean) && !result) newRound(starter);
    };

    const myName = user?.name || 'You';
    const status = result ? '' : turn === ME ? 'Your turn — tap a square' : 'Computer is thinking';

    return (
        <Shell
            onBack={() => navigate('/')}
            sub={<div className="mt-1 text-xs text-cyan-100/80 font-semibold">You vs Computer 🤖</div>}
            right={
                <div className="flex p-1 rounded-xl bg-white/10 border border-white/15">
                    {['easy', 'hard'].map(l => (
                        <button key={l} onClick={() => setDifficulty(l)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition-all ${level === l ? (l === 'easy' ? 'bg-gradient-to-br from-emerald-300 to-emerald-600 text-white shadow' : 'bg-gradient-to-br from-fuchsia-400 to-rose-600 text-white shadow') : 'text-slate-300'}`}>
                            {l}
                        </button>
                    ))}
                </div>
            }
        >
            <VFXOverlay type="victory" trigger={vfx} message="VICTORY" />
            <div className="w-full max-w-xl px-4 flex items-center gap-2 mb-3">
                <PlayerChip name={myName} avatar={avatarOf(user, 'Y')} mark={ME} score={score.you} active={!result && turn === ME} />
                <div className="shrink-0 flex flex-col items-center">
                    <span className="font-display font-extrabold text-xs text-slate-400">VS</span>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap">Draw {score.draw}</span>
                </div>
                <PlayerChip name="Computer" avatar={<Bot size={18} />} mark={CPU} score={score.cpu} active={!result && turn === CPU} mirror />
            </div>

            <Board board={board} size={size} canPlay={!result && turn === ME} onCell={tap} finished={!!result} />

            {!result && <StatusLine text={status} tone={turn === ME ? 'go' : 'muted'} dots={turn === CPU} />}

            <div className="flex-1 w-full max-w-xl px-4 flex flex-col items-center justify-center py-3 min-h-[120px]">
                {result ? (
                    <ResultCard outcome={result} title={result === 'win' ? 'You won! 🎉' : result === 'lose' ? 'Computer wins 🤖' : "It's a draw 🤝"}>
                        <button onClick={() => newRound()} className="btn-primary min-w-[200px]" style={{ background: 'linear-gradient(135deg,#22d3ee,#6366f1 55%,#d946ef)' }}>
                            <RotateCcw size={18} /> Play again
                        </button>
                    </ResultCard>
                ) : (
                    <div className="text-[11px] text-slate-400 text-center">
                        {level === 'hard' ? 'Hard: the computer never makes a mistake. Can you hold a draw?' : 'Easy: the computer slips up sometimes. Go for the win!'}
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
    const [copied, setCopied] = useState(false);
    const [vfx, setVfx] = useState(0);
    const [tally, setTally] = useState({});

    useEffect(() => {
        if (!user || !roomCode || gameType !== 'tictactoe') navigate('/');
    }, [user, roomCode, gameType, navigate]);

    const gs = gameState || {};
    const players = gs.players || [];
    const board = Array.isArray(gs.board) && gs.board.length === 9 ? gs.board : EMPTY;
    const winner = gs.winner || null;
    const finished = gs.status === 'finished' || !!winner;
    const ready = players.length >= 2;
    const isMyTurn = gs.turn === user?.id && !finished;
    const markOf = (id) => (id === gs.hostId ? 'X' : 'O');

    // Sounds for moves + turn.
    const filled = board.filter(Boolean).length;
    const prevFilled = useRef(filled);
    useEffect(() => {
        if (filled > prevFilled.current) {
            playSound('place');
            if (gs.turn === user?.id && !finished) {
                const t = setTimeout(() => playSound('turn', { haptic: false }), 380);
                prevFilled.current = filled;
                return () => clearTimeout(t);
            }
        }
        prevFilled.current = filled;
    }, [filled, gs.turn, user?.id, finished]);

    // Round end: session tally (derived while rendering), then sounds + confetti.
    const [seenWinner, setSeenWinner] = useState(winner);
    if (seenWinner !== winner) {
        setSeenWinner(winner);
        if (!seenWinner && winner) setTally(t => ({ ...t, [winner]: (t[winner] || 0) + 1 }));
    }
    const prevWinner = useRef(winner);
    useEffect(() => {
        if (!prevWinner.current && winner) {
            const t = setTimeout(() => {
                if (winner === user?.id) { playSound('win'); setVfx(v => v + 1); } else if (winner === 'draw') playSound('pop'); else playSound('lose');
            }, 650);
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
                avatar={avatarOf(p)}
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

    return (
        <Shell
            onBack={leave}
            sub={
                <button onClick={copyCode} className="mt-1 inline-flex items-center gap-1.5 text-xs text-cyan-100/90 font-mono tracking-[0.25em]">
                    {roomCode} {copied ? <Check size={12} /> : <Copy size={12} />}
                </button>
            }
            right={<VoiceChat />}
        >
            <EmojiOverlay />
            <VFXOverlay type="victory" trigger={vfx} message="VICTORY" />

            <div className="w-full max-w-xl px-4 flex items-center gap-2 mb-3">
                {chip(p1, false, 'X')}
                <div className="shrink-0 flex flex-col items-center">
                    <span className="font-display font-extrabold text-xs text-slate-400">VS</span>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap">Draw {tally.draw || 0}</span>
                </div>
                {chip(p2, true, 'O')}
            </div>

            <Board board={board} size={size} canPlay={ready && isMyTurn} onCell={handleMove} finished={finished} />

            {!finished && (
                <StatusLine
                    text={!ready ? `Share code ${roomCode} to start` : isMyTurn ? `Your turn — tap a square` : `${turnName}'s turn`}
                    tone={!ready ? 'warn' : isMyTurn ? 'go' : 'muted'}
                />
            )}

            <div className="flex-1 w-full max-w-xl px-4 flex flex-col items-center justify-center gap-3 py-3 min-h-[120px]">
                {finished ? (
                    <ResultCard outcome={outcome} title={outcome === 'win' ? 'You won! 🎉' : outcome === 'draw' ? "It's a draw 🤝" : `${winnerName} wins`}>
                        {isHost ? (
                            <button onClick={() => socket.emit('restartGame', { roomCode, userId: user.id })} className="btn-primary min-w-[200px]" style={{ background: 'linear-gradient(135deg,#22d3ee,#6366f1 55%,#d946ef)' }}>
                                <RotateCcw size={18} /> Play again
                            </button>
                        ) : (
                            <div className="text-sm text-slate-300 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10">Waiting for the host to start the next round…</div>
                        )}
                    </ResultCard>
                ) : (
                    <div className="flex gap-1.5 p-1.5 rounded-2xl bg-white/5 border border-white/10">
                        {EMOJIS.map(e => (
                            <motion.button key={e} whileTap={{ scale: 0.85 }} onClick={() => socket.emit('sendEmoji', { roomCode, userId: user.id, emoji: e })}
                                className="w-10 h-10 grid place-items-center text-2xl rounded-xl active:bg-white/10" aria-label={`Send ${e}`}>
                                {e}
                            </motion.button>
                        ))}
                    </div>
                )}
            </div>
        </Shell>
    );
}

export default function TicTacToe() {
    const { search } = useLocation();
    const cpu = new URLSearchParams(search).get('mode') === 'cpu';
    return cpu ? <TicTacToeCpu /> : <TicTacToeOnline />;
}
