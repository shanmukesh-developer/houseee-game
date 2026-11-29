import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Copy, Check, Trophy, RotateCcw } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import VoiceChat from '../components/VoiceChat';
import EmojiOverlay from '../components/EmojiOverlay';
import VFXOverlay from '../components/VFXOverlay';
import Dice3D from '../components/Dice3D';
import { playSound } from '../utils/audio';

// ── board geometry (viewBox 0..100) ─────────────────────────────
const cellXY = (n) => {
    const z = n - 1;
    const row = Math.floor(z / 10);
    let col = z % 10;
    if (row % 2 === 1) col = 9 - col;
    return { x: col * 10 + 5, y: (9 - row) * 10 + 5, row, col };
};

const TILE_COLORS = ['#ff6b6b', '#ffd23f', '#3bceac', '#4d96ff', '#b388eb'];
const tileColor = (n) => {
    const { row, col } = cellXY(n);
    const base = TILE_COLORS[(row + col) % TILE_COLORS.length];
    return { base, light: (row + col) % 2 === 0 };
};

const PLAYER_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#eab308', '#a855f7', '#ec4899', '#06b6d4', '#f97316', '#8b5cf6', '#14b8a6'];
const SNAKE_SKINS = [
    { body: '#16a34a', dark: '#14532d', belly: '#fde047' },
    { body: '#dc2626', dark: '#7f1d1d', belly: '#fecaca' },
    { body: '#7c3aed', dark: '#3b0764', belly: '#ddd6fe' },
    { body: '#0284c7', dark: '#0c4a6e', belly: '#bae6fd' },
    { body: '#ea580c', dark: '#7c2d12', belly: '#fed7aa' },
    { body: '#db2777', dark: '#831843', belly: '#fbcfe8' },
];

// Points along a wavy body from head to tail.
function snakePoints(head, tail, waves = 1.5, amp = 4.5, n = 36) {
    const dx = tail.x - head.x, dy = tail.y - head.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const pts = [];
    for (let i = 0; i <= n; i++) {
        const t = i / n;
        const fade = Math.sin(Math.PI * Math.min(1, t * 1.15)); // straighter at head
        const w = Math.sin(t * Math.PI * 2 * waves) * amp * fade;
        pts.push({ x: head.x + dx * t + nx * w, y: head.y + dy * t + ny * w });
    }
    return pts;
}

function Snake({ head, tail, skin, idx }) {
    const pts = useMemo(() => snakePoints(head, tail, 1.2 + (idx % 3) * 0.3, 3.2 + (idx % 2)), [head, tail, idx]);
    const segs = pts.slice(1).map((p, i) => ({ a: pts[i], b: p, w: 4.6 - (i / pts.length) * 3.4 }));
    const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI;
    return (
        <g style={{ filter: 'drop-shadow(0.6px 1.2px 0.6px rgba(0,0,0,0.45))' }}>
            {segs.map((s, i) => <line key={`o${i}`} x1={s.a.x} y1={s.a.y} x2={s.b.x} y2={s.b.y} stroke={skin.dark} strokeWidth={s.w + 0.9} strokeLinecap="round" />)}
            {segs.map((s, i) => <line key={`b${i}`} x1={s.a.x} y1={s.a.y} x2={s.b.x} y2={s.b.y} stroke={skin.body} strokeWidth={s.w} strokeLinecap="round" />)}
            {segs.map((s, i) => i % 3 === 0 && <circle key={`p${i}`} cx={(s.a.x + s.b.x) / 2} cy={(s.a.y + s.b.y) / 2} r={s.w * 0.22} fill={skin.belly} opacity="0.9" />)}
            {segs.map((s, i) => <line key={`h${i}`} x1={s.a.x} y1={s.a.y - s.w * 0.22} x2={s.b.x} y2={s.b.y - s.w * 0.22} stroke="#fff" strokeOpacity="0.25" strokeWidth={s.w * 0.25} strokeLinecap="round" />)}
            <g transform={`translate(${head.x} ${head.y}) rotate(${angle + 180})`}>
                <path d="M3.6 0 L4.6 -0.5 M3.6 0 L4.6 0.5 M2.6 0 L3.6 0" stroke="#e11d48" strokeWidth="0.35" strokeLinecap="round" />
                <ellipse cx="0" cy="0" rx="3.2" ry="2.6" fill={skin.dark} />
                <ellipse cx="0.1" cy="0" rx="2.8" ry="2.2" fill={skin.body} />
                <ellipse cx="-0.4" cy="-0.6" rx="1.4" ry="0.6" fill="#fff" opacity="0.3" />
                <circle cx="1" cy="-1.1" r="0.75" fill="#fff" /><circle cx="1.2" cy="-1.1" r="0.4" fill="#111" />
                <circle cx="1" cy="1.1" r="0.75" fill="#fff" /><circle cx="1.2" cy="1.1" r="0.4" fill="#111" />
            </g>
        </g>
    );
}

