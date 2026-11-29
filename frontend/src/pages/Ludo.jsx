import React, { useContext, useState, useEffect } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate, useLocation } from 'react-router-dom';
import { processLudoMove, canMoveAnyToken, LUDO_CONFIG, SAFE_SPOTS } from '../utils/ludoEngine';
import { motion } from 'framer-motion';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import VoiceChat from '../components/VoiceChat';
import EmojiOverlay from '../components/EmojiOverlay';
import VFXOverlay from '../components/VFXOverlay';
import Dice3D from '../components/Dice3D';
import { adaptiveSkill } from '../utils/difficulty';
import { playSound } from '../utils/audio';

import PortraitAvatar from '../components/Avatar';
// Ludo 52-step peripheral track coordinates (x=col, y=row)
// Ludo 52-step peripheral track coordinates (x=col, y=row)
// Starting from Red's start (TopVertical column 6, row 1) and going clockwise.
const TRACK = [
    { x: 6, y: 1 }, { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 1 }, { x: 8, y: 2 }, { x: 8, y: 3 }, { x: 8, y: 4 }, { x: 8, y: 5 },
    { x: 9, y: 6 }, { x: 10, y: 6 }, { x: 11, y: 6 }, { x: 12, y: 6 }, { x: 13, y: 6 }, { x: 14, y: 6 }, { x: 14, y: 7 }, { x: 14, y: 8 },
    { x: 13, y: 8 }, { x: 12, y: 8 }, { x: 11, y: 8 }, { x: 10, y: 8 }, { x: 9, y: 8 },
    { x: 8, y: 9 }, { x: 8, y: 10 }, { x: 8, y: 11 }, { x: 8, y: 12 }, { x: 8, y: 13 }, { x: 8, y: 14 }, { x: 7, y: 14 }, { x: 6, y: 14 },
    { x: 6, y: 13 }, { x: 6, y: 12 }, { x: 6, y: 11 }, { x: 6, y: 10 }, { x: 6, y: 9 },
    { x: 5, y: 8 }, { x: 4, y: 8 }, { x: 3, y: 8 }, { x: 2, y: 8 }, { x: 1, y: 8 }, { x: 0, y: 8 }, { x: 0, y: 7 }, { x: 0, y: 6 },
    { x: 1, y: 6 }, { x: 2, y: 6 }, { x: 3, y: 6 }, { x: 4, y: 6 }, { x: 5, y: 6 },
    { x: 6, y: 5 }, { x: 6, y: 4 }, { x: 6, y: 3 }, { x: 6, y: 2 }
];

const getGlobalPos = (color, relPos) => {
    if (relPos < 0 || relPos > 51) return null; // 0-51 is main path
    const offsets = { red: 43, blue: 4, yellow: 30, green: 17 };
    return (offsets[color] + relPos) % 52;
};

const getPosCoordinates = (color, tokenIdx, relPos) => {
    if (relPos === -1) {
        // precise clusters within the 4 round sandpits.
        const bases = {
            red: [{ x: 1.5, y: 1.5 }, { x: 3.5, y: 1.5 }, { x: 1.5, y: 3.5 }, { x: 3.5, y: 3.5 }],
            blue: [{ x: 10.5, y: 1.5 }, { x: 12.5, y: 1.5 }, { x: 10.5, y: 3.5 }, { x: 12.5, y: 3.5 }],
            yellow: [{ x: 1.5, y: 10.5 }, { x: 3.5, y: 10.5 }, { x: 1.5, y: 12.5 }, { x: 3.5, y: 12.5 }],
            green: [{ x: 10.5, y: 10.5 }, { x: 12.5, y: 10.5 }, { x: 10.5, y: 12.5 }, { x: 12.5, y: 12.5 }]
        };
        return bases[color][tokenIdx];
    }

    if (relPos >= 0 && relPos <= 51) {
        return TRACK[getGlobalPos(color, relPos)];
    }

    // Home Stretches
    // 100-104 (Red), 200-204 (Green), 300-304 (Yellow), 400-404 (Blue)
    if (relPos >= 100 && relPos <= 104) { // red (Left to center)
        const step = relPos - 100 + 1; // 1 to 5
        return { x: step, y: 7 };
    }
    if (relPos >= 200 && relPos <= 204) { // green (Right to center)
        const step = relPos - 200 + 1; // 1 to 5
        return { x: 14 - step, y: 7 };
    }
    if (relPos >= 300 && relPos <= 304) { // yellow (Bottom to center)
        const step = relPos - 300 + 1; // 1 to 5
        return { x: 7, y: 14 - step };
    }
    if (relPos >= 400 && relPos <= 404) { // blue (Top to center)
        const step = relPos - 400 + 1; // 1 to 5
        return { x: 7, y: step };
    }

    if (relPos === 999) { // Finished in center
        return { x: 7, y: 7 };
    }
    return null;
};

