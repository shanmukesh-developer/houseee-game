import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Copy, Check, Trophy, RotateCcw, Clock, Users, Home as HomeIcon, HelpCircle, Crown } from 'lucide-react';
import VFXOverlay from '../components/VFXOverlay';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import PortraitAvatar from '../components/Avatar';
import { playSound } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// Blob Arena — soft "petri dish" arena, jelly blobs, glowing pellets.
// Server protocol (unchanged): emit moveAgar { roomCode, userId, x, y } (world 0–100),
// startGame / restartGame; state = gameStateUpdate { playersState, food, colors, history, timeLeft, status, winner }.
// Server ticks at 10 Hz → remote blobs are drawn from a snapshot buffer with interpolation,
// your own blob is predicted locally every frame.
// Twist (client-only): "Snack Chain" — eat pellets back-to-back to build a chain; big chains
// trigger an announcer and a sparkle "sugar rush" trail.

const PALETTE = {
    red: '#ff5d73', blue: '#4f8dff', green: '#34d399', yellow: '#fbbf24',
    purple: '#a78bfa', orange: '#fb923c', cyan: '#22d3ee', pink: '#f472b6', gray: '#94a3b8',
};
const colorOf = (c) => PALETTE[c] || (typeof c === 'string' && c.startsWith('#') ? c : PALETTE.gray);
const isPortrait = (a) => typeof a === 'string' && /^a\d+$/.test(a);
const initialOf = (p) => (p?.avatar && !isPortrait(p.avatar) && [...p.avatar].length <= 2 ? p.avatar : (p?.name || '?').trim().charAt(0).toUpperCase());
const SEEN_KEY = 'sv_seen_agargame';
const CHAIN_WINDOW = 1.4; // seconds between pellets to keep a chain alive

function shade(hex, amt) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const f = (v) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))));
    r = f(r); g = f(g); b = f(b);
    return `rgb(${r},${g},${b})`;
}

function useViewport() {
    const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
    useEffect(() => {
        const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
        window.addEventListener('resize', on);
        return () => window.removeEventListener('resize', on);
    }, []);
    return vp;
}

// ---------- snapshot interpolation ----------
// buffer entries: { t: performance.now() at receipt, m: { id: { x, y, r, alive } } }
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
        if (Math.hypot(pb.x - pa.x, pb.y - pa.y) > 12) return k < 0.5 ? pa : pb; // teleport (respawn)
        return { x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, r: pa.r + (pb.r - pa.r) * k, alive: true };
    }
    // past the newest snapshot → extrapolate a little from the last two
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
const hexOf = (c) => {
    if (c.startsWith('#')) return c.length === 4 ? `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}` : c.slice(0, 7);
    return '#94a3b8';
};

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
function FloatStick({ vecRef, accent = '#22d3ee', size = 124, className = '' }) {
    const zoneRef = useRef(null), baseRef = useRef(null), knobRef = useRef(null);
    const st = useRef({ id: null, ox: 0, oy: 0, rect: null });
    const place = (x, y, active) => {
        const b = baseRef.current; if (!b) return;
        b.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px)`;
        b.style.opacity = active ? '1' : '0.6';
    };
    const knob = (dx, dy) => { if (knobRef.current) knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`; };
    const reset = () => {
        const z = zoneRef.current; if (!z) return;
        place(18 + size / 2, z.clientHeight - 18 - size / 2, false); knob(0, 0);
        vecRef.current = { x: 0, y: 0 };
    };
    useLayoutEffect(reset);
    const down = (e) => {
        e.preventDefault();
        if (st.current.id !== null) return;
        const rect = zoneRef.current.getBoundingClientRect();
        st.current = { id: e.pointerId, ox: e.clientX - rect.left, oy: e.clientY - rect.top, rect };
        try { zoneRef.current.setPointerCapture(e.pointerId); } catch { /* */ }
        place(st.current.ox, st.current.oy, true);
        knob(0, 0);
    };
    const move = (e) => {
        const s = st.current; if (s.id !== e.pointerId) return;
        let dx = e.clientX - s.rect.left - s.ox, dy = e.clientY - s.rect.top - s.oy;
        const max = size * 0.38, d = Math.hypot(dx, dy);
        if (d > max) { dx = dx / d * max; dy = dy / d * max; }
        knob(dx, dy);
        vecRef.current = { x: dx / max, y: dy / max };
    };
    const up = (e) => { if (st.current.id !== e.pointerId) return; st.current.id = null; reset(); };
    return (
        <div ref={zoneRef} data-fx="off" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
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
                className="w-full max-w-[330px] rounded-[28px] p-5 bg-gradient-to-b from-[#14505c] to-[#072029] border border-teal-200/25 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                <div className="font-display font-extrabold text-2xl text-center">How to play</div>
                <div className="mt-4 space-y-3">
                    {[
                        ['🕹️', 'Drag anywhere on the left to steer your blob.'],
                        ['✨', 'Eat glowing dots to grow. Chain them fast for a Snack Chain!'],
                        ['😋', 'Swallow blobs smaller than you. Run from bigger ones (red arrows).'],
                    ].map(([e, t]) => (
                        <div key={t} className="flex items-start gap-3 text-[14px] leading-snug text-teal-50/90">
                            <span className="w-9 h-9 shrink-0 rounded-xl bg-white/10 grid place-items-center text-lg">{e}</span>
                            <span className="pt-1.5">{t}</span>
                        </div>
                    ))}
                </div>
                <button onClick={onClose} className="btn-primary w-full mt-5 text-lg" style={{ background: 'linear-gradient(135deg,#2dd4bf,#0891b2)' }}>Play</button>
            </motion.div>
        </motion.div>
    );
}

