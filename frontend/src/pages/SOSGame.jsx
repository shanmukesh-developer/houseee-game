import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, Check, RotateCcw, Crown, Bot, ZoomIn, ZoomOut } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import VFXOverlay from '../components/VFXOverlay';
import { adaptiveSkill } from '../utils/difficulty';
import { playSound } from '../utils/audio';

// ── rules (same as the server: an SOS scores and you go again) ──
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const CPU_N = 6;
const EMOJIS = ['😂', '🔥', '😎', '🤯', '👏', '😡'];
const P_COLORS = ['#38bdf8', '#4ade80'];
const NEUTRAL = '#fde68a';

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

const avatarOf = (p, fallback = '?') => (p?.avatar && !/^a\d+$/.test(p.avatar) && p.avatar.length <= 2 ? p.avatar : (p?.name?.[0] || fallback).toUpperCase());

// ── art ─────────────────────────────────────────────────────────
const TILE = {
    S: { top: '#ffb3c0', mid: '#ff4d6d', bot: '#b4123a' },
    O: { top: '#fff1b8', mid: '#fbbf24', bot: '#c2700a' },
};

function LetterTile({ letter, size, fresh, dim, style }) {
    const t = TILE[letter];
    return (
        <motion.div
            initial={fresh ? { scale: 0.3, opacity: 0, y: -size * 0.3 } : false}
            animate={{ scale: 1, opacity: dim ? 0.55 : 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 22 }}
            className="relative w-full h-full grid place-items-center font-display font-black text-white select-none"
            style={{
                borderRadius: Math.max(3, size * 0.22),
                fontSize: Math.max(10, size * 0.6),
                lineHeight: 1,
                background: `linear-gradient(180deg, ${t.top} 0%, ${t.mid} 48%, ${t.bot} 100%)`,
                boxShadow: `inset 0 -${Math.max(2, size * 0.08)}px 0 rgba(0,0,0,0.25), 0 ${Math.max(1, size * 0.06)}px ${Math.max(2, size * 0.12)}px rgba(0,0,0,0.5)`,
                textShadow: '0 1px 2px rgba(0,0,0,0.45)',
                ...style,
            }}
        >
            <span className="pointer-events-none absolute left-[12%] top-[8%] w-[55%] h-[32%] rounded-[50%] bg-white/45 blur-[0.5px]" />
            <span className="relative">{letter}</span>
        </motion.div>
    );
}

