import React, { useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate, useLocation } from 'react-router-dom';
import { processLudoMove, canMoveAnyToken, LUDO_CONFIG, SAFE_SPOTS } from '../utils/ludoEngine';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, HelpCircle, Dice5, Swords, Flag, Clover, Star } from 'lucide-react';
import VoiceChat from '../components/VoiceChat';
import InviteButton from '../components/InviteButton';
import EmojiOverlay from '../components/EmojiOverlay';
import { adaptiveSkill } from '../utils/difficulty';
import { playSound, shake, vibrate } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { comboSound, burst, popText, flyCoins, nearMiss, hitStop, praise } from '../utils/rush';
import PortraitAvatar from '../components/Avatar';
import LudoDice from './ludo/LudoDice';
import LudoEndCard from './ludo/LudoEndCard';
import {
    hopTick, diceRattle, diceLand, whoosh, thud, sadTrombone, sparkleTone,
    pathBetween, globalOf, isSafeGlobal, stepsLeft, legalMoves, BOT_CAST, pick,
} from './ludo/ludoFx';

// Ludo 52-step peripheral track coordinates (x=col, y=row), clockwise from Red's start.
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
    if (relPos < 0 || relPos > 51) return null;
    const offsets = { red: 43, blue: 4, yellow: 30, green: 17 };
    return (offsets[color] + relPos) % 52;
};
// finished tokens rest on the four arms of the centre, one per colour side
const FINISH = { red: [6.35, 7], blue: [7, 6.35], green: [7.65, 7], yellow: [7, 7.65] };
const getPosCoordinates = (color, tokenIdx, relPos) => {
    if (relPos === -1) {
        const bases = {
            red: [{ x: 1.5, y: 1.5 }, { x: 3.5, y: 1.5 }, { x: 1.5, y: 3.5 }, { x: 3.5, y: 3.5 }],
            blue: [{ x: 10.5, y: 1.5 }, { x: 12.5, y: 1.5 }, { x: 10.5, y: 3.5 }, { x: 12.5, y: 3.5 }],
            yellow: [{ x: 1.5, y: 10.5 }, { x: 3.5, y: 10.5 }, { x: 1.5, y: 12.5 }, { x: 3.5, y: 12.5 }],
            green: [{ x: 10.5, y: 10.5 }, { x: 12.5, y: 10.5 }, { x: 10.5, y: 12.5 }, { x: 12.5, y: 12.5 }]
        };
        return bases[color][tokenIdx];
    }
    if (relPos >= 0 && relPos <= 51) return TRACK[getGlobalPos(color, relPos)];
    if (relPos >= 100 && relPos <= 104) return { x: relPos - 99, y: 7 };
    if (relPos >= 200 && relPos <= 204) return { x: 14 - (relPos - 199), y: 7 };
    if (relPos >= 300 && relPos <= 304) return { x: 7, y: 14 - (relPos - 299) };
    if (relPos >= 400 && relPos <= 404) return { x: 7, y: relPos - 399 };
    if (relPos === 999) { const [x, y] = FINISH[color]; return { x, y }; }
    return null;
};

const COLOR_MAP = { red: '#f43f5e', green: '#10b981', yellow: '#f5b70a', blue: '#3b82f6' };