export default function AgarGame() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const vp = useViewport();

    const gs = gameState || { players: [], status: 'waiting', food: [], playersState: {}, colors: {}, history: [] };
    const players = gs.players || [];
    const pStates = gs.playersState || {};
    const isHost = gs.hostId === user?.id;
    const myState = pStates[user?.id];
    const myColor = colorOf(gs.colors?.[user?.id]);
    const status = gs.status;

    const [copied, setCopied] = useState(false);
    const [deadAt, setDeadAt] = useState(null);
    const [now, setNow] = useState(Date.now());
    const [vfx, setVfx] = useState(0);
    const [howTo, setHowTo] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const [feed, setFeed] = useState([]);       // kill feed lines
    const [chainHud, setChainHud] = useState(0); // shown chain number (changes only on eat)
    const [announce, setAnnounce] = useState(null);

    // refs for the render loop
    const canvasRef = useRef(null);
    const frameRef = useRef(null);
    const stateRef = useRef(gs);
    const userIdRef = useRef(user?.id);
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

    stateRef.current = gs;
    userIdRef.current = user?.id;

    const closeHowTo = () => { setHowTo(false); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* */ } };

    // ---------- raw snapshots for interpolation (direct socket listener → accurate timing) ----------
    useEffect(() => {
        if (!socket) return;
        const on = (s) => {
            if (!s || s.gameType !== 'agargame') return;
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

    // ---------- diff incoming state: sounds, particles, reconciliation ----------
    useEffect(() => {
        const prev = prevRef.current;
        const me = gs.playersState?.[user?.id];
        const nameOf = (id) => (id === user?.id ? 'You' : players.find(p => p.id === id)?.name || 'Someone');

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
                    const victim = prev?.playersState?.[h.prey];
                    if (victim) {
                        burst(victim.x, victim.y, colorOf(prev?.colors?.[h.prey]), 26, 1.7);
                        popsRef.current.push({ x: victim.x, y: victim.y - 1, text: h.predator === user?.id ? 'GULP! +50' : 'GULP!', color: '#fde68a', life: 1.4, size: 1.6 });
                    }
                    const line = { id: h.id, text: `${nameOf(h.predator)} swallowed ${h.prey === user?.id ? 'you' : nameOf(h.prey)}`, mine: h.predator === user?.id, bad: h.prey === user?.id };
                    setFeed(f => [...f.slice(-2), line]);
                    setTimeout(() => setFeed(f => f.filter(x => x.id !== line.id)), 3200);
                    if (h.predator === user?.id) playSound('combo', { shakeScreen: false });
                    else if (h.prey === user?.id) playSound('hit'); // big hit → gentle shake
                }
            }
            if (seenHistory.current.size > 300) seenHistory.current = new Set(hist.map(h => h.id));
        }

        if (prev) {
            // pellets eaten → sparkle; the ones near me count toward my Snack Chain
            const nowIds = new Set((gs.food || []).map(f => f.id));
            const pm = prev.playersState?.[user?.id];
            const L = localRef.current || me;
            let mineEaten = 0;
            for (const f of prev.food || []) {
                if (nowIds.has(f.id)) continue;
                burst(f.x, f.y, f.color, 7, 0.6);
                if (L && me?.isAlive && Math.hypot(L.x - f.x, L.y - f.y) < (me.radius || 2) + 2.5) {
                    mineEaten++;
                    popsRef.current.push({ x: f.x, y: f.y, text: '+10', color: '#ffffff', life: 0.9, size: 1 });
                }
            }
            if (mineEaten) {
                const c = chainRef.current;
                const tnow = performance.now() / 1000;
                c.n = tnow - c.last < CHAIN_WINDOW ? c.n + mineEaten : mineEaten;
                c.last = tnow;
                c.best = Math.max(c.best, c.n);
                setChainHud(c.n);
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
            }
            if (gs.status === 'playing' && gs.timeLeft !== prev.timeLeft && gs.timeLeft <= 5 && gs.timeLeft > 0) playSound('tick', { haptic: false });
            if (prev.status !== 'finished' && gs.status === 'finished' && !reportedRef.current) {
                reportedRef.current = true;
                const won = gs.winner === user?.id;
                const myScore = me?.score || 0;
                reportGame(won ? 'win' : 'lose', { bonus: Math.min(40, Math.floor(myScore / 25)) });
                if (won) { playSound('win'); setVfx(v => v + 1); } else playSound('lose');
            }
        }
        prevRef.current = gs;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gameState]);

    useEffect(() => { if (!announce) return; const id = setTimeout(() => setAnnounce(null), 1400); return () => clearTimeout(id); }, [announce]);
    useEffect(() => { if (chainHud < 1) return; const id = setTimeout(() => setChainHud(0), CHAIN_WINDOW * 1000 + 80); return () => clearTimeout(id); }, [chainHud]);

    function burst(x, y, color, n, spd) {
        const arr = particlesRef.current;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const v = (0.4 + Math.random()) * spd * 6;
            arr.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color, size: 0.25 + Math.random() * 0.35 });
        }
        if (arr.length > 260) arr.splice(0, arr.length - 260);
    }

    // respawn countdown ticker
    useEffect(() => {
        if (!deadAt) return;
        const id = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(id);
    }, [deadAt]);

    // keyboard
    useEffect(() => {
        const map = { arrowup: 'u', w: 'u', arrowdown: 'd', s: 'd', arrowleft: 'l', a: 'l', arrowright: 'r', d: 'r' };
        const kd = (e) => { const k = map[e.key?.toLowerCase()]; if (k) { keysRef.current[k] = true; e.preventDefault(); } };
        const ku = (e) => { const k = map[e.key?.toLowerCase()]; if (k) keysRef.current[k] = false; };
        window.addEventListener('keydown', kd);
        window.addEventListener('keyup', ku);
        return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
    }, []);

    // ---------- render + movement loop ----------
    useEffect(() => {
        let raf;
        let last = performance.now();
        const ctx = canvasRef.current?.getContext('2d');
        if (!ctx) return;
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
            // pre-render the static backdrop (gradient + vignette) once per size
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

        const loop = (t) => {
            const dt = Math.min(0.05, (t - last) / 1000);
            last = t;
            const s = stateRef.current;
            const uid = userIdRef.current;
            const ps = s.playersState || {};
            const me = ps[uid];
            const time = t / 1000;

            // --- local movement (prediction) + emit at 20Hz ---
            if (s.status === 'playing' && me?.isAlive && localRef.current) {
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
                const ls = lastSentRef.current;
                const L = localRef.current;
                if (t - ls.t > 50 && (Math.abs(L.x - ls.x) > 0.01 || Math.abs(L.y - ls.y) > 0.01)) {
                    socket?.emit('moveAgar', { roomCode, userId: uid, x: L.x, y: L.y });
                    lastSentRef.current = { x: L.x, y: L.y, t };
                }
            }

            // --- render positions: me = prediction, others = interpolated snapshots ---
            const rp = renderRef.current;
            const renderT = t - Math.min(220, tickRef.current * 1.25 + 15);
            for (const p of s.players || []) {
                const st = ps[p.id];
                if (!st || !st.isAlive) { delete rp[p.id]; continue; }
                let target;
                if (p.id === uid && localRef.current) target = { x: localRef.current.x, y: localRef.current.y, r: st.radius };
                else target = sampleSnap(snapsRef.current, p.id, renderT) || { x: st.x, y: st.y, r: st.radius };
                if (!target.alive && target.alive !== undefined) target = { x: st.x, y: st.y, r: st.radius };
                const cur = rp[p.id];
                if (!cur || Math.hypot(cur.x - target.x, cur.y - target.y) > 12) rp[p.id] = { x: target.x, y: target.y, r: target.r || st.radius, sq: 0 };
                else {
                    // tiny final smoothing to hide jitter; interpolation already does the heavy lifting
                    const kk = 1 - Math.exp(-dt * (p.id === uid ? 40 : 25));
                    cur.x += (target.x - cur.x) * kk; cur.y += (target.y - cur.y) * kk;
                    const nr = cur.r + ((target.r || st.radius) - cur.r) * (1 - Math.exp(-dt * 7));
                    if (nr > cur.r + 0.01) cur.sq = Math.min(1, cur.sq + (nr - cur.r) * 2.5); // grow → jelly squash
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
            // drifting microbe "cells" (parallax-ish slow drift)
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
            // dish rim (two strokes instead of shadowBlur)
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
                p.x += p.vx * dt; p.y += p.vy * dt; const dmp = Math.pow(0.92, dt * 60); p.vx *= dmp; p.vy *= dmp; p.life -= dt * 1.8;
                if (p.life <= 0) { parts.splice(i, 1); continue; }
                ctx.globalAlpha = Math.max(0, p.life) * 0.9;
                ctx.fillStyle = p.color;
                ctx.beginPath(); ctx.arc(wx(p.x), wy(p.y), Math.max(1.5, p.size * S * p.life), 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalAlpha = 1;

            // sugar-rush trail (twist)
            const chain = chainRef.current;
            const chainLive = s.status === 'playing' && chain.n > 0 && time - chain.last < CHAIN_WINDOW;
            if (!chainLive && chain.n > 0 && time - chain.last >= CHAIN_WINDOW) { chain.n = 0; }
            if (chainLive && chain.n >= 10 && mine && Math.random() < 0.6 * dt * 60) {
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
                // cached halo instead of shadowBlur
                const hs = R * (p.id === uid ? 3.1 : 2.6);
                ctx.drawImage(glowSprite(col, 'halo'), cx - hs / 2, cy - hs / 2, hs, hs);
                drawBlob(ctx, cx, cy, R, col, time, phase, b.sq || 0);
                // chain ring around me
                if (p.id === uid && chainLive && chain.n >= 2) {
                    const frac = 1 - (time - chain.last) / CHAIN_WINDOW;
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
                q.life -= dt; q.y -= dt * 3.2;
                if (q.life <= 0) { pops.splice(i, 1); continue; }
                const a = Math.min(1, q.life * 2.5);
                const sc = 1 + Math.max(0, (q.life - (q.size > 1 ? 1.2 : 0.75))) * 3; // pop-in overshoot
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
    }, [socket, roomCode]);

    const leaveRoom = () => { setRoomCode(null); setGameType(null); navigate('/'); };
    const startGame = () => { if (isHost && status === 'waiting') socket.emit('startGame', { roomCode, userId: user?.id }); };
    const restartGame = () => socket.emit('restartGame', { roomCode, userId: user?.id });
    const copyCode = async () => {
        try { await navigator.clipboard.writeText(roomCode); }
        catch {
            const ta = document.createElement('textarea'); ta.value = roomCode; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); } catch { /* */ }
            ta.remove();
        }
        setCopied(true); setTimeout(() => setCopied(false), 1500);
    };

    const sorted = [...players].sort((a, b) => (pStates[b.id]?.score || 0) - (pStates[a.id]?.score || 0));
    const myRank = sorted.findIndex(p => p.id === user?.id);
    const tl = Math.max(0, gs.timeLeft ?? 90);
    const timeStr = `${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}`;
    const low = status === 'playing' && tl <= 10;
    const respawnIn = deadAt ? Math.max(0, 3 - Math.floor((now - deadAt) / 1000)) : 0;
    const winner = players.find(p => p.id === gs.winner);
    const won = gs.winner === user?.id;
    const joySize = Math.max(116, Math.min(140, vp.w * 0.34));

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
            <header className="relative z-20 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">Blob Arena</div>
                    <button onClick={copyCode} className="mt-1 flex items-center gap-1 text-xs text-teal-200/90 font-mono tracking-[0.25em]">
                        {roomCode}{copied ? <Check size={11} /> : <Copy size={11} className="opacity-70" />}
                    </button>
                </div>
                <div className="flex-1 flex justify-center">
                    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-display font-extrabold tabular-nums text-base ${low ? 'bg-rose-500/20 border-rose-300/40 text-rose-100' : 'bg-black/30 border-white/15'}`}>
                        <Clock size={14} className={low ? 'text-rose-300' : 'text-teal-300'} />{timeStr}
                    </div>
                </div>
                <button onClick={() => setHowTo(true)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
                <VoiceChat />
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
                                    <div key={p.id} className={`flex items-center gap-1.5 text-[11px] leading-5 ${p.id === user?.id ? 'text-white font-extrabold' : 'text-white/80 font-semibold'}`}>
                                        <span className="w-3 text-white/50 tabular-nums">{i + 1}</span>
                                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colorOf(gs.colors?.[p.id]), boxShadow: `0 0 6px ${colorOf(gs.colors?.[p.id])}` }} />
                                        <span className="truncate flex-1">{p.id === user?.id ? 'You' : p.name}</span>
                                        <span className="tabular-nums">{pStates[p.id]?.score || 0}</span>
                                    </div>
                                ))}
                                {myRank >= 5 && (
                                    <div className="flex items-center gap-1.5 text-[11px] leading-5 text-white font-extrabold border-t border-white/10 mt-0.5 pt-0.5">
                                        <span className="w-3 text-white/50 tabular-nums">{myRank + 1}</span>
                                        <span className="w-2 h-2 rounded-full" style={{ background: myColor }} />
                                        <span className="flex-1">You</span>
                                        <span className="tabular-nums">{myState?.score || 0}</span>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* my mass chip + snack chain */}
                        {status === 'playing' && myState && (
                            <div className="absolute top-2 left-2 flex flex-col gap-1.5 items-start pointer-events-none">
                                <div className="flex items-center gap-2 rounded-2xl bg-black/40 border border-white/10 px-2.5 py-1.5">
                                    <Avatar p={user} color={myColor} size={26} />
                                    <div className="leading-tight">
                                        <div className="text-[11px] uppercase tracking-wider text-white/60 font-bold">Mass</div>
                                        <div className="font-display font-extrabold text-sm tabular-nums">{myState.score || 0}</div>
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
                        {status === 'playing' && myState?.isAlive && (
                            <FloatStick vecRef={joyRef} accent={myColor} size={joySize} className="left-0 bottom-0 w-[62%] h-[46%] z-10" />
                        )}
                        {status === 'playing' && myState?.isAlive && (
                            <div className="absolute right-3 bottom-4 z-10 text-right pointer-events-none">
                                <div className="text-[11px] font-semibold text-white/55 leading-tight">Chain dots fast<br />Red arrow = run!</div>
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

                        {/* lobby */}
                        {status === 'waiting' && (
                            <div className="absolute inset-0 z-30 grid place-items-center p-4 bg-[#03131a]/60">
                                <motion.div initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
                                    className="w-full max-w-[340px] rounded-[28px] p-5 text-center bg-gradient-to-b from-[#123f4a]/95 to-[#071f27]/95 border border-teal-200/20 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
                                    <div className="agar-float mx-auto w-20 h-20 relative">
                                        <div className="absolute inset-0 rounded-full" style={{ background: `radial-gradient(circle at 35% 30%, #fff 0%, ${myColor} 40%, ${shade(myColor, -0.45)} 100%)`, boxShadow: `0 0 30px ${myColor}88` }} />
                                        <div className="absolute -right-3 top-2 w-6 h-6 rounded-full" style={{ background: 'radial-gradient(circle at 35% 30%, #fff, #34d399 45%, #065f46)' }} />
                                        <div className="absolute -left-2 bottom-0 w-3 h-3 rounded-full bg-amber-300 shadow-[0_0_10px_#fbbf24]" />
                                    </div>
                                    <div className="mt-3 font-display font-extrabold text-2xl">Blob Arena</div>
                                    <div className="text-sm text-teal-100/70">Eat dots, grow big, swallow smaller blobs.</div>
                                    <div className="mt-4 text-[11px] uppercase tracking-[0.2em] text-teal-200/70 font-bold">Share this code</div>
                                    <button onClick={copyCode} className="mt-1 mx-auto flex items-center gap-2 px-4 py-2 rounded-2xl bg-black/30 border border-white/15">
                                        <span className="font-mono font-extrabold text-3xl tracking-[0.25em]">{roomCode}</span>
                                        {copied ? <Check size={18} className="text-emerald-300" /> : <Copy size={18} className="text-white/70" />}
                                    </button>
                                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                                        {players.map(p => (
                                            <div key={p.id} className="flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-white/10 border border-white/10">
                                                <Avatar p={p} color={colorOf(gs.colors?.[p.id])} size={24} />
                                                <span className="text-xs font-semibold max-w-[90px] truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                                {p.id === gs.hostId && <span className="text-[11px] font-bold text-amber-300">HOST</span>}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="mt-2 text-xs text-white/60 flex items-center justify-center gap-1"><Users size={12} /> {players.length} in room{players.length < 2 ? ' · invite a friend!' : ''}</div>
                                    {isHost ? (
                                        <button onClick={startGame} className="btn-primary w-full mt-4 text-lg" style={{ background: 'linear-gradient(135deg,#2dd4bf,#0891b2)' }}>Start match</button>
                                    ) : (
                                        <div className="mt-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-teal-100 font-semibold">Waiting for host to start…</div>
                                    )}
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
                            className="w-full max-w-[360px] rounded-[28px] p-5 text-center bg-gradient-to-b from-[#134652] to-[#061c24] border border-teal-200/20 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                            {won ? <Crown size={46} className="mx-auto text-amber-300 drop-shadow-[0_0_14px_rgba(251,191,36,0.6)]" /> : <Trophy size={44} className="mx-auto text-teal-200" />}
                            <div className="mt-2 font-display font-extrabold text-3xl">
                                {won ? 'You won! 🎉' : winner ? `${winner.name} wins` : 'Match over'}
                            </div>
                            <div className="mt-1 text-sm text-teal-100/75">
                                {myRank >= 0 ? <>You placed <b className="text-white">#{myRank + 1}</b> of {sorted.length} · mass <b className="text-white">{myState?.score || 0}</b></> : 'Grow faster next round!'}
                            </div>
                            {chainRef.current.best >= 3 && <div className="mt-1 text-xs font-bold text-amber-200">Best snack chain ×{chainRef.current.best}</div>}
                            <div className="mt-4 space-y-1.5 max-h-[36vh] overflow-y-auto no-scrollbar">
                                {sorted.map((p, i) => (
                                    <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl border ${p.id === user?.id ? 'bg-teal-400/15 border-teal-300/40' : 'bg-white/5 border-white/10'}`}>
                                        <span className="w-5 font-extrabold text-white/60 tabular-nums">{i === 0 ? '👑' : i + 1}</span>
                                        <Avatar p={p} color={colorOf(gs.colors?.[p.id])} size={28} />
                                        <span className="flex-1 text-left font-semibold truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                        <span className="font-display font-extrabold tabular-nums">{pStates[p.id]?.score || 0}</span>
                                    </div>
                                ))}
                            </div>
                            <div className="mt-4 flex gap-2">
                                <button onClick={leaveRoom} className="min-h-[48px] px-4 rounded-2xl bg-white/10 border border-white/15 font-semibold flex items-center gap-1.5"><HomeIcon size={18} /> Home</button>
                                {isHost ? (
                                    <button onClick={restartGame} className="btn-primary flex-1" style={{ background: 'linear-gradient(135deg,#2dd4bf,#0891b2)' }}><RotateCcw size={18} /> Play again</button>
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

// Jelly blob: wobbling outline, glossy radial fill, rim, highlight. `sq` (0..1) = squash after growing.
const blobPts = new Float32Array(56);
function drawBlob(ctx, cx, cy, R, col, time, phase, sq) {
    const N = 28;
    const sx = 1 + sq * 0.08, sy = 1 - sq * 0.08;
    for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const w = 1 + 0.028 * Math.sin(time * 3.1 + a * 3 + phase) + 0.018 * Math.sin(time * 4.7 - a * 5 + phase * 2);
        blobPts[i * 2] = cx + Math.cos(a) * R * w * sx;
        blobPts[i * 2 + 1] = cy + Math.sin(a) * R * w * sy;
    }
    const path = () => {
        ctx.beginPath();
        for (let i = 0; i <= N; i++) {
            const j = i % N, k = (i + 1) % N;
            const px = blobPts[j * 2], py = blobPts[j * 2 + 1];
            const mx = (px + blobPts[k * 2]) / 2, my = (py + blobPts[k * 2 + 1]) / 2;
            if (i === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(px, py, mx, my);
        }
        ctx.closePath();
    };
    // soft contact shadow
    ctx.fillStyle = 'rgba(0,0,0,0.26)';
    ctx.beginPath(); ctx.ellipse(cx + R * 0.08, cy + R * 0.16, R * 0.98, R * 0.98, 0, 0, Math.PI * 2); ctx.fill();
    path();
    const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.05, cx, cy, R * 1.05);
    g.addColorStop(0, shade(col, 0.55)); g.addColorStop(0.45, col); g.addColorStop(1, shade(col, -0.4));
    ctx.fillStyle = g; ctx.fill();
    // rim
    ctx.lineWidth = Math.max(2, R * 0.08);
    ctx.strokeStyle = shade(col, -0.35);
    ctx.stroke();
    // inner membrane
    ctx.globalAlpha = 0.25;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, R * 0.03); ctx.stroke();
    // highlight
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(cx - R * 0.38, cy - R * 0.45, R * 0.32, R * 0.17, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.6;
    ctx.beginPath(); ctx.arc(cx - R * 0.08, cy - R * 0.66, R * 0.06, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
}