function SOSBoard({ board, n, size, lines, last, canPlay, onCell, finished }) {
    const gap = n > 8 ? Math.max(1, Math.round(size / 220)) : Math.round(size * 0.018);
    const cell = (size - gap * (n - 1)) / n;
    const pad = n > 8 ? 5 : 10;
    const center = (i) => ({ x: (i % n) * (cell + gap) + cell / 2, y: Math.floor(i / n) * (cell + gap) + cell / 2 });
    const inLine = useMemo(() => {
        const s = new Set();
        lines.forEach(l => { s.add(l.t[0]); s.add(l.t[1]); s.add(l.t[2]); });
        return s;
    }, [lines]);
    return (
        <div className="relative rounded-[24px] p-[2px] bg-gradient-to-br from-rose-300/80 via-fuchsia-500/30 to-amber-300/80 shadow-[0_0_40px_-8px_rgba(255,77,109,0.45),0_24px_50px_-16px_rgba(0,0,0,0.9)] shrink-0">
            <div className="relative rounded-[22px] bg-[linear-gradient(160deg,rgba(66,20,58,0.94),rgba(22,8,28,0.97))] overflow-hidden" style={{ padding: pad }}>
                <span className="pointer-events-none absolute -top-1/3 -left-1/4 w-[90%] h-[70%] rounded-full bg-white/[0.06] blur-2xl" />
                <div className="relative grid" style={{ width: size, height: size, gap, gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${n}, minmax(0, 1fr))` }}>
                    {board.map((v, i) => {
                        const open = !v && canPlay;
                        return (
                            <button
                                key={i}
                                type="button"
                                data-fx="off"
                                onClick={() => onCell(i)}
                                disabled={!open}
                                className={`relative p-0 ${v ? '' : 'bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_0_-4px_8px_rgba(0,0,0,0.3)]'} ${open ? 'active:bg-white/20' : ''}`}
                                style={{ borderRadius: Math.max(3, cell * 0.22), width: cell, height: cell }}
                                aria-label={v ? `Cell ${i + 1}: ${v}` : `Cell ${i + 1}: empty`}
                            >
                                {v && <LetterTile letter={v} size={cell} fresh={i === last} dim={finished && !inLine.has(i)} />}
                                {v && i === last && !finished && (
                                    <span className="sos-ring pointer-events-none absolute -inset-[2px] border-2 border-white/90" style={{ borderRadius: Math.max(4, cell * 0.26) }} />
                                )}
                            </button>
                        );
                    })}
                    <svg className="absolute inset-0 pointer-events-none overflow-visible" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                        {lines.map(l => {
                            const a = center(l.t[0]);
                            const c = center(l.t[2]);
                            const dx = (c.x - a.x) * 0.1, dy = (c.y - a.y) * 0.1;
                            const p = { x1: a.x - dx, y1: a.y - dy, x2: c.x + dx, y2: c.y + dy };
                            const anim = l.fresh ? { initial: { pathLength: 0 }, animate: { pathLength: 1 }, transition: { duration: 0.45, delay: 0.15, ease: 'easeOut' } } : { initial: false };
                            return (
                                <g key={l.key}>
                                    <motion.line {...p} {...anim} stroke={l.color} strokeOpacity={lines.length > 6 ? 0.25 : 0.5} strokeWidth={cell * 0.42} strokeLinecap="round" style={{ filter: `blur(${Math.max(2, cell * 0.12)}px)` }} />
                                    <motion.line {...p} {...anim} stroke={l.color} strokeWidth={Math.max(3, cell * 0.2)} strokeLinecap="round" />
                                    <motion.line {...p} {...anim} stroke="#fff" strokeOpacity="0.9" strokeWidth={Math.max(1.2, cell * 0.07)} strokeLinecap="round" />
                                </g>
                            );
                        })}
                    </svg>
                </div>
            </div>
        </div>
    );
}

function PlayerChip({ name, avatar, color, score, rounds, active, host, mirror, waiting }) {
    return (
        <div className={`relative flex-1 min-w-0 rounded-2xl p-[1.5px] transition-transform duration-300 ${active ? 'scale-[1.03]' : 'opacity-80'}`}
            style={{ background: active ? `linear-gradient(135deg, ${color}, transparent 70%)` : 'rgba(255,255,255,0.12)' }}>
            {active && <span className="sos-breathe pointer-events-none absolute -inset-1 rounded-[20px]" style={{ boxShadow: `0 0 22px 2px ${color}88` }} />}
            <div className={`relative flex items-center gap-1.5 rounded-[15px] bg-[#1c0a20]/95 px-1.5 py-2 ${mirror ? 'flex-row-reverse text-right' : ''}`}>
                <span className="relative shrink-0 w-8 h-8 rounded-full grid place-items-center text-sm font-black text-white border-2 border-white/80"
                    style={{ background: `radial-gradient(circle at 32% 28%, #ffffffaa 0%, ${color} 45%, color-mix(in srgb, ${color} 55%, #000) 100%)`, boxShadow: '0 3px 8px rgba(0,0,0,0.5)' }}>
                    {waiting ? '…' : avatar}
                    {host && <Crown size={12} className="absolute -top-2 -right-1 text-yellow-300 drop-shadow" />}
                </span>
                <div className="min-w-0 flex-1 leading-tight">
                    <div className="text-[13px] font-bold truncate">{name}</div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-wider text-slate-300/80 truncate">{active ? 'Turn' : `Rounds ${rounds}`}</div>
                </div>
                <motion.span key={score} initial={{ scale: 1.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
                    className="shrink-0 font-display font-extrabold text-xl tabular-nums pr-0.5" style={{ color, textShadow: `0 0 12px ${color}99` }}>
                    {score}
                </motion.span>
            </div>
        </div>
    );
}

function Shell({ sub, onBack, right, children }) {
    return (
        <div className="min-h-screen flex flex-col items-center overflow-x-hidden bg-[radial-gradient(ellipse_at_top,#5a1d48_0%,#2a0c2c_52%,#0f0512_100%)] pb-[max(env(safe-area-inset-bottom),10px)] text-white">
            <style>{`
                @keyframes sos-breathe { 0%,100% { opacity: .35; transform: scale(1); } 50% { opacity: 1; transform: scale(1.02); } }
                .sos-breathe { animation: sos-breathe 1.8s ease-in-out infinite; }
                @keyframes sos-ring { 0%,100% { opacity: .9; } 50% { opacity: .3; } }
                .sos-ring { animation: sos-ring 1.6s ease-in-out infinite; }
                @keyframes sos-dot { 0%,80%,100% { opacity: .2; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
                .sos-dot { display:inline-block; animation: sos-dot 1.1s ease-in-out infinite; }
            `}</style>
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={onBack} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">S·O·S</div>
                    {sub}
                </div>
                {right}
            </header>
            {children}
        </div>
    );
}

function StatusLine({ text, tone = 'muted', dots }) {
    const cls = tone === 'go' ? 'text-emerald-300' : tone === 'hot' ? 'text-amber-300' : tone === 'warn' ? 'text-amber-200' : 'text-slate-300';
    return (
        <div className="h-7 mt-2 flex items-center justify-center">
            <AnimatePresence mode="wait">
                <motion.div key={text} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} className={`text-sm font-bold ${cls}`}>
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
                    <motion.button key={L} onClick={() => onChange(L)} whileTap={{ scale: 0.9 }}
                        animate={{ y: on ? -4 : 0, scale: on ? 1.06 : 1 }}
                        className="relative flex flex-col items-center gap-1" aria-pressed={on} aria-label={`Use letter ${L}`}>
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

function ResultCard({ outcome, title, children }) {
    // Keep the emoji out of the gradient text so it shows in its own colours.
    const [, text = title, icon] = title.match(/^(.*?)\s*(\p{Extended_Pictographic}\S*)?$/u) || [];
    const grad = outcome === 'win' ? 'from-amber-200 via-yellow-300 to-orange-400' : outcome === 'lose' ? 'from-rose-200 via-pink-300 to-fuchsia-400' : 'from-slate-100 via-sky-200 to-indigo-300';
    return (
        <motion.div initial={{ opacity: 0, y: 16, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.4 }}
            className="w-full flex flex-col items-center gap-3">
            <div className="font-display font-extrabold text-3xl text-center flex items-center justify-center gap-2">
                <span className={`bg-gradient-to-br ${grad} bg-clip-text text-transparent drop-shadow-[0_2px_12px_rgba(0,0,0,0.5)]`}>{text}</span>
                {icon && <span>{icon}</span>}
            </div>
            {children}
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
    const size = useFitSize(420);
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
    const [streak, setStreak] = useState(null); // who just scored
    const [vfx, setVfx] = useState(0);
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
        setBoard(b);
        setLast(i);
        setLines(ls => [...ls.map(l => ({ ...l, fresh: false })), ...made.map(t => ({ t, key: keyOf(t), color, fresh: true }))]);
        const np = { ...points, [who]: points[who] + gained };
        if (gained) setPoints(np);
        playSound(gained ? 'combo' : 'place', { shakeScreen: false });
        setStreak(gained ? who : null);
        if (b.includes(null)) {
            if (!gained) setTurn(who === 'me' ? 'cpu' : 'me');
            return;
        }
        const end = np.me > np.cpu ? 'win' : np.me < np.cpu ? 'lose' : 'draw';
        const key = end === 'win' ? 'me' : end === 'lose' ? 'cpu' : 'draw';
        setRounds(r => ({ ...r, [key]: r[key] + 1 }));
        timers.current.push(setTimeout(() => {
            if (end === 'win') { playSound('win'); setVfx(v => v + 1); } else if (end === 'lose') playSound('lose'); else playSound('pop');
        }, 600));
    };

    useEffect(() => {
        if (result || turn !== 'cpu') return;
        const t = setTimeout(() => {
            const m = sosCpuMove(board, n);
            if (m) apply(m.i, m.L, 'cpu');
        }, 600 + Math.random() * 400);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [turn, board, result]);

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
        setStreak(null);
        setStarter(next);
        setTurn(next);
        if (next === 'me') playSound('turn', { haptic: false });
    };

    const status = turn === 'me'
        ? (streak === 'me' ? `SOS! Go again — place ${letter}` : `Your turn — tap a square to place ${letter}`)
        : (streak === 'cpu' ? 'Computer scored — going again' : 'Computer is thinking');

    return (
        <Shell onBack={() => navigate('/')} sub={<div className="mt-1 text-xs text-rose-100/80 font-semibold">You vs Computer 🤖</div>}
            right={<div className="text-[11px] text-right text-slate-300 leading-tight">Rounds<br /><b className="text-white">{rounds.me}</b> – <b className="text-white">{rounds.cpu}</b></div>}>
            <VFXOverlay type="victory" trigger={vfx} message="VICTORY" />
            <div className="w-full max-w-xl px-4 flex items-center gap-2 mb-3">
                <PlayerChip name={user?.name || 'You'} avatar={avatarOf(user, 'Y')} color={P_COLORS[0]} score={points.me} rounds={rounds.me} active={!result && turn === 'me'} />
                <div className="shrink-0 flex flex-col items-center">
                    <span className="font-display font-extrabold text-xs text-slate-400">VS</span>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap">Draw {rounds.draw}</span>
                </div>
                <PlayerChip name="Computer" avatar={<Bot size={18} />} color={P_COLORS[1]} score={points.cpu} rounds={rounds.cpu} active={!result && turn === 'cpu'} mirror />
            </div>

            <SOSBoard board={board} n={n} size={size} lines={lines} last={last} canPlay={!result && turn === 'me'} onCell={tap} finished={!!result} />

            {!result && <StatusLine text={status} tone={streak ? 'hot' : turn === 'me' ? 'go' : 'muted'} dots={turn === 'cpu'} />}

            <div className="flex-1 w-full max-w-xl px-4 flex flex-col items-center justify-center gap-3 py-3 min-h-[130px]">
                {result ? (
                    <ResultCard outcome={result} title={result === 'win' ? 'You won! 🎉' : result === 'lose' ? 'Computer wins 🤖' : "It's a draw 🤝"}>
                        <div className="font-display font-extrabold text-xl tabular-nums">
                            <span style={{ color: P_COLORS[0] }}>{points.me}</span><span className="text-slate-500 mx-3">–</span><span style={{ color: P_COLORS[1] }}>{points.cpu}</span>
                        </div>
                        <button onClick={newRound} className="btn-primary min-w-[200px]" style={PLAY_BTN}><RotateCcw size={18} /> Play again</button>
                    </ResultCard>
                ) : (
                    <LetterPicker value={letter} onChange={setLetter} disabled={turn !== 'me'} />
                )}
            </div>
        </Shell>
    );
}

// ── online: two players over the server ─────────────────────────
function SOSOnline() {
    const { user, gameState, socket, roomCode, gameType, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const fit = useFitSize(470);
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
    const [track, setTrack] = useState(() => ({ board, turn: gs.turn, owners: {}, last: null, seq: 0, scored: 0, mover: null }));
    if (track.board !== board) {
        const added = [];
        board.forEach((v, i) => { if (v && !track.board[i]) added.push(i); });
        const owners = board.some(Boolean) ? { ...track.owners } : {};
        let scored = 0, last = null;
        if (added.length === 1) {
            last = added[0];
            const made = sosAt(board, n, last);
            scored = made.length;
            made.forEach(t => { owners[keyOf(t)] = { id: track.turn, seq: track.seq + 1 }; });
        }
        setTrack({ board, turn: gs.turn, owners, last, seq: added.length ? track.seq + 1 : track.seq, scored, mover: added.length === 1 ? track.turn : null });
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

    // Sounds for every move + your turn.
    const lastSeq = useRef(track.seq);
    useEffect(() => {
        if (track.seq <= lastSeq.current) return;
        lastSeq.current = track.seq;
        playSound(track.scored ? 'combo' : 'place', { shakeScreen: false });
        if (!track.scored && gs.turn === user?.id && !finished) {
            const t = setTimeout(() => playSound('turn', { haptic: false }), 380);
            return () => clearTimeout(t);
        }
    }, [track.seq, track.scored, gs.turn, user?.id, finished]);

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
            }, 600);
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
            avatar={avatarOf(p)}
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

    return (
        <Shell
            onBack={leave}
            sub={
                <button onClick={copyCode} className="mt-1 inline-flex items-center gap-1.5 text-xs text-rose-100/90 font-mono tracking-[0.25em]">
                    {roomCode} {copied ? <Check size={12} /> : <Copy size={12} />}
                </button>
            }
            right={<VoiceChat />}
        >
            <EmojiOverlay />
            <VFXOverlay type="victory" trigger={vfx} message="VICTORY" />

            <div className="w-full max-w-xl px-4 flex items-center gap-2 mb-3">
                {chip(p1, 0, false)}
                <span className="shrink-0 font-display font-extrabold text-xs text-slate-400">VS</span>
                {chip(p2, 1, true)}
            </div>

            <div className={`max-w-full ${big && zoom ? 'overflow-auto no-scrollbar px-3' : ''}`} style={big && zoom ? { maxHeight: fit + 24 } : undefined}>
                <SOSBoard board={board} n={n} size={size} lines={lines} last={track.last} canPlay={ready && isMyTurn} onCell={handleMove} finished={finished} />
            </div>

            {!finished && (
                <div className="w-full max-w-xl px-4 flex items-center justify-center gap-2">
                    <StatusLine text={status} tone={!ready ? 'warn' : justScoredMe ? 'hot' : isMyTurn ? 'go' : 'muted'} />
                    {big && (
                        <button onClick={() => setZoom(z => !z)} className="mt-2 p-1.5 rounded-lg bg-white/10 border border-white/15" aria-label={zoom ? 'Fit board' : 'Zoom board'}>
                            {zoom ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
                        </button>
                    )}
                </div>
            )}

            <div className="flex-1 w-full max-w-xl px-4 flex flex-col items-center justify-center gap-3 py-2 min-h-[150px]">
                {finished ? (
                    <ResultCard outcome={outcome} title={outcome === 'win' ? 'You won! 🎉' : outcome === 'draw' ? "It's a draw 🤝" : `${winnerName} wins`}>
                        <div className="font-display font-extrabold text-xl tabular-nums">
                            <span style={{ color: P_COLORS[0] }}>{p1 ? scores[p1.id] || 0 : 0}</span><span className="text-slate-500 mx-3">–</span><span style={{ color: P_COLORS[1] }}>{p2 ? scores[p2.id] || 0 : 0}</span>
                        </div>
                        {isHost ? (
                            <button onClick={() => socket.emit('restartGame', { roomCode, userId: user.id })} className="btn-primary min-w-[200px]" style={PLAY_BTN}>
                                <RotateCcw size={18} /> Play again
                            </button>
                        ) : (
                            <div className="text-sm text-slate-300 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10">Waiting for the host to start the next round…</div>
                        )}
                    </ResultCard>
                ) : (
                    <>
                        <LetterPicker value={letter} onChange={setLetter} disabled={!isMyTurn} />
                        <div className="flex gap-1 p-1 rounded-2xl bg-white/5 border border-white/10">
                            {EMOJIS.map(e => (
                                <motion.button key={e} whileTap={{ scale: 0.85 }} onClick={() => socket.emit('sendEmoji', { roomCode, userId: user.id, emoji: e })}
                                    className="w-9 h-9 grid place-items-center text-xl rounded-xl active:bg-white/10" aria-label={`Send ${e}`}>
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