// ── offline engine (same rules as the server) ───────────────────
const clone = (o) => JSON.parse(JSON.stringify(o));
const PASS_AVATARS = ['a1', 'a8', 'a13', 'a15']; // illustrated portraits
function newLocalLudo(me, bots, humans = 0) {
    const count = humans || bots + 1;
    const colorsFor = count === 2 ? ['red', 'green'] : ['red', 'blue', 'green', 'yellow'];
    const players = humans
        ? Array.from({ length: humans }, (_, i) => ({ id: `p${i + 1}`, name: i === 0 ? (me.name === 'You' ? 'Player 1' : me.name) : `Player ${i + 1}`, avatar: i === 0 && me.avatar ? me.avatar : PASS_AVATARS[i] }))
        : [me, ...BOT_CAST.slice(0, bots).map((b, i) => ({ id: `cpu${i + 1}`, name: b.name, avatar: b.avatar, bot: true, cast: i }))];
    return {
        players, turn: players[0].id, winner: null, lastDice: 1, diceRolled: false, history: [],
        colors: Object.fromEntries(players.map((p, i) => [p.id, colorsFor[i]])),
        tokens: Object.fromEntries(players.map(p => [p.id, [-1, -1, -1, -1]])),
        sixStreak: Object.fromEntries(players.map(p => [p.id, 0])),
        luck: Object.fromEntries(players.map(p => [p.id, 0])),   // offline twist: lucky-charm meter
    };
}
const LUCK_MAX = 3;
const nextTurn = (g, id) => g.players[(g.players.findIndex(p => p.id === id) + 1) % g.players.length].id;
function localRollLudo(g0, id) {
    if (g0.winner || g0.turn !== id || g0.diceRolled) return g0;
    const g = clone(g0);
    // Lucky charm (our twist, offline only): 3 misses while every token is stuck in base
    // charge the charm, and the next roll is a guaranteed six.
    const stuck = g.tokens[id].every(p => p === -1 || p === 999);
    g.luck = g.luck || {};
    const lucky = stuck && (g.luck[id] || 0) >= LUCK_MAX;
    const dice = lucky ? 6 : Math.floor(Math.random() * 6) + 1;
    g.luck[id] = stuck && dice !== 6 ? (g.luck[id] || 0) + 1 : 0;
    g.lucky = lucky;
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
// computer picks the best token: capture > finish > leave base > safe star > furthest, avoids danger
function botChoice(g, id) {
    let best = null, bestScore = -Infinity;
    const skill = adaptiveSkill('/ludo');
    const noise = 3 + (1 - skill) * 70;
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

// timings (ms)
const TUMBLE = 640, BOT_TUMBLE = 400, LAND = 580, HOP = 150, IMPACT = 140, FLY = 680;
const RECORD_KEY = 'sv_ludo_record';
const loadRecord = () => { try { return { wins: 0, streak: 0, bestStreak: 0, games: 0, ...JSON.parse(localStorage.getItem(RECORD_KEY) || '{}') }; } catch { return { wins: 0, streak: 0, bestStreak: 0, games: 0 }; } };
const saveRecord = (r) => { try { localStorage.setItem(RECORD_KEY, JSON.stringify(r)); } catch { /* private mode */ } };
const seenHelp = () => { try { return localStorage.getItem('sv_seen_ludo') === '1'; } catch { return true; } };

const STYLE = `
@keyframes ludo-hop{0%{transform:translateY(0) scale(1,1)}45%{transform:translateY(-58%) scale(.9,1.12)}80%{transform:translateY(0) scale(1.2,.78)}100%{transform:translateY(0) scale(1,1)}}
@keyframes ludo-hop-big{0%{transform:translateY(0) scale(1,1)}10%{transform:translateY(0) scale(1.2,.75)}50%{transform:translateY(-130%) scale(.88,1.15)}85%{transform:translateY(0) scale(1.22,.76)}100%{transform:translateY(0) scale(1,1)}}
@keyframes ludo-fly{0%{transform:translateY(0) rotate(0) scale(1)}45%{transform:translateY(-190%) rotate(380deg) scale(1.45)}100%{transform:translateY(0) rotate(720deg) scale(1)}}
.ludo-hop{animation:ludo-hop ${HOP + 10}ms ease-out;transform-origin:50% 92%}
.ludo-hop-big{animation:ludo-hop-big 330ms ease-out;transform-origin:50% 92%}
.ludo-fly{animation:ludo-fly ${FLY}ms cubic-bezier(.3,.7,.4,1);transform-origin:50% 60%}
@keyframes ludo-fade{0%{opacity:.6;transform:translate(-50%,-50%) scale(1)}100%{opacity:0;transform:translate(-50%,-50%) scale(.25)}}
.ludo-trail{position:absolute;border-radius:50%;pointer-events:none;animation:ludo-fade .42s ease-out forwards}
@keyframes ludo-ring{0%{opacity:1;transform:translate(-50%,-50%) scale(.3)}100%{opacity:0;transform:translate(-50%,-50%) scale(2.6)}}
.ludo-ring{position:absolute;border-radius:50%;pointer-events:none;border:3px solid #fff;animation:ludo-ring .45s ease-out forwards}
@keyframes ludo-bulb{0%,100%{opacity:.35}50%{opacity:1}}
.ludo-bulb{background:#fde68a;box-shadow:0 0 6px #fbbf24;animation:ludo-bulb 2.4s ease-in-out infinite}
.ludo-bulb-dot{background:#fde68a;box-shadow:0 0 6px #fbbf24}
.ludo-bulbs{animation:ludo-bulb 2.4s ease-in-out infinite;will-change:opacity}
@keyframes ludo-rays{to{transform:rotate(360deg)}}
.ludo-rays{animation:ludo-rays 18s linear infinite}
@keyframes ludo-lane{0%,100%{opacity:.15}50%{opacity:.75}}
.ludo-lane{animation:ludo-lane 1.3s ease-in-out infinite}
@keyframes ludo-mark{0%,100%{transform:translate(-50%,-50%) scale(.82);opacity:.75}50%{transform:translate(-50%,-50%) scale(1.04);opacity:1}}
.ludo-mark{position:absolute;border-radius:50%;pointer-events:none;animation:ludo-mark .9s ease-in-out infinite}
@keyframes ludo-twinkle{0%,100%{opacity:.75;transform:scale(1)}50%{opacity:1;transform:scale(1.12)}}
.ludo-star{transform-box:fill-box;transform-origin:center}
@keyframes ludo-bubble{0%{transform:scale(.4);opacity:0}12%{transform:scale(1.08);opacity:1}20%{transform:scale(1)}85%{opacity:1}100%{opacity:0;transform:translateY(-4px)}}
.ludo-bubble{animation:ludo-bubble 2.4s ease-out forwards}
@keyframes ludo-nudge{0%,100%{transform:translateX(0)}50%{transform:translateX(calc(var(--dir,1) * 5px))}}
.ludo-nudge{animation:ludo-nudge .8s ease-in-out infinite}
@keyframes ludo-breath{0%,100%{box-shadow:0 0 0 0 var(--glow)}50%{box-shadow:0 0 18px 4px var(--glow)}}
.ludo-turn{position:relative}
.ludo-turn::before{content:'';position:absolute;inset:0;border-radius:inherit;box-shadow:0 0 18px 4px var(--glow);pointer-events:none;opacity:0;animation:ludo-breath-o 1.4s ease-in-out infinite;will-change:opacity}
@keyframes ludo-breath-o{0%,100%{opacity:0}50%{opacity:1}}
@keyframes ludo-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-14%)}}
.ludo-movable{animation:ludo-bob .7s ease-in-out infinite}
@keyframes ludo-goal{0%,100%{transform:scale(1)}50%{transform:scale(1.03)}}
.ludo-goal{animation:ludo-goal 1.6s ease-in-out infinite}
@keyframes ludo-again{0%,100%{transform:scale(1)}50%{transform:scale(1.035)}}
.ludo-again{animation:ludo-again 1.2s ease-in-out infinite}
`;

export default function Ludo() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const location = useLocation();
    const query = useMemo(() => new URLSearchParams(location.search), [location.search]);
    const pass = query.get('mode') === 'pass';
    const cpu = query.get('mode') === 'cpu' || pass;           // both run fully offline
    const botCount = Math.min(3, Math.max(1, +query.get('bots') || 1));
    const humanCount = pass ? Math.min(4, Math.max(2, +query.get('players') || 2)) : 0;
    const [me] = useState(() => ({ id: user?.id || 'me', name: user?.name || 'You', avatar: user?.avatar }));
    const freshLocal = useCallback(() => newLocalLudo(me, botCount, humanCount), [me, botCount, humanCount]);
    const [local, setLocal] = useState(() => (cpu ? freshLocal() : null));
    const myId = pass ? local?.turn : cpu ? me.id : user?.id;
    const gs = (cpu ? local : gameState) || { players: [], winner: null, turn: null, tokens: {}, colors: {}, history: [] };
    const isMyTurn = gs.turn === myId;

    // latest state for timers
    const gsRef = useRef(gs); const localRef = useRef(local); const myIdRef = useRef(myId);
    useEffect(() => { gsRef.current = gs; localRef.current = local; myIdRef.current = myId; });

    // ── presentation state ──
    const [dv, setDv] = useState({ owner: null, value: gs.lastDice || 1, phase: 'idle' });     // dice view
    const [anim, setAnim] = useState({ pos: clone(gs.tokens || {}), hop: {}, fly: {} });       // token view
    const [busy, setBusy] = useState(false);                                                   // tokens animating
    const [points, setPoints] = useState({});
    const [bubble, setBubble] = useState(null);
    const [showHelp, setShowHelp] = useState(() => !seenHelp());
    const [endCard, setEndCard] = useState(null);
    const busyUntil = useRef(0);
    const timers = useRef([]);
    const combo = useRef({ pid: null, n: 0 });
    const myStats = useRef({ captures: 0, sixes: 0, home: 0 });
    const boardRef = useRef(null), fxLayer = useRef(null);
    const cornerRefs = useRef({}), scoreRefs = useRef({});
    const pendingRoll = useRef(0), pendingMove = useRef(false);

    const animTimers = useRef([]);
    const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.current.push(id); return id; };
    const animLater = (fn, ms) => { const id = setTimeout(fn, ms); animTimers.current.push(id); return id; };
    useEffect(() => {
        const a = timers, b = animTimers;
        return () => { a.current.forEach(clearTimeout); b.current.forEach(clearTimeout); };
    }, []);

    const [boardPx, setBoardPx] = useState(340);
    useEffect(() => {
        const fit = () => setBoardPx(Math.floor(Math.min(window.innerWidth - 16, window.innerHeight - 270, 600)));
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, []);
    const cell = boardPx / 15;

    const players = useMemo(() => gs.players || [], [gs.players]);
    const colorOf = useCallback((id) => gs.colors?.[id], [gs.colors]);
    const playerByColor = (c) => players.find(p => colorOf(p.id) === c);
    const botOf = (id) => { const p = players.find(x => x.id === id); return p?.bot ? BOT_CAST[p.cast ?? 0] : null; };
    const humanSide = useCallback((id) => (pass ? true : id === (cpu ? me.id : user?.id)), [pass, cpu, me.id, user?.id]);

    // screen coords of a board cell (for particles / pop text)
    const cellScreen = useCallback((x, y) => {
        const r = boardRef.current?.getBoundingClientRect();
        if (!r) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        return { x: r.left + (x + 0.5) * (r.width / 15), y: r.top + (y + 0.5) * (r.height / 15) };
    }, []);
    const cornerScreen = (color) => {
        const el = cornerRefs.current[color];
        if (!el) return { x: window.innerWidth / 2, y: 80 };
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const say = useCallback((id, kind) => {
        const b = botOf(id);
        if (!b || !b.lines[kind]) return;
        setBubble({ id, text: pick(b.lines[kind]), key: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [players]);
    useEffect(() => { if (!bubble) return; const t = setTimeout(() => setBubble(null), 2400); return () => clearTimeout(t); }, [bubble]);

    const trail = (x, y, hex) => {
        const L = fxLayer.current; if (!L) return;
        const s = document.createElement('span');
        s.className = 'ludo-trail';
        const sz = cell * 0.42;
        s.style.cssText = `left:${(x + 0.5) * cell}px;top:${(y + 0.5) * cell}px;width:${sz}px;height:${sz}px;background:${hex};box-shadow:0 0 8px ${hex}`;
        L.appendChild(s);
        setTimeout(() => s.remove(), 450);
    };
    const ring = (x, y, color = '#fff') => {
        const L = fxLayer.current; if (!L) return;
        const s = document.createElement('span');
        s.className = 'ludo-ring';
        s.style.cssText = `left:${(x + 0.5) * cell}px;top:${(y + 0.5) * cell}px;width:${cell * 1.2}px;height:${cell * 1.2}px;border-color:${color}`;
        L.appendChild(s);
        setTimeout(() => s.remove(), 500);
    };
    const addPoints = (pid, n, at) => {
        setPoints(p => ({ ...p, [pid]: (p[pid] || 0) + n }));
        if (at && n > 0) popText(`+${n}`, { x: at.x + 14, y: at.y - 22, size: 18, tone: 'gold', duration: 0.75 });
    };
    const markBusy = (ms) => {
        busyUntil.current = Math.max(busyUntil.current, performance.now() + ms);
        setBusy(true);
        const check = () => {
            const left = busyUntil.current - performance.now();
            if (left <= 5) setBusy(false); else later(check, left + 10);   // never leave the board locked
        };
        later(check, ms + 10);
    };

    // ── dice: land + react ─────────────────────────────────────
    const landDice = useCallback((id, value, info = {}) => {
        setDv({ owner: id, value, phase: 'land' });
        const human = humanSide(id);
        busyUntil.current = Math.max(busyUntil.current, performance.now() + LAND + (info.triple ? 900 : info.noMove ? (human ? 650 : 250) : 150));
        later(() => {
            const six = value === 6 && !info.triple;
            diceLand(six);
            const c = colorOf(id);
            const at = cornerScreen(c);
            if (info.triple) {
                popText('3 SIXES · TURN LOST', { x: window.innerWidth / 2, y: window.innerHeight * 0.45, size: 26, tone: 'red' });
                sadTrombone(); vibrate('medium');
                say(id, 'nomove');
            } else if (six) {
                const streak = info.streak || 1;
                burst(at.x, at.y, { count: 14 + streak * 8, colors: ['#fde047', '#fbbf24', '#fff7c2', COLOR_MAP[c]], spread: 70 + streak * 25 });
                comboSound(streak + 1, { base: 587.33 });
                popText(info.lucky ? 'LUCKY SIX!' : streak >= 2 ? 'DOUBLE SIX!' : 'SIX!', { x: window.innerWidth / 2, y: window.innerHeight * 0.44, size: streak >= 2 ? 50 : 44, tone: 'gold' });
                later(() => popText('BONUS ROLL', { x: window.innerWidth / 2, y: window.innerHeight * 0.44 + 46, size: 20, tone: 'cyan', duration: 0.9 }), 160);
                if (humanSide(id)) myStats.current.sixes += 1;
                say(id, 'six');
            } else if (info.noMove) {
                // near-miss on the home lane: needed exactly k
                const g = gsRef.current;
                const home = LUDO_CONFIG[c]?.homePath;
                const need = (g.tokens?.[id] || []).filter(p => p >= home && p < home + 5).map(p => home + 5 - p).sort((a, b) => a - b)[0];
                if (need && need < value) {
                    nearMiss(at.x, at.y + 60);
                    popText(`Needed exactly ${need}`, { x: window.innerWidth / 2, y: at.y + 100, size: 18, tone: 'cyan', duration: 1 });
                } else if (human) popText((g.tokens?.[id] || []).every(p => p === -1 || p === 999) ? (cpu ? (info.luck >= LUCK_MAX ? 'Lucky charm FULL!' : `Need a 6 · charm ${info.luck}/${LUCK_MAX}`) : 'Need a 6 to start!') : 'No moves', { x: window.innerWidth / 2, y: at.y + 64, size: 20, tone: 'pink', duration: 0.9 });
                if (human) playSound('error', { shakeScreen: false });
                if (Math.random() < 0.3) say(id, 'nomove');
            }
            setDv(d => (d.owner === id ? { ...d, phase: 'idle' } : d));
        }, LAND);
     
    }, [colorOf, humanSide, say, cpu]);

    const startTumble = (id, ms = TUMBLE) => {
        setDv(d => ({ owner: id, value: d.value, phase: 'tumble' }));
        diceRattle(ms + LAND * 0.6);
        busyUntil.current = Math.max(busyUntil.current, performance.now() + ms + LAND + 200);
    };

    // offline roll: tumble first, decide at the end so the reveal is real
    const rollLocal = useCallback((id) => {
        const ms = humanSide(id) ? TUMBLE : BOT_TUMBLE;
        startTumble(id, ms);
        later(() => {
            const g = localRef.current;
            if (!g || g.turn !== id || g.diceRolled || g.winner) { setDv(d => ({ ...d, phase: 'idle' })); return; }
            const g2 = localRollLudo(g, id);
            const triple = (g.sixStreak?.[id] || 0) === 2 && g2.lastDice === 6;
            const noMove = !triple && g2.turn !== id;
            localRef.current = g2;
            setLocal(g2);
            landDice(id, g2.lastDice, { triple, noMove, streak: g2.sixStreak[id], lucky: g2.lucky, luck: g2.luck?.[id] || 0 });
        }, ms);
     
    }, [landDice, humanSide]);

    const canRoll = isMyTurn && !gs.winner && !gs.diceRolled && dv.phase === 'idle' && !busy && (cpu || players.length >= 2);
    const handleRoll = () => {
        if (!canRoll) return;
        if (cpu) { rollLocal(myId); return; }
        startTumble(myId);
        pendingRoll.current = performance.now();
        socket.emit('rollDiceLudo', { roomCode, userId: user.id });
        // safety: the server sends no history entry for "3 sixes" — land on whatever it says
        later(() => {
            if (!pendingRoll.current) return;
            pendingRoll.current = 0;
            const g = gsRef.current;
            landDice(user.id, g.lastDice || 1, { triple: g.turn !== user.id });
        }, 1800);
    };

    // online: watch the history for new rolls (anyone's) and play them out
    const histKey = JSON.stringify(gs.history || []);
    const prevHist = useRef(histKey);
    useEffect(() => {
        if (cpu || histKey === prevHist.current) return;
        const joining = prevHist.current === '[]' && (gsRef.current.history || []).length > 1;   // first sync: don't replay
        prevHist.current = histKey;
        if (joining) return;
        const h = gsRef.current.history || [];
        const last = h[h.length - 1];
        if (!last || last.type !== 'roll') return;
        const id = last.userId, g = gsRef.current;
        const info = { noMove: g.turn !== id, streak: g.sixStreak?.[id] || 1 };
        if (id === myIdRef.current && pendingRoll.current) {
            const wait = Math.max(0, TUMBLE - (performance.now() - pendingRoll.current));
            pendingRoll.current = 0;
            later(() => landDice(id, last.value, info), wait);
        } else {
            startTumble(id, BOT_TUMBLE);
            later(() => landDice(id, last.value, info), BOT_TUMBLE);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [histKey, cpu]);

    // ── token animator: hop step by step, captures fly home ─────
    const tokKey = JSON.stringify(gs.tokens || {});
    const prevTok = useRef(clone(gs.tokens || {}));
    useEffect(() => {
        const prev = prevTok.current || {};
        const next = gsRef.current.tokens || {};
        prevTok.current = clone(next);
        animTimers.current.forEach(clearTimeout); animTimers.current = [];
        const movers = [], victims = [];
        Object.keys(next).forEach(pid => next[pid].forEach((b, t) => {
            const a = prev[pid]?.[t] ?? -1;
            if (a === b) return;
            if (b === -1) victims.push({ pid, t, a });
            else movers.push({ pid, t, a, b });
        }));
        if (movers.length !== 1) {             // restart / join / resync → snap
            setAnim({ pos: clone(next), hop: {}, fly: {} });
            if (movers.length === 0 && victims.length > 1) { setPoints({}); combo.current = { pid: null, n: 0 }; }
            setDv(d => (d.phase === 'idle' ? d : { ...d, phase: 'idle' }));
            return;
        }
        const m = movers[0];
        const color = gsRef.current.colors?.[m.pid];
        const hex = COLOR_MAP[color];
        const path = pathBetween(color, m.a, m.b);
        const key = `${m.pid}-${m.t}`;
        const big = m.a === -1;
        const hopMs = big ? 330 : HOP;
        setAnim(s => ({ pos: { ...clone(prev), ...Object.fromEntries(Object.entries(s.pos).filter(([k]) => !prev[k])) }, hop: s.hop, fly: {} }));
        path.forEach((p, i) => animLater(() => {
            const prevCell = getPosCoordinates(color, m.t, i === 0 ? m.a : path[i - 1]);
            if (prevCell && !big) trail(prevCell.x, prevCell.y, hex);
            setAnim(s => ({ ...s, pos: { ...s.pos, [m.pid]: s.pos[m.pid].map((v, j) => (j === m.t ? p : v)) }, hop: { ...s.hop, [key]: { n: (s.hop[key]?.n || 0) + 1, big } } }));
            hopTick(i, i === path.length - 1);
            if (big) { whoosh(); vibrate('light'); }
        }, i * hopMs));
        const T = path.length * hopMs;
        const endCell = getPosCoordinates(color, m.t, m.b);
        const at = endCell ? cellScreen(endCell.x, endCell.y) : null;
        const human = humanSide(m.pid);
        const extra = victims.length ? IMPACT + FLY + 250 : m.b === 999 ? 700 : 250;

        animLater(() => {
            addPoints(m.pid, path.length, human && !victims.length && m.b !== 999 ? at : null);
            if (victims.length) {
                // HIT-STOP → impact → burst → victim flies home
                hitStop(IMPACT);
                ring(endCell.x, endCell.y, '#fff');
                thud(); vibrate('heavy');
                const c = combo.current.pid === m.pid ? combo.current.n + 1 : 1;
                combo.current = { pid: m.pid, n: c };
                animLater(() => {
                    victims.forEach(v => {
                        const vc = gsRef.current.colors?.[v.pid];
                        burst(at.x, at.y, { count: 22 + c * 6, colors: [COLOR_MAP[vc], '#fff', '#fde047', COLOR_MAP[vc]], spread: 100 + c * 20, size: 9 });
                        setAnim(s => ({ ...s, pos: { ...s.pos, [v.pid]: s.pos[v.pid].map((x, j) => (j === v.t ? -1 : x)) }, fly: { ...s.fly, [`${v.pid}-${v.t}`]: Date.now() } }));
                        if (human && !humanSide(v.pid)) say(v.pid, 'captured');
                        if (!human) say(m.pid, 'capture');
                    });
                    whoosh();
                    shake(c >= 2 ? 'medium' : 'soft');
                    comboSound(c + 2);
                    const words = ['SMASH!', 'GOTCHA!', 'BONK!', 'SENT HOME!'];
                    popText(c >= 2 ? `${c}× COMBO!` : pick(words), { x: window.innerWidth / 2, y: window.innerHeight * 0.42, size: c >= 2 ? 52 : 46, tone: human ? 'gold' : 'red' });
                    if (c >= 2) animLater(() => popText(praise(c + 1), { x: window.innerWidth / 2, y: window.innerHeight * 0.42 + 52, size: 26, tone: 'pink' }), 140);
                    else animLater(() => popText('+ BONUS ROLL', { x: window.innerWidth / 2, y: window.innerHeight * 0.42 + 46, size: 18, tone: 'cyan', duration: 0.9 }), 160);
                    addPoints(m.pid, 20 * c, at);
                    if (human) myStats.current.captures += 1;
                }, IMPACT);
            } else if (m.b === 999) {
                // token home: big payoff, coins fly into the score chip
                const ctr = cellScreen(7, 7);
                burst(ctr.x, ctr.y, { count: 30, colors: [hex, '#fde047', '#fff', '#a78bfa'], spread: 130 });
                popText('HOME!', { x: window.innerWidth / 2, y: window.innerHeight * 0.42, size: 50, tone: 'green' });
                const target = scoreRefs.current[color];
                if (target) flyCoins(ctr, target, 10);
                playSound('coin', { shakeScreen: false });
                animLater(() => addPoints(m.pid, 50, null), 620);
                const homeCount = (gsRef.current.tokens?.[m.pid] || []).filter(x => x === 999).length;
                if (homeCount < 4) animLater(() => popText(homeCount === 3 ? 'ONE TO GO!' : `${homeCount}/4 HOME`, { x: window.innerWidth / 2, y: window.innerHeight * 0.42 + 50, size: 22, tone: 'cyan' }), 200);
                if (human) myStats.current.home += 1;
                say(m.pid, 'home');
            } else {
                if (m.a <= 50 && m.b >= 100) {
                    const left = stepsLeft(color, m.b);
                    popText(`HOME RUN · ${left} to go!`, { x: at.x, y: at.y - 34, size: 18, tone: 'green', duration: 1 });
                    comboSound(2, { base: 440, vol: 0.08 });
                } else if (m.b > 0 && isSafeGlobal(globalOf(color, m.b))) {
                    burst(at.x, at.y, { count: 10, colors: ['#fde047', '#fff', '#fef3c7'], spread: 40, size: 5, shape: 'dot' });
                    popText('SAFE ★', { x: at.x, y: at.y - 30, size: 16, tone: 'gold', duration: 0.8 });
                    sparkleTone();
                }
                // near-miss: an enemy sits one cell before/after where we landed
                const myG = globalOf(color, m.b);
                if (myG != null) {
                    const g = gsRef.current;
                    for (const p of g.players || []) {
                        if (p.id === m.pid) continue;
                        const oc = g.colors[p.id];
                        const hit = (g.tokens[p.id] || []).find(op => {
                            const og = globalOf(oc, op);
                            return og != null && !isSafeGlobal(og) && (og === (myG + 1) % 52 || og === (myG + 51) % 52);
                        });
                        if (hit !== undefined) {
                            const oCell = TRACK[globalOf(oc, hit)];
                            const s = cellScreen(oCell.x, oCell.y);
                            if (human) nearMiss(s.x, s.y - 20);
                            else if (humanSide(p.id)) { popText('PHEW!', { x: s.x, y: s.y - 24, size: 24, tone: 'cyan', duration: 0.9 }); say(m.pid, 'missed'); }
                            break;
                        }
                    }
                }
            }
        }, T);
        markBusy(T + extra);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tokKey]);

    // combo resets when the turn passes to someone else
    useEffect(() => { if (gs.turn !== combo.current.pid) combo.current = { pid: null, n: 0 }; }, [gs.turn]);

    // your-turn chime
    const prevTurn = useRef(gs.turn);
    useEffect(() => {
        if (prevTurn.current !== gs.turn && gs.turn === myId && !gs.winner && !pass) playSound('turn', { shakeScreen: false });
        prevTurn.current = gs.turn;
    }, [gs.turn, myId, gs.winner, pass]);

    // ── legal moves for the player on this phone ─────────────────
    const legal = useMemo(() => (isMyTurn && gs.diceRolled && !gs.winner ? legalMoves(gs, myId, gs.lastDice) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [isMyTurn, gs.diceRolled, gs.winner, tokKey, gs.lastDice, myId]);
    const ready = dv.phase === 'idle' && !busy;
    const movable = ready ? legal : [];

    const handleTokenClick = (t) => {
        if (!movable.some(m => m.t === t) || pendingMove.current) return;
        if (cpu) setLocal(g => localMoveLudo(g, myId, t));
        else { pendingMove.current = true; socket.emit('moveTokenLudo', { roomCode, userId: user.id, tokenIndex: t }); setTimeout(() => { pendingMove.current = false; }, 1800); }
    };
    useEffect(() => { pendingMove.current = false; }, [tokKey, gs.turn]);

    // only one real choice → move it for the player (wait if help card is open)
    const choiceKey = movable.map(m => `${m.t}:${m.before}`).join(',');
    useEffect(() => {
        if (!movable.length || showHelp) return;
        const distinct = new Set(movable.map(m => m.before));
        if (distinct.size !== 1) return;
        const t = setTimeout(() => handleTokenClick(movable[0].t), 420);
        return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [choiceKey, showHelp]);

    // ── computer players ──
    useEffect(() => {
        if (!cpu || !local || local.winner) return;
        const bot = local.players.find(p => p.id === local.turn && p.bot);
        if (!bot) return;
        let t;
        const act = () => {
            const g = localRef.current;
            if (!g || g.turn !== bot.id || g.winner) return;
            const left = busyUntil.current - performance.now();
            if (left > 0) { t = setTimeout(act, left + 220); return; }   // let every animation finish first
            if (!g.diceRolled) rollLocal(bot.id);
            else {
                const choice = botChoice(g, bot.id);
                if (choice != null) setLocal(x => localMoveLudo(x, bot.id, choice));
            }
        };
        t = setTimeout(act, local.diceRolled ? 480 : 650);
        return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cpu, local]);

    // ── game over ──
    const hadWinner = useRef(false);
    useEffect(() => {
        if (!gs.winner) {
            if (hadWinner.current) { hadWinner.current = false; setEndCard(null); setPoints({}); myStats.current = { captures: 0, sixes: 0, home: 0 }; }
            return;
        }
        hadWinner.current = true;
        const winnerId = gs.winner;
        const won = pass ? true : winnerId === myId;
        const wait = Math.max(900, busyUntil.current - performance.now() + 700);
        const t = setTimeout(() => {
            if (!pass) reportGame(won ? 'win' : 'lose', { bonus: Math.min(40, myStats.current.captures * 5 + myStats.current.home * 5) });
            playSound(won ? 'win' : 'lose');
            const ctr = cellScreen(7, 7);
            const hex = COLOR_MAP[colorOf(winnerId)];
            [0, 250, 500].forEach((d, i) => setTimeout(() => burst(ctr.x + (i - 1) * 90, ctr.y - i * 30, { count: 34, colors: [hex, '#fde047', '#f472b6', '#38bdf8', '#fff'], spread: 160 }), d));
            let rec = null;
            if (!pass) {
                const r = loadRecord();
                r.games += 1;
                if (won) { r.wins += 1; r.streak += 1; r.bestStreak = Math.max(r.bestStreak, r.streak); } else r.streak = 0;
                saveRecord(r); rec = r;
            }
            const loserBot = players.find(p => p.bot && p.id !== winnerId);
            const winBot = botOf(winnerId);
            setEndCard({ winnerId, won, rec, quote: winBot ? `${winBot.name}: “${pick(winBot.lines.win)}”` : loserBot ? `${BOT_CAST[loserBot.cast ?? 0].name}: “${pick(BOT_CAST[loserBot.cast ?? 0].lines.lose)}”` : null });
        }, wait);
        return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gs.winner]);

    const playAgain = () => {
        setEndCard(null);
        myStats.current = { captures: 0, sixes: 0, home: 0 };
        setPoints({});
        if (cpu) {
            const g = freshLocal();
            const lastWinner = gsRef.current.winner;
            if (pass && lastWinner) { const nxt = g.players.find(p => p.id !== lastWinner); if (nxt) g.turn = nxt.id; }   // loser opens the rematch
            localRef.current = g; setLocal(g);
        }
        else socket.emit('restartGame', { roomCode, userId: user.id });
    };
    const leaveRoom = () => {
        if (!cpu) { setRoomCode(null); setGameType(null); }
        navigate('/');
    };
    const closeHelp = () => { setShowHelp(false); try { localStorage.setItem('sv_seen_ludo', '1'); } catch { /* ignore */ } };

    if (!cpu && (!user || !roomCode)) return null;

    // ── derived board data ──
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
    const laneHot = {};
    players.forEach(p => { const c = colorOf(p.id); const home = LUDO_CONFIG[c]?.homePath; if (home && (gs.tokens?.[p.id] || []).some(x => x >= home && x < home + 5)) laneHot[c] = true; });

    const placed = [];
    players.forEach(p => {
        const c = colorOf(p.id);
        const arr = anim.pos?.[p.id] || gs.tokens?.[p.id];
        if (!c || !arr) return;
        arr.forEach((relPos, tIdx) => {
            const coords = getPosCoordinates(c, tIdx, relPos);
            if (!coords) return;
            const mv = p.id === myId && movable.find(m => m.t === tIdx);
            placed.push({ p, c, tIdx, relPos, coords, mv, key: `${Math.round(coords.x * 2)}-${Math.round(coords.y * 2)}` });
        });
    });
    const groups = {};
    placed.forEach(t => { (groups[t.key] = groups[t.key] || []).push(t); });
    // where each legal move would land (dedupe identical outcomes)
    const marks = [];
    const seenMark = new Set();
    movable.forEach(m => {
        const c = colorOf(myId);
        const k = `${m.before}>${m.after}`;
        if (seenMark.has(k)) return; seenMark.add(k);
        const co = getPosCoordinates(c, m.t, m.after);
        if (co) marks.push({ ...co, capture: m.capture, home: m.after === 999 });
    });

    const youLabel = (p) => (pass ? p.name : p.id === myId ? 'You' : p.name);
    const myColor = colorOf(myId);
    const status = (() => {
        if (gs.winner) return '';
        if (!cpu && players.length < 2) return `Share code ${roomCode} to start`;
        const turnP = players.find(p => p.id === gs.turn);
        const nm = pass ? turnP?.name || 'Player' : isMyTurn ? 'You' : turnP?.name || 'Player';
        if (dv.phase !== 'idle') {
            const rp = players.find(p => p.id === dv.owner);
            const rn = !pass && dv.owner === myId ? 'You' : rp?.name || nm;
            return `${rn === 'You' ? 'Rolling' : rn + ' is rolling'}…`;
        }
        if (isMyTurn) {
            if (!gs.diceRolled) return pass ? `${nm} — tap your dice` : 'Your turn — tap your dice';
            if (busy) return 'Moving…';
            return movable.length > 1 ? 'Pick a token — rings show where it lands' : 'Moving…';
        }
        return `${nm}'s turn`;
    })();

    const renderCorner = (color, align) => {
        const p = playerByColor(color);
        const hex = COLOR_MAP[color];
        if (!p) {
            return <div className={`flex items-center gap-2 ${align === 'right' ? 'flex-row-reverse' : ''} ${cpu ? 'invisible' : 'opacity-30'}`} style={{ height: 64 }}>
                <div className="w-16 h-16 rounded-2xl border-2 border-dashed border-white/20" />
                <span className="text-sm font-bold text-white/70">Waiting…</span>
            </div>;
        }
        const showDice = dv.phase !== 'idle' ? dv.owner === p.id : gs.turn === p.id && !gs.winner;
        const active = gs.turn === p.id && !gs.winner;
        const mine = active && isMyTurn;
        const homeN = (gs.tokens?.[p.id] || []).filter(x => x === 999).length;
        const bub = bubble && bubble.id === p.id ? bubble : null;
        const top = color === 'red' || color === 'blue';
        return (
            <div className={`relative flex items-center gap-2 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
                <div ref={el => { cornerRefs.current[color] = el; }}
                    className={`relative w-16 h-16 rounded-2xl grid place-items-center border-2 ${active ? 'ludo-turn' : ''}`}
                    style={{ background: active ? `radial-gradient(circle at 35% 30%, color-mix(in srgb, ${hex} 45%, #2a0f45), color-mix(in srgb, ${hex} 18%, #12081f))` : 'rgba(255,255,255,0.05)', borderColor: active ? hex : 'rgba(255,255,255,0.12)', '--glow': hex }}>
                    {showDice && (
                        <LudoDice value={dv.value} phase={dv.phase} size={36} tint={`color-mix(in srgb, ${hex} 12%, #fff)`} landMs={LAND}
                            onClick={mine ? handleRoll : undefined} disabled={!(mine && canRoll)} />
                    )}
                    {mine && canRoll && (
                        <span className={`absolute ${align === 'right' ? '-left-6' : '-right-6'} top-1/2 -translate-y-1/2 text-xl`} style={{ color: hex }}>
                            <span className="inline-block ludo-nudge" style={{ '--dir': align === 'right' ? 1 : -1 }}>{align === 'right' ? '▶' : '◀'}</span>
                        </span>
                    )}
                </div>
                <div className={`leading-tight min-w-0 ${align === 'right' ? 'text-right' : ''}`}>
                    <div className="flex items-center gap-1.5" style={{ flexDirection: align === 'right' ? 'row-reverse' : 'row' }}>
                        <span className="w-8 h-8 rounded-full grid place-items-center text-base border-2 border-white/90 shrink-0 overflow-hidden" style={{ background: hex }}>
                            {/^a\d+$/.test(p.avatar || '') ? <PortraitAvatar id={p.avatar} size={28} /> : (p.avatar && p.avatar.length <= 2) ? p.avatar : p.name[0]?.toUpperCase()}
                        </span>
                        <span className="text-sm font-bold text-white truncate max-w-[84px]">{youLabel(p)}</span>
                    </div>
                    <div ref={el => { scoreRefs.current[color] = el; }} className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-black/30 border border-white/10" style={{ flexDirection: align === 'right' ? 'row-reverse' : 'row' }}>
                        <span className="inline-flex items-center gap-0.5 text-[12px] font-extrabold text-amber-200 tabular-nums"><Star size={11} className="fill-amber-300 text-amber-400" />{points[p.id] || 0}</span>
                        {cpu && homeN < 4 && (gs.tokens?.[p.id] || []).every(x => x === -1 || x === 999) && (
                            <span className="flex gap-0.5 items-center" title="Lucky charm">{Array.from({ length: LUCK_MAX }, (_, i) => <Clover key={i} size={10} strokeWidth={2.4} className={i < (gs.luck?.[p.id] || 0) ? 'text-emerald-300 fill-emerald-500/60' : 'text-white/25'} />)}</span>
                        )}
                        <span className="flex gap-0.5">{[0, 1, 2, 3].map(i => <span key={i} className="w-1.5 h-1.5 rounded-full" style={{ background: i < homeN ? hex : 'rgba(255,255,255,.2)', boxShadow: i < homeN ? `0 0 4px ${hex}` : 'none' }} />)}</span>
                    </div>
                </div>
                {bub && (
                    <div key={bub.key} className={`ludo-bubble absolute z-[60] ${top ? 'top-full mt-2' : 'bottom-full mb-2'} ${align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left'} max-w-[220px] px-3 py-2 rounded-2xl text-[13px] font-bold text-slate-900 bg-white shadow-xl`}
                        style={{ border: `2px solid ${hex}` }}>
                        {bub.text}
                    </div>
                )}
            </div>
        );
    };

    const endCardEl = endCard && (() => {
        const wId = endCard.winnerId;
        const wP = players.find(p => p.id === wId);
        const ranks = [...players].sort((a, b) => {
            const ta = gs.tokens?.[a.id] || [], tb = gs.tokens?.[b.id] || [];
            const sa = ta.reduce((s, x) => s + stepsLeft(colorOf(a.id), x), 0), sb = tb.reduce((s, x) => s + stepsLeft(colorOf(b.id), x), 0);
            return (a.id === wId ? -1 : b.id === wId ? 1 : sa - sb);
        }).map(p => ({ id: p.id, name: youLabel(p), hex: COLOR_MAP[colorOf(p.id)] }));
        const mine = gs.tokens?.[myId] || [];
        const myHome = mine.filter(x => x === 999).length;
        const mySteps = mine.reduce((s, x) => s + stepsLeft(myColor, x), 0);
        const r = endCard.rec;
        let goal;
        if (pass) goal = 'Rematch — the loser rolls first. Pass the phone!';
        else if (endCard.won) goal = r && r.streak >= r.bestStreak ? `New best streak: ${r.streak}! Make it ${r.streak + 1} in a row?` : `Win ${Math.max(1, (r?.bestStreak || 0) - (r?.streak || 0) + 1)} more in a row to beat your best streak`;
        else goal = myHome > 0 ? `You had ${myHome}/4 home — only ${mySteps} steps from the crown!` : `Only ${mySteps} steps from the crown — get your sixes next time!`;
        return (
            <LudoEndCard
                headline={pass ? `${wP?.name || 'Someone'} wins!` : endCard.won ? 'CHAMPION!' : `${wP?.name || 'They'} won`}
                sub={pass ? 'What a match!' : endCard.won ? 'All four tokens home' : 'So close — the crown is waiting'}
                winnerHex={COLOR_MAP[colorOf(wId)] || '#f59e0b'} won={pass || endCard.won}
                stats={pass ? null : { captures: myStats.current.captures, sixes: myStats.current.sixes, home: myHome, points: points[myId] || 0 }}
                ranks={ranks} record={r} goal={goal} quote={endCard.quote}
                againLabel={endCard.won || pass ? 'Play again' : 'Rematch!'}
                onAgain={playAgain} onHome={leaveRoom}
            />
        );
    })();

    return (
        <div className="min-h-screen flex flex-col items-center text-white overflow-hidden relative pb-[max(env(safe-area-inset-bottom),10px)]"
            style={{ background: 'radial-gradient(ellipse at 50% -10%, #7a2577 0%, #3a1360 38%, #170b33 70%, #0b0619 100%)' }}>
            <style>{STYLE}</style>
            {!cpu && <EmojiOverlay />}
            {/* carnival string lights */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-24 opacity-70">
                <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 24" preserveAspectRatio="none"><path d="M0 4 Q25 16 50 6 T100 5" stroke="rgba(255,255,255,.15)" strokeWidth=".3" fill="none" /></svg>
            </div>
            <div className="pointer-events-none absolute -bottom-24 left-1/2 -translate-x-1/2 w-[140%] h-64 rounded-[50%]" style={{ background: 'radial-gradient(closest-side, rgba(236,72,153,.18), transparent)' }} />

            {/* Header */}
            <header className="relative w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-black italic text-xl leading-none tracking-tight whitespace-nowrap overflow-hidden">
                        <span style={{ background: 'linear-gradient(180deg,#fff,#fde68a 55%,#f59e0b)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>Ludo</span>
                        <span className="ml-1.5 text-[11px] not-italic font-extrabold tracking-[0.2em] text-pink-300 align-middle">CARNIVAL</span>
                    </div>
                    <div className="mt-1 text-xs text-violet-200/90 font-mono tracking-[0.2em]">{pass ? 'Pass & Play · offline' : cpu ? 'vs Computer · offline' : roomCode}</div>
                </div>
                <button onClick={() => setShowHelp(true)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                {!cpu && players.length < 4 && !(gs.history || []).length && <InviteButton code={roomCode} gameTitle="Ludo" host={user?.name} compact />}
                {!cpu && <VoiceChat />}
            </header>

            {/* Top corners */}
            <div className="relative z-20 flex justify-between items-center px-1 mb-2.5" style={{ width: boardPx }}>
                {renderCorner('red')}
                {renderCorner('blue', 'right')}
            </div>

            {/* Board */}
            <div className="relative rounded-[22px] p-2 shadow-[0_22px_50px_-12px_rgba(0,0,0,0.9)]"
                style={{ background: 'linear-gradient(145deg,#fde68a,#f59e0b 40%,#b45309 75%,#fbbf24)' }}>
                {/* frame bulbs */}
                {[0, 1].map((grp) => (
                    <div key={`bulbs${grp}`} className="ludo-bulbs absolute inset-0 pointer-events-none" style={{ animationDelay: `${grp * 1.2}s` }}>
                        {[...Array(9)].map((_, i) => (i % 2 === grp) && <span key={`bt${i}`} className="ludo-bulb-dot absolute w-1.5 h-1.5 rounded-full" style={{ top: 2.5, left: `${6 + i * 11}%` }} />)}
                        {[...Array(9)].map((_, i) => (i % 2 !== grp) && <span key={`bb${i}`} className="ludo-bulb-dot absolute w-1.5 h-1.5 rounded-full" style={{ bottom: 2.5, left: `${6 + i * 11}%` }} />)}
                    </div>
                ))}
                <div ref={boardRef} className="relative" style={{ width: boardPx, height: boardPx }}>
                    <div className="absolute inset-0 rounded-2xl overflow-hidden" style={{ background: '#fff8ef' }}>
                    <svg viewBox="0 0 15 15" className="absolute inset-0 w-full h-full">
                        <defs>
                            {Object.entries(COLOR_MAP).map(([c, hex]) => (
                                <linearGradient key={c} id={`yard-${c}`} x1="0" y1="0" x2="1" y2="1">
                                    <stop offset="0" stopColor={`color-mix(in srgb, ${hex} 70%, #fff)`} />
                                    <stop offset="1" stopColor={`color-mix(in srgb, ${hex} 78%, #000)`} />
                                </linearGradient>
                            ))}
                            <radialGradient id="ludo-gold" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stopColor="#fff7c2" /><stop offset=".5" stopColor="#fbbf24" /><stop offset="1" stopColor="#b45309" /></radialGradient>
                        </defs>
                        {TRACK.map((t, i) => <rect key={`t${i}`} x={t.x + 0.04} y={t.y + 0.04} width="0.92" height="0.92" rx="0.18" fill="#fff" stroke="#ead9c6" strokeWidth="0.05" />)}
                        {LANE.map((l, i) => <rect key={`l${i}`} x={l.x + 0.04} y={l.y + 0.04} width="0.92" height="0.92" rx="0.18" fill={COLOR_MAP[l.c]} />)}
                        {/* final-stretch glow when a token is on its home run */}
                        {LANE.filter(l => laneHot[l.c]).map((l, i) => <rect key={`lh${i}`} className="ludo-lane" x={l.x + 0.04} y={l.y + 0.04} width="0.92" height="0.92" rx="0.18" fill="#fff" />)}
                        {startCells.map(s => (
                            <g key={`s${s.c}`}>
                                <rect x={s.x + 0.04} y={s.y + 0.04} width="0.92" height="0.92" rx="0.18" fill={COLOR_MAP[s.c]} />
                                <text x={s.x + 0.5} y={s.y + 0.72} textAnchor="middle" fontSize="0.62" fontWeight="900" fill="#fff">{{ red: '→', blue: '↓', green: '←', yellow: '↑' }[s.c]}</text>
                            </g>
                        ))}
                        {starCells.map((s, i) => (
                            <g key={`st${i}`}>
                                <rect x={s.x + 0.04} y={s.y + 0.04} width="0.92" height="0.92" rx="0.18" fill="#fff3c4" />
                                <g transform={`translate(${s.x + 0.5} ${s.y + 0.52}) scale(0.036)`}>
                                    <path className="ludo-star" style={{ animationDelay: `${i * 0.5}s` }} fill="url(#ludo-gold)" stroke="#b45309" strokeWidth="0.8"
                                        d="M0,-10 L2.9,-4 L9.5,-3.1 L4.7,1.5 L5.9,8.1 L0,5 L-5.9,8.1 L-4.7,1.5 L-9.5,-3.1 L-2.9,-4 Z" />
                                </g>
                            </g>
                        ))}
                        {Object.entries(YARDS).map(([c, [x, y]]) => (
                            <g key={`y${c}`}>
                                <rect x={x} y={y} width="6" height="6" fill={`url(#yard-${c})`} />
                                <circle cx={x + 1} cy={y + 1} r="2.2" fill="#fff" opacity="0.08" />
                                {playerByColor(c) && (
                                    <text x={x + 3} y={c === 'red' || c === 'blue' ? y + 0.66 : y + 5.72} textAnchor="middle" fontSize="0.54" fontWeight="800" fill="#fff" fontFamily="Outfit, sans-serif"
                                        style={{ paintOrder: 'stroke', stroke: 'rgba(0,0,0,0.25)', strokeWidth: 0.08 }}>{youLabel(playerByColor(c)).slice(0, 14)}</text>
                                )}
                                <rect x={x + 0.9} y={y + 0.9} width="4.2" height="4.2" rx="0.7" fill="#fffaf3" />
                                <rect x={x + 0.9} y={y + 0.9} width="4.2" height="4.2" rx="0.7" fill="none" stroke="#000" strokeOpacity="0.1" strokeWidth="0.08" />
                                {[[2, 2], [4, 2], [2, 4], [4, 4]].map(([dx, dy], i) => (
                                    <g key={i}>
                                        <circle cx={x + dx} cy={y + dy} r="0.62" fill={COLOR_MAP[c]} opacity="0.16" />
                                        <circle cx={x + dx} cy={y + dy} r="0.5" fill="none" stroke={COLOR_MAP[c]} strokeWidth="0.1" />
                                    </g>
                                ))}
                            </g>
                        ))}
                        {/* centre: four ramps into a golden crown medallion */}
                        <polygon points="6,6 6,9 7.5,7.5" fill={COLOR_MAP.red} />
                        <polygon points="6,6 9,6 7.5,7.5" fill={COLOR_MAP.blue} />
                        <polygon points="9,6 9,9 7.5,7.5" fill={COLOR_MAP.green} />
                        <polygon points="6,9 9,9 7.5,7.5" fill={COLOR_MAP.yellow} />
                        <circle cx="7.5" cy="7.5" r="0.62" fill="url(#ludo-gold)" stroke="#fff" strokeWidth="0.08" />
                        <path d="M7.05 7.75 L7.1 7.3 L7.3 7.5 L7.5 7.2 L7.7 7.5 L7.9 7.3 L7.95 7.75 Z" fill="#7c2d12" opacity=".8" />
                    </svg>
                    </div>

                    {/* landing previews for each legal move */}
                    {marks.map((mk, i) => (
                        <span key={`mk${i}`} className="ludo-mark z-20 grid place-items-center"
                            style={{ left: (mk.x + 0.5) * cell, top: (mk.y + 0.5) * cell, width: cell * 0.92, height: cell * 0.92,
                                border: `2px dashed ${mk.capture ? '#ef4444' : mk.home ? '#16a34a' : COLOR_MAP[myColor]}`, background: mk.capture ? 'rgba(239,68,68,.2)' : 'rgba(255,255,255,.35)' }}>
                            {mk.capture && <Swords size={cell * 0.46} strokeWidth={2.6} className="text-red-600 drop-shadow-[0_1px_0_rgba(255,255,255,.7)]" />}
                        </span>
                    ))}

                    <div ref={fxLayer} className="absolute inset-0 pointer-events-none z-30" />

                    {/* Tokens */}
                    {Object.values(groups).flatMap(g => g.map((t, i) => {
                        const spread = g.length > 1 ? (i - (g.length - 1) / 2) * 0.3 : 0;
                        const hex = COLOR_MAP[t.c];
                        const tw = cell * 0.84, th = cell * 1.05;
                        const W = Math.max(tw, 40), H = Math.max(th + 6, 44);
                        const cx = (t.coords.x + 0.5 + spread) * cell, cy = (t.coords.y + 0.5) * cell;
                        const key = `${t.p.id}-${t.tIdx}`;
                        const hop = anim.hop[key];
                        const flying = anim.fly[key];
                        const home = LUDO_CONFIG[t.c]?.homePath;
                        const toGo = t.relPos >= home && t.relPos < home + 5 ? home + 5 - t.relPos : 0;
                        return (
                            <motion.button key={key} type="button" initial={false}
                                animate={{ left: cx - W / 2, top: cy + cell * 0.27 - H }}
                                transition={flying ? { duration: FLY / 1000, ease: [0.3, 0.7, 0.4, 1] } : hop?.big ? { duration: 0.32, ease: 'easeOut' } : { duration: HOP / 1000, ease: 'easeOut' }}
                                onPointerDown={() => t.mv && handleTokenClick(t.tIdx)}
                                className={`absolute ${t.mv ? 'z-50' : flying ? 'z-[45] pointer-events-none' : 'z-40 pointer-events-none'}`}
                                style={{ width: W, height: H }} data-fx="off" aria-label={`${t.c} token ${t.tIdx + 1}`}>
                                <div className={t.mv ? 'ludo-movable' : ''} style={{ position: 'absolute', left: (W - tw) / 2, bottom: 0, width: tw, height: th }}>
                                    <div key={flying ? `f${flying}` : `h${hop?.n || 0}`} className={flying ? 'ludo-fly' : hop ? (hop.big ? 'ludo-hop-big' : 'ludo-hop') : ''} style={{ width: '100%', height: '100%' }}>
                                        {t.mv && <span className="absolute pointer-events-none rounded-full" style={{ left: '-30%', right: '-30%', top: '-10%', bottom: '-10%', background: `radial-gradient(circle at 50% 45%, #ffffffcc 0%, ${hex}88 35%, transparent 68%)` }} />}
                                        <svg viewBox="0 0 20 25" className="relative w-full h-full overflow-visible">
                                            <ellipse cx="10" cy="23.3" rx="6.5" ry="1.8" fill="#000" opacity="0.3" />
                                            <path d="M10 24 C4 17 2.5 13 2.5 9.5 A7.5 7.5 0 0 1 17.5 9.5 C17.5 13 16 17 10 24 Z" fill={hex} stroke="#fff" strokeWidth="1.4" />
                                            <path d="M10 24 C5.5 18.5 4 15 3.6 12.5 Q10 16 16.4 12.5 C16 15 14.5 18.5 10 24 Z" fill="#000" opacity="0.18" />
                                            <circle cx="10" cy="9.5" r="4.2" fill="#fff" />
                                            <circle cx="10" cy="9.5" r="2.8" fill={hex} />
                                            <ellipse cx="7.3" cy="5.6" rx="2.6" ry="1.4" fill="#fff" opacity="0.6" transform="rotate(-30 7.3 5.6)" />
                                        </svg>
                                    </div>
                                </div>
                                {toGo > 0 && (
                                    <span className="absolute grid place-items-center rounded-full font-black text-white pointer-events-none"
                                        style={{ left: W / 2 + tw * 0.18, top: H - th - 4, width: 16, height: 16, fontSize: 10, background: '#16a34a', border: '1.5px solid #fff', boxShadow: '0 1px 3px rgba(0,0,0,.4)' }}>{toGo}</span>
                                )}
                            </motion.button>
                        );
                    }))}
                </div>
            </div>

            {/* Bottom corners */}
            <div className="relative z-20 flex justify-between items-center px-1 mt-2.5" style={{ width: boardPx }}>
                {renderCorner('yellow')}
                {renderCorner('green', 'right')}
            </div>

            {/* Status */}
            <div className="flex-1 flex flex-col items-center justify-center min-h-[70px] px-4 text-center">
                {!gs.winner && (
                        <motion.div key={status} data-ludo-status initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.18 }}
                            className={`px-4 py-2 rounded-full text-sm font-bold border ${isMyTurn ? 'text-emerald-100 border-emerald-300/40 bg-emerald-500/15' : 'text-violet-100 border-white/10 bg-white/5'}`}>
                            {status}
                        </motion.div>
                )}
            </div>

            <AnimatePresence>
                {showHelp && (
                    <motion.div className="fixed inset-0 z-[320] grid place-items-center bg-black/60 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeHelp}>
                        <motion.div initial={{ scale: 0.85, y: 30 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 22 }}
                            className="w-full max-w-xs rounded-3xl p-5 text-white" style={{ background: 'linear-gradient(170deg,#4a1d6b,#1d0c36)', border: '1px solid rgba(255,255,255,.15)' }} onClick={e => e.stopPropagation()}>
                            <div className="font-display font-black italic text-2xl">How to play</div>
                            <ul className="mt-3 space-y-2 text-sm text-violet-100">
                                {[
                                    [Dice5, '#fde047', <>Roll a <b>6</b> to bring a token out — sixes give a bonus roll.</>],
                                    [Swords, '#fca5a5', <>Land on a rival to send it home (star squares are safe).</>],
                                    [Flag, '#86efac', <>First to bring all 4 tokens to the crown wins.</>],
                                    ...(cpu ? [[Clover, '#6ee7b7', <>Stuck in base? Every miss charges your lucky charm — 3 misses and the next roll is a six.</>]] : []),
                                ].map(([Icon, tint, text], i) => (
                                    <li key={i} className="flex items-start gap-2.5">
                                        <span className="shrink-0 w-7 h-7 rounded-lg grid place-items-center bg-white/10 border border-white/15"><Icon size={15} style={{ color: tint }} /></span>
                                        <span className="pt-0.5">{text}</span>
                                    </li>
                                ))}
                            </ul>
                            <button onClick={closeHelp} className="mt-4 w-full h-12 rounded-2xl font-display font-black text-lg" style={{ background: 'linear-gradient(180deg,#fde047,#f59e0b)', color: '#3b0a0a', boxShadow: '0 5px 0 #92400e' }}>Let’s play!</button>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
            {endCardEl}
        </div>
    );
}
