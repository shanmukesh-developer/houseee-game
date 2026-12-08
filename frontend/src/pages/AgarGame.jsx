import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Copy, Check, Trophy, RotateCcw, Clock, Users, Home as HomeIcon, HelpCircle, Crown, Pause, Play, Bot } from 'lucide-react';
import VFXOverlay from '../components/VFXOverlay';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import PortraitAvatar from '../components/Avatar';
import { playSound } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { adaptiveSkill } from '../utils/difficulty';

// Blob Arena — soft "petri dish" arena, jelly blobs, glowing pellets.
// Server protocol (unchanged): emit moveAgar { roomCode, userId, x, y } (world 0–100),
// startGame / restartGame; state = gameStateUpdate { playersState, food, colors, history, timeLeft, status, winner }.
// Server ticks at 10 Hz → remote blobs are drawn from a snapshot buffer with interpolation,
// your own blob is predicted locally every frame.
// Offline Practice (?mode=bots or Lobby button): 5 named AI bots with full Snack Chain & eat-player juice.

const PALETTE = {
    red: '#ff5d73', blue: '#4f8dff', green: '#34d399', yellow: '#fbbf24',
    purple: '#a78bfa', orange: '#fb923c', cyan: '#22d3ee', pink: '#f472b6', gray: '#94a3b8',
};
const PELLET_COLORS = ['#EF4444', '#3B82F6', '#22C55E', '#EAB308', '#A855F7', '#F97316'];
const AGAR_BOTS = [
    { id: 'bot-nebula', name: 'Nebula', avatar: 'a2', color: 'cyan' },
    { id: 'bot-mochi', name: 'Mochi', avatar: 'a8', color: 'pink' },
    { id: 'bot-vortex', name: 'Vortex', avatar: 'a6', color: 'purple' },
    { id: 'bot-pixel', name: 'Pixel', avatar: 'a12', color: 'green' },
    { id: 'bot-nova', name: 'Nova', avatar: 'a15', color: 'yellow' },
];

const colorOf = (c) => PALETTE[c] || (typeof c === 'string' && c.startsWith('#') ? c : PALETTE.gray);
const isPortrait = (a) => typeof a === 'string' && /^a\d+$/.test(a);
const initialOf = (p) => (p?.avatar && !isPortrait(p.avatar) && [...p.avatar].length <= 2 ? p.avatar : (p?.name || '?').trim().charAt(0).toUpperCase());
const SEEN_KEY = 'sv_seen_agargame';
const BEST_CHAIN_KEY = 'sv_agar_best_chain';
const CHAIN_WINDOW = 1.4; // seconds between pellets to keep a chain alive

const shadeCache = new Map();
function shade(hex, amt) {
    const key = `${hex}:${amt}`;
    const cached = shadeCache.get(key);
    if (cached) return cached;
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const f = (v) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
    r = f(r); g = f(g); b = f(b);
    const res = `rgb(${r},${g},${b})`;
    shadeCache.set(key, res);
    return res;
}

function readBestChain() {
    try { return Math.max(0, Number(localStorage.getItem(BEST_CHAIN_KEY) || 0) || 0); } catch { return 0; }
}
function saveBestChain(n) {
    try {
        const prev = readBestChain();
        if (n > prev) localStorage.setItem(BEST_CHAIN_KEY, String(n));
    } catch { /* ignore */ }
}

let nextSimId = 1;
const makeSimId = () => `sim-${Date.now()}-${nextSimId++}`;
function spawnPellet() {
    return {
        id: nextSimId++,
        x: 2 + Math.random() * 96,
        y: 2 + Math.random() * 96,
        color: PELLET_COLORS[Math.floor(Math.random() * PELLET_COLORS.length)],
    };
}

function createAgarBotsMatch(me) {
    const players = [me, ...AGAR_BOTS.map(({ id, name, avatar }) => ({ id, name, avatar }))];
    const playersState = {};
    const colors = { [me.id]: 'red' };
    const total = players.length;
    players.forEach((p, idx) => {
        const ang = (idx / total) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
        const dist = idx === 0 ? 0 : 28 + Math.random() * 12;
        const x = idx === 0 ? 50 : Math.max(8, Math.min(92, 50 + Math.cos(ang) * dist));
        const y = idx === 0 ? 50 : Math.max(8, Math.min(92, 50 + Math.sin(ang) * dist));
        playersState[p.id] = { x, y, radius: 2, score: 0, isAlive: true };
        if (idx > 0) colors[p.id] = AGAR_BOTS[idx - 1].color;
    });
    const food = Array.from({ length: 50 }, spawnPellet);
    return {
        gameType: 'agargame',
        hostId: me.id,
        players,
        playersState,
        colors,
        food,
        history: [],
        timeLeft: 90,
        status: 'playing',
        winner: null,
    };
}

function cloneAgarSim(gs) {
    const playersState = {};
    for (const [id, st] of Object.entries(gs.playersState || {})) playersState[id] = { ...st };
    const ai = {};
    AGAR_BOTS.forEach((b, i) => {
        ai[b.id] = {
            wander: (i / AGAR_BOTS.length) * Math.PI * 2,
            turnAt: 0,
            speedBias: 0.92 + (i % 3) * 0.04,
            greedBias: 0.8 + i * 0.12,
        };
    });
    return {
        gameType: 'agargame',
        hostId: gs.hostId,
        players: [...(gs.players || [])],
        playersState,
        colors: { ...(gs.colors || {}) },
        food: (gs.food || []).map(f => ({ ...f })),
        history: [],
        timeLeft: gs.timeLeft ?? 90,
        elapsed: 0,
        status: gs.status,
        winner: gs.winner || null,
        respawnAt: {},
        ai,
        lastSyncAt: 0,
    };
}

function snapshotAgarSim(sim) {
    const playersState = {};
    for (const [id, st] of Object.entries(sim.playersState)) playersState[id] = { ...st };
    return {
        gameType: 'agargame',
        hostId: sim.hostId,
        players: sim.players,
        playersState,
        colors: sim.colors,
        food: sim.food.slice(),
        history: sim.history.slice(-12),
        timeLeft: sim.timeLeft,
        status: sim.status,
        winner: sim.winner,
    };
}

function useViewport() {
    const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
    useEffect(() => {
        const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
        window.addEventListener('resize', on);
        window.addEventListener('orientationchange', on);
        return () => {
            window.removeEventListener('resize', on);
            window.removeEventListener('orientationchange', on);
        };
    }, []);
    return vp;
}

// ---------- snapshot interpolation ----------
function sampleSnap(buf, id, t) {
    if (!buf.length) return null;
    let i = buf.length - 1;
    while (i > 0 && buf[i].t > t) i--;
    const a = buf[i], b = buf[i + 1];
    const pa = a.m[id];
    if (!pa) return b?.m[id] || null;
    if (b && b.t > a.t) {
        const pb = b.m[id];
        if (!pb || !pb.alive || !pa.alive) return pa;
        const k = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
        if (Math.hypot(pb.x - pa.x, pb.y - pa.y) > 12) return k < 0.5 ? pa : pb;
        return { x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, r: pa.r + (pb.r - pa.r) * k, alive: true };
    }
    const p0 = buf[i - 1]?.m[id];
    if (!p0 || !p0.alive || t <= a.t) return pa;
    const span = a.t - buf[i - 1].t;
    if (span <= 0) return pa;
    const k = Math.min(t - a.t, 120) / span;
    if (Math.hypot(pa.x - p0.x, pa.y - p0.y) > 12) return pa;
    return { x: pa.x + (pa.x - p0.x) * k, y: pa.y + (pa.y - p0.y) * k, r: pa.r, alive: true };
}

// ---------- cached sprites ----------
const spriteCache = new Map();
function glowSprite(color, kind) {
    const key = `${kind}:${color}`;
    let c = spriteCache.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    const S = 64; c.width = S; c.height = S;
    const g = c.getContext('2d');
    if (kind === 'pellet') {
        const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        rg.addColorStop(0, color); rg.addColorStop(0.28, color); rg.addColorStop(0.32, `${color}66`); rg.addColorStop(1, `${color}00`);
        g.fillStyle = rg; g.fillRect(0, 0, S, S);
        const core = g.createRadialGradient(28, 27, 0, 32, 32, 11);
        core.addColorStop(0, '#ffffff'); core.addColorStop(0.35, shade(color, 0.35)); core.addColorStop(1, shade(color, -0.25));
        g.fillStyle = core; g.beginPath(); g.arc(32, 32, 10, 0, Math.PI * 2); g.fill();
    } else { // soft halo
        const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        rg.addColorStop(0, `${color}88`); rg.addColorStop(0.55, `${color}33`); rg.addColorStop(1, `${color}00`);
        g.fillStyle = rg; g.fillRect(0, 0, S, S);
    }
    spriteCache.set(key, c);
    return c;
}

