import React, { memo, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Copy, Check, Trophy, RotateCcw, CircleHelp, House, Crown, Shield } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import VoiceChat from '../components/VoiceChat';
import EmojiOverlay from '../components/EmojiOverlay';
import Dice3D from '../components/Dice3D';
import PortraitAvatar from '../components/Avatar';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { comboSound, burst, popText, nearMiss } from '../utils/rush';

// bot personality lines (picked at random per event)
const BOT_LINES = {
    ladder: ['Wheee! 🪜', 'Up I go!', 'Ladder king 👑', 'See ya up there!'],
    snake: ['Nooo! 🐍', 'Not again…', 'Who put that there?!', 'Ssssad 😩'],
    six: ['SIX! 🔥', 'Again, again!', 'Lucky me 😎'],
    bonk: ['Bonk! 😎', 'Back to start!', 'Oops, sorry not sorry'],
    bonked: ['Hey!! 😤', 'Revenge is coming…', 'Rude!'],
    lead: ['Catch me! 😎', 'In front now!', 'Bye bye 👋'],
    win: ['GG! 🏆', 'Too easy 😎'],
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];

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
const BEST_KEY = 'sl_best_rolls';
const readNum = (k) => { try { return +localStorage.getItem(k) || 0; } catch { return 0; } };
const writeNum = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* ignore */ } };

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
const snakeShape = (idx) => [1.2 + (idx % 3) * 0.3, 3.2 + (idx % 2)];