function Ladder({ from, to }) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 2.2, ny = (dx / len) * 2.2;
    const rungs = Math.max(2, Math.floor(len / 4.2));
    const r = [];
    for (let i = 1; i < rungs; i++) {
        const t = i / rungs;
        r.push({ x: from.x + dx * t, y: from.y + dy * t });
    }
    return (
        <g style={{ filter: 'drop-shadow(0.5px 1px 0.5px rgba(0,0,0,0.5))' }}>
            {r.map((p, i) => (
                <g key={i}>
                    <line x1={p.x - nx} y1={p.y - ny} x2={p.x + nx} y2={p.y + ny} stroke="#78350f" strokeWidth="1.3" strokeLinecap="round" />
                    <line x1={p.x - nx} y1={p.y - ny - 0.2} x2={p.x + nx} y2={p.y + ny - 0.2} stroke="#f59e0b" strokeWidth="0.6" strokeLinecap="round" />
                </g>
            ))}
            {[-1, 1].map(s => (
                <g key={s}>
                    <line x1={from.x + nx * s} y1={from.y + ny * s} x2={to.x + nx * s} y2={to.y + ny * s} stroke="#78350f" strokeWidth="1.5" strokeLinecap="round" />
                    <line x1={from.x + nx * s} y1={from.y + ny * s} x2={to.x + nx * s} y2={to.y + ny * s} stroke="#d97706" strokeWidth="0.9" strokeLinecap="round" />
                    <line x1={from.x + nx * s - 0.2} y1={from.y + ny * s} x2={to.x + nx * s - 0.2} y2={to.y + ny * s} stroke="#fde68a" strokeWidth="0.25" strokeLinecap="round" opacity="0.8" />
                </g>
            ))}
        </g>
    );
}

function Token({ color, label, size }) {
    return (
        <div className="relative" style={{ width: size, height: size * 1.25 }}>
            <span className="absolute left-1/2 -translate-x-1/2 bottom-0 rounded-[50%] bg-black/40 blur-[1px]" style={{ width: size * 0.8, height: size * 0.22 }} />
            <div
                className="absolute left-0 top-0 grid place-items-center rounded-full border-2 border-white font-black text-white"
                style={{
                    width: size, height: size, fontSize: size * 0.42,
                    background: `radial-gradient(circle at 32% 28%, #ffffffcc 0%, ${color} 42%, color-mix(in srgb, ${color} 60%, #000) 100%)`,
                    boxShadow: '0 3px 6px rgba(0,0,0,0.45)',
                    textShadow: '0 1px 2px rgba(0,0,0,0.6)',
                }}
            >{label}</div>
        </div>
    );
}

const SNAKES = { 98: 62, 93: 54, 95: 75, 67: 27, 36: 6, 24: 5 };
const LADDERS = { 2: 39, 8: 32, 15: 47, 45: 84, 51: 89, 60: 81 };
const BOT_NAMES = [['Robo', '🤖'], ['Chitti', '👾'], ['Bolt', '⚡']];

const PASS_AVATARS = ['🦁', '🐼', '🦊', '🐯'];
function newLocalGame(me, bots, humans = 0) {
    const players = humans
        ? Array.from({ length: humans }, (_, i) => ({ id: `p${i + 1}`, name: i === 0 ? me.name : `Player ${i + 1}`, avatar: i === 0 && me.avatar ? me.avatar : PASS_AVATARS[i] }))
        : [me, ...BOT_NAMES.slice(0, bots).map(([name, avatar], i) => ({ id: `cpu${i + 1}`, name, avatar, bot: true }))];
    return { players, positions: Object.fromEntries(players.map(p => [p.id, 0])), turn: players[0].id, snakes: SNAKES, ladders: LADDERS, rollSeq: 0, history: [], winner: null, dice: 1 };
}