// Pre-rendered normalized glossy orb sprite per color (eliminates per-frame createRadialGradient in drawBlob).
function blobBodySprite(color) {
    const key = `blob:${color}`;
    let c = spriteCache.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    const S = 192, CR = 80, CX = S / 2, CY = S / 2;
    c.width = S; c.height = S;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(CX - CR * 0.35, CY - CR * 0.4, CR * 0.05, CX, CY, CR * 1.08);
    rg.addColorStop(0, shade(color, 0.55));
    rg.addColorStop(0.45, color);
    rg.addColorStop(1, shade(color, -0.4));
    g.fillStyle = rg;
    g.beginPath(); g.arc(CX, CY, CX, 0, Math.PI * 2); g.fill();
    // inner membrane ring
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = CR * 0.03;
    g.beginPath(); g.arc(CX, CY, CR * 0.82, 0, Math.PI * 2); g.stroke();
    // specular highlight
    g.fillStyle = 'rgba(255,255,255,0.42)';
    g.beginPath(); g.ellipse(CX - CR * 0.38, CY - CR * 0.45, CR * 0.32, CR * 0.17, -0.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath(); g.arc(CX - CR * 0.08, CY - CR * 0.66, CR * 0.06, 0, Math.PI * 2); g.fill();
    spriteCache.set(key, c);
    return c;
}

const hexOf = (c) => {
    if (c.startsWith('#')) return c.length === 4 ? `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}` : c.slice(0, 7);
    return '#94a3b8';
};

function CountUp({ value }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        let raf = 0;
        const t0 = performance.now();
        const target = Math.max(0, Number(value) || 0);
        const tick = (t) => {
            const k = Math.min(1, (t - t0) / 700);
            el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3))).toLocaleString('en-IN');
            if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [value]);
    return <span ref={ref}>0</span>;
}

function Avatar({ p, color, size = 28 }) {
    if (isPortrait(p?.avatar)) return <PortraitAvatar id={p.avatar} size={size} />;
    return (
        <span className="rounded-full grid place-items-center font-extrabold shrink-0"
            style={{ width: size, height: size, fontSize: size * 0.42, background: `radial-gradient(circle at 35% 30%, #fff, ${color} 45%, ${shade(color, -0.4)})`, boxShadow: `0 0 8px ${color}66` }}>
            {initialOf(p)}
        </span>
    );
}

// Floating joystick: touch anywhere in its zone, the stick re-centres under your thumb.
function FloatStick({ onVector, accent = '#22d3ee', size = 124, className = '' }) {
    const zoneRef = useRef(null), baseRef = useRef(null), knobRef = useRef(null);
    const st = useRef({ id: null, ox: 0, oy: 0, rect: null });
    const onVecRef = useRef(onVector);
    useEffect(() => { onVecRef.current = onVector; }, [onVector]);

    const place = useCallback((x, y, active) => {
        const b = baseRef.current; if (!b) return;
        b.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px)`;
        b.style.opacity = active ? '1' : '0.6';
    }, [size]);
    const knob = useCallback((dx, dy) => {
        if (knobRef.current) knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`;
    }, []);
    const reset = useCallback(() => {
        const z = zoneRef.current; if (!z) return;
        place(18 + size / 2, z.clientHeight - 18 - size / 2, false);
        knob(0, 0);
        onVecRef.current(0, 0);
    }, [place, knob, size]);

    useLayoutEffect(() => {
        if (st.current.id === null) reset();
    }, [size, reset]);

    useEffect(() => {
        const cancelStick = () => {
            if (st.current.id !== null) {
                st.current.id = null;
                reset();
            }
        };
        const onVis = () => { if (document.hidden) cancelStick(); };
        window.addEventListener('blur', cancelStick);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            window.removeEventListener('blur', cancelStick);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [reset]);

    const down = (e) => {
        e.preventDefault();
        if (st.current.id !== null) return;
        const rect = zoneRef.current.getBoundingClientRect();
        st.current = { id: e.pointerId, ox: e.clientX - rect.left, oy: e.clientY - rect.top, rect };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ }
        place(st.current.ox, st.current.oy, true);
        knob(0, 0);
    };
    const move = (e) => {
        const s = st.current; if (s.id !== e.pointerId) return;
        let dx = e.clientX - s.rect.left - s.ox, dy = e.clientY - s.rect.top - s.oy;
        const max = size * 0.38, d = Math.hypot(dx, dy);
        if (d > max) { dx = dx / d * max; dy = dy / d * max; }
        knob(dx, dy);
        onVecRef.current(dx / max, dy / max);
    };
    const up = (e) => {
        if (st.current.id !== e.pointerId) return;
        try {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        } catch { /* */ }
        st.current.id = null;
        reset();
    };
    return (
        <div ref={zoneRef} data-fx="off" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
            className={`absolute ${className}`} style={{ touchAction: 'none' }} aria-label="Move joystick">
            <div ref={baseRef} className="absolute left-0 top-0 rounded-full pointer-events-none transition-opacity duration-150" style={{ width: size, height: size }}>
                <div className="absolute inset-0 rounded-full border border-white/20"
                    style={{ background: 'radial-gradient(circle at 50% 40%, rgba(255,255,255,0.16), rgba(8,30,40,0.6) 70%)', boxShadow: `inset 0 2px 10px rgba(0,0,0,0.5), 0 0 16px ${accent}44` }} />
                {[0, 90, 180, 270].map(a => (
                    <div key={a} className="absolute left-1/2 top-1/2 w-0 h-0" style={{ transform: `rotate(${a}deg) translateY(-${size * 0.4}px)` }}>
                        <div className="-translate-x-1/2 -translate-y-1/2 border-x-[5px] border-x-transparent border-b-[6px] border-b-white/40" />
                    </div>
                ))}
                <div className="absolute left-1/2 top-1/2" style={{ width: 0, height: 0 }}>
                    <div ref={knobRef} className="absolute rounded-full"
                        style={{
                            width: size * 0.44, height: size * 0.44, left: -size * 0.22, top: -size * 0.22,
                            background: `radial-gradient(circle at 35% 30%, #ffffff 0%, ${accent} 38%, ${shade(accent, -0.45)} 100%)`,
                            boxShadow: `0 6px 14px rgba(0,0,0,0.45), 0 0 18px ${accent}88`,
                        }} />
                </div>
            </div>
        </div>
    );
}

function HowToCard({ onClose }) {
    return (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] grid place-items-center p-5 bg-black/60" onClick={onClose}>
            <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 380, damping: 22 }} onClick={e => e.stopPropagation()}
                className="w-full max-w-[330px] max-h-[90dvh] overflow-y-auto no-scrollbar rounded-[28px] p-5 bg-gradient-to-b from-[#14505c] to-[#072029] border border-teal-200/25 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                <div className="font-display font-extrabold text-2xl text-center">How to play</div>
                <div className="mt-4 space-y-3">
                    {[
                        ['🕹️', 'Drag anywhere on the left (or use WASD / Arrow keys) to steer your blob.'],
                        ['✨', 'Eat glowing dots to grow. Chain them fast for a Snack Chain!'],
                        ['😋', 'Swallow blobs smaller than you. Run from bigger ones (red arrows).'],
                    ].map(([e, t]) => (
                        <div key={t} className="flex items-start gap-3 text-[14px] leading-snug text-teal-50/90">
                            <span className="w-9 h-9 shrink-0 rounded-xl bg-white/10 grid place-items-center text-lg">{e}</span>
                            <span className="pt-1.5">{t}</span>
                        </div>
                    ))}
                </div>
                <button onClick={onClose} className="btn-primary w-full mt-5 min-h-[48px] text-lg" style={{ background: 'linear-gradient(135deg,#2dd4bf,#0891b2)' }}>Play</button>
            </motion.div>
        </motion.div>
    );
}