function Snake({ head, tail, skin, idx }) {
    const pts = useMemo(() => snakePoints(head, tail, ...snakeShape(idx)), [head, tail, idx]);
    const segs = pts.slice(1).map((p, i) => ({ a: pts[i], b: p, w: 4.6 - (i / pts.length) * 3.4 }));
    const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI;
    return (
        <g>
            {/* soft ground shadow (offset copy, no filter) */}
            {segs.map((s, i) => <line key={`s${i}`} x1={s.a.x + 0.5} y1={s.a.y + 1.1} x2={s.b.x + 0.5} y2={s.b.y + 1.1} stroke="#000" strokeOpacity="0.22" strokeWidth={s.w + 0.6} strokeLinecap="round" />)}
            {segs.map((s, i) => <line key={`o${i}`} x1={s.a.x} y1={s.a.y} x2={s.b.x} y2={s.b.y} stroke={skin.dark} strokeWidth={s.w + 0.9} strokeLinecap="round" />)}
            {segs.map((s, i) => <line key={`b${i}`} x1={s.a.x} y1={s.a.y} x2={s.b.x} y2={s.b.y} stroke={skin.body} strokeWidth={s.w} strokeLinecap="round" />)}
            {segs.map((s, i) => i % 3 === 0 && <circle key={`p${i}`} cx={(s.a.x + s.b.x) / 2} cy={(s.a.y + s.b.y) / 2} r={s.w * 0.24} fill={skin.belly} opacity="0.9" />)}
            {segs.map((s, i) => i % 3 === 1 && <circle key={`d${i}`} cx={(s.a.x + s.b.x) / 2} cy={(s.a.y + s.b.y) / 2} r={s.w * 0.12} fill={skin.dark} opacity="0.6" />)}
            {segs.map((s, i) => <line key={`h${i}`} x1={s.a.x} y1={s.a.y - s.w * 0.22} x2={s.b.x} y2={s.b.y - s.w * 0.22} stroke="#fff" strokeOpacity="0.28" strokeWidth={s.w * 0.25} strokeLinecap="round" />)}
            <g transform={`translate(${head.x} ${head.y}) rotate(${angle + 180})`}>
                <path d="M3.6 0 L4.6 -0.5 M3.6 0 L4.6 0.5 M2.6 0 L3.6 0" stroke="#e11d48" strokeWidth="0.35" strokeLinecap="round" />
                <ellipse cx="0.4" cy="0.8" rx="3.3" ry="2.6" fill="#000" opacity="0.22" />
                <ellipse cx="0" cy="0" rx="3.2" ry="2.6" fill={skin.dark} />
                <ellipse cx="0.1" cy="0" rx="2.8" ry="2.2" fill={skin.body} />
                <ellipse cx="-0.4" cy="-0.6" rx="1.4" ry="0.6" fill="#fff" opacity="0.32" />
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
        <g>
            {[-1, 1].map(s => (
                <line key={`sh${s}`} x1={from.x + nx * s + 0.5} y1={from.y + ny * s + 1} x2={to.x + nx * s + 0.5} y2={to.y + ny * s + 1} stroke="#000" strokeOpacity="0.25" strokeWidth="1.6" strokeLinecap="round" />
            ))}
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

// Static board art (tiles, snakes, ladders) drawn once per layout.
const BoardArt = memo(function BoardArt({ snakes, ladders }) {
    return (
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
            <defs>
                <linearGradient id="slTileGloss" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#fff" stopOpacity="0.38" />
                    <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
                    <stop offset="1" stopColor="#000" stopOpacity="0.14" />
                </linearGradient>
                <radialGradient id="slGoal" cx="0.5" cy="0.5" r="0.5">
                    <stop offset="0" stopColor="#fff7c2" stopOpacity="0.95" />
                    <stop offset="0.6" stopColor="#fbbf24" stopOpacity="0.5" />
                    <stop offset="1" stopColor="#fbbf24" stopOpacity="0" />
                </radialGradient>
            </defs>
            {Array.from({ length: 100 }, (_, i) => i + 1).map(n => {
                const { x, y } = cellXY(n);
                const { base, light } = tileColor(n);
                return (
                    <g key={n}>
                        <rect x={x - 5} y={y - 5} width="10" height="10" fill={base} />
                        {light && <rect x={x - 5} y={y - 5} width="10" height="10" fill="#fff" opacity="0.28" />}
                        <rect x={x - 5} y={y - 5} width="10" height="10" fill="url(#slTileGloss)" />
                        <rect x={x - 4.6} y={y - 4.6} width="9.2" height="9.2" rx="1" fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="0.3" />
                        <rect x={x - 5 + 0.15} y={y - 5 + 0.15} width="9.7" height="9.7" fill="none" stroke="#000" strokeOpacity="0.1" strokeWidth="0.3" />
                        <text x={x - 4} y={y - 1.6} fontSize="2.9" fontWeight="900" fill="#1f2937" fillOpacity="0.75" fontFamily="Outfit, sans-serif">{n}</text>
                    </g>
                );
            })}
            {/* Goal + start markers */}
            <circle cx={cellXY(100).x} cy={cellXY(100).y} r="6" fill="url(#slGoal)" />
            <text x={cellXY(100).x} y={cellXY(100).y + 3.2} textAnchor="middle" fontSize="5.2">🏆</text>
            <text x={cellXY(1).x + 0.6} y={cellXY(1).y + 3.4} textAnchor="middle" fontSize="2.3" fontWeight="900" fill="#fff" stroke="#7c2d12" strokeWidth="0.5" paintOrder="stroke" fontFamily="Outfit, sans-serif">START</text>
            {Object.entries(ladders).map(([a, b]) => <Ladder key={`l${a}`} from={cellXY(+a)} to={cellXY(+b)} />)}
            {Object.entries(snakes).map(([h, t], i) => <Snake key={`s${h}`} head={cellXY(+h)} tail={cellXY(+t)} skin={SNAKE_SKINS[i % SNAKE_SKINS.length]} idx={i} />)}
        </svg>
    );
}, (a, b) => JSON.stringify(a.snakes) === JSON.stringify(b.snakes) && JSON.stringify(a.ladders) === JSON.stringify(b.ladders));

// Shield charm gem (the twist): glossy, gently bobbing (transform only).
function CharmGem({ size }) {
    return (
        <span className="sl-charm block" style={{ width: size, height: size }}>
            <svg viewBox="0 0 40 40" width={size} height={size} className="overflow-visible">
                <circle cx="20" cy="21" r="17" fill="#22d3ee" opacity="0.22" />
                <path d="M20 4 L33 9 V19 C33 28 27 34 20 37 C13 34 7 28 7 19 V9 Z" fill="#0e7490" transform="translate(0 1.5)" />
                <path d="M20 4 L33 9 V19 C33 28 27 34 20 37 C13 34 7 28 7 19 V9 Z" fill="url(#slCharmFill)" stroke="#ecfeff" strokeWidth="1.4" strokeLinejoin="round" />
                <path d="M12 11 L20 8 L22 9" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" fill="none" opacity="0.85" />
                <path d="M15 20 L19 24 L26 15" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
        </span>
    );
}

function Face({ player, size }) {
    const a = player?.avatar;
    if (typeof a === 'string' && /^a\d+$/.test(a)) return <PortraitAvatar id={a} size={size} />;
    if (a && a.length <= 2) return <span>{a}</span>;
    return <span>{player?.name?.[0]?.toUpperCase() || '?'}</span>;
}

const Token = memo(function Token({ color, player, size, shield }) {
    return (
        <div className="relative" style={{ width: size, height: size * 1.25 }}>
            <span className="absolute left-1/2 -translate-x-1/2 bottom-0 rounded-[50%]" style={{ width: size * 0.8, height: size * 0.22, background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.5), transparent 70%)' }} />
            <div
                className="absolute left-0 top-0 grid place-items-center rounded-full border-2 border-white font-black text-white overflow-hidden"
                style={{
                    width: size, height: size, fontSize: size * 0.42,
                    background: `radial-gradient(circle at 32% 28%, #ffffffcc 0%, ${color} 42%, color-mix(in srgb, ${color} 60%, #000) 100%)`,
                    boxShadow: `0 3px 6px rgba(0,0,0,0.45)${shield ? ', 0 0 0 2px #22d3ee, 0 0 10px #22d3ee' : ''}`,
                    textShadow: '0 1px 2px rgba(0,0,0,0.6)',
                }}
            ><Face player={player} size={size - 4} /></div>
        </div>
    );
});

function Pop({ x, y, text, color }) {
    return (
        <motion.div className="absolute z-30 pointer-events-none font-display font-black text-lg whitespace-nowrap"
            style={{ left: x, top: y, color, textShadow: `0 2px 0 rgba(0,0,0,0.6), 0 0 12px ${color}` }}
            initial={{ x: '-50%', y: 0, scale: 0.4, opacity: 0 }}
            animate={{ y: -40, scale: [0.4, 1.25, 1], opacity: [0, 1, 1, 0] }}
            transition={{ duration: 1.4, times: [0, 0.2, 0.75, 1], ease: 'easeOut' }}>
            {text}
        </motion.div>
    );
}

const SNAKES = { 98: 62, 93: 54, 95: 75, 67: 27, 36: 6, 24: 5 };
const LADDERS = { 2: 39, 8: 32, 15: 47, 45: 84, 51: 89, 60: 81 };
const BOT_NAMES = [['Robo', '🤖'], ['Chitti', '👾'], ['Bolt', '⚡']];
const CHARM_COUNT = 3;

// A free tile for a shield charm: not a snake/ladder end, not start/goal, not already a charm.
function charmSpot(taken) {
    const ends = new Set([...Object.keys(SNAKES), ...Object.values(SNAKES), ...Object.keys(LADDERS), ...Object.values(LADDERS)].map(Number));
    const free = [];
    for (let n = 4; n <= 96; n++) if (!ends.has(n) && !taken.includes(n)) free.push(n);
    return free.length ? free[Math.floor(Math.random() * free.length)] : null;
}

const PASS_AVATARS = ['🦁', '🐼', '🦊', '🐯'];
function newLocalGame(me, bots, humans = 0) {
    const players = humans
        ? Array.from({ length: humans }, (_, i) => ({ id: `p${i + 1}`, name: i === 0 ? me.name : `Player ${i + 1}`, avatar: i === 0 && me.avatar ? me.avatar : PASS_AVATARS[i] }))
        : [me, ...BOT_NAMES.slice(0, bots).map(([name, avatar], i) => ({ id: `cpu${i + 1}`, name, avatar, bot: true }))];
    const charms = [];
    for (let k = 0; k < CHARM_COUNT; k++) { const c = charmSpot(charms); if (c) charms.push(c); }
    return { players, positions: Object.fromEntries(players.map(p => [p.id, 0])), turn: players[0].id, snakes: SNAKES, ladders: LADDERS, rollSeq: 0, history: [], winner: null, dice: 1, charms, shields: {} };
}

function localRoll(g, userId) {
    if (g.winner || g.turn !== userId) return g;
    const dice = Math.floor(Math.random() * 6) + 1;
    let pos = g.positions[userId] || 0;
    const from = pos;
    let landed = pos, type = 'roll';
    const shields = { ...(g.shields || {}) };
    if (pos + dice <= 100) {
        pos += dice; landed = pos;
        if (g.snakes[pos]) {
            // Twist: a shield charm blocks one snake bite.
            if (shields[userId]) { shields[userId] = 0; type = 'blocked'; } else { pos = g.snakes[pos]; type = 'snake'; }
        } else if (g.ladders[pos]) { pos = g.ladders[pos]; type = 'ladder'; }
    }
    let charms = g.charms || [];
    let charm = false;
    if (charms.includes(pos)) {
        charm = true;
        shields[userId] = 1;
        charms = charms.filter(c => c !== pos);
        const spot = charmSpot([...charms, pos]);
        if (spot) charms = [...charms, spot];
    }
    const positions = { ...g.positions };
    let victim = null;
    if (pos > 0 && pos < 100) {
        for (const [id, pp] of Object.entries(positions)) if (id !== userId && pp === pos) { positions[id] = 0; victim = id; break; }
    }
    positions[userId] = pos;
    const rollSeq = g.rollSeq + 1;
    const history = [...g.history, { seq: rollSeq, userId, dice, from, landed, newPos: pos, type, victim, charm }].slice(-5);
    let turn = g.turn, winner = null;
    if (pos === 100) winner = userId;
    else if (dice !== 6) { const i = g.players.findIndex(p => p.id === userId); turn = g.players[(i + 1) % g.players.length].id; }
    return { ...g, positions, rollSeq, history, turn, winner, dice, shields, charms };
}

// Path (viewBox units) a token follows for a snake slide or ladder climb.
function slidePath(type, landed, newPos, snakes) {
    const a = cellXY(landed), b = cellXY(newPos);
    if (type === 'ladder') return [a, { x: a.x + (b.x - a.x) * 0.5, y: a.y + (b.y - a.y) * 0.5 }, b];
    const idx = Object.keys(snakes).indexOf(String(landed));
    const pts = snakePoints(a, b, ...snakeShape(Math.max(0, idx)), 24);
    return pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1);
}

const useHowTo = (key) => {
    const [open, setOpen] = useState(() => { try { return !localStorage.getItem(key); } catch { return false; } });
    const close = () => { setOpen(false); try { localStorage.setItem(key, '1'); } catch { /* ignore */ } };
    return [open, () => setOpen(true), close];
};

function HowToCard({ open, onClose, offline }) {
    const rows = [
        ['🎲', 'Tap the dice on your turn. A 6 gives you another roll.'],
        ['🪜', 'Ladders lift you up, snakes slide you down. Land on a player to send them home.'],
        ['🏆', 'First to reach exactly 100 wins.'],
        ...(offline ? [['🛡️', 'Twist: grab a shield charm on the board — it blocks your next snake bite.']] : []),
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div className="fixed inset-0 z-[90] grid place-items-center bg-[#050a1c]/80 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
                    <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-amber-200 via-orange-400 to-emerald-500 shadow-2xl">
                        <div className="rounded-[24px] bg-gradient-to-b from-[#1e3a8a] to-[#0b1029] px-5 py-5 text-white">
                            <div className="text-[11px] font-black tracking-[0.35em] text-sky-200/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display font-extrabold text-2xl text-center">Snakes &amp; Ladders</div>
                            <div className="mt-4 flex flex-col gap-2.5">
                                {rows.map(([ic, t]) => (
                                    <div key={t} className="flex items-start gap-3">
                                        <span className="shrink-0 w-8 h-8 rounded-xl grid place-items-center text-base bg-white/10 border border-white/15">{ic}</span>
                                        <span className="text-[13px] leading-snug text-slate-200 pt-1">{t}</span>
                                    </div>
                                ))}
                            </div>
                            <button onClick={onClose} className="btn-primary w-full mt-5" style={{ background: 'linear-gradient(135deg,#f59e0b,#ea580c 55%,#16a34a)' }}>Play</button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

const CLOUDS = [
    { x: '-8%', y: '6%', w: 180, d: 34 },
    { x: '62%', y: '18%', w: 150, d: 41 },
    { x: '10%', y: '78%', w: 210, d: 38 },
    { x: '70%', y: '70%', w: 170, d: 45 },
];
const Backdrop = memo(function Backdrop() {
    return (
        <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden style={{ transform: 'translateZ(0)', contain: 'strict' }}>
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,#2347a8_0%,#0b1029_55%,#070b18_100%)]" />
            <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[140%] h-72 bg-[radial-gradient(ellipse_at_center,rgba(251,191,36,0.16),transparent_65%)]" />
            <div className="absolute bottom-0 inset-x-0 h-64 bg-[radial-gradient(ellipse_at_bottom,rgba(34,197,94,0.14),transparent_70%)]" />
            {CLOUDS.map((c, k) => (
                <span key={k} className="sl-cloud absolute rounded-full"
                    style={{ left: c.x, top: c.y, width: c.w, height: c.w * 0.55, background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.07), transparent 70%)', animationDuration: `${c.d}s`, animationDelay: `-${k * 7}s` }} />
            ))}
        </div>
    );
});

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
    const [howOpen, openHow, closeHow] = useHowTo('sv_seen_snakesladders');

    const [rolling, setRolling] = useState(false);
    const [face, setFace] = useState(gs.dice || 1);
    const [shown, setShown] = useState(() => ({ ...(gs.positions || {}) }));
    const [glide, setGlide] = useState({}); // playerId -> path points while sliding/climbing
    const [pops, setPops] = useState([]);
    const [rolls, setRolls] = useState({});
    const [best, setBest] = useState(() => readNum(BEST_KEY));
    const [endInfo, setEndInfo] = useState(() => (gs.winner ? { seq: gs.rollSeq || 0, newBest: false } : null));
    const [bubble, setBubble] = useState(null); // bot chat bubble { id, text, k }
    const boardRef = useRef(null);
    const diceRef = useRef(null);
    const sixRef = useRef({});
    const ladderRef = useRef({});
    const [charmView, setCharmView] = useState(() => gs.charms || []); // charms update once the token arrives
    const [copied, setCopied] = useState(false);
    const [boardPx, setBoardPx] = useState(320);
    const lastSeq = useRef(gs.rollSeq || 0);
    const animating = useRef(false);
    const timers = useRef([]);
    const rollsRef = useRef({});
    const popSeq = useRef(0);
    const rollLock = useRef(0);

    const colorOf = (id) => PLAYER_COLORS[Math.max(0, players.findIndex(p => p.id === id)) % PLAYER_COLORS.length];
    const selfId = cpu ? me.id : user?.id;

    useEffect(() => {
        const list = timers.current;
        // edge-to-edge board: as wide as the phone allows, leaving room for header + bottom bar
        const fit = () => setBoardPx(Math.floor(Math.max(260, Math.min(window.innerWidth - 12, window.innerHeight - 290, 640))));
        fit();
        window.addEventListener('resize', fit);
        return () => { window.removeEventListener('resize', fit); list.forEach(clearTimeout); };
    }, []);

    // Animate each new roll: dice → hop tile by tile → snake slide / ladder climb → capture → end.
    useEffect(() => {
        const seq = gs.rollSeq || 0;
        const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));
        const pop = (cell, text, color) => {
            popSeq.current += 1;
            const p = { key: popSeq.current, cell, text, color };
            setPops(list => [...list.slice(-3), p]);
        };
        if (seq > lastSeq.current) {
            lastSeq.current = seq;
            const h = (gs.history || []).find(x => x.seq === seq);
            if (!h) { later(() => setShown({ ...(gs.positions || {}) }), 0); return; }
            animating.current = true;
            const uid = h.userId;
            const mine = pass || uid === selfId;
            const rollerP = (gs.players || []).find(p => p.id === uid);
            const isBot = !!rollerP?.bot;
            const say = (id, lines, chance = 1) => {
                const p = (gs.players || []).find(q => q.id === id);
                if (!p?.bot || Math.random() > chance) return;
                const k = Date.now() + Math.random();
                setBubble({ id, text: pick(lines), k });
                later(() => setBubble(b => (b && b.k === k ? null : b)), 1800);
            };
            const at = (cell) => {
                const r = boardRef.current?.getBoundingClientRect();
                if (!r) return { x: window.innerWidth / 2, y: window.innerHeight * 0.35 };
                const c = cellXY(cell);
                return { x: r.left + (c.x / 100) * r.width, y: r.top + (c.y / 100) * r.height };
            };
            const diceAt = () => {
                const r = diceRef.current?.getBoundingClientRect();
                return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight * 0.8 };
            };
            const from = h.from || 0;
            // anticipation: the dice tumbles longer in the final stretch
            const rollMs = from >= 88 ? 1150 : 620;
            later(() => setRolling(true), 0);
            playSound('dice');
            later(() => {
                setRolling(false);
                setFace(h.dice);
                rollsRef.current = { ...rollsRef.current, [h.userId]: (rollsRef.current[h.userId] || 0) + 1 };
                setRolls(rollsRef.current);
                // sixes escalate: SIX → DOUBLE SIX → TRIPLE SIX
                const six = h.dice === 6 ? (sixRef.current[uid] || 0) + 1 : 0;
                sixRef.current = { ...sixRef.current, [uid]: six };
                if (six) {
                    const d = diceAt();
                    comboSound(1 + six * 2);
                    burst(d.x, d.y, { count: 12 + six * 8, spread: 80 + six * 25, colors: ['#fde047', '#fb923c', '#fff', '#facc15'] });
                    if (mine || six >= 2) popText(six >= 3 ? 'TRIPLE SIX!' : six === 2 ? 'DOUBLE SIX!' : 'SIX!', { x: d.x, y: d.y - 80, size: 34 + six * 6, tone: 'gold' });
                    if (six >= 3) shake('soft');
                    say(uid, BOT_LINES.six, 0.5);
                }
                // overshoot near 100: tell the player what they need
                if (h.landed === from && from > 0 && h.type === 'roll' && mine) {
                    const c = at(from);
                    popText(`Need exactly ${100 - from}!`, { x: window.innerWidth / 2, y: c.y - 30, size: 26, tone: 'cyan', duration: 1.2 });
                }
                const steps = [];
                for (let p = (h.from || 0) + 1; p <= (h.landed || h.from); p++) steps.push(p);
                steps.forEach((p, i) => later(() => {
                    setShown(s => ({ ...s, [h.userId]: p }));
                    playSound('step', { haptic: i === steps.length - 1, shakeScreen: false });
                }, 300 + i * 170));
                let after = 300 + steps.length * 170 + 120;
                if (h.type === 'ladder' || h.type === 'snake') {
                    const pts = slidePath(h.type, h.landed, h.newPos, gs.snakes || {});
                    const dur = h.type === 'snake' ? 1.05 : 0.8;
                    const gain = Math.abs(h.newPos - h.landed);
                    const climbs = h.type === 'ladder' ? (ladderRef.current[uid] || 0) + 1 : 0;
                    ladderRef.current = { ...ladderRef.current, [uid]: climbs };
                    later(() => {
                        playSound(h.type);
                        if (h.type === 'ladder') comboSound(Math.min(8, climbs + 1));
                        pop(h.landed, h.type === 'ladder' ? `Ladder! +${gain}` : `Snake! −${gain}`, h.type === 'ladder' ? '#fde68a' : '#fca5a5');
                        setGlide(g => ({ ...g, [h.userId]: { pts, dur } }));
                        setShown(s => ({ ...s, [h.userId]: h.newPos }));
                        if (h.type === 'snake' && mine) {
                            const c = at(h.landed);
                            popText(gain >= 30 ? 'OUCH!!' : 'OUCH!', { x: window.innerWidth / 2, y: c.y, size: gain >= 30 ? 48 : 38, tone: 'red' });
                        }
                        say(uid, h.type === 'ladder' ? BOT_LINES.ladder : BOT_LINES.snake, 0.8);
                    }, after);
                    // payoff when the climb lands: gold burst, escalating with ladders climbed this game
                    if (h.type === 'ladder') later(() => {
                        const c = at(h.newPos);
                        burst(c.x, c.y, { count: 14 + climbs * 5 + Math.floor(gain / 3), spread: 90 + gain, colors: ['#fde68a', '#f59e0b', '#fff', '#4ade80'] });
                        if (mine) popText(gain >= 35 ? 'MEGA CLIMB!' : climbs >= 2 ? `CLIMB ×${climbs}!` : 'CLIMB!', { x: window.innerWidth / 2, y: c.y - 20, size: gain >= 35 ? 48 : 36 + Math.min(12, climbs * 3), tone: gain >= 35 ? 'gold' : 'green' });
                        if (gain >= 35) shake('soft');
                    }, after + dur * 1000);
                    later(() => setGlide(g => { const n = { ...g }; delete n[h.userId]; return n; }), after + dur * 1000 + 40);
                    after += dur * 1000 + 120;
                } else if (h.type === 'blocked') {
                    later(() => {
                        playSound('boost'); pop(h.landed, '🛡 Shield saved you!', '#67e8f9');
                        const c = at(h.landed);
                        burst(c.x, c.y, { count: 22, colors: ['#67e8f9', '#22d3ee', '#fff', '#a5f3fc'] });
                        if (mine) popText('BLOCKED!', { x: window.innerWidth / 2, y: c.y - 20, size: 42, tone: 'cyan' });
                    }, after);
                    after += 500;
                } else if (h.type === 'roll' && mine && h.landed > from) {
                    // near-miss cues: just short of a ladder, or hopped past a snake
                    const ladderNear = [1, 2].map(k => h.landed + k).find(n => gs.ladders?.[n]);
                    const dodged = Object.keys(gs.snakes || {}).map(Number).some(n => (n > from && n < h.landed) || n === h.landed + 1);
                    later(() => {
                        const c = at(h.landed);
                        const x = Math.min(window.innerWidth - 90, Math.max(90, c.x));
                        if (ladderNear) nearMiss(x, c.y - 30);
                        else if (dodged) popText('PHEW!', { x, y: c.y - 30, size: 28, tone: 'green', duration: 0.9 });
                    }, after - 100);
                }
                if (h.charm) later(() => { playSound('coin', { shakeScreen: false }); pop(h.newPos, '+🛡 Shield', '#67e8f9'); }, after);
                const end = after + (h.charm ? 250 : 0);
                later(() => {
                    const pos = gs.positions || {};
                    if (h.victim) {
                        // our own capture moment: bonk burst in both colours
                        playSound('cut');
                        const c = at(h.newPos);
                        burst(c.x, c.y, { count: 30, spread: 130, colors: [uid, h.victim].map(id => PLAYER_COLORS[Math.max(0, (gs.players || []).findIndex(p => p.id === id)) % PLAYER_COLORS.length]).concat(['#fff', '#fde047']) });
                        comboSound(5);
                        const victimMe = !pass && h.victim === selfId;
                        popText(mine ? 'BONK! Sent home' : victimMe ? 'BONKED! 😵' : 'BONK!', { x: window.innerWidth / 2, y: c.y - 10, size: mine ? 38 : 32, tone: victimMe ? 'red' : 'pink' });
                        say(uid, BOT_LINES.bonk);
                        later(() => say(h.victim, BOT_LINES.bonked), 900);
                    }
                    // race tension: overtaking everyone
                    const others = Object.entries(pos).filter(([id]) => id !== uid).map(([, v]) => v);
                    const top = others.length ? Math.max(...others) : 0;
                    if (others.length && h.newPos < 100 && h.newPos > top && from <= top && h.newPos > 10) {
                        if (mine && !pass) popText('TOOK THE LEAD!', { x: window.innerWidth / 2, y: window.innerHeight * 0.3, size: 30, tone: 'green' });
                        else if (isBot && !h.victim) say(uid, BOT_LINES.lead, 0.7);
                    }
                    // final stretch: "N TO GO"
                    if (mine && h.newPos >= 94 && h.newPos < 100 && from < 94) {
                        comboSound(6, { base: 659.25 });
                        popText(`${100 - h.newPos} TO GO!`, { x: window.innerWidth / 2, y: window.innerHeight * 0.32, size: 40, tone: 'gold' });
                    }
                    setShown({ ...pos });
                    setCharmView(gs.charms || []);
                    animating.current = false;
                    if (gs.winner && gs.winner === h.userId) {
                        const g = at(100);
                        burst(g.x, g.y, { count: 36, spread: 160 });
                        later(() => burst(window.innerWidth * 0.25, window.innerHeight * 0.4, { count: 30, spread: 150 }), 180);
                        later(() => burst(window.innerWidth * 0.75, window.innerHeight * 0.4, { count: 30, spread: 150 }), 340);
                        comboSound(9);
                        say(uid, BOT_LINES.win);
                        later(() => {
                            const won = pass || gs.winner === myId;
                            const r = rollsRef.current[gs.winner] || 0;
                            let newBest = false;
                            if (cpu && !pass && gs.winner === myId) {
                                const b = readNum(BEST_KEY);
                                if (!b || r < b) { writeNum(BEST_KEY, r); setBest(r); newBest = true; }
                            }
                            reportGame(won ? 'win' : 'lose', { bonus: won ? Math.max(0, 45 - r) : 0 });
                            playSound(won ? 'win' : 'lose');
                            if (won) popText(pass ? `${(gs.players || []).find(p => p.id === gs.winner)?.name || 'Winner'} WINS!` : 'YOU WIN!', { size: 52, tone: 'gold', duration: 1.4 });
                            setEndInfo({ seq, newBest });
                        }, 350);
                    } else if (gs.turn === myId && !gs.winner && h.userId !== myId) playSound('turn');
                }, end);
            }, rollMs);
        } else if (!animating.current) {
            later(() => {
                setShown({ ...(gs.positions || {}) });
                setCharmView(gs.charms || []);
                if (gs.dice) setFace(gs.dice);
            }, 0);
        }
    }, [gs.rollSeq, gs.positions, gs.history, gs.dice, gs.turn, gs.winner, gs.snakes, gs.ladders, gs.players, gs.charms, myId, selfId, cpu, pass]);

    // Online restart: start the roll counts fresh.
    const prevWinner = useRef(gs.winner);
    useEffect(() => {
        if (prevWinner.current && !gs.winner) {
            rollsRef.current = {};
            sixRef.current = {};
            ladderRef.current = {};
            const t = setTimeout(() => setRolls({}), 0);
            prevWinner.current = gs.winner;
            return () => clearTimeout(t);
        }
        prevWinner.current = gs.winner;
    }, [gs.winner]);

    const roll = () => {
        const now = Date.now();
        if (!isMyTurn || rolling || animating.current || howOpen || now - rollLock.current < 800) return;
        rollLock.current = now;
        if (cpu) setLocal(g => localRoll(g, myId));
        else socket.emit('rollDiceSL', { roomCode, userId: user.id });
    };

    // computer players take their turn once the previous move has finished animating
    const botTurn = cpu && local && !local.winner ? local.players.find(p => p.id === local.turn && p.bot)?.id || null : null;
    const localSeq = local?.rollSeq;
    useEffect(() => {
        if (!botTurn || howOpen) return;
        let t;
        const tryBot = () => {
            if (animating.current) { t = setTimeout(tryBot, 300); return; }
            setLocal(g => localRoll(g, botTurn));
        };
        t = setTimeout(tryBot, 950);
        return () => clearTimeout(t);
    }, [botTurn, localSeq, howOpen]);

    const playAgain = () => {
        setEndInfo(null);
        setPops([]);
        setGlide({});
        rollsRef.current = {};
        sixRef.current = {};
        ladderRef.current = {};
        setBubble(null);
        setRolls({});
        if (cpu) { const g = newLocalGame(me, botCount, humanCount); lastSeq.current = 0; setLocal(g); setShown({}); setCharmView(g.charms); }
        else { lastSeq.current = 0; socket.emit('restartGame', { roomCode, userId: user.id }); }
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
    const px = (v) => (v / 100) * boardPx;
    const turnPlayer = players.find(p => p.id === gs.turn);
    const shields = gs.shields || {};
    const charms = charmView;
    const showEnd = !!gs.winner && !!endInfo && endInfo.seq === (gs.rollSeq || 0);
    const lastH = (gs.history || [])[(gs.history || []).length - 1];
    const sixAgain = !rolling && lastH && lastH.dice === 6 && gs.turn === lastH.userId && !gs.winner;
    const canRestart = cpu || !gs.hostId || gs.hostId === user?.id;
    const winnerP = players.find(p => p.id === gs.winner);
    const iWon = !pass && gs.winner === myId;
    const ranking = [...players].sort((a, b) => (gs.positions?.[b.id] || 0) - (gs.positions?.[a.id] || 0));
    const dieSize = Math.min(86, boardPx * 0.23);
    const myPos = shown[myId] || 0;
    const goalHot = players.some(p => (shown[p.id] || 0) >= 94);
    const myRolls = rolls[myId] || 0;
    const winRolls = rolls[gs.winner] || 0;
    const nextGoal = pass ? null
        : iWon ? (endInfo?.newBest ? 'New record! Can you win even faster?' : best ? `Win in under ${best} rolls to beat your best` : null)
            : (gs.positions?.[myId] || 0) >= 80 ? `You were ${100 - (gs.positions?.[myId] || 0)} tiles from winning — so close!`
                : 'Climb more ladders next time — rematch?';

    const status = !cpu && players.length < 2 ? `Share code ${roomCode} — friends can join anytime`
        : isMyTurn && myPos >= 94 && !sixAgain ? `Roll exactly ${100 - myPos} to win! 🏆`
        : isMyTurn ? (sixAgain ? 'Six! Roll again 🎲' : pass ? `${turnPlayer?.name} — tap the dice!` : 'Your turn — tap the dice!')
            : `${turnPlayer?.name || 'Player'}'s turn${sixAgain ? ' — rolled a six!' : ''}`;

    return (
        <div className="relative isolate min-h-screen flex flex-col items-center overflow-x-hidden bg-[#070b18] text-white pb-[max(env(safe-area-inset-bottom),12px)]">
            <style>{`
                @keyframes sl-cloud { 0%,100% { transform: translate3d(0,0,0); } 50% { transform: translate3d(40px,-10px,0); } }
                .sl-cloud { animation: sl-cloud 36s ease-in-out infinite; will-change: transform; }
                @keyframes sl-charm { 0%,100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-8%) scale(1.06); } }
                .sl-charm { animation: sl-charm 1.8s ease-in-out infinite; }
                @keyframes sl-breathe { 0%,100% { opacity: .35; transform: scale(1); } 50% { opacity: 1; transform: scale(1.03); } }
                .sl-breathe { animation: sl-breathe 1.8s ease-in-out infinite; }
                @keyframes sl-glow { 0%,100% { opacity: .35; transform: scale(.9); } 50% { opacity: .75; transform: scale(1.08); } }
                .sl-glow { animation: sl-glow 1.6s ease-in-out infinite; }
                @keyframes sl-shine { 0% { transform: translateX(-120%) skewX(-20deg); } 60%,100% { transform: translateX(260%) skewX(-20deg); } }
                .sl-shine { animation: sl-shine 3.2s ease-in-out infinite; }
            `}</style>
            <Backdrop />
            {!cpu && <EmojiOverlay />}
            <HowToCard open={howOpen} onClose={closeHow} offline={cpu} />
            <svg width="0" height="0" className="absolute" aria-hidden>
                <defs>
                    <linearGradient id="slCharmFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#a5f3fc" />
                        <stop offset="0.5" stopColor="#22d3ee" />
                        <stop offset="1" stopColor="#0891b2" />
                    </linearGradient>
                </defs>
            </svg>

            {/* Header */}
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={leave} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">
                        <span className="bg-gradient-to-r from-amber-200 via-white to-emerald-200 bg-clip-text text-transparent">Snakes &amp; Ladders</span>
                    </div>
                    {cpu ? (
                        <div className="mt-1 text-xs text-sky-200/90 font-semibold">{pass ? 'Pass & Play · offline' : 'vs Computer · works offline'}</div>
                    ) : (
                        <button onClick={copyCode} className="mt-1 inline-flex items-center gap-1.5 text-xs text-sky-200/90 font-mono tracking-[0.25em]">
                            {roomCode} {copied ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                    )}
                </div>
                {!cpu && <VoiceChat />}
                <button onClick={openHow} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><CircleHelp size={20} /></button>
            </header>

            {/* Board (centred in all the space between header and bottom bar) */}
            <div className="flex-1 w-full grid place-items-center">
            <div className="relative rounded-[14px] p-[3px] bg-gradient-to-br from-amber-200 via-orange-500 to-amber-800 shadow-[0_0_36px_-8px_rgba(251,146,60,0.5),0_18px_40px_-10px_rgba(0,0,0,0.85)]" style={{ width: boardPx + 6 }}>
                <span className="pointer-events-none absolute inset-[3px] rounded-[17px] border border-white/30" />
                <div ref={boardRef} className="relative rounded-xl overflow-hidden shadow-[inset_0_0_0_1px_rgba(0,0,0,0.3)]" style={{ width: boardPx, height: boardPx }}>
                    <BoardArt snakes={snakes} ladders={ladders} />

                    {/* final-stretch glow on the goal tile */}
                    {goalHot && !gs.winner && (
                        <span className="sl-glow absolute z-[5] pointer-events-none rounded-lg"
                            style={{ left: px(cellXY(100).x) - boardPx * 0.06, top: px(cellXY(100).y) - boardPx * 0.06, width: boardPx * 0.12, height: boardPx * 0.12, boxShadow: '0 0 0 2px #fde047, 0 0 18px 4px #fbbf24' }} />
                    )}

                    {/* Shield charms (offline twist) */}
                    {charms.map(c => {
                        const { x, y } = cellXY(c);
                        const s = boardPx * 0.07;
                        return (
                            <motion.div key={`c${c}`} className="absolute z-10 pointer-events-none" style={{ left: 0, top: 0 }}
                                initial={{ x: px(x) - s / 2, y: px(y) - s / 2 + 2, scale: 0 }} animate={{ x: px(x) - s / 2, y: px(y) - s / 2 + 2, scale: 1 }}
                                transition={{ type: 'spring', stiffness: 380, damping: 16 }}>
                                <CharmGem size={s} />
                            </motion.div>
                        );
                    })}

                    {/* Tokens (transform-only motion) */}
                    {Object.entries(byCell).map(([cell, ps]) => ps.map((p, i) => {
                        const { x, y } = cellXY(+cell);
                        const off = ps.length > 1 ? (i - (ps.length - 1) / 2) * (tokenSize * 0.45) : 0;
                        const tx = (vx) => px(vx) - tokenSize / 2 + off;
                        const ty = (vy) => px(vy) - tokenSize * 0.95;
                        const gl = glide[p.id];
                        const active = gs.turn === p.id && !gs.winner;
                        return (
                            <motion.div
                                key={p.id}
                                className={`absolute pointer-events-none ${active ? 'z-30' : 'z-20'}`}
                                style={{ left: 0, top: 0, willChange: 'transform' }}
                                initial={false}
                                animate={gl ? { x: gl.pts.map(q => tx(q.x)), y: gl.pts.map(q => ty(q.y)) } : { x: tx(x), y: ty(y) }}
                                transition={gl ? { duration: gl.dur, ease: 'easeInOut' } : { type: 'spring', stiffness: 520, damping: 28 }}
                            >
                                <motion.div key={shown[p.id]} animate={{ y: [0, -tokenSize * 0.32, 0], scaleY: [1, 1.08, 0.9, 1] }} transition={{ duration: 0.2, ease: 'easeOut' }} style={{ transformOrigin: '50% 100%' }}>
                                    <Token color={colorOf(p.id)} player={p} size={tokenSize} shield={!!shields[p.id]} />
                                </motion.div>
                            </motion.div>
                        );
                    }))}

                    {pops.map(pp => {
                        const { x, y } = cellXY(pp.cell);
                        return <Pop key={pp.key} x={Math.min(boardPx - 70, Math.max(70, px(x)))} y={Math.max(24, px(y) - tokenSize)} text={pp.text} color={pp.color} />;
                    })}
                </div>
            </div>
            </div>

            {/* Players */}
            <div className="relative z-20 w-full max-w-xl px-3 pt-9 -mt-6 flex gap-2 overflow-x-auto no-scrollbar">
                {players.map(p => {
                    const active = gs.turn === p.id && !gs.winner;
                    const pos = shown[p.id] || 0;
                    const color = colorOf(p.id);
                    return (
                        <div key={p.id} className={`relative shrink-0 rounded-2xl p-[1.5px] transition-[transform,opacity] duration-300 ${active ? 'scale-[1.04]' : 'opacity-80'}`}
                            style={{ background: active ? `linear-gradient(135deg, ${color}, transparent 75%)` : 'rgba(255,255,255,0.12)' }}>
                            {active && <span className="sl-breathe pointer-events-none absolute -inset-1 rounded-[18px]" style={{ boxShadow: `0 0 18px 1px ${color}88` }} />}
                            <AnimatePresence>
                                {bubble?.id === p.id && (
                                    <motion.div key={bubble.k} className="absolute z-40 left-1/2 bottom-full mb-1.5 px-2.5 py-1 rounded-xl bg-white text-[#1a1033] text-[12px] font-black whitespace-nowrap shadow-lg pointer-events-none"
                                        initial={{ x: '-50%', y: 8, scale: 0.6, opacity: 0 }} animate={{ x: '-50%', y: 0, scale: 1, opacity: 1 }} exit={{ x: '-50%', opacity: 0, scale: 0.8 }}
                                        transition={{ type: 'spring', stiffness: 500, damping: 22 }}>
                                        {bubble.text}
                                        <span className="absolute left-1/2 -translate-x-1/2 top-full w-0 h-0 border-x-[6px] border-x-transparent border-t-[6px] border-t-white" />
                                    </motion.div>
                                )}
                            </AnimatePresence>
                            <div className="relative flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-[15px] bg-[#0b1233]/95">
                                <span className="relative w-8 h-8 rounded-full grid place-items-center text-sm font-black text-white border-2 border-white overflow-hidden"
                                    style={{ background: `radial-gradient(circle at 32% 28%, #ffffffaa 0%, ${color} 45%, color-mix(in srgb, ${color} 55%, #000) 100%)` }}>
                                    <Face player={p} size={28} />
                                </span>
                                <div className="leading-tight min-w-[64px]">
                                    <div className="text-xs font-bold max-w-[90px] truncate flex items-center gap-1">
                                        {!pass && p.id === myId ? 'You' : p.name}
                                        {shields[p.id] ? <Shield size={12} className="text-cyan-300 fill-cyan-400/60" /> : null}
                                    </div>
                                    <div className="text-[11px] text-slate-300">{pos === 0 ? 'At start' : `Tile ${pos}`}</div>
                                    <div className="mt-0.5 h-1 w-full rounded-full bg-white/10 overflow-hidden">
                                        <div className="h-full w-full rounded-full origin-left transition-transform duration-500" style={{ transform: `scaleX(${pos / 100})`, background: color }} />
                                    </div>
                                </div>
                                {gs.winner === p.id && <Trophy size={14} className="text-yellow-400" />}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Dice area / end card */}
            <div className="w-full max-w-xl px-4 flex flex-col items-center justify-center gap-1 mt-1 min-h-[150px]">
                {showEnd ? (
                    <motion.div initial={{ opacity: 0, y: 30, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                        className={`relative w-full max-w-sm rounded-[24px] p-[2px] bg-gradient-to-b ${iWon || pass ? 'from-amber-200 via-orange-400 to-emerald-500' : 'from-rose-300 via-fuchsia-500 to-indigo-500'} shadow-[0_18px_40px_-12px_rgba(0,0,0,0.9)]`}>
                        <div className="relative overflow-hidden rounded-[22px] bg-gradient-to-b from-[#1e3a8a] to-[#0b1029] px-4 pt-3 pb-4 text-center">
                            <span className="sl-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                            <div className="text-[11px] font-black tracking-[0.35em] text-sky-200/80">{endInfo.newBest ? 'NEW BEST' : 'GAME OVER'}</div>
                            <div className="mt-0.5 font-display font-extrabold text-[26px] leading-tight">
                                <span className={`bg-gradient-to-br ${iWon || pass ? 'from-amber-200 via-yellow-300 to-orange-400' : 'from-rose-200 via-pink-300 to-fuchsia-400'} bg-clip-text text-transparent`}>
                                    {iWon ? 'You won!' : `${winnerP?.name || 'Someone'} won`}
                                </span> {iWon || pass ? '🎉' : ''}
                            </div>
                            <div className="mt-1 font-display font-black text-4xl tabular-nums text-white" style={{ textShadow: '0 0 16px rgba(251,191,36,0.55)' }}>
                                {winRolls}<span className="ml-1.5 text-base font-bold text-slate-300">rolls</span>
                            </div>
                            {cpu && !pass && best > 0 && (
                                <div className="mt-1 flex items-center justify-center gap-1.5 text-[13px] font-bold text-amber-200">
                                    <Crown size={15} className="fill-amber-300 text-amber-400" /> Best win {best} rolls
                                </div>
                            )}
                            {nextGoal && (
                                <div className="mt-2 mx-auto max-w-[260px] rounded-xl px-3 py-1.5 bg-amber-300/10 border border-amber-300/25 text-[12px] font-bold text-amber-100 leading-snug">🎯 {nextGoal}</div>
                            )}
                            <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                                {ranking.map((p, k) => (
                                    <span key={p.id} className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] font-bold">
                                        <span className="text-slate-400">{k + 1}.</span>
                                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: colorOf(p.id) }} />
                                        <span className="max-w-[70px] truncate">{!pass && p.id === myId ? 'You' : p.name}</span>
                                        <span className="text-slate-400">{gs.positions?.[p.id] || 0}</span>
                                    </span>
                                ))}
                            </div>
                            <div className="mt-3 flex gap-2">
                                <button onClick={leave} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><House size={17} /> Home</button>
                                {canRestart ? (
                                    <button onClick={playAgain} className="flex-[1.5] min-h-[48px] rounded-2xl font-display text-lg font-black text-[#1a1033] bg-gradient-to-b from-yellow-200 to-amber-400 shadow-[0_4px_0_#b45309] flex items-center justify-center gap-1.5 active:translate-y-[2px] active:shadow-[0_2px_0_#b45309]">
                                        <RotateCcw size={18} /> Play again
                                    </button>
                                ) : (
                                    <div className="flex-[1.5] min-h-[48px] px-2 rounded-2xl bg-white/5 border border-white/10 grid place-items-center text-[12px] text-slate-300 leading-tight">Waiting for the host to start a new game…</div>
                                )}
                            </div>
                        </div>
                    </motion.div>
                ) : gs.winner ? (
                    <div className="text-sm font-bold text-amber-200">{winnerP?.name || 'Someone'} reached 100…</div>
                ) : (
                    <>
                        <div ref={diceRef} className="relative grid place-items-center touch-manipulation" onPointerDown={roll}>
                            {isMyTurn && !rolling && (
                                <span className="sl-glow pointer-events-none absolute rounded-full" style={{ width: dieSize * 1.7, height: dieSize * 1.7, background: `radial-gradient(circle, ${colorOf(myId)}aa 0%, transparent 68%)` }} />
                            )}
                            <Dice3D value={face} rolling={rolling} size={dieSize} onClick={e => { if (e?.detail === 0) roll(); }} disabled={!isMyTurn || rolling}
                                color={isMyTurn ? '#ffffff' : '#cbd5e1'} />
                        </div>
                        <AnimatePresence mode="wait">
                            <motion.div key={status} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                                className={`text-sm font-bold text-center ${isMyTurn ? (sixAgain ? 'text-amber-300' : 'text-emerald-300') : 'text-slate-300'}`}>
                                {status}
                            </motion.div>
                        </AnimatePresence>
                        {cpu && !pass && (
                            <div className="mt-0.5 flex items-center gap-2 text-[12px] font-bold">
                                <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/15 tabular-nums">Roll {myRolls}</span>
                                {best > 0 && <span className="px-2 py-0.5 rounded-full bg-amber-300/10 border border-amber-300/25 text-amber-200 flex items-center gap-1"><Crown size={12} className="fill-amber-300 text-amber-400" /> Best win {best} rolls</span>}
                            </div>
                        )}
                        {cpu && <div className="text-[11px] text-cyan-200/80 flex items-center gap-1"><Shield size={12} className="fill-cyan-400/50" /> Grab a shield — it blocks one snake bite</div>}
                    </>
                )}
            </div>
        </div>
    );
}