const COLOR_MAP = {
    red: '#ef3b3b',
    green: '#1fb455',
    yellow: '#f6c21c',
    blue: '#2f7bf0'
};

// ── offline engine (same rules as the server) ───────────────────
const BOTS = [['Robo', '🤖'], ['Chitti', '👾'], ['Bolt', '⚡']];
const clone = (o) => JSON.parse(JSON.stringify(o));
const PASS_AVATARS = ['🦁', '🐼', '🦊', '🐯'];
function newLocalLudo(me, bots, humans = 0) {
    const count = humans || bots + 1;
    const colorsFor = count === 2 ? ['red', 'green'] : ['red', 'blue', 'green', 'yellow'];
    const players = humans
        ? Array.from({ length: humans }, (_, i) => ({ id: `p${i + 1}`, name: i === 0 ? me.name : `Player ${i + 1}`, avatar: i === 0 && me.avatar ? me.avatar : PASS_AVATARS[i] }))
        : [me, ...BOTS.slice(0, bots).map(([name, avatar], i) => ({ id: `cpu${i + 1}`, name, avatar, bot: true }))];
    return {
        players, turn: players[0].id, winner: null, lastDice: 1, diceRolled: false, history: [],
        colors: Object.fromEntries(players.map((p, i) => [p.id, colorsFor[i]])),
        tokens: Object.fromEntries(players.map(p => [p.id, [-1, -1, -1, -1]])),
        sixStreak: Object.fromEntries(players.map(p => [p.id, 0])),
    };
}
const nextTurn = (g, id) => g.players[(g.players.findIndex(p => p.id === id) + 1) % g.players.length].id;
function localRollLudo(g0, id) {
    if (g0.winner || g0.turn !== id || g0.diceRolled) return g0;
    const g = clone(g0);
    const dice = Math.floor(Math.random() * 6) + 1;
    g.lastDice = dice; g.diceRolled = true;
    g.sixStreak[id] = dice === 6 ? (g.sixStreak[id] || 0) + 1 : 0;
    if (g.sixStreak[id] === 3) { g.sixStreak[id] = 0; g.diceRolled = false; g.turn = nextTurn(g, id); return g; }
    g.history = [...g.history, { userId: id, type: 'roll', value: dice }].slice(-10);
    if (!canMoveAnyToken(id, g.colors[id], dice, g.tokens[id])) { g.diceRolled = false; g.turn = nextTurn(g, id); }
    return g;
}
function localMoveLudo(g0, id, t) {
    if (g0.turn !== id || !g0.diceRolled) return g0;
    const g = clone(g0);
    const r = processLudoMove(id, g.colors[id], t, g.lastDice, g);
    if (!r.success) return g0;
    g.diceRolled = false;
    if (r.capturedUser) g.history = [...g.history, { userId: id, type: 'capture', victim: r.capturedUser }].slice(-10);
    if (r.hasWon) g.winner = id;
    else if (!r.extraTurn) g.turn = nextTurn(g, id);
    return g;
}
// computer picks the best token: capture > finish > leave base > safe star > furthest
function botChoice(g, id) {
    let best = null, bestScore = -Infinity;
    const noise = 3 + (1 - adaptiveSkill('/ludo')) * 70;
    for (let t = 0; t < 4; t++) {
        const sim = clone(g);
        const before = sim.tokens[id][t];
        const r = processLudoMove(id, sim.colors[id], t, sim.lastDice, sim);
        if (!r.success) continue;
        const after = sim.tokens[id][t];
        let score = Math.random() * noise;
        if (r.capturedUser) score += 100;
        if (after === 999) score += 80;
        if (before === -1) score += 40;
        if (after >= 0 && after <= 50 && SAFE_SPOTS.includes((LUDO_CONFIG[sim.colors[id]].start + after) % 52)) score += 20;
        if (after >= 100 && after < 999) score += 25;
        score += Math.max(0, Math.min(after, 60)) * 0.3;
        if (score > bestScore) { bestScore = score; best = t; }
    }
    return best;
}