export default function AgarGame() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const location = useLocation();
    const vp = useViewport();

    const urlBotsMode = useMemo(() => new URLSearchParams(location.search).get('mode') === 'bots', [location.search]);
    const localPlayer = useMemo(() => user || { id: 'local-player', name: 'You', avatar: 'a1' }, [user]);
    const myId = localPlayer.id;

    const [botsMode, setBotsMode] = useState(urlBotsMode);
    const [botGs, setBotGs] = useState(() => (urlBotsMode ? createAgarBotsMatch(user || { id: 'local-player', name: 'You', avatar: 'a1' }) : null));
    const [paused, setPaused] = useState(false);

    const onlineGs = gameState && (!gameState.gameType || gameState.gameType === 'agargame')
        ? gameState
        : { players: [], status: 'waiting', food: [], playersState: {}, colors: {}, history: [] };
    const gs = botsMode && botGs ? botGs : onlineGs;

    const players = gs.players || [];
    const pStates = gs.playersState || {};
    const isHost = botsMode || gs.hostId === myId;
    const myState = pStates[myId];
    const myColor = colorOf(gs.colors?.[myId]);
    const status = gs.status;

    const [copied, setCopied] = useState(false);
    const [deadAt, setDeadAt] = useState(null);
    const [now, setNow] = useState(() => Date.now());
    const [vfx, setVfx] = useState(0);
    const [howTo, setHowTo] = useState(() => {
        try { return urlBotsMode && !localStorage.getItem(SEEN_KEY); } catch { return false; }
    });
    const [feed, setFeed] = useState([]);       // kill feed lines
    const [chainHud, setChainHud] = useState(0); // shown chain number (changes only on eat)
    const [bestChain, setBestChain] = useState(0);
    const [bestChainRecord, setBestChainRecord] = useState(readBestChain);
    const [announce, setAnnounce] = useState(null);

    const effectivelyPaused = paused || (botsMode && howTo);

    // refs for the render loop
    const canvasRef = useRef(null);
    const frameRef = useRef(null);
    const stateRef = useRef(gs);
    const userIdRef = useRef(myId);
    const botsModeRef = useRef(botsMode);
    const pausedRef = useRef(effectivelyPaused);
    const botSimRef = useRef(null);
    const joyRef = useRef({ x: 0, y: 0 });
    const keysRef = useRef({});
    const localRef = useRef(null);          // predicted local position
    const lastSentRef = useRef({ x: -1, y: -1, t: 0 });
    const snapsRef = useRef([]);            // interpolation buffer
    const tickRef = useRef(100);            // measured server interval (ms)
    const renderRef = useRef({});           // id -> {x,y,r}
    const camRef = useRef({ x: 50, y: 50, s: 12 });
    const particlesRef = useRef([]);
    const popsRef = useRef([]);             // floating texts in world coords
    const chainRef = useRef({ n: 0, last: -10, best: 0 });
    const prevRef = useRef(null);
    const seenHistory = useRef(null);
    const lastPop = useRef(0);
    const reportedRef = useRef(false);
    const socketCtxRef = useRef({ socket, roomCode });

    useEffect(() => {
        stateRef.current = gs;
        userIdRef.current = myId;
        botsModeRef.current = botsMode;
        pausedRef.current = effectivelyPaused;
        socketCtxRef.current = { socket, roomCode };
    }, [gs, myId, botsMode, effectivelyPaused, socket, roomCode]);

    useEffect(() => {
        if (botsMode && botGs && !botSimRef.current) {
            botSimRef.current = cloneAgarSim(botGs);
            const me = botSimRef.current.playersState[myId];
            if (me) localRef.current = { x: me.x, y: me.y };
        }
    }, [botsMode, botGs, myId]);

    const closeHowTo = () => {
        setHowTo(false);
        try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* */ }
    };

    const handleStickVector = useCallback((x, y) => {
        joyRef.current.x = x;
        joyRef.current.y = y;
    }, []);

    const startBotsMatch = useCallback(() => {
        const match = createAgarBotsMatch(localPlayer);
        botSimRef.current = cloneAgarSim(match);
        const me = match.playersState[localPlayer.id];
        localRef.current = me ? { x: me.x, y: me.y } : { x: 50, y: 50 };
        renderRef.current = {};
        snapsRef.current = [];
        particlesRef.current = [];
        popsRef.current = [];
        seenHistory.current = new Set();
        prevRef.current = null;
        reportedRef.current = false;
        chainRef.current = { n: 0, last: -10, best: 0 };
        setChainHud(0);
        setBestChain(0);
        setDeadAt(null);
        setFeed([]);
        setAnnounce(null);
        setPaused(false);
        setBotsMode(true);
        setBotGs(match);
        playSound('boost', { shakeScreen: false });
    }, [localPlayer]);

    // ---------- raw snapshots for interpolation (direct socket listener → accurate timing) ----------
    useEffect(() => {
        if (!socket) return;
        const on = (s) => {
            if (!s || s.gameType !== 'agargame' || botsModeRef.current) return;
            const t = performance.now();
            const buf = snapsRef.current;
            const m = {};
            for (const [id, p] of Object.entries(s.playersState || {})) m[id] = { x: p.x, y: p.y, r: p.radius, alive: p.isAlive };
            const last = buf[buf.length - 1];
            if (last) {
                const dtm = t - last.t;
                if (dtm > 20 && dtm < 400) tickRef.current += (dtm - tickRef.current) * 0.1;
            }
            buf.push({ t, m });
            if (buf.length > 12) buf.shift();
        };
        socket.on('gameStateUpdate', on);
        return () => socket.off('gameStateUpdate', on);
    }, [socket]);

    function burst(x, y, color, n, spd) {
        const arr = particlesRef.current;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const v = (0.4 + Math.random()) * spd * 6;
            arr.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color, size: 0.25 + Math.random() * 0.35 });
        }
        if (arr.length > 260) arr.splice(0, arr.length - 260);
    }

    // ---------- diff incoming state: sounds, particles, reconciliation ----------
    useEffect(() => {
        const prev = prevRef.current;
        const psNow = gs.playersState || {};
        const me = psNow[myId];
        const nameOf = (id) => (id === myId ? 'You' : players.find(p => p.id === id)?.name || 'Someone');

        // reconcile local prediction with server (respawn / restart jumps)
        if (me?.isAlive) {
            const l = localRef.current;
            if (!l || Math.hypot(l.x - me.x, l.y - me.y) > 6) localRef.current = { x: me.x, y: me.y };
        } else {
            localRef.current = null;
        }

        // history events
        const hist = gs.history || [];
        if (!seenHistory.current) {
            seenHistory.current = new Set(hist.map(h => h.id));
        } else {
            for (const h of hist) {
                if (seenHistory.current.has(h.id)) continue;
                seenHistory.current.add(h.id);
                if (h.type === 'eat_player') {
                    const victim = prev?.playersState?.[h.prey] || psNow[h.prey];
                    if (victim) {
                        burst(victim.x, victim.y, colorOf((prev?.colors || gs.colors)?.[h.prey]), 26, 1.7);
                        popsRef.current.push({ x: victim.x, y: victim.y - 1, text: h.predator === myId ? 'GULP! +50' : 'GULP!', color: '#fde68a', life: 1.4, size: 1.6 });
                    }
                    const line = { id: h.id, text: `${nameOf(h.predator)} swallowed ${h.prey === myId ? 'you' : nameOf(h.prey)}`, mine: h.predator === myId, bad: h.prey === myId };
                    setFeed(f => [...f.slice(-2), line]);
                    setTimeout(() => setFeed(f => f.filter(x => x.id !== line.id)), 3200);
                    if (h.predator === myId) playSound('combo', { shakeScreen: false });
                    else if (h.prey === myId) playSound('hit'); // big hit → gentle shake
                }
            }
            if (seenHistory.current.size > 300) seenHistory.current = new Set(hist.map(h => h.id));
        }

        if (prev) {
            // pellets eaten → sparkle; only trigger Snack Chain when closest to the local player (not closer to a rival blob)
            const nowIds = new Set((gs.food || []).map(f => f.id));
            const pm = prev.playersState?.[myId];
            const L = localRef.current || me;
            let mineEaten = 0;
            for (const f of prev.food || []) {
                if (nowIds.has(f.id)) continue;
                burst(f.x, f.y, f.color, 7, 0.6);
                if (L && me?.isAlive) {
                    const myDist = Math.hypot(L.x - f.x, L.y - f.y);
                    if (myDist < (me.radius || 2) + 2.5) {
                        let rivalCloser = false;
                        for (const [oid, ost] of Object.entries(psNow)) {
                            if (oid === myId || !ost?.isAlive) continue;
                            const rd = Math.hypot(ost.x - f.x, ost.y - f.y);
                            if (rd <= myDist) { rivalCloser = true; break; }
                        }
                        if (!rivalCloser) {
                            mineEaten++;
                            popsRef.current.push({ x: f.x, y: f.y, text: '+10', color: '#ffffff', life: 0.9, size: 1 });
                        }
                    }
                }
            }
            if (mineEaten) {
                const c = chainRef.current;
                const tnow = performance.now() / 1000;
                c.n = tnow - c.last < CHAIN_WINDOW ? c.n + mineEaten : mineEaten;
                c.last = tnow;
                c.best = Math.max(c.best, c.n);
                setChainHud(c.n);
                setBestChain(prevBest => Math.max(prevBest, c.best));
                saveBestChain(c.best);
                setBestChainRecord(prevRec => Math.max(prevRec, c.best));
                const tiers = { 5: 'SNACK CHAIN!', 10: 'SUGAR RUSH!', 15: 'FEAST MODE!', 20: 'UNSTOPPABLE!', 30: 'BLOB LEGEND!' };
                const hit = Object.keys(tiers).map(Number).filter(k => c.n >= k && c.n - mineEaten < k).pop();
                if (hit) {
                    setAnnounce({ id: tnow, text: tiers[hit], n: hit });
                    playSound('combo', { shakeScreen: false, haptic: true });
                } else if (Date.now() - lastPop.current > 90) {
                    lastPop.current = Date.now();
                    playSound('pop', { haptic: false });
                }
            }

            if (pm?.isAlive && me && !me.isAlive) { setDeadAt(Date.now()); chainRef.current.n = 0; setChainHud(0); }
            if (pm && !pm.isAlive && me?.isAlive) { setDeadAt(null); playSound('join', { haptic: false }); }

            if (prev.status !== 'playing' && gs.status === 'playing') {
                playSound('boost', { shakeScreen: false });
                reportedRef.current = false;
                chainRef.current = { n: 0, last: -10, best: 0 };
                setChainHud(0);
                setBestChain(0);
            }
            if (gs.status === 'playing' && gs.timeLeft !== prev.timeLeft && gs.timeLeft <= 5 && gs.timeLeft > 0) playSound('tick', { haptic: false });
            if (prev.status !== 'finished' && gs.status === 'finished' && !reportedRef.current) {
                reportedRef.current = true;
                const won = gs.winner === myId;
                const myScore = me?.score || 0;
                reportGame(won ? 'win' : 'lose', { bonus: Math.min(40, Math.floor(myScore / 25)) });
                if (won) { playSound('win'); setVfx(v => v + 1); } else playSound('lose');
            }
        }
        prevRef.current = gs;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gs, myId]);

    useEffect(() => { if (!announce) return; const id = setTimeout(() => setAnnounce(null), 1400); return () => clearTimeout(id); }, [announce]);
    useEffect(() => { if (chainHud < 1) return; const id = setTimeout(() => setChainHud(0), CHAIN_WINDOW * 1000 + 80); return () => clearTimeout(id); }, [chainHud]);

    // respawn countdown ticker
    useEffect(() => {
        if (!deadAt || effectivelyPaused) return;
        const id = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(id);
    }, [deadAt, effectivelyPaused]);

    // keyboard + window blur / visibility cleanup
    useEffect(() => {
        const map = { arrowup: 'u', w: 'u', arrowdown: 'd', s: 'd', arrowleft: 'l', a: 'l', arrowright: 'r', d: 'r' };
        const kd = (e) => {
            if (e.key === 'Escape' && botsModeRef.current && stateRef.current.status === 'playing') {
                setPaused(p => !p);
                return;
            }
            const k = map[e.key?.toLowerCase()];
            if (k) { keysRef.current[k] = true; e.preventDefault(); }
        };
        const ku = (e) => { const k = map[e.key?.toLowerCase()]; if (k) keysRef.current[k] = false; };
        const onBlur = () => {
            keysRef.current = {};
            if (botsModeRef.current && stateRef.current.status === 'playing') setPaused(true);
        };
        const onVis = () => {
            if (document.hidden) {
                keysRef.current = {};
                if (botsModeRef.current && stateRef.current.status === 'playing') setPaused(true);
            }
        };
        window.addEventListener('keydown', kd);
        window.addEventListener('keyup', ku);
        window.addEventListener('blur', onBlur);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            window.removeEventListener('keydown', kd);
            window.removeEventListener('keyup', ku);
            window.removeEventListener('blur', onBlur);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, []);

    // ---------- render + movement + bots simulation loop ----------
    useEffect(() => {
        let raf;
        let last = performance.now();
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return undefined;
        let bgCanvas = null, W = 0, H = 0;

        const fit = () => {
            const el = frameRef.current;
            const cv = canvasRef.current;
            if (!el || !cv) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            W = el.clientWidth; H = el.clientHeight;
            cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
            cv.style.width = `${W}px`; cv.style.height = `${H}px`;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            bgCanvas = document.createElement('canvas');
            bgCanvas.width = Math.max(1, Math.round(W)); bgCanvas.height = Math.max(1, Math.round(H));
            const b = bgCanvas.getContext('2d');
            const bg = b.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H / 2, Math.max(W, H) * 0.8);
            bg.addColorStop(0, '#0f3d47'); bg.addColorStop(0.6, '#08232c'); bg.addColorStop(1, '#041219');
            b.fillStyle = bg; b.fillRect(0, 0, W, H);
        };
        let vignette = null;
        const makeVignette = () => {
            vignette = document.createElement('canvas');
            vignette.width = Math.max(1, Math.round(W)); vignette.height = Math.max(1, Math.round(H));
            const v = vignette.getContext('2d');
            const vg = v.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
            vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)');
            v.fillStyle = vg; v.fillRect(0, 0, W, H);
        };
        fit(); makeVignette();
        const ro = new ResizeObserver(() => { fit(); makeVignette(); });
        if (frameRef.current) ro.observe(frameRef.current);

        const stepBotsSim = (sim, dt, t, uid) => {
            if (!sim || sim.status !== 'playing') return;
            const skill = adaptiveSkill('/agargame');
            sim.elapsed += dt;
            const prevTimeLeft = sim.timeLeft;
            sim.timeLeft = Math.max(0, Math.ceil(90 - sim.elapsed));
            let urgentSync = sim.timeLeft !== prevTimeLeft;

            // Respawns
            for (const p of sim.players) {
                const st = sim.playersState[p.id];
                if (st && !st.isAlive && sim.respawnAt[p.id] && sim.elapsed >= sim.respawnAt[p.id]) {
                    delete sim.respawnAt[p.id];
                    // Pick a safer spot away from the biggest predators
                    let bestX = Math.random() * 86 + 7, bestY = Math.random() * 86 + 7, bestMinD = -1;
                    for (let attempt = 0; attempt < 6; attempt++) {
                        const tx = Math.random() * 86 + 7, ty = Math.random() * 86 + 7;
                        let minD = 999;
                        for (const [oid, ost] of Object.entries(sim.playersState)) {
                            if (oid === p.id || !ost.isAlive) continue;
                            minD = Math.min(minD, Math.hypot(ost.x - tx, ost.y - ty) - ost.radius);
                        }
                        if (minD > bestMinD) { bestMinD = minD; bestX = tx; bestY = ty; }
                    }
                    sim.playersState[p.id] = {
                        x: bestX,
                        y: bestY,
                        radius: 2,
                        score: Math.max(0, st.score - 50),
                        isAlive: true,
                    };
                    if (p.id === uid) localRef.current = { x: bestX, y: bestY };
                    urgentSync = true;
                }
            }

            // Sync local player position from predicted localRef
            const mySt = sim.playersState[uid];
            if (mySt?.isAlive && localRef.current) {
                mySt.x = localRef.current.x;
                mySt.y = localRef.current.y;
            }

            // AI steering for bots
            for (const b of AGAR_BOTS) {
                const st = sim.playersState[b.id];
                const mem = sim.ai[b.id];
                if (!st || !st.isAlive || !mem) continue;
                let tx = 0, ty = 0;
                let fleeing = false;

                // 1. Flee larger blobs
                for (const other of sim.players) {
                    if (other.id === b.id) continue;
                    const ost = sim.playersState[other.id];
                    if (!ost?.isAlive) continue;
                    if (ost.radius > st.radius * 1.15) {
                        const dx = st.x - ost.x, dy = st.y - ost.y;
                        const d = Math.hypot(dx, dy);
                        const dangerRange = 17 + ost.radius * 1.6 + skill * 5;
                        if (d < dangerRange && d > 0.001) {
                            const weight = (dangerRange - d) / dangerRange;
                            tx += (dx / d) * weight * 2.4;
                            ty += (dy / d) * weight * 2.4;
                            fleeing = true;
                        }
                    }
                }
                if (fleeing) {
                    // Wall repulsion so fleeing bots don't get cornered
                    if (st.x < 10) tx += (10 - st.x) * 0.25;
                    if (st.x > 90) tx -= (st.x - 90) * 0.25;
                    if (st.y < 10) ty += (10 - st.y) * 0.25;
                    if (st.y > 90) ty -= (st.y - 90) * 0.25;
                } else {
                    // 2. Chase smaller blobs
                    let bestPrey = null, bestPreyScore = -Infinity;
                    for (const other of sim.players) {
                        if (other.id === b.id) continue;
                        const ost = sim.playersState[other.id];
                        if (!ost?.isAlive) continue;
                        if (st.radius > ost.radius * 1.15) {
                            const d = Math.hypot(ost.x - st.x, ost.y - st.y);
                            const chaseRange = 20 + st.radius * 1.6 + skill * 8;
                            if (d < chaseRange) {
                                const val = (chaseRange - d) + ost.radius * 1.8;
                                if (val > bestPreyScore) { bestPreyScore = val; bestPrey = ost; }
                            }
                        }
                    }
                    if (bestPrey) {
                        const dx = bestPrey.x - st.x, dy = bestPrey.y - st.y;
                        const d = Math.hypot(dx, dy) || 1;
                        tx = dx / d; ty = dy / d;
                    } else {
                        // 3. Seek nearest pellet
                        let bestF = null, bestD = Infinity;
                        for (const f of sim.food) {
                            const d = Math.hypot(f.x - st.x, f.y - st.y);
                            if (d < bestD) { bestD = d; bestF = f; }
                        }
                        if (bestF) {
                            const dx = bestF.x - st.x, dy = bestF.y - st.y;
                            const d = Math.hypot(dx, dy) || 1;
                            tx = dx / d; ty = dy / d;
                        } else {
                            if (sim.elapsed >= mem.turnAt) {
                                mem.wander += (Math.random() - 0.5) * 1.8;
                                mem.turnAt = sim.elapsed + 1.2 + Math.random() * 1.5;
                            }
                            tx = Math.cos(mem.wander); ty = Math.sin(mem.wander);
                        }
                    }
                }

                const mag = Math.hypot(tx, ty);
                if (mag > 0.01) {
                    const speed = (10 / Math.sqrt(Math.max(1, st.radius / 2))) * (mem.speedBias + skill * 0.06);
                    st.x = Math.max(0, Math.min(100, st.x + (tx / mag) * speed * dt));
                    st.y = Math.max(0, Math.min(100, st.y + (ty / mag) * speed * dt));
                }
            }

            // Food collisions (check local player and bots)
            for (const p of sim.players) {
                const st = sim.playersState[p.id];
                if (!st?.isAlive) continue;
                const rSq = st.radius * st.radius;
                for (let i = sim.food.length - 1; i >= 0; i--) {
                    const f = sim.food[i];
                    const dx = st.x - f.x, dy = st.y - f.y;
                    if (dx * dx + dy * dy < rSq) {
                        sim.food.splice(i, 1);
                        st.radius = Math.min(16, st.radius + 0.2);
                        st.score += 10;
                        sim.food.push(spawnPellet());
                        if (p.id === uid) urgentSync = true;
                    }
                }
            }

            // Blob vs Blob collisions
            for (const predator of sim.players) {
                const psA = sim.playersState[predator.id];
                if (!psA?.isAlive) continue;
                for (const prey of sim.players) {
                    if (predator.id === prey.id) continue;
                    const psB = sim.playersState[prey.id];
                    if (!psB?.isAlive) continue;
                    if (psA.radius > psB.radius * 1.15) {
                        const dx = psA.x - psB.x, dy = psA.y - psB.y;
                        if (dx * dx + dy * dy < psA.radius * psA.radius) {
                            psB.isAlive = false;
                            psA.radius = Math.min(18, psA.radius + psB.radius * 0.5);
                            psA.score += Math.floor(psB.score / 2) + 50;
                            sim.history.push({ type: 'eat_player', predator: predator.id, prey: prey.id, id: makeSimId() });
                            if (sim.history.length > 20) sim.history.shift();
                            sim.respawnAt[prey.id] = sim.elapsed + 3.0;
                            urgentSync = true;
                        }
                    }
                }
            }

            // Match finish at 90s
            if (sim.timeLeft <= 0) {
                sim.status = 'finished';
                let maxScore = -1, winner = null;
                for (const [pId, pSt] of Object.entries(sim.playersState)) {
                    if (pSt.score > maxScore) { maxScore = pSt.score; winner = pId; }
                }
                sim.winner = winner;
                urgentSync = true;
            }

            if (urgentSync || t - sim.lastSyncAt >= 100) {
                sim.lastSyncAt = t;
                setBotGs(snapshotAgarSim(sim));
            }
        };

        const loop = (t) => {
            const dt = Math.min(0.05, (t - last) / 1000);
            last = t;
            const isBots = botsModeRef.current;
            const isPaused = isBots && pausedRef.current;
            const sim = isBots ? botSimRef.current : null;
            const s = (isBots && sim) ? sim : stateRef.current;
            const uid = userIdRef.current;
            const ps = s.playersState || {};
            const me = ps[uid];
            const time = t / 1000;

            // --- local movement (prediction) + emit at 20Hz (online) or step bots sim ---
            if (!isPaused && s.status === 'playing' && me?.isAlive && localRef.current) {
                const k = keysRef.current;
                let vx = joyRef.current.x + (k.r ? 1 : 0) - (k.l ? 1 : 0);
                let vy = joyRef.current.y + (k.d ? 1 : 0) - (k.u ? 1 : 0);
                const m = Math.hypot(vx, vy);
                if (m > 1) { vx /= m; vy /= m; }
                if (m > 0.08) {
                    const speed = 10 / Math.sqrt(Math.max(1, me.radius / 2));
                    const L = localRef.current;
                    L.x = Math.max(0, Math.min(100, L.x + vx * speed * dt));
                    L.y = Math.max(0, Math.min(100, L.y + vy * speed * dt));
                }
                if (!isBots) {
                    const ls = lastSentRef.current;
                    const L = localRef.current;
                    const { socket: sock, roomCode: rc } = socketCtxRef.current;
                    if (t - ls.t > 50 && (Math.abs(L.x - ls.x) > 0.01 || Math.abs(L.y - ls.y) > 0.01)) {
                        sock?.emit('moveAgar', { roomCode: rc, userId: uid, x: L.x, y: L.y });
                        lastSentRef.current = { x: L.x, y: L.y, t };
                    }
                }
            }

            if (isBots && sim && !isPaused) {
                stepBotsSim(sim, dt, t, uid);
            }

            // --- render positions: me = prediction, others = live sim (bots) or interpolated snapshots (online) ---
            const rp = renderRef.current;
            const renderT = t - Math.min(220, tickRef.current * 1.25 + 15);
            for (const p of s.players || []) {
                const st = ps[p.id];
                if (!st || !st.isAlive) { delete rp[p.id]; continue; }
                let target;
                if (p.id === uid && localRef.current) target = { x: localRef.current.x, y: localRef.current.y, r: st.radius };
                else if (isBots) target = { x: st.x, y: st.y, r: st.radius };
                else target = sampleSnap(snapsRef.current, p.id, renderT) || { x: st.x, y: st.y, r: st.radius };
                if (!target.alive && target.alive !== undefined) target = { x: st.x, y: st.y, r: st.radius };
                const cur = rp[p.id];
                if (!cur || Math.hypot(cur.x - target.x, cur.y - target.y) > 12) rp[p.id] = { x: target.x, y: target.y, r: target.r || st.radius, sq: 0 };
                else if (!isPaused) {
                    const kk = 1 - Math.exp(-dt * (p.id === uid || isBots ? 40 : 25));
                    cur.x += (target.x - cur.x) * kk; cur.y += (target.y - cur.y) * kk;
                    const nr = cur.r + ((target.r || st.radius) - cur.r) * (1 - Math.exp(-dt * 7));
                    if (nr > cur.r + 0.01) cur.sq = Math.min(1, cur.sq + (nr - cur.r) * 2.5);
                    cur.r = nr;
                    cur.sq = Math.max(0, cur.sq - dt * 3);
                }
            }

            // --- camera ---
            const cam = camRef.current;
            const mine = rp[uid];
            const tx = mine ? mine.x : 50, ty = mine ? mine.y : 50;
            const viewUnits = mine ? Math.min(78, 26 + mine.r * 3.2) : 70;
            const ts = Math.min(W, H) / viewUnits;
            cam.x += (tx - cam.x) * (1 - Math.exp(-dt * 8));
            cam.y += (ty - cam.y) * (1 - Math.exp(-dt * 8));
            cam.s += (ts - cam.s) * (1 - Math.exp(-dt * 3));
            const S = cam.s;
            const wx = (x) => (x - cam.x) * S + W / 2;
            const wy = (y) => (y - cam.y) * S + H / 2;

            // --- background ---
            if (bgCanvas) ctx.drawImage(bgCanvas, 0, 0, W, H); else ctx.clearRect(0, 0, W, H);

            // dish (world) area
            const x0 = wx(0), y0 = wy(0), x1 = wx(100), y1 = wy(100);
            ctx.save();
            ctx.beginPath(); roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 3 * S);
            ctx.fillStyle = 'rgba(40,130,130,0.18)'; ctx.fill();
            ctx.clip();
            // soft grid
            const step = 5;
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(140,255,235,0.075)';
            ctx.beginPath();
            const gx0 = Math.max(0, Math.floor((cam.x - W / 2 / S) / step) * step);
            const gx1 = Math.min(100, cam.x + W / 2 / S);
            const gy0 = Math.max(0, Math.floor((cam.y - H / 2 / S) / step) * step);
            const gy1 = Math.min(100, cam.y + H / 2 / S);
            for (let gx = gx0; gx <= gx1; gx += step) { ctx.moveTo(wx(gx) + 0.5, Math.max(y0, 0)); ctx.lineTo(wx(gx) + 0.5, Math.min(y1, H)); }
            for (let gy = gy0; gy <= gy1; gy += step) { ctx.moveTo(Math.max(x0, 0), wy(gy) + 0.5); ctx.lineTo(Math.min(x1, W), wy(gy) + 0.5); }
            ctx.stroke();
            // drifting microbe "cells"
            ctx.lineWidth = 2;
            ctx.strokeStyle = 'rgba(160,255,230,0.06)';
            for (let i = 0; i < 18; i++) {
                const cx = ((i * 37.7) % 100), cy = ((i * 61.3 + 13) % 100);
                const r = (1.5 + (i % 4)) * S;
                const px = wx(cx + Math.sin(time * 0.2 + i) * 1.4), py = wy(cy + Math.cos(time * 0.17 + i) * 1.4);
                if (px < -r || px > W + r || py < -r || py > H + r) continue;
                ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.stroke();
                ctx.beginPath(); ctx.arc(px + r * 0.3, py - r * 0.2, r * 0.22, 0, Math.PI * 2); ctx.stroke();
            }
            ctx.restore();
            // dish rim
            ctx.beginPath(); roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 3 * S);
            ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(80,240,220,0.12)'; ctx.stroke();
            ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(140,250,235,0.45)'; ctx.stroke();

            // --- pellets (cached sprites) ---
            const pr = Math.max(2.2, 0.42 * S);
            for (const f of s.food || []) {
                const px = wx(f.x), py = wy(f.y);
                if (px < -16 || px > W + 16 || py < -16 || py > H + 16) continue;
                const pulse = 1 + 0.16 * Math.sin(time * 3 + (typeof f.id === 'number' ? f.id * 1.7 : 0));
                const sz = pr * 6.4 * pulse;
                ctx.drawImage(glowSprite(hexOf(f.color || '#ffffff'), 'pellet'), px - sz / 2, py - sz / 2, sz, sz);
            }

            // --- particles ---
            const parts = particlesRef.current;
            for (let i = parts.length - 1; i >= 0; i--) {
                const p = parts[i];
                if (!isPaused) {
                    p.x += p.vx * dt; p.y += p.vy * dt;
                    const dmp = Math.pow(0.92, dt * 60);
                    p.vx *= dmp; p.vy *= dmp;
                    p.life -= dt * 1.8;
                }
                if (p.life <= 0) { parts.splice(i, 1); continue; }
                ctx.globalAlpha = Math.max(0, p.life) * 0.9;
                ctx.fillStyle = p.color;
                ctx.beginPath(); ctx.arc(wx(p.x), wy(p.y), Math.max(1.5, p.size * S * p.life), 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalAlpha = 1;

            // sugar-rush trail
            const chain = chainRef.current;
            const chainLive = s.status === 'playing' && chain.n > 0 && time - chain.last < CHAIN_WINDOW;
            if (!isPaused && !chainLive && chain.n > 0 && time - chain.last >= CHAIN_WINDOW) { chain.n = 0; }
            if (!isPaused && chainLive && chain.n >= 10 && mine && Math.random() < 0.6 * dt * 60) {
                parts.push({ x: mine.x + (Math.random() - 0.5) * mine.r, y: mine.y + (Math.random() - 0.5) * mine.r, vx: 0, vy: 0, life: 0.8, color: ['#fde68a', '#f9a8d4', '#a5f3fc'][Math.floor(Math.random() * 3)], size: 0.35 });
            }

            // --- blobs (small first so big ones sit on top) ---
            const list = (s.players || []).filter(p => rp[p.id]).sort((a, b) => rp[a.id].r - rp[b.id].r);
            for (const p of list) {
                const b = rp[p.id];
                const st = ps[p.id];
                const R = Math.max(8, b.r * S);
                const cx = wx(b.x), cy = wy(b.y);
                if (cx < -R * 2 || cx > W + R * 2 || cy < -R * 2 || cy > H + R * 2) continue;
                const col = colorOf(s.colors?.[p.id]);
                const phase = (p.id?.length || 3) * 1.3;
                const hs = R * (p.id === uid ? 3.1 : 2.6);
                ctx.drawImage(glowSprite(col, 'halo'), cx - hs / 2, cy - hs / 2, hs, hs);
                drawBlob(ctx, cx, cy, R, col, time, phase, b.sq || 0);
                // chain ring around me
                if (p.id === uid && chainLive && chain.n >= 2) {
                    const frac = Math.max(0, 1 - (time - chain.last) / CHAIN_WINDOW);
                    ctx.lineWidth = Math.max(3, R * 0.09);
                    ctx.strokeStyle = chain.n >= 10 ? 'rgba(253,230,138,0.9)' : 'rgba(255,255,255,0.75)';
                    ctx.lineCap = 'round';
                    ctx.beginPath(); ctx.arc(cx, cy, R * 1.18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
                    ctx.lineCap = 'butt';
                }
                // name + score
                const fs = Math.max(11, Math.min(28, R * 0.42));
                ctx.font = `800 ${fs}px Outfit, system-ui, sans-serif`;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                let name = p.id === uid ? 'You' : (p.name || 'Player');
                const full = name;
                while (name.length > 2 && ctx.measureText(name).width > R * 1.7) name = name.slice(0, -1);
                if (name !== full) name = name.slice(0, -1) + '…';
                ctx.lineWidth = Math.max(2, fs * 0.18); ctx.strokeStyle = 'rgba(0,0,0,0.45)';
                ctx.strokeText(name, cx, cy - fs * 0.15);
                ctx.fillStyle = '#fff'; ctx.fillText(name, cx, cy - fs * 0.15);
                if (R > 16) {
                    const fs2 = Math.max(11, fs * 0.6);
                    ctx.font = `700 ${fs2}px Outfit, system-ui, sans-serif`;
                    ctx.fillStyle = 'rgba(255,255,255,0.85)';
                    ctx.fillText(String(st?.score ?? 0), cx, cy + fs * 0.7);
                }
            }

            // --- floating score pops ---
            const pops = popsRef.current;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            for (let i = pops.length - 1; i >= 0; i--) {
                const q = pops[i];
                if (!isPaused) { q.life -= dt; q.y -= dt * 3.2; }
                if (q.life <= 0) { pops.splice(i, 1); continue; }
                const a = Math.min(1, q.life * 2.5);
                const sc = 1 + Math.max(0, (q.life - (q.size > 1 ? 1.2 : 0.75))) * 3;
                const fsz = Math.round(13 * q.size * sc);
                ctx.globalAlpha = a;
                ctx.font = `900 ${fsz}px Outfit, system-ui, sans-serif`;
                ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.5)';
                ctx.strokeText(q.text, wx(q.x), wy(q.y));
                ctx.fillStyle = q.color; ctx.fillText(q.text, wx(q.x), wy(q.y));
            }
            ctx.globalAlpha = 1;
            if (pops.length > 40) pops.splice(0, pops.length - 40);

            if (vignette) ctx.drawImage(vignette, 0, 0, W, H);

            // --- edge indicators for off-screen blobs (red = bigger/danger, green = prey) ---
            if (mine && s.status === 'playing') {
                for (const p of list) {
                    if (p.id === uid) continue;
                    const b = rp[p.id];
                    const sx = wx(b.x), sy = wy(b.y);
                    const R = b.r * S;
                    if (sx > -R && sx < W + R && sy > -R && sy < H + R) continue;
                    const ang = Math.atan2(sy - H / 2, sx - W / 2);
                    const m = 22;
                    const kx = (W / 2 - m) / Math.abs(Math.cos(ang) || 1e-6), ky = (H / 2 - m) / Math.abs(Math.sin(ang) || 1e-6);
                    const d = Math.min(kx, ky);
                    const ex = W / 2 + Math.cos(ang) * d, ey = H / 2 + Math.sin(ang) * d;
                    const danger = b.r > mine.r * 1.15, prey = mine.r > b.r * 1.15;
                    const col = danger ? '#fb7185' : prey ? '#4ade80' : colorOf(s.colors?.[p.id]);
                    const bob = 1 + 0.1 * Math.sin(time * 5);
                    ctx.save(); ctx.translate(ex, ey); ctx.rotate(ang); ctx.scale(bob, bob);
                    ctx.fillStyle = 'rgba(0,0,0,0.45)';
                    ctx.beginPath(); ctx.arc(-4, 0, 11, 0, Math.PI * 2); ctx.fill();
                    ctx.fillStyle = col;
                    ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-5, -7); ctx.lineTo(-2, 0); ctx.lineTo(-5, 7); ctx.closePath(); ctx.fill();
                    ctx.restore();
                }
            }

            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => { cancelAnimationFrame(raf); ro.disconnect(); };
    }, []);

    const leaveRoom = () => { setRoomCode(null); setGameType(null); navigate('/'); };
    const startGame = () => {
        if (botsMode) startBotsMatch();
        else if (isHost && status === 'waiting') socket.emit('startGame', { roomCode, userId: myId });
    };
    const restartGame = () => {
        if (botsMode) startBotsMatch();
        else socket.emit('restartGame', { roomCode, userId: myId });
    };
    const copyCode = async () => {
        try { await navigator.clipboard.writeText(roomCode || ''); }
        catch {
            const ta = document.createElement('textarea'); ta.value = roomCode || ''; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); } catch { /* */ }
            ta.remove();
        }
        setCopied(true); setTimeout(() => setCopied(false), 1500);
    };

    const sorted = [...players].sort((a, b) => (pStates[b.id]?.score || 0) - (pStates[a.id]?.score || 0));
    const myRank = sorted.findIndex(p => p.id === myId);
    const tl = Math.max(0, gs.timeLeft ?? 90);
    const timeStr = `${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}`;
    const low = status === 'playing' && tl <= 10;
    const respawnIn = deadAt ? Math.max(0, 3 - Math.floor((now - deadAt) / 1000)) : 0;
    const winner = players.find(p => p.id === gs.winner);
    const won = gs.winner === myId;
    const joySize = Math.max(108, Math.min(140, Math.min(vp.w * 0.34, vp.h * 0.25)));

    const myScore = myState?.score || 0;
    const leaderScore = pStates[sorted[0]?.id]?.score || 0;
    const massGap = Math.max(10, leaderScore - myScore);
    const nextGoal = !won && sorted.length > 0
        ? `Only ${massGap.toLocaleString('en-IN')} mass away from 1st!`
        : bestChain >= 3 && bestChain >= bestChainRecord
            ? `New Snack Chain record ×${bestChain}! Aim for ×${bestChain + 5}!`
            : bestChainRecord >= 3
                ? `Beat your Snack Chain record of ×${bestChainRecord}!`
                : 'Chain dots fast next round for a ×5 Snack Chain!';

    return (
        <div className="fixed inset-0 overflow-hidden text-white select-none flex flex-col bg-[radial-gradient(ellipse_at_top,#0f4a55_0%,#082a33_50%,#03131a_100%)]"
            style={{ touchAction: 'none' }}>
            <style>{`
                @keyframes agarFloat { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
                .agar-float { animation: agarFloat 3.2s ease-in-out infinite; }
                @keyframes agarDrift { 0% { transform: translate3d(0,0,0) } 50% { transform: translate3d(-3%,2%,0) } 100% { transform: translate3d(0,0,0) } }
                .agar-drift { animation: agarDrift 14s ease-in-out infinite; }
            `}</style>
            <div className="agar-drift pointer-events-none absolute -inset-[10%] opacity-60"
                style={{ background: 'radial-gradient(circle at 20% 30%, rgba(45,212,191,0.16), transparent 35%), radial-gradient(circle at 80% 70%, rgba(34,211,238,0.12), transparent 40%)' }} />
            <EmojiOverlay />
            <VFXOverlay type="victory" trigger={vfx} message="VICTORY" />

            {/* Header */}
            <header className="relative z-20 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),8px)] pb-1.5">
                <button onClick={leaveRoom} className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="min-w-0">
                    <div className="font-display font-extrabold text-base sm:text-lg leading-none">Blob Arena</div>
                    {!botsMode ? (
                        <button onClick={copyCode} aria-label="Copy room code"
                            className="min-h-[44px] min-w-[44px] -mt-1 -mb-2.5 px-1.5 -ml-1.5 flex items-center gap-1.5 text-xs text-teal-200/90 font-mono tracking-[0.25em] rounded-lg active:bg-white/10">
                            <span>{roomCode}</span>{copied ? <Check size={12} className="text-emerald-300" /> : <Copy size={12} className="opacity-70" />}
                        </button>
                    ) : (
                        <div className="mt-1 flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.14em] text-teal-300/85">
                            <Bot size={12} /> vs AI Bots
                        </div>
                    )}
                </div>
                <div className="flex-1 flex justify-center">
                    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-display font-extrabold tabular-nums text-base ${low ? 'bg-rose-500/20 border-rose-300/40 text-rose-100' : 'bg-black/30 border-white/15'}`}>
                        <Clock size={14} className={low ? 'text-rose-300' : 'text-teal-300'} />{timeStr}
                    </div>
                </div>
                {botsMode && status === 'playing' && (
                    <button onClick={() => setPaused(p => !p)} className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-white/10 border border-white/15" aria-label={paused ? 'Resume' : 'Pause'}>
                        {paused ? <Play size={18} fill="currentColor" /> : <Pause size={18} />}
                    </button>
                )}
                <button onClick={() => setHowTo(true)} className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
                {!botsMode && <VoiceChat />}
            </header>

            {/* Arena */}
            <div className="relative flex-1 min-h-0 px-2 pb-[max(env(safe-area-inset-bottom),8px)]">
                <div className="relative h-full rounded-[26px] p-[2px] bg-gradient-to-b from-teal-200/50 via-cyan-500/20 to-teal-900/40 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.9)]">
                    <div ref={frameRef} className="relative h-full w-full rounded-[24px] overflow-hidden bg-[#06202a]">
                        <canvas ref={canvasRef} className="absolute inset-0 block" />

                        {/* mini leaderboard */}
                        {status !== 'waiting' && (
                            <div className="absolute top-2 right-2 w-[44%] max-w-[180px] rounded-2xl bg-black/40 border border-white/10 p-2 pointer-events-none">
                                <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-teal-200/80 mb-1"><Trophy size={11} className="text-amber-300" /> Top blobs</div>
                                {sorted.slice(0, 5).map((p, i) => (
                                    <div key={p.id} className={`flex items-center gap-1.5 text-[11px] leading-5 ${p.id === myId ? 'text-white font-extrabold' : 'text-white/80 font-semibold'}`}>
                                        <span className="w-3 text-white/50 tabular-nums">{i + 1}</span>
                                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colorOf(gs.colors?.[p.id]), boxShadow: `0 0 6px ${colorOf(gs.colors?.[p.id])}` }} />
                                        <span className="truncate flex-1">{p.id === myId ? 'You' : p.name}</span>
                                        <span className="tabular-nums">{pStates[p.id]?.score || 0}</span>
                                    </div>
                                ))}
                                {myRank >= 5 && (
                                    <div className="flex items-center gap-1.5 text-[11px] leading-5 text-white font-extrabold border-t border-white/10 mt-0.5 pt-0.5">
                                        <span className="w-3 text-white/50 tabular-nums">{myRank + 1}</span>
                                        <span className="w-2 h-2 rounded-full" style={{ background: myColor }} />
                                        <span className="flex-1">You</span>
                                        <span className="tabular-nums">{myScore}</span>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* my mass chip + snack chain */}
                        {status === 'playing' && myState && (
                            <div className="absolute top-2 left-2 flex flex-col gap-1.5 items-start pointer-events-none">
                                <div className="flex items-center gap-2 rounded-2xl bg-black/40 border border-white/10 px-2.5 py-1.5">
                                    <Avatar p={localPlayer} color={myColor} size={26} />
                                    <div className="leading-tight">
                                        <div className="text-[11px] uppercase tracking-wider text-white/60 font-bold">Mass</div>
                                        <div className="font-display font-extrabold text-sm tabular-nums">{myScore}</div>
                                    </div>
                                </div>
                                <AnimatePresence>
                                    {chainHud >= 2 && (
                                        <motion.div key="chain" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }}
                                            transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                                            className={`px-2.5 py-1 rounded-full font-display font-extrabold text-[12px] border ${chainHud >= 10 ? 'bg-amber-300/25 border-amber-200/50 text-amber-100' : 'bg-white/10 border-white/20'}`}>
                                            <motion.span key={chainHud} initial={{ scale: 1.5 }} animate={{ scale: 1 }} className="inline-block">Chain ×{chainHud}</motion.span>
                                        </motion.div>
                                    )}
                                </AnimatePresence>
                            </div>
                        )}

                        {/* kill feed */}
                        {status === 'playing' && (
                            <div className="absolute left-1/2 -translate-x-1/2 top-2 flex flex-col items-center gap-1 pointer-events-none w-[52%]">
                                <AnimatePresence>
                                    {feed.map(f => (
                                        <motion.div key={f.id} initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }}
                                            className={`max-w-full truncate px-2.5 py-1 rounded-full text-[11px] font-bold border ${f.mine ? 'bg-emerald-500/25 border-emerald-300/40' : f.bad ? 'bg-rose-500/25 border-rose-300/40' : 'bg-black/45 border-white/10'}`}>
                                            {f.text}
                                        </motion.div>
                                    ))}
                                </AnimatePresence>
                            </div>
                        )}

                        {/* chain announcer */}
                        <AnimatePresence>
                            {announce && (
                                <motion.div key={announce.id} initial={{ scale: 0.4, opacity: 0, y: 10 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
                                    transition={{ type: 'spring', stiffness: 420, damping: 16 }}
                                    className="absolute inset-x-0 top-[28%] z-10 text-center pointer-events-none">
                                    <div className="font-display font-black text-3xl tracking-wide text-amber-200 [text-shadow:0_3px_0_rgba(120,53,15,0.8),0_0_18px_rgba(251,191,36,0.55)]">{announce.text}</div>
                                    <div className="text-sm font-bold text-white/80">{announce.n} snacks in a row</div>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* controls */}
                        {status === 'playing' && myState?.isAlive && !effectivelyPaused && (
                            <FloatStick onVector={handleStickVector} accent={myColor} size={joySize} className="left-0 bottom-0 w-[62%] h-[46%] z-10" />
                        )}
                        {status === 'playing' && myState?.isAlive && (
                            <div className="absolute right-3 bottom-4 z-10 text-right pointer-events-none">
                                <div className="text-[11px] font-semibold text-white/55 leading-tight">Chain dots · WASD / Stick<br />Red arrow = run!</div>
                            </div>
                        )}

                        {/* eaten */}
                        <AnimatePresence>
                            {status === 'playing' && myState && !myState.isAlive && (
                                <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                                    className="absolute inset-0 z-20 grid place-items-center pointer-events-none">
                                    <div className="rounded-3xl px-7 py-5 text-center bg-black/60 border border-white/10">
                                        <div className="font-display font-extrabold text-2xl">You got swallowed!</div>
                                        <div className="mt-1 text-teal-200 font-semibold">Back in {respawnIn || 1}…</div>
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* paused overlay (bots mode) */}
                        <AnimatePresence>
                            {botsMode && paused && status === 'playing' && !howTo && (
                                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                                    className="absolute inset-0 z-40 grid place-items-center p-4 bg-[#03131a]/75">
                                    <motion.div initial={{ scale: 0.9, y: 12 }} animate={{ scale: 1, y: 0 }}
                                        className="w-full max-w-[300px] rounded-[26px] p-5 text-center bg-gradient-to-b from-[#123f4a] to-[#071f27] border border-teal-200/25 shadow-2xl">
                                        <div className="font-display font-extrabold text-2xl">Paused</div>
                                        <div className="mt-1 text-xs text-teal-100/75">Practice vs AI Bots</div>
                                        <div className="mt-4 flex flex-col gap-2">
                                            <button onClick={() => setPaused(false)} className="btn-primary w-full min-h-[48px]" style={{ background: 'linear-gradient(135deg,#2dd4bf,#0891b2)' }}>
                                                <Play size={18} fill="currentColor" /> Resume
                                            </button>
                                            <button onClick={startBotsMatch} className="min-h-[46px] rounded-2xl bg-white/10 border border-white/15 font-bold text-sm flex items-center justify-center gap-1.5">
                                                <RotateCcw size={16} /> Restart match
                                            </button>
                                            <button onClick={leaveRoom} className="min-h-[46px] rounded-2xl bg-white/5 border border-white/10 font-semibold text-sm text-white/80 flex items-center justify-center gap-1.5">
                                                <HomeIcon size={16} /> Home
                                            </button>
                                        </div>
                                    </motion.div>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* lobby */}
                        {status === 'waiting' && !botsMode && (
                            <div className="absolute inset-0 z-30 grid place-items-center p-4 bg-[#03131a]/60">
                                <motion.div initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
                                    className="w-full max-w-[340px] max-h-[86dvh] overflow-y-auto no-scrollbar rounded-[28px] p-5 text-center bg-gradient-to-b from-[#123f4a]/95 to-[#071f27]/95 border border-teal-200/20 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
                                    <div className="agar-float mx-auto w-20 h-20 relative">
                                        <div className="absolute inset-0 rounded-full" style={{ background: `radial-gradient(circle at 35% 30%, #fff 0%, ${myColor} 40%, ${shade(myColor, -0.45)} 100%)`, boxShadow: `0 0 30px ${myColor}88` }} />
                                        <div className="absolute -right-3 top-2 w-6 h-6 rounded-full" style={{ background: 'radial-gradient(circle at 35% 30%, #fff, #34d399 45%, #065f46)' }} />
                                        <div className="absolute -left-2 bottom-0 w-3 h-3 rounded-full bg-amber-300 shadow-[0_0_10px_#fbbf24]" />
                                    </div>
                                    <div className="mt-3 font-display font-extrabold text-2xl">Blob Arena</div>
                                    <div className="text-sm text-teal-100/70">Eat dots, grow big, swallow smaller blobs.</div>
                                    <div className="mt-4 text-[11px] uppercase tracking-[0.2em] text-teal-200/70 font-bold">Share this code</div>
                                    <button onClick={copyCode} className="mt-1 mx-auto min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-2xl bg-black/30 border border-white/15">
                                        <span className="font-mono font-extrabold text-3xl tracking-[0.25em]">{roomCode}</span>
                                        {copied ? <Check size={18} className="text-emerald-300" /> : <Copy size={18} className="text-white/70" />}
                                    </button>
                                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                                        {players.map(p => (
                                            <div key={p.id} className="flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-white/10 border border-white/10">
                                                <Avatar p={p} color={colorOf(gs.colors?.[p.id])} size={24} />
                                                <span className="text-xs font-semibold max-w-[90px] truncate">{p.id === myId ? 'You' : p.name}</span>
                                                {p.id === gs.hostId && <span className="text-[11px] font-bold text-amber-300">HOST</span>}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="mt-2 text-xs text-white/60 flex items-center justify-center gap-1"><Users size={12} /> {players.length} in room{players.length < 2 ? ' · invite a friend!' : ''}</div>
                                    {isHost ? (
                                        <button onClick={startGame} className="btn-primary w-full mt-4 min-h-[48px] text-lg" style={{ background: 'linear-gradient(135deg,#2dd4bf,#0891b2)' }}>Start match</button>
                                    ) : (
                                        <div className="mt-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-teal-100 font-semibold">Waiting for host to start…</div>
                                    )}
                                    <button onClick={startBotsMatch}
                                        className="w-full mt-2.5 min-h-[46px] px-4 py-2.5 rounded-2xl bg-white/10 border border-teal-300/35 text-sm font-extrabold text-teal-100 flex items-center justify-center gap-2 active:scale-[0.98] transition-transform">
                                        <Bot size={17} className="text-teal-300" /> Practice vs AI Bots
                                    </button>
                                </motion.div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <AnimatePresence>{howTo && <HowToCard onClose={closeHowTo} />}</AnimatePresence>

            {/* Game over */}
            <AnimatePresence>
                {status === 'finished' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 grid place-items-center p-4 bg-black/70">
                        <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                            className="w-full max-w-[360px] max-h-[92dvh] overflow-y-auto no-scrollbar rounded-[28px] p-5 text-center bg-gradient-to-b from-[#134652] to-[#061c24] border border-teal-200/20 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                            <motion.div initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 16 }}>
                                {won ? <Crown size={46} className="mx-auto text-amber-300 drop-shadow-[0_0_14px_rgba(251,191,36,0.6)]" /> : <Trophy size={44} className="mx-auto text-teal-200" />}
                            </motion.div>
                            <div className="mt-2 font-display font-extrabold text-3xl">
                                {won ? 'You won! 🎉' : winner ? `${winner.name} wins` : 'Match over'}
                            </div>
                            <div className="mt-2 font-display font-black text-5xl tabular-nums leading-none text-white drop-shadow-[0_4px_12px_rgba(45,212,191,0.35)]">
                                <CountUp value={myScore} />
                            </div>
                            <div className="mt-1 text-[11px] font-bold uppercase tracking-[0.22em] text-teal-200/70">Final mass</div>
                            <div className="mt-1.5 text-sm text-teal-100/80">
                                {myRank >= 0 ? <>You placed <b className="text-white">#{myRank + 1}</b> of {sorted.length}</> : 'Grow faster next round!'}
                            </div>
                            {bestChain >= 3 && <div className="mt-1 text-xs font-bold text-amber-200">Best snack chain ×{bestChain}</div>}
                            <div className="mt-2.5 px-3 py-1.5 rounded-xl bg-teal-400/10 border border-teal-300/25 text-xs font-extrabold text-teal-100">
                                {nextGoal}
                            </div>
                            <div className="mt-3.5 space-y-1.5 max-h-[30vh] overflow-y-auto no-scrollbar">
                                {sorted.map((p, i) => (
                                    <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl border ${p.id === myId ? 'bg-teal-400/15 border-teal-300/40' : 'bg-white/5 border-white/10'}`}>
                                        <span className="w-5 font-extrabold text-white/60 tabular-nums">{i === 0 ? '👑' : i + 1}</span>
                                        <Avatar p={p} color={colorOf(gs.colors?.[p.id])} size={28} />
                                        <span className="flex-1 text-left font-semibold truncate">{p.id === myId ? 'You' : p.name}</span>
                                        <span className="font-display font-extrabold tabular-nums">{pStates[p.id]?.score || 0}</span>
                                    </div>
                                ))}
                            </div>
                            <div className="mt-4 flex gap-2">
                                <button onClick={leaveRoom} className="min-h-[48px] px-4 rounded-2xl bg-white/10 border border-white/15 font-semibold flex items-center gap-1.5"><HomeIcon size={18} /> Home</button>
                                {isHost ? (
                                    <button onClick={restartGame} className="btn-primary flex-1 min-h-[48px]" style={{ background: 'linear-gradient(135deg,#2dd4bf,#0891b2)' }}><RotateCcw size={18} /> Play again</button>
                                ) : (
                                    <div className="flex-1 py-3 rounded-2xl bg-white/5 border border-white/10 text-white/70 font-semibold text-sm grid place-items-center">Host can restart…</div>
                                )}
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
}

// Jelly blob: wobbling outline, cached glossy radial fill sprite, rim. `sq` (0..1) = squash after growing.
const BLOB_N = 28;
const BLOB_A = new Float32Array(BLOB_N);
const BLOB_COS = new Float32Array(BLOB_N);
const BLOB_SIN = new Float32Array(BLOB_N);
for (let i = 0; i < BLOB_N; i++) {
    const a = (i / BLOB_N) * Math.PI * 2;
    BLOB_A[i] = a;
    BLOB_COS[i] = Math.cos(a);
    BLOB_SIN[i] = Math.sin(a);
}
const blobPts = new Float32Array(BLOB_N * 2);

function drawBlob(ctx, cx, cy, R, col, time, phase, sq) {
    const sx = 1 + sq * 0.08, sy = 1 - sq * 0.08;
    for (let i = 0; i < BLOB_N; i++) {
        const a = BLOB_A[i];
        const w = 1 + 0.028 * Math.sin(time * 3.1 + a * 3 + phase) + 0.018 * Math.sin(time * 4.7 - a * 5 + phase * 2);
        blobPts[i * 2] = cx + BLOB_COS[i] * R * w * sx;
        blobPts[i * 2 + 1] = cy + BLOB_SIN[i] * R * w * sy;
    }
    // soft contact shadow
    ctx.fillStyle = 'rgba(0,0,0,0.26)';
    ctx.beginPath(); ctx.ellipse(cx + R * 0.08, cy + R * 0.16, R * 0.98, R * 0.98, 0, 0, Math.PI * 2); ctx.fill();

    ctx.beginPath();
    for (let i = 0; i <= BLOB_N; i++) {
        const j = i % BLOB_N, k = (i + 1) % BLOB_N;
        const px = blobPts[j * 2], py = blobPts[j * 2 + 1];
        const mx = (px + blobPts[k * 2]) / 2, my = (py + blobPts[k * 2 + 1]) / 2;
        if (i === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(px, py, mx, my);
    }
    ctx.closePath();

    // cached glossy radial orb sprite clipped to the wobbling jelly contour
    const sp = blobBodySprite(col);
    const drawW = R * 2.4 * sx, drawH = R * 2.4 * sy;
    ctx.save();
    ctx.clip();
    ctx.drawImage(sp, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
    ctx.restore();

    // rim stroke on the current contour path
    ctx.lineWidth = Math.max(2, R * 0.08);
    ctx.strokeStyle = shade(col, -0.35);
    ctx.stroke();
}