function localRoll(g, userId) {
    if (g.winner || g.turn !== userId) return g;
    const dice = Math.floor(Math.random() * 6) + 1;
    let pos = g.positions[userId] || 0;
    const from = pos;
    let landed = pos, type = 'roll';
    if (pos + dice <= 100) {
        pos += dice; landed = pos;
        if (g.snakes[pos]) { pos = g.snakes[pos]; type = 'snake'; } else if (g.ladders[pos]) { pos = g.ladders[pos]; type = 'ladder'; }
    }
    const positions = { ...g.positions };
    let victim = null;
    if (pos > 0 && pos < 100) {
        for (const [id, pp] of Object.entries(positions)) if (id !== userId && pp === pos) { positions[id] = 0; victim = id; break; }
    }
    positions[userId] = pos;
    const rollSeq = g.rollSeq + 1;
    const history = [...g.history, { seq: rollSeq, userId, dice, from, landed, newPos: pos, type, victim }].slice(-5);
    let turn = g.turn, winner = null;
    if (pos === 100) winner = userId;
    else if (dice !== 6) { const i = g.players.findIndex(p => p.id === userId); turn = g.players[(i + 1) % g.players.length].id; }
    return { ...g, positions, rollSeq, history, turn, winner, dice };
}

export default function SnakesLadders() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const query = new URLSearchParams(useLocation().search);
    const pass = query.get('mode') === 'pass';
    const cpu = query.get('mode') === 'cpu' || pass;
    const botCount = Math.min(3, Math.max(1, +query.get('bots') || 1));
    const humanCount = pass ? Math.min(4, Math.max(2, +query.get('players') || 2)) : 0;
    const me = useMemo(() => ({ id: user?.id || 'me', name: user?.name || 'You', avatar: user?.avatar }), [user?.id, user?.name, user?.avatar]);
    const [local, setLocal] = useState(() => (cpu ? newLocalGame(me, botCount, humanCount) : null));
    const gs = (cpu ? local : gameState) || {};
    const myId = pass ? local?.turn : cpu ? me.id : user?.id;
    const players = gs.players || [];
    const snakes = gs.snakes || {};
    const ladders = gs.ladders || {};
    const isMyTurn = gs.turn === myId && !gs.winner;

    const [rolling, setRolling] = useState(false);
    const [face, setFace] = useState(gs.dice || 1);
    const [shown, setShown] = useState(() => ({ ...(gs.positions || {}) }));
    const [vfx, setVfx] = useState({ type: null, n: 0 });
    const [copied, setCopied] = useState(false);
    const [boardPx, setBoardPx] = useState(320);
    const lastSeq = useRef(gs.rollSeq || 0);
    const animating = useRef(false);
    const timers = useRef([]);

    const colorOf = (id) => PLAYER_COLORS[Math.max(0, players.findIndex(p => p.id === id)) % PLAYER_COLORS.length];

    useEffect(() => {
        const fit = () => setBoardPx(Math.floor(Math.min(window.innerWidth - 24, window.innerHeight - 300, 560)));
        fit();
        window.addEventListener('resize', fit);
        return () => { window.removeEventListener('resize', fit); timers.current.forEach(clearTimeout); };
    }, []);

    // Animate each new roll: dice → hop tile by tile → snake/ladder → capture.
    useEffect(() => {
        const seq = gs.rollSeq || 0;
        const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));
        if (seq > lastSeq.current) {
            lastSeq.current = seq;
            const h = (gs.history || []).find(x => x.seq === seq);
            if (!h) { setShown({ ...(gs.positions || {}) }); return; }
            animating.current = true;
            setRolling(true);
            playSound('dice');
            later(() => {
                setRolling(false);
                setFace(h.dice);
                const steps = [];
                for (let p = (h.from || 0) + 1; p <= (h.landed || h.from); p++) steps.push(p);
                steps.forEach((p, i) => later(() => {
                    setShown(s => ({ ...s, [h.userId]: p }));
                    playSound('step', { haptic: i === steps.length - 1 });
                }, 350 + i * 190));
                const after = 350 + steps.length * 190 + 150;
                if (h.type === 'ladder' || h.type === 'snake') {
                    later(() => {
                        playSound(h.type);
                        setShown(s => ({ ...s, [h.userId]: h.newPos }));
                        setVfx(v => ({ type: h.type, n: v.n + 1 }));
                    }, after);
                }
                const end = after + (h.type === 'roll' ? 0 : 700);
                later(() => {
                    if (h.victim) {
                        playSound('cut');
                        setVfx(v => ({ type: 'kill', n: v.n + 1 }));
                    }
                    setShown({ ...(gs.positions || {}) });
                    animating.current = false;
                    if (gs.turn === myId && !gs.winner && h.userId !== myId) playSound('turn');
                }, end);
            }, 650);
        } else if (!animating.current) {
            setShown({ ...(gs.positions || {}) });
            if (gs.dice) setFace(gs.dice);
        }
    }, [gs.rollSeq, gs.positions, gs.history, gs.dice, gs.turn, gs.winner, myId]);

    const prevWinner = useRef(gs.winner);
    useEffect(() => {
        if (!prevWinner.current && gs.winner) {
            timers.current.push(setTimeout(() => {
                playSound(gs.winner === myId ? 'win' : 'lose');
                setVfx(v => ({ type: 'victory', n: v.n + 1 }));
            }, 2200));
        }
        prevWinner.current = gs.winner;
    }, [gs.winner, myId]);

    const roll = () => {
        if (!isMyTurn || rolling || animating.current) return;
        if (cpu) setLocal(g => localRoll(g, myId));
        else socket.emit('rollDiceSL', { roomCode, userId: user.id });
    };

    // computer players take their turn once the previous move has finished animating
    useEffect(() => {
        if (!cpu || !local || local.winner) return;
        const bot = local.players.find(p => p.id === local.turn && p.bot);
        if (!bot) return;
        const t = setTimeout(function tryBot() {
            if (animating.current) { timers.current.push(setTimeout(tryBot, 400)); return; }
            setLocal(g => localRoll(g, bot.id));
        }, 1300);
        timers.current.push(t);
        return () => clearTimeout(t);
    }, [cpu, local?.turn, local?.rollSeq, local?.winner]);

    const playAgain = () => {
        if (cpu) { lastSeq.current = 0; setLocal(newLocalGame(me, botCount, humanCount)); setShown({}); }
        else socket.emit('restartGame', { roomCode, userId: user.id });
    };

    const leave = () => { if (!cpu) { setRoomCode(null); setGameType(null); } navigate('/'); };
    const copyCode = async () => {
        try { await navigator.clipboard.writeText(roomCode); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
    };

    if (!cpu && (!user || !roomCode)) return null;

    // group tokens per cell so they sit side by side
    const byCell = {};
    players.forEach(p => {
        const pos = shown[p.id] || 0;
        if (pos > 0) (byCell[pos] = byCell[pos] || []).push(p);
    });
    const tokenSize = Math.max(18, boardPx * 0.068);
    const turnPlayer = players.find(p => p.id === gs.turn);

    return (
        <div className="min-h-screen flex flex-col items-center bg-[radial-gradient(ellipse_at_top,#1e3a8a_0%,#0b1029_55%,#070b18_100%)] pb-[max(env(safe-area-inset-bottom),12px)]">
            {!cpu && <EmojiOverlay />}
            <VFXOverlay type={vfx.type} trigger={vfx.n} message={gs.winner === myId ? 'VICTORY' : 'DEFEAT'} />

            {/* Header */}
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={leave} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">Snakes &amp; Ladders</div>
                    {cpu ? (
                        <div className="mt-1 text-xs text-sky-200/90 font-semibold">{pass ? 'Pass & Play · offline' : 'vs Computer · works offline'}</div>
                    ) : (
                        <button onClick={copyCode} className="mt-1 inline-flex items-center gap-1.5 text-xs text-sky-200/90 font-mono tracking-[0.25em]">
                            {roomCode} {copied ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                    )}
                </div>
                {!cpu && <VoiceChat />}
            </header>

            {/* Board */}
            <div className="relative rounded-[18px] p-[6px] bg-gradient-to-br from-amber-300 via-orange-500 to-amber-700 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.8)]" style={{ width: boardPx + 12 }}>
                <div className="relative rounded-xl overflow-hidden" style={{ width: boardPx, height: boardPx }}>
                    <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
                        <defs>
                            <linearGradient id="tileGloss" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
                                <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
                                <stop offset="1" stopColor="#000" stopOpacity="0.12" />
                            </linearGradient>
                        </defs>
                        {Array.from({ length: 100 }, (_, i) => i + 1).map(n => {
                            const { x, y } = cellXY(n);
                            const { base, light } = tileColor(n);
                            return (
                                <g key={n}>
                                    <rect x={x - 5} y={y - 5} width="10" height="10" fill={base} />
                                    {light && <rect x={x - 5} y={y - 5} width="10" height="10" fill="#fff" opacity="0.28" />}
                                    <rect x={x - 5} y={y - 5} width="10" height="10" fill="url(#tileGloss)" />
                                    <rect x={x - 5 + 0.15} y={y - 5 + 0.15} width="9.7" height="9.7" fill="none" stroke="#000" strokeOpacity="0.08" strokeWidth="0.3" />
                                    <text x={x - 4} y={y - 1.6} fontSize="2.9" fontWeight="900" fill="#1f2937" fillOpacity="0.75" fontFamily="Outfit, sans-serif">{n}</text>
                                </g>
                            );
                        })}
                        {/* Home + start markers */}
                        <text x={cellXY(100).x} y={cellXY(100).y + 3.2} textAnchor="middle" fontSize="5.2">🏆</text>
                        {Object.entries(ladders).map(([a, b]) => <Ladder key={`l${a}`} from={cellXY(+a)} to={cellXY(+b)} />)}
                        {Object.entries(snakes).map(([h, t], i) => <Snake key={`s${h}`} head={cellXY(+h)} tail={cellXY(+t)} skin={SNAKE_SKINS[i % SNAKE_SKINS.length]} idx={i} />)}
                    </svg>

                    {/* Tokens */}
                    {Object.entries(byCell).map(([cell, ps]) => ps.map((p, i) => {
                        const { x, y } = cellXY(+cell);
                        const off = ps.length > 1 ? (i - (ps.length - 1) / 2) * (tokenSize * 0.45) : 0;
                        return (
                            <motion.div
                                key={p.id}
                                className="absolute z-20 pointer-events-none"
                                initial={false}
                                animate={{ left: (x / 100) * boardPx - tokenSize / 2 + off, top: (y / 100) * boardPx - tokenSize * 0.95 }}
                                transition={{ type: 'spring', stiffness: 520, damping: 26 }}
                            >
                                <motion.div animate={{ y: [0, -6, 0] }} transition={{ duration: 0.19 }} key={shown[p.id]}>
                                    <Token color={colorOf(p.id)} label={(p.avatar && !/^a\d+$/.test(p.avatar) && p.avatar.length <= 2) ? p.avatar : p.name[0]?.toUpperCase()} size={tokenSize} />
                                </motion.div>
                            </motion.div>
                        );
                    }))}
                </div>
            </div>

            {/* Players */}
            <div className="w-full max-w-xl px-3 mt-3 flex gap-2 overflow-x-auto no-scrollbar">
                {players.map(p => {
                    const active = gs.turn === p.id && !gs.winner;
                    const pos = shown[p.id] || 0;
                    return (
                        <div key={p.id} className={`shrink-0 flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full border transition-all ${active ? 'bg-white/15 border-white/50 scale-105' : 'bg-white/5 border-white/10 opacity-80'}`}>
                            <span className="w-7 h-7 rounded-full grid place-items-center text-sm font-black text-white border-2 border-white" style={{ background: colorOf(p.id) }}>
                                {(p.avatar && !/^a\d+$/.test(p.avatar) && p.avatar.length <= 2) ? p.avatar : p.name[0]?.toUpperCase()}
                            </span>
                            <div className="leading-tight">
                                <div className="text-xs font-bold max-w-[90px] truncate">{!pass && p.id === myId ? 'You' : p.name}</div>
                                <div className="text-[10px] text-slate-300">{pos === 0 ? 'At start' : `Tile ${pos}`}</div>
                            </div>
                            {gs.winner === p.id && <Trophy size={14} className="text-yellow-400" />}
                        </div>
                    );
                })}
            </div>

            {/* Dice area */}
            <div className="flex-1 w-full max-w-xl flex flex-col items-center justify-center gap-1 mt-2">
                {gs.winner ? (
                    <div className="text-center">
                        <div className="text-2xl font-extrabold text-yellow-300">{!pass && gs.winner === myId ? 'You won! 🎉' : `${players.find(p => p.id === gs.winner)?.name || 'Someone'} won`}</div>
                        <button onClick={playAgain} className="mt-3 btn-primary">
                            <RotateCcw size={18} /> Play again
                        </button>
                    </div>
                ) : (
                    <>
                        <Dice3D value={face} rolling={rolling} size={Math.min(78, boardPx * 0.2)} onClick={roll} disabled={!isMyTurn || rolling}
                            glow={isMyTurn && !rolling ? colorOf(myId) : undefined} color={isMyTurn ? '#ffffff' : '#cbd5e1'} />
                        <AnimatePresence mode="wait">
                            <motion.div key={`${gs.turn}-${isMyTurn}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                                className={`text-sm font-bold ${isMyTurn ? 'text-emerald-300' : 'text-slate-300'}`}>
                                {!cpu && players.length < 2 ? `Share code ${roomCode} — friends can join anytime` : isMyTurn ? (pass ? `${turnPlayer?.name} — tap the dice!` : 'Your turn — tap the dice!') : `${turnPlayer?.name || 'Player'}'s turn`}
                            </motion.div>
                        </AnimatePresence>
                    </>
                )}
            </div>
        </div>
    );
}