export default function Ludo() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();

    const [isRolling, setIsRolling] = useState(false);
    const [currentFace, setCurrentFace] = useState(1);

    const query = new URLSearchParams(useLocation().search);
const pass = query.get('mode') === 'pass';
    const cpu = query.get('mode') === 'cpu' || pass;           // both run fully offline
    const botCount = Math.min(3, Math.max(1, +query.get('bots') || 1));
    const humanCount = pass ? Math.min(4, Math.max(2, +query.get('players') || 2)) : 0;
    const meRef = React.useRef({ id: user?.id || 'me', name: user?.name || 'You', avatar: user?.avatar });
    const freshLocal = () => newLocalLudo(meRef.current, botCount, humanCount);
    const [local, setLocal] = useState(() => (cpu ? freshLocal() : null));
    // in Pass & Play whoever's turn it is controls the phone
    const myId = pass ? local?.turn : cpu ? meRef.current.id : user?.id;
    const safeGameState = (cpu ? local : gameState) || { players: [], winner: null, turn: null, tokens: {}, colors: {}, history: [] };
    const isMyTurn = safeGameState.turn === myId;

    // Keep dice dots in sync, and flicker randomly while rolling
    useEffect(() => {
        let interval;
        if (isRolling) {
            interval = setInterval(() => {
                setCurrentFace(Math.floor(Math.random() * 6) + 1);
            }, 80);
        } else {
            // Force sync when not rolling
            if (safeGameState.lastDice) {
                setCurrentFace(safeGameState.lastDice);
            }
        }
        return () => {
            if (interval) clearInterval(interval);
        };
    }, [isRolling, safeGameState.lastDice]);

    const [vfxType, setVfxType] = useState(null);
    const [vfxTrigger, setVfxTrigger] = useState(0);

    const prevHistoryLength = React.useRef(safeGameState.history?.length || 0);
    useEffect(() => {
        if (safeGameState.history?.length > prevHistoryLength.current) {
            const latest = safeGameState.history[safeGameState.history.length - 1];
            if (latest.type === 'capture') {
                playSound('cut');
                setVfxType('kill');
                setVfxTrigger(v => v + 1);
            }
        }
        prevHistoryLength.current = safeGameState.history?.length || 0;
    }, [safeGameState.history]);

    const prevWinner = React.useRef(safeGameState.winner);
    useEffect(() => {
        if (!prevWinner.current && safeGameState.winner) {
            setVfxType('victory');
            setVfxTrigger(v => v + 1);
            playSound(safeGameState.winner === myId ? 'win' : 'lose');
        }
        prevWinner.current = safeGameState.winner;
    }, [safeGameState.winner]);

    const handleRoll = () => {
        if (!isMyTurn || safeGameState.winner || safeGameState.diceRolled) return;
        setIsRolling(true);
        playSound('dice');
        if (cpu) setLocal(g => localRollLudo(g, myId));
        else socket.emit('rollDiceLudo', { roomCode, userId: user.id });
        setTimeout(() => {
            setIsRolling(false);
        }, 600);
    };

    const handleTokenClick = (tokenIndex, ownerId) => {
        if (!isMyTurn || ownerId !== myId || !safeGameState.diceRolled) return;

        const dice = safeGameState.lastDice;
        const pos = safeGameState.tokens[myId][tokenIndex];

        // The validation is handled natively by the backend, the UI relies on valid boolean merely for cursor rendering
        let valid = false;
        if (pos === -1 && dice === 6) valid = true;
        if (pos >= 0 && pos <= 50) valid = true; // simplifying valid rendering proxy
        if (pos >= 100 && pos <= 404) valid = true;

        if (valid) {
            if (cpu) setLocal(g => localMoveLudo(g, myId, tokenIndex));
            else socket.emit('moveTokenLudo', { roomCode, userId: user.id, tokenIndex });
        }
    };

    const leaveRoom = () => {
        if (!cpu) { setRoomCode(null); setGameType(null); }
        navigate('/');
    };

    // computer players: roll, then move after a short "thinking" pause
    useEffect(() => {
        if (!cpu || !local || local.winner) return;
        const bot = local.players.find(p => p.id === local.turn && p.bot);
        if (!bot) return;
        const t = setTimeout(() => {
            if (!local.diceRolled) { playSound('dice', { haptic: false }); setLocal(g => localRollLudo(g, bot.id)); }
            else {
                const choice = botChoice(local, bot.id);
                if (choice != null) setLocal(g => localMoveLudo(g, bot.id, choice));
            }
        }, local.diceRolled ? 750 : 1100);
        return () => clearTimeout(t);
    }, [cpu, local]);

    const [displayTokens, setDisplayTokens] = useState({});

    useEffect(() => {
        if (!safeGameState.tokens) return;

        // Initialize if empty
        if (Object.keys(displayTokens).length === 0) {
            setDisplayTokens(JSON.parse(JSON.stringify(safeGameState.tokens)));
            return;
        }

        // Find what moved
        Object.keys(safeGameState.tokens).forEach(pId => {
            const current = safeGameState.tokens[pId];
            const displayed = displayTokens[pId];

            if (displayed) {
                current.forEach((targetPos, tIdx) => {
                    const startPos = displayed[tIdx];
                    if (startPos !== targetPos) {
                        if (targetPos === -1 || targetPos === 0 || targetPos >= 100) {
                            // Instant jump for reset/base/entering home corridor or arriving at finish
                            setDisplayTokens(prev => ({
                                ...prev,
                                [pId]: prev[pId].map((v, i) => i === tIdx ? targetPos : v)
                            }));
                        } else {
                            // Sequential move up to target pos logic on main board
                            // (If crossing bounds, we skip for now and insta jump)
                            if (targetPos < startPos) {
                                setDisplayTokens(prev => ({
                                    ...prev,
                                    [pId]: prev[pId].map((v, i) => i === tIdx ? targetPos : v)
                                }));
                            } else {
                                let currentStep = startPos;
                                const interval = setInterval(() => {
                                    currentStep++;
                                    playSound('step', { haptic: false });
                                    setDisplayTokens(prev => ({
                                        ...prev,
                                        [pId]: prev[pId].map((v, i) => i === tIdx ? currentStep : v)
                                    }));
                                    if (currentStep >= targetPos) clearInterval(interval);
                                }, 150);
                            }
                        }
                    }
                });
            }
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [safeGameState.tokens]);

    // ── sounds for other players' rolls / captures ─────────────
    const lastRollKey = React.useRef(`${safeGameState.turn}-${safeGameState.lastDice}-${safeGameState.diceRolled}`);
    useEffect(() => {
        const key = `${safeGameState.turn}-${safeGameState.lastDice}-${safeGameState.diceRolled}`;
        if (key !== lastRollKey.current) {
            if (safeGameState.diceRolled && safeGameState.turn !== myId) playSound('dice', { haptic: false });
            if (!safeGameState.diceRolled && safeGameState.turn === myId && !safeGameState.winner) playSound('turn');
            lastRollKey.current = key;
        }
    }, [safeGameState.turn, safeGameState.lastDice, safeGameState.diceRolled, safeGameState.winner, myId]);

    const [boardPx, setBoardPx] = useState(340);
    useEffect(() => {
        const fit = () => setBoardPx(Math.floor(Math.min(window.innerWidth - 12, window.innerHeight - 250, 620)));
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, []);

    if (!cpu && (!user || !roomCode)) return null;

    const players = safeGameState.players || [];
    const colorOfPlayer = (id) => safeGameState.colors?.[id];
    const turnColor = colorOfPlayer(safeGameState.turn);
    const playerByColor = (c) => players.find(p => colorOfPlayer(p.id) === c);
    const cell = boardPx / 15;

    // which cells are safe stars / starts (global track index)
    const START = { red: 43, blue: 4, green: 17, yellow: 30 };
    const startCells = Object.entries(START).map(([c, i]) => ({ c, ...TRACK[i] }));
    const starCells = Object.values(START).map(i => TRACK[(i + 8) % 52]);
    const LANE = [
        ...[1, 2, 3, 4, 5].map(x => ({ x, y: 7, c: 'red' })),
        ...[9, 10, 11, 12, 13].map(x => ({ x, y: 7, c: 'green' })),
        ...[9, 10, 11, 12, 13].map(y => ({ x: 7, y, c: 'yellow' })),
        ...[1, 2, 3, 4, 5].map(y => ({ x: 7, y, c: 'blue' })),
    ];
    const YARDS = { red: [0, 0], blue: [9, 0], yellow: [0, 9], green: [9, 9] };

    // stack offsets when several tokens share a cell
    const placed = [];
    players.forEach(p => {
        const c = colorOfPlayer(p.id);
        const arr = safeGameState.tokens?.[p.id];
        if (!c || !arr) return;
        arr.forEach((_, tIdx) => {
            const relPos = displayTokens[p.id]?.[tIdx] ?? arr[tIdx];
            const coords = getPosCoordinates(c, tIdx, relPos);
            if (!coords) return;
            const actual = arr[tIdx];
            const canMove = isMyTurn && p.id === myId && safeGameState.diceRolled && !safeGameState.winner &&
                ((actual === -1 && safeGameState.lastDice === 6) || (actual >= 0 && actual <= 51) || (actual >= 100 && actual <= 404));
            placed.push({ p, c, tIdx, coords, canMove, key: `${Math.round(coords.x * 2)}-${Math.round(coords.y * 2)}` });
        });
    });
    const groups = {};
    placed.forEach(t => { (groups[t.key] = groups[t.key] || []).push(t); });

    const youLabel = (p) => (pass ? p.name : p.id === myId ? 'You' : p.name);
    const Corner = ({ color, align }) => {
        const p = playerByColor(color);
        const active = p && safeGameState.turn === p.id && !safeGameState.winner;
        const mine = active && isMyTurn;
        const hex = COLOR_MAP[color];
        return (
            <div className={`flex items-center gap-2 ${align === 'right' ? 'flex-row-reverse' : ''} ${p ? '' : 'opacity-30'}`}>
                {/* dice box: the dice sits in the box of whoever's turn it is */}
                <div className={`relative w-[58px] h-[58px] rounded-2xl grid place-items-center border-2 ${active ? 'ludo-active' : ''}`}
                    style={{ background: active ? `color-mix(in srgb, ${hex} 28%, #0b0a22)` : 'rgba(255,255,255,0.05)', borderColor: active ? hex : 'rgba(255,255,255,0.12)', '--glow': hex }}>
                    {active && (
                        <div className="scale-[0.62] -m-6">
                            <Dice3D value={currentFace || 1} rolling={isRolling} size={60} onClick={handleRoll}
                                disabled={!mine || safeGameState.diceRolled || isRolling} />
                        </div>
                    )}
                    {mine && !safeGameState.diceRolled && !isRolling && (
                        <span className={`absolute ${align === 'right' ? '-left-5' : '-right-5'} top-1/2 -translate-y-1/2 text-lg ludo-point`} style={{ color: hex }}>{align === 'right' ? '▶' : '◀'}</span>
                    )}
                </div>
                <div className={`leading-tight min-w-0 ${align === 'right' ? 'text-right' : ''}`}>
                    <div className="flex items-center gap-1.5" style={{ flexDirection: align === 'right' ? 'row-reverse' : 'row' }}>
                        <span className="w-7 h-7 rounded-full grid place-items-center text-sm border-2 border-white/90" style={{ background: hex }}>
                            {p ? (/^a\d+$/.test(p.avatar || '') ? <PortraitAvatar id={p.avatar} size={26} /> : (p.avatar && p.avatar.length <= 2) ? p.avatar : p.name[0]?.toUpperCase()) : '+'}
                        </span>
                        <span className="text-sm font-bold text-white truncate max-w-[92px]">{p ? youLabel(p) : 'Waiting…'}</span>
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider mt-0.5" style={{ color: hex }}>
                        {safeGameState.winner === p?.id && p ? '🏆 Winner' : active ? (safeGameState.diceRolled ? 'Moving…' : 'Rolling') : color}
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="min-h-screen flex flex-col items-center text-white bg-[radial-gradient(ellipse_at_top,#3b2a7a_0%,#1a1442_50%,#0b0a22_100%)] pb-[max(env(safe-area-inset-bottom),10px)]">
            <EmojiOverlay />
            <VFXOverlay type={vfxType} trigger={vfxTrigger} message={safeGameState.winner === myId ? 'VICTORY' : 'DEFEAT'} />

            {/* Header */}
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">Ludo</div>
                    <div className="mt-1 text-xs text-violet-200/90 font-mono tracking-[0.25em]">{pass ? 'Pass & Play · offline' : cpu ? 'vs Computer · offline' : roomCode}</div>
                </div>
                {!cpu && <VoiceChat />}
            </header>

            {/* Top corners */}
            <div className="flex justify-between items-center px-1 mb-2" style={{ width: boardPx }}>
                <Corner color="red" />
                <Corner color="blue" align="right" />
            </div>

            {/* Board */}
            <div className="relative rounded-2xl p-1.5 bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)]">
                <div className="relative rounded-xl overflow-hidden bg-white" style={{ width: boardPx, height: boardPx }}>
                    <svg viewBox="0 0 15 15" className="absolute inset-0 w-full h-full">
                        <defs>
                            {Object.entries(COLOR_MAP).map(([c, hex]) => (
                                <linearGradient key={c} id={`yard-${c}`} x1="0" y1="0" x2="1" y2="1">
                                    <stop offset="0" stopColor={`color-mix(in srgb, ${hex} 75%, #fff)`} />
                                    <stop offset="1" stopColor={`color-mix(in srgb, ${hex} 80%, #000)`} />
                                </linearGradient>
                            ))}
                        </defs>
                        {/* track cells */}
                        {TRACK.map((t, i) => <rect key={`t${i}`} x={t.x + 0.03} y={t.y + 0.03} width="0.94" height="0.94" rx="0.12" fill="#fff" stroke="#cbd5e1" strokeWidth="0.04" />)}
                        {LANE.map((l, i) => <rect key={`l${i}`} x={l.x + 0.03} y={l.y + 0.03} width="0.94" height="0.94" rx="0.12" fill={COLOR_MAP[l.c]} />)}
                        {startCells.map(s => (
                            <g key={`s${s.c}`}>
                                <rect x={s.x + 0.03} y={s.y + 0.03} width="0.94" height="0.94" rx="0.12" fill={COLOR_MAP[s.c]} />
                                <text x={s.x + 0.5} y={s.y + 0.72} textAnchor="middle" fontSize="0.62" fontWeight="900" fill="#fff">
                                    {{ red: '→', blue: '↓', green: '←', yellow: '↑' }[s.c]}
                                </text>
                            </g>
                        ))}
                        {starCells.map((s, i) => (
                            <path key={`st${i}`} transform={`translate(${s.x + 0.5} ${s.y + 0.52}) scale(0.034)`} fill="#94a3b8"
                                d="M0,-10 L2.9,-4 L9.5,-3.1 L4.7,1.5 L5.9,8.1 L0,5 L-5.9,8.1 L-4.7,1.5 L-9.5,-3.1 L-2.9,-4 Z" />
                        ))}
                        {/* yards */}
                        {Object.entries(YARDS).map(([c, [x, y]]) => (
                            <g key={`y${c}`}>
                                <rect x={x} y={y} width="6" height="6" fill={`url(#yard-${c})`} />
                                {playerByColor(c) && (
                                    <text x={x + 3} y={c === 'red' || c === 'blue' ? y + 0.68 : y + 5.72} textAnchor="middle" fontSize="0.56" fontWeight="800" fill="#fff" fontFamily="Outfit, sans-serif"
                                        style={{ paintOrder: 'stroke', stroke: 'rgba(0,0,0,0.25)', strokeWidth: 0.08 }}>
                                        {youLabel(playerByColor(c)).slice(0, 14)}
                                    </text>
                                )}
                                <rect x={x + 0.9} y={y + 0.9} width="4.2" height="4.2" rx="0.5" fill="#fff" />
                                <rect x={x + 0.9} y={y + 0.9} width="4.2" height="4.2" rx="0.5" fill="none" stroke="#000" strokeOpacity="0.08" strokeWidth="0.08" />
                                {[[2, 2], [4, 2], [2, 4], [4, 4]].map(([dx, dy], i) => (
                                    <g key={i}>
                                        <circle cx={x + dx} cy={y + dy} r="0.62" fill={COLOR_MAP[c]} opacity="0.18" />
                                        <circle cx={x + dx} cy={y + dy} r="0.5" fill="none" stroke={COLOR_MAP[c]} strokeWidth="0.1" />
                                    </g>
                                ))}
                            </g>
                        ))}
                        {/* centre home */}
                        <polygon points="6,6 6,9 7.5,7.5" fill={COLOR_MAP.red} />
                        <polygon points="6,6 9,6 7.5,7.5" fill={COLOR_MAP.blue} />
                        <polygon points="9,6 9,9 7.5,7.5" fill={COLOR_MAP.green} />
                        <polygon points="6,9 9,9 7.5,7.5" fill={COLOR_MAP.yellow} />
                        <text x="7.5" y="7.85" textAnchor="middle" fontSize="1" >🏠</text>
                    </svg>

                    {/* Tokens */}
                    {Object.values(groups).flatMap(g => g.map((t, i) => {
                        const spread = g.length > 1 ? (i - (g.length - 1) / 2) * 0.32 : 0;
                        const left = (t.coords.x + 0.5 + spread) * cell - cell * 0.42;
                        const top = (t.coords.y + 0.5) * cell - cell * 0.78;
                        const hex = COLOR_MAP[t.c];
                        return (
                            <motion.button
                                key={`${t.p.id}-t${t.tIdx}`}
                                type="button"
                                initial={false}
                                animate={{ left, top }}
                                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                                onClick={() => t.canMove && handleTokenClick(t.tIdx, t.p.id)}
                                className={`absolute ${t.canMove ? 'z-40 ludo-can-move' : 'z-30 pointer-events-none'}`}
                                style={{ width: cell * 0.84, height: cell * 1.05 }}
                                data-fx="off"
                                aria-label={`${t.c} token ${t.tIdx + 1}`}
                            >
                                <svg viewBox="0 0 20 25" className="w-full h-full overflow-visible">
                                    <ellipse cx="10" cy="23" rx="7" ry="2" fill="#000" opacity="0.35" />
                                    <path d="M10 24 C4 17 2.5 13 2.5 9.5 A7.5 7.5 0 0 1 17.5 9.5 C17.5 13 16 17 10 24 Z" fill={hex} stroke="#fff" strokeWidth="1.4" />
                                    <circle cx="10" cy="9.5" r="4.2" fill="#fff" />
                                    <circle cx="10" cy="9.5" r="2.8" fill={hex} />
                                    <ellipse cx="7.3" cy="5.6" rx="2.6" ry="1.4" fill="#fff" opacity="0.55" transform="rotate(-30 7.3 5.6)" />
                                </svg>
                            </motion.button>
                        );
                    }))}
                </div>
            </div>

            {/* Bottom corners */}
            <div className="flex justify-between items-center px-1 mt-2" style={{ width: boardPx }}>
                <Corner color="yellow" />
                <Corner color="green" align="right" />
            </div>

            {/* Status */}
            <div className="flex-1 flex flex-col items-center justify-center min-h-[90px] px-4 text-center">
                {safeGameState.winner ? (
                    <div>
                        <div className="text-2xl font-extrabold text-yellow-300">{!pass && safeGameState.winner === myId ? 'You won! 🎉' : `${players.find(p => p.id === safeGameState.winner)?.name || 'Someone'} won! 🎉`}</div>
                        <button onClick={() => (cpu ? setLocal(freshLocal()) : socket.emit('restartGame', { roomCode, userId: user.id }))} className="mt-3 btn-primary"><RotateCcw size={18} /> Play again</button>
                    </div>
                ) : (
                    <div className={`text-sm font-bold ${isMyTurn ? 'text-emerald-300' : 'text-slate-300'}`}>
                        {!cpu && players.length < 2 ? `Share code ${roomCode} to start` :
                            pass ? `${players.find(p => p.id === safeGameState.turn)?.name || 'Player'} — ${safeGameState.diceRolled ? 'tap a glowing token' : 'tap your dice'}` :
                                isMyTurn ? (safeGameState.diceRolled ? 'Tap a glowing token to move' : 'Your turn — tap your dice') :
                                    `${players.find(p => p.id === safeGameState.turn)?.name || 'Player'}'s turn`}
                    </div>
                )}
            </div>
        </div>
    );
}
