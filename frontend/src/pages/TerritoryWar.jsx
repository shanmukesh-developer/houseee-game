import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Copy, Check, Trophy, RotateCcw, Clock, Users, Home as HomeIcon, HelpCircle, Crown, Star } from 'lucide-react';
import VFXOverlay from '../components/VFXOverlay';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import PortraitAvatar from '../components/Avatar';
import { playSound } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// Territory War — perspective canvas board (cached, redrawn only when the map changes), hopping glossy pawns.
// Server protocol (unchanged): emit moveTerritory { roomCode, userId, r, c } (one step, diagonals allowed),
// startGame / restartGame; state: grid[15][15] of owner ids, positions {id:{r,c}}, colors, scores, timeLeft, history.
// Twist (client-only, identical on every phone): "Star Rush" — every 10 s a gold star lands on a tile chosen from
// the room code + clock; first pawn to reach it grabs it. Stars are bragging rights shown on the end card.

const GRID = 15;
const TOTAL = GRID * GRID;
const SEEN_KEY = 'sv_seen_territorywar';
const FAR = 0.82;      // far-row scale (perspective)
const SQUASH = 0.84;   // vertical foreshortening

const PALETTE = {
    red: '#ff5d73', blue: '#4f8dff', green: '#34d399', yellow: '#fbbf24',
    purple: '#a78bfa', orange: '#fb923c', pink: '#f472b6', cyan: '#22d3ee', gray: '#94a3b8',
};
const colorOf = (c) => PALETTE[c] || PALETTE.gray;
const isPortrait = (a) => typeof a === 'string' && /^a\d+$/.test(a);
const initialOf = (p) => (p?.avatar && !isPortrait(p.avatar) && [...p.avatar].length <= 2 ? p.avatar : (p?.name || '?').trim().charAt(0).toUpperCase());

function mix(hex, amt) {
    const n = parseInt(hex.replace('#', ''), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt)))));
    return `rgb(${ch.join(',')})`;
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

// deterministic star tile for a 10-second window (same on every client)
function starTile(code, w) {
    let h = 2166136261;
    const s = `${code || 'x'}:${w}`;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h >>>= 0;
    return { r: 2 + (h % 11), c: 2 + ((h >>> 8) % 11) };
}

const easeOut = (k) => 1 - Math.pow(1 - k, 3);

// cached pawn sprite per colour (drawn at 2x)
const pawnCache = new Map();
function pawnSprite(color, isMe) {
    const key = `${color}${isMe ? '*' : ''}`;
    let c = pawnCache.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = 80; c.height = 112;
    const g = c.getContext('2d');
    g.scale(2, 2);
    const body = g.createRadialGradient(14, 12, 1, 20, 24, 30);
    body.addColorStop(0, mix(color, 0.6)); body.addColorStop(0.5, color); body.addColorStop(1, mix(color, -0.5));
    g.fillStyle = mix(color, -0.55); g.beginPath(); g.ellipse(20, 49, 15, 6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = body; g.beginPath(); g.ellipse(20, 46.5, 15, 6, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(11, 46); g.bezierCurveTo(12, 36, 15, 31, 16, 26); g.lineTo(24, 26); g.bezierCurveTo(25, 31, 28, 36, 29, 46); g.closePath(); g.fill();
    g.fillStyle = mix(color, -0.35); g.beginPath(); g.ellipse(20, 26, 8, 2.6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = body; g.beginPath(); g.arc(20, 16, 11, 0, Math.PI * 2); g.fill();
    g.lineWidth = isMe ? 2 : 1; g.strokeStyle = isMe ? '#fff' : mix(color, -0.4); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.save(); g.translate(15.5, 11); g.rotate(-0.5); g.beginPath(); g.ellipse(0, 0, 4.5, 2.6, 0, 0, Math.PI * 2); g.fill(); g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 1.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(14, 38); g.bezierCurveTo(14.5, 33, 16, 30, 17, 28); g.stroke();
    pawnCache.set(key, c);
    return c;
}

function Avatar({ p, color, size = 28 }) {
    if (isPortrait(p?.avatar)) return <PortraitAvatar id={p.avatar} size={size} />;
    return (
        <span className="rounded-full grid place-items-center font-extrabold shrink-0 border-2 border-white/80"
            style={{ width: size, height: size, fontSize: size * 0.4, background: `radial-gradient(circle at 35% 30%, ${mix(color, 0.5)}, ${color} 50%, ${mix(color, -0.4)})` }}>
            {initialOf(p)}
        </span>
    );
}

// Floating joystick: touch anywhere in its zone, the stick re-centres under your thumb.
function FloatStick({ vecRef, accent = '#818cf8', size = 120, className = '' }) {
    const zoneRef = useRef(null), baseRef = useRef(null), knobRef = useRef(null);
    const st = useRef({ id: null, ox: 0, oy: 0, rect: null });
    const place = (x, y, active) => {
        const b = baseRef.current; if (!b) return;
        b.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px)`;
        b.style.opacity = active ? '1' : '0.65';
    };
    const knob = (dx, dy) => { if (knobRef.current) knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`; };
    const reset = () => {
        const z = zoneRef.current; if (!z) return;
        place(12 + size / 2, z.clientHeight - 8 - size / 2, false); knob(0, 0);
        vecRef.current = { x: 0, y: 0 };
    };
    useLayoutEffect(() => { if (st.current.id === null) reset(); }, [size]); // eslint-disable-line react-hooks/exhaustive-deps
    const down = (e) => {
        e.preventDefault();
        if (st.current.id !== null) return;
        const rect = zoneRef.current.getBoundingClientRect();
        st.current = { id: e.pointerId, ox: e.clientX - rect.left, oy: e.clientY - rect.top, rect };
        try { zoneRef.current.setPointerCapture(e.pointerId); } catch { /* */ }
        place(st.current.ox, st.current.oy, true); knob(0, 0);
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
            className={`relative ${className}`} style={{ touchAction: 'none' }} aria-label="Move joystick">
            <div ref={baseRef} className="absolute left-0 top-0 rounded-full pointer-events-none transition-opacity duration-150" style={{ width: size, height: size }}>
                <div className="absolute inset-0 rounded-full border border-white/20"
                    style={{ background: 'radial-gradient(circle at 50% 40%, rgba(255,255,255,0.14), rgba(15,20,50,0.6) 70%)', boxShadow: `inset 0 2px 10px rgba(0,0,0,0.5), 0 0 16px ${accent}44` }} />
                {[0, 45, 90, 135, 180, 225, 270, 315].map(a => (
                    <div key={a} className="absolute left-1/2 top-1/2 w-0 h-0" style={{ transform: `rotate(${a}deg) translateY(-${size * 0.41}px)` }}>
                        <div className={`-translate-x-1/2 -translate-y-1/2 border-x-[4px] border-x-transparent ${a % 90 === 0 ? 'border-b-[6px] border-b-white/45' : 'border-b-[4px] border-b-white/20'}`} />
                    </div>
                ))}
                <div className="absolute left-1/2 top-1/2" style={{ width: 0, height: 0 }}>
                    <div ref={knobRef} className="absolute rounded-full"
                        style={{
                            width: size * 0.44, height: size * 0.44, left: -size * 0.22, top: -size * 0.22,
                            background: `radial-gradient(circle at 35% 30%, #ffffff 0%, ${accent} 38%, ${mix(accent, -0.45)} 100%)`,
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
                className="w-full max-w-[330px] rounded-[28px] p-5 bg-gradient-to-b from-[#2f3590] to-[#0f1236] border border-indigo-200/25 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                <div className="font-display font-extrabold text-2xl text-center">How to play</div>
                <div className="mt-4 space-y-3">
                    {[
                        ['🕹️', 'Hold the stick (or swipe the board) to walk — diagonals too.'],
                        ['🎨', 'Every tile you step on turns your colour. Steal tiles from rivals!'],
                        ['⭐', 'Race for the gold star every 10 s. Most land at 0:00 wins.'],
                    ].map(([e, t]) => (
                        <div key={t} className="flex items-start gap-3 text-[14px] leading-snug text-indigo-50/90">
                            <span className="w-9 h-9 shrink-0 rounded-xl bg-white/10 grid place-items-center text-lg">{e}</span>
                            <span className="pt-1.5">{t}</span>
                        </div>
                    ))}
                </div>
                <button onClick={onClose} className="btn-primary w-full mt-5 text-lg" style={{ background: 'linear-gradient(135deg,#818cf8,#4f46e5)' }}>Play</button>
            </motion.div>
        </motion.div>
    );
}

export default function TerritoryWar() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const vp = useViewport();

    const gs = gameState || {
        players: [], status: 'waiting', grid: Array(GRID).fill(null).map(() => Array(GRID).fill(null)),
        positions: {}, colors: {}, scores: {}, timeLeft: 60, history: [],
    };
    const players = gs.players || [];
    const isHost = gs.hostId === user?.id;
    const amIPlaying = players.some(p => p.id === user?.id);
    const myColor = colorOf(gs.colors?.[user?.id]);
    const status = gs.status;

    const [copied, setCopied] = useState(false);
    const [vfx, setVfx] = useState(0);
    const [howTo, setHowTo] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const [stars, setStars] = useState({});      // id -> stars grabbed this match
    const [toast, setToast] = useState(null);    // star / steal announcer

    const canvasRef = useRef(null);
    const joyRef = useRef({ x: 0, y: 0 });
    const keysRef = useRef({});
    const posRef = useRef(null);
    const lastSendRef = useRef(0);
    const prevRef = useRef(null);
    const seenHist = useRef(null);
    const ctxRef = useRef({});
    const stateRef = useRef(gs);
    const dirtyRef = useRef(true);         // board cache needs redraw
    const animRef = useRef({ claims: [], pops: [], parts: [], pawns: {} });
    const starRef = useRef({ w: -1, taken: false, counts: {} });
    const reportedRef = useRef(false);
    stateRef.current = gs;
    ctxRef.current = { status, roomCode, userId: user?.id, socket, amIPlaying };

    const closeHowTo = () => { setHowTo(false); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* */ } };
    const nameOf = (id) => (id === user?.id ? 'You' : players.find(p => p.id === id)?.name || 'Someone');

    // ---------- diff incoming state ----------
    useEffect(() => {
        const prev = prevRef.current;
        const grid = gs.grid || [];
        const mine = gs.positions?.[user?.id];
        if (mine && (!posRef.current || Date.now() - lastSendRef.current > 300)) posRef.current = { ...mine };
        if (!prev || prev.grid !== gs.grid) dirtyRef.current = true;
        const A = animRef.current;
        const now = performance.now();

        const hist = gs.history || [];
        let stoleNow = false;
        if (!seenHist.current) seenHist.current = new Set(hist.map(h => h.id));
        else {
            for (const h of hist) {
                if (seenHist.current.has(h.id)) continue;
                seenHist.current.add(h.id);
                if (h.type === 'steal') {
                    if (h.thief === user?.id) {
                        stoleNow = true; playSound('coin', { haptic: false });
                        A.pops.push({ r: h.r, c: h.c, text: 'STEAL!', color: '#fde68a', t0: now, big: true });
                    } else if (h.victim === user?.id) {
                        playSound('hit', { shakeScreen: false });
                        A.pops.push({ r: h.r, c: h.c, text: '-1', color: '#fda4af', t0: now });
                    }
                }
            }
            if (seenHist.current.size > 200) seenHist.current = new Set(hist.map(h => h.id));
        }

        if (prev) {
            // newly claimed tiles → pop-up flip animation
            const pg = prev.grid || [];
            let n = 0;
            for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) {
                const o = grid[r]?.[c];
                if (o && o !== pg[r]?.[c]) {
                    n++;
                    if (n < 14) A.claims.push({ r, c, color: colorOf(gs.colors?.[o]), t0: now });
                }
            }
            if (A.claims.length > 40) A.claims.splice(0, A.claims.length - 40);
            const ps = prev.scores?.[user?.id] || 0, ns = gs.scores?.[user?.id] || 0;
            if (ns > ps && !stoleNow) playSound('pop', { haptic: false });

            if (prev.status !== 'playing' && gs.status === 'playing') {
                playSound('boost', { shakeScreen: false });
                reportedRef.current = false;
                starRef.current = { w: -1, taken: false, counts: {} };
                setStars({});
            }
            if (gs.status === 'playing' && gs.timeLeft !== prev.timeLeft && gs.timeLeft <= 5 && gs.timeLeft > 0) playSound('tick', { haptic: false });
            if (prev.status !== 'finished' && gs.status === 'finished' && !reportedRef.current) {
                reportedRef.current = true;
                const won = gs.winner === user?.id;
                const myStars = starRef.current.counts[user?.id] || 0;
                reportGame(won ? 'win' : 'lose', { bonus: Math.min(40, Math.round(((gs.scores?.[user?.id] || 0) / TOTAL) * 60) + myStars * 4) });
                if (won) { playSound('win'); setVfx(v => v + 1); } else playSound('lose');
            }
        }

        // Star Rush (deterministic per room + clock window)
        if (gs.status === 'playing') {
            const tl = gs.timeLeft ?? 60;
            const w = Math.floor((60 - tl) / 10);
            const S = starRef.current;
            if (w !== S.w) { S.w = w; S.taken = tl <= 2; S.at = now; }
            if (!S.taken) {
                const st = starTile(roomCode, w);
                for (const p of players) {
                    const pos = gs.positions?.[p.id];
                    if (pos && pos.r === st.r && pos.c === st.c) {
                        S.taken = true;
                        S.counts[p.id] = (S.counts[p.id] || 0) + 1;
                        setStars({ ...S.counts });
                        setToast({ id: now, text: p.id === user?.id ? 'You grabbed the star!' : `${nameOf(p.id)} grabbed the star`, mine: p.id === user?.id });
                        A.pops.push({ r: st.r, c: st.c, text: '★', color: '#fde047', t0: now, big: true });
                        for (let i = 0; i < 18; i++) {
                            const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 2.5;
                            A.parts.push({ r: st.r + 0.5, c: st.c + 0.5, vr: Math.sin(a) * v, vc: Math.cos(a) * v, life: 1, color: i % 2 ? '#fde047' : '#ffffff' });
                        }
                        if (p.id === user?.id) playSound('combo', { shakeScreen: false });
                        break;
                    }
                }
            }
        }
        prevRef.current = gs;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gameState]);

    useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(null), 1800); return () => clearTimeout(id); }, [toast]);

    // ---------- movement: joystick / keys repeat every 135ms ----------
    const stepTo = (dr, dc) => {
        const { status: st, roomCode: rc, userId, socket: sk, amIPlaying: ap } = ctxRef.current;
        if (st !== 'playing' || !ap || !posRef.current || (!dr && !dc)) return false;
        const r = posRef.current.r + dr, c = posRef.current.c + dc;
        if (r < 0 || r >= GRID || c < 0 || c >= GRID) return false;
        sk?.emit('moveTerritory', { roomCode: rc, userId, r, c });
        posRef.current = { r, c };
        lastSendRef.current = Date.now();
        return true;
    };

    useEffect(() => {
        const map = { arrowup: 'u', w: 'u', arrowdown: 'd', s: 'd', arrowleft: 'l', a: 'l', arrowright: 'r', d: 'r' };
        let lastStep = 0;
        const dirNow = () => {
            const k = keysRef.current, j = joyRef.current;
            let dc = (k.r ? 1 : 0) - (k.l ? 1 : 0), dr = (k.d ? 1 : 0) - (k.u ? 1 : 0);
            if (!dc && !dr && Math.hypot(j.x, j.y) > 0.4) {
                const a = Math.atan2(j.y, j.x);
                const oct = Math.round(a / (Math.PI / 4));
                dc = Math.round(Math.cos(oct * Math.PI / 4));
                dr = Math.round(Math.sin(oct * Math.PI / 4));
            }
            return { dr, dc };
        };
        const kd = (e) => {
            const k = map[e.key?.toLowerCase()];
            if (!k) return;
            e.preventDefault();
            if (!keysRef.current[k]) { keysRef.current[k] = true; const { dr, dc } = dirNow(); if (stepTo(dr, dc)) lastStep = performance.now(); }
        };
        const ku = (e) => { const k = map[e.key?.toLowerCase()]; if (k) keysRef.current[k] = false; };
        window.addEventListener('keydown', kd);
        window.addEventListener('keyup', ku);
        let raf;
        const loop = (t) => {
            // stick: first step instantly when pushed, then repeat
            const { dr, dc } = dirNow();
            if ((dr || dc) && t - lastStep > 135) { if (stepTo(dr, dc)) lastStep = t; }
            if (!dr && !dc) lastStep = Math.min(lastStep, t - 136);
            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
    }, []);

    // swipe on board = one step
    const swipe = useRef(null);
    const onBoardDown = (e) => { swipe.current = { x: e.clientX, y: e.clientY }; };
    const onBoardUp = (e) => {
        const s = swipe.current; swipe.current = null;
        if (!s) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (Math.hypot(dx, dy) < 24) return;
        const a = Math.atan2(dy, dx), oct = Math.round(a / (Math.PI / 4));
        stepTo(Math.round(Math.sin(oct * Math.PI / 4)), Math.round(Math.cos(oct * Math.PI / 4)));
    };

    // ---------- sizing ----------
    const chipRows = Math.ceil(Math.min(8, Math.max(1, players.length)) / 2);
    const joySize = Math.max(112, Math.min(132, vp.w * 0.33));
    const ctrlH = status === 'playing' && amIPlaying ? joySize + 24 : 0;
    const boardPx = Math.max(220, Math.min(vp.w - 28, (vp.h - 250 - chipRows * 46 - ctrlH) / (SQUASH + 0.16), 480));
    const cellPx = boardPx / GRID;
    const topPad = Math.round(cellPx * 1.3);
    const slab = Math.round(cellPx * 0.6);
    const CW = Math.round(boardPx + 20);
    const CH = Math.round(boardPx * SQUASH + topPad + slab + 8);

    // ---------- render loop ----------
    useEffect(() => {
        const cv = canvasRef.current;
        const ctx = cv?.getContext('2d');
        if (!ctx) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        cv.width = Math.round(CW * dpr); cv.height = Math.round(CH * dpr);
        cv.style.width = `${CW}px`; cv.style.height = `${CH}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const cx = CW / 2, cell = boardPx / GRID, boardH = boardPx * SQUASH;
        const scaleAt = (v) => FAR + (1 - FAR) * (v / GRID);
        const yAt = (v) => { const t = v / GRID; return topPad + boardH * ((FAR * t + (1 - FAR) / 2 * t * t) / ((FAR + 1) / 2)); };
        const P = (u, v) => [cx + (u - GRID / 2) * cell * scaleAt(v), yAt(v)];
        const quad = (g, u0, v0, u1, v1, dy = 0) => {
            const a = P(u0, v0), b = P(u1, v0), c = P(u1, v1), d = P(u0, v1);
            g.beginPath(); g.moveTo(a[0], a[1] + dy); g.lineTo(b[0], b[1] + dy); g.lineTo(c[0], c[1] + dy); g.lineTo(d[0], d[1] + dy); g.closePath();
        };

        // board cache
        const cache = document.createElement('canvas');
        cache.width = cv.width; cache.height = cv.height;
        const bc = cache.getContext('2d');
        bc.setTransform(dpr, 0, 0, dpr, 0, 0);
        const drawBoard = () => {
            const s = stateRef.current;
            const grid = s.grid || [];
            bc.clearRect(0, 0, CW, CH);
            // slab
            const tl = P(0, 0), tr = P(GRID, 0), br = P(GRID, GRID), bl = P(0, GRID);
            const pad = 6;
            const sh = bc.createRadialGradient(cx, bl[1] + slab, 0, cx, bl[1] + slab, boardPx * 0.6);
            sh.addColorStop(0, 'rgba(0,0,0,0.5)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
            bc.fillStyle = sh;
            bc.beginPath(); bc.ellipse(cx, bl[1] + slab, boardPx * 0.6, slab + 10, 0, 0, Math.PI * 2); bc.fill();
            bc.beginPath();
            bc.moveTo(tl[0] - pad, tl[1] - pad); bc.lineTo(tr[0] + pad, tr[1] - pad); bc.lineTo(br[0] + pad, br[1] + pad); bc.lineTo(bl[0] - pad, bl[1] + pad); bc.closePath();
            bc.fillStyle = '#12163d'; bc.fill();
            bc.lineWidth = 2; bc.strokeStyle = 'rgba(165,180,252,0.55)'; bc.stroke();
            // slab front edge
            bc.beginPath();
            bc.moveTo(bl[0] - pad, bl[1] + pad); bc.lineTo(br[0] + pad, br[1] + pad); bc.lineTo(br[0] + pad - 2, br[1] + pad + slab); bc.lineTo(bl[0] - pad + 2, bl[1] + pad + slab); bc.closePath();
            const fe = bc.createLinearGradient(0, bl[1], 0, bl[1] + slab + pad);
            fe.addColorStop(0, '#3b3f8f'); fe.addColorStop(1, '#161947');
            bc.fillStyle = fe; bc.fill();
            for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) {
                const owner = grid[r]?.[c];
                const hex = owner ? colorOf(s.colors?.[owner]) : null;
                const lift = (owner ? 5 : 3) * scaleAt(r + 1);
                // side
                quad(bc, c + 0.06, r + 0.12, c + 0.94, r + 0.96);
                bc.fillStyle = hex ? mix(hex, -0.55) : '#0e1238'; bc.fill();
                // top
                quad(bc, c + 0.06, r + 0.08, c + 0.94, r + 0.92, -lift);
                bc.fillStyle = hex ? mix(hex, 0.08) : ((r + c) % 2 ? '#30366f' : '#2b3168'); bc.fill();
                // highlight strip
                quad(bc, c + 0.14, r + 0.12, c + (owner ? 0.6 : 0.86), r + 0.2, -lift);
                bc.fillStyle = owner ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.06)'; bc.fill();
            }
        };

        let raf, last = performance.now();
        const loop = (t) => {
            const dt = Math.min(0.05, (t - last) / 1000); last = t;
            const s = stateRef.current;
            const A = animRef.current;
            if (dirtyRef.current) { dirtyRef.current = false; drawBoard(); }
            ctx.clearRect(0, 0, CW, CH);
            ctx.drawImage(cache, 0, 0, CW, CH);

            // claim flips: tile rises with overshoot + white flash
            for (let i = A.claims.length - 1; i >= 0; i--) {
                const cl = A.claims[i];
                const k = (t - cl.t0) / 420;
                if (k >= 1) { A.claims.splice(i, 1); continue; }
                const sc = k < 0.5 ? 0.55 + 0.6 * easeOut(k / 0.5) : 1.15 - 0.15 * easeOut((k - 0.5) / 0.5);
                const m = (1 - sc) / 2;
                const lift = 5 * scaleAt(cl.r + 1) + (1 - k) * 6;
                quad(ctx, cl.c + 0.06 + m, cl.r + 0.08 + m, cl.c + 0.94 - m, cl.r + 0.92 - m, -lift);
                ctx.fillStyle = cl.color; ctx.fill();
                ctx.globalAlpha = Math.max(0, 0.7 - k);
                ctx.fillStyle = '#fff'; ctx.fill();
                ctx.globalAlpha = 1;
            }

            // Star Rush star
            if (s.status === 'playing' && !starRef.current.taken && starRef.current.w >= 0) {
                const st = starTile(ctxRef.current.roomCode, starRef.current.w);
                const [sx, sy] = P(st.c + 0.5, st.r + 0.5);
                const sc = scaleAt(st.r + 0.5);
                const appear = Math.min(1, (t - (starRef.current.at || 0)) / 350);
                const bob = Math.sin(t / 260) * 3;
                const R = cell * 0.42 * sc * (0.4 + 0.6 * easeOut(appear));
                ctx.fillStyle = 'rgba(253,224,71,0.18)';
                ctx.beginPath(); ctx.ellipse(sx, sy, cell * 0.55 * sc, cell * 0.3 * sc, 0, 0, Math.PI * 2); ctx.fill();
                drawStar(ctx, sx, sy - cell * 0.45 * sc + bob, R, t / 900);
            }

            // trails / particles
            for (let i = A.parts.length - 1; i >= 0; i--) {
                const p = A.parts[i];
                p.life -= dt * (p.slow ? 1.2 : 1.8);
                if (p.life <= 0) { A.parts.splice(i, 1); continue; }
                p.r += (p.vr || 0) * dt; p.c += (p.vc || 0) * dt;
                const [px, py] = P(p.c, p.r);
                ctx.globalAlpha = p.life * 0.8;
                ctx.fillStyle = p.color;
                const z = (p.slow ? cell * 0.32 : cell * 0.12) * scaleAt(p.r) * (p.slow ? p.life : 1);
                ctx.beginPath(); ctx.ellipse(px, py, z, z * 0.6, 0, 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalAlpha = 1;
            if (A.parts.length > 200) A.parts.splice(0, A.parts.length - 200);

            // pawns (hop tween between cells; me = predicted position for instant response)
            const uid = ctxRef.current.userId;
            const list = [];
            for (const p of s.players || []) {
                let pos = s.positions?.[p.id];
                if (p.id === uid && posRef.current && s.status === 'playing') pos = posRef.current;
                if (!pos) continue;
                let a = A.pawns[p.id];
                if (!a) a = A.pawns[p.id] = { fr: pos.r, fc: pos.c, tr: pos.r, tc: pos.c, t0: 0 };
                if (a.tr !== pos.r || a.tc !== pos.c) {
                    const k0 = Math.min(1, (t - a.t0) / 140);
                    const cr = a.fr + (a.tr - a.fr) * easeOut(k0), cc = a.fc + (a.tc - a.fc) * easeOut(k0);
                    const far = Math.abs(pos.r - cr) > 2 || Math.abs(pos.c - cc) > 2;
                    a.fr = far ? pos.r : cr; a.fc = far ? pos.c : cc; a.tr = pos.r; a.tc = pos.c; a.t0 = t;
                    if (!far) A.parts.push({ r: a.fr + 0.5, c: a.fc + 0.5, life: 1, color: colorOf(s.colors?.[p.id]), slow: true });
                }
                const k = Math.min(1, (t - a.t0) / 140);
                const e = easeOut(k);
                const rr = a.fr + (a.tr - a.fr) * e, ccc = a.fc + (a.tc - a.fc) * e;
                list.push({ p, rr, cc: ccc, hop: Math.sin(Math.PI * k) * (k < 1 ? 1 : 0), k });
            }
            list.sort((x, y) => x.rr - y.rr);
            for (const it of list) {
                const col = colorOf(s.colors?.[it.p.id]);
                const isMe = it.p.id === uid;
                const sc = scaleAt(it.rr + 0.5);
                const [px, py] = P(it.cc + 0.5, it.rr + 0.62);
                const pw = cell * 0.92 * sc;
                const hopPx = it.hop * cell * 0.38 * sc;
                const idle = isMe ? Math.sin(t / 260) * 1.5 : 0;
                // shadow shrinks as pawn hops
                ctx.fillStyle = 'rgba(0,0,0,0.45)';
                ctx.beginPath(); ctx.ellipse(px, py, pw * 0.42 * (1 - it.hop * 0.3), pw * 0.2 * (1 - it.hop * 0.3), 0, 0, Math.PI * 2); ctx.fill();
                if (isMe) {
                    ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.5;
                    ctx.beginPath(); ctx.ellipse(px, py, pw * 0.55, pw * 0.27, 0, 0, Math.PI * 2); ctx.stroke();
                }
                // squash on landing
                const land = it.k < 1 ? 0 : Math.max(0, 1 - (t - (A.pawns[it.p.id].t0 + 140)) / 120);
                const sx = 1 + land * 0.12, sy = 1 - land * 0.12;
                const w = pw * sx, h = pw * 1.4 * sy;
                ctx.drawImage(pawnSprite(col, isMe), px - w / 2, py - h + pw * 0.12 - hopPx + idle, w, h);
                if (isMe) {
                    const ty = py - h - hopPx + idle - 2;
                    ctx.font = `800 ${Math.max(11, cell * 0.42)}px Outfit, system-ui, sans-serif`;
                    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
                    const tw = ctx.measureText('YOU').width + 8;
                    ctx.fillStyle = '#fff';
                    roundRect(ctx, px - tw / 2, ty - Math.max(13, cell * 0.5), tw, Math.max(13, cell * 0.5), 6); ctx.fill();
                    ctx.fillStyle = '#0f172a'; ctx.fillText('YOU', px, ty - 1);
                }
            }

            // floating pops
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            for (let i = A.pops.length - 1; i >= 0; i--) {
                const q = A.pops[i];
                const k = (t - q.t0) / 900;
                if (k >= 1) { A.pops.splice(i, 1); continue; }
                const [px, py] = P(q.c + 0.5, q.r);
                const sc = k < 0.2 ? 0.6 + 2.4 * k : 1.08 - 0.08 * Math.min(1, (k - 0.2) * 3);
                const fs = Math.round((q.big ? 18 : 13) * sc);
                ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
                ctx.font = `900 ${fs}px Outfit, system-ui, sans-serif`;
                ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.55)';
                ctx.strokeText(q.text, px, py - k * 26);
                ctx.fillStyle = q.color; ctx.fillText(q.text, px, py - k * 26);
            }
            ctx.globalAlpha = 1;

            raf = requestAnimationFrame(loop);
        };
        dirtyRef.current = true;
        raf = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(raf);
    }, [CW, CH, boardPx, topPad, slab]);

    const leaveRoom = () => { setRoomCode(null); setGameType(null); navigate('/'); };
    const startGame = () => { if (isHost && status === 'waiting') socket.emit('startGame', { roomCode, userId: user.id }); };
    const restartGame = () => socket.emit('restartGame', { roomCode, userId: user.id });
    const copyCode = async () => {
        try { await navigator.clipboard.writeText(roomCode); }
        catch {
            const ta = document.createElement('textarea'); ta.value = roomCode; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); } catch { /* */ }
            ta.remove();
        }
        setCopied(true); setTimeout(() => setCopied(false), 1500);
    };

    const sorted = [...players].sort((a, b) => (gs.scores?.[b.id] || 0) - (gs.scores?.[a.id] || 0));
    const claimed = sorted.reduce((s, p) => s + (gs.scores?.[p.id] || 0), 0);
    const tl = Math.max(0, gs.timeLeft ?? 60);
    const timeStr = `${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}`;
    const low = status === 'playing' && tl <= 10;
    const winner = players.find(p => p.id === gs.winner);
    const won = gs.winner === user?.id;
    const leader = sorted[0];
    const myPct = Math.round(((gs.scores?.[user?.id] || 0) / TOTAL) * 100);
    const myRank = sorted.findIndex(p => p.id === user?.id);

    let statusLine;
    if (status === 'waiting') statusLine = players.length < 2 ? `Share code ${roomCode} to invite friends` : (isHost ? 'Everyone in? Tap Start battle' : 'Waiting for host to start…');
    else if (status === 'playing') statusLine = !amIPlaying ? 'Watching the battle' : leader && leader.id === user?.id && (gs.scores?.[leader.id] || 0) > 0 ? `You're leading with ${myPct}% — keep painting!` : 'Walk over tiles to paint them · grab the ⭐';
    else statusLine = 'Time up!';

    return (
        <div className="fixed inset-0 overflow-hidden text-white select-none flex flex-col items-center bg-[radial-gradient(ellipse_at_top,#2a2f7a_0%,#141a46_50%,#080a20_100%)] pb-[max(env(safe-area-inset-bottom),10px)]"
            style={{ touchAction: 'none' }}>
            <style>{`
                @keyframes twBreathe { 0%,100% { box-shadow: 0 0 0 0 var(--tw-glow) } 50% { box-shadow: 0 0 14px 1px var(--tw-glow) } }
                .tw-breathe { animation: twBreathe 2.2s ease-in-out infinite; }
                @keyframes twDrift { 0% { transform: translate3d(0,0,0) rotate(0deg) } 100% { transform: translate3d(0,0,0) rotate(360deg) } }
                .tw-drift { animation: twDrift 90s linear infinite; }
            `}</style>
            <div className="tw-drift pointer-events-none absolute left-1/2 top-1/2 w-[160vmax] h-[160vmax] -ml-[80vmax] -mt-[80vmax] opacity-40"
                style={{ background: 'conic-gradient(from 0deg, rgba(129,140,248,0.10), transparent 12%, rgba(244,114,182,0.08) 25%, transparent 37%, rgba(34,211,238,0.08) 50%, transparent 62%, rgba(251,191,36,0.07) 75%, transparent 87%)' }} />
            <EmojiOverlay />
            <VFXOverlay type="victory" trigger={vfx} message="VICTORY" />

            {/* Header */}
            <header className="relative z-10 w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">Territory War</div>
                    <button onClick={copyCode} className="mt-1 flex items-center gap-1 text-xs text-indigo-200/90 font-mono tracking-[0.25em]">
                        {roomCode}{copied ? <Check size={11} /> : <Copy size={11} className="opacity-70" />}
                    </button>
                </div>
                <div className="flex-1 flex justify-center">
                    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-display font-extrabold tabular-nums text-base ${low ? 'bg-rose-500/20 border-rose-300/40 text-rose-100' : 'bg-black/30 border-white/15'}`}>
                        <Clock size={14} className={low ? 'text-rose-300' : 'text-indigo-300'} />{timeStr}
                    </div>
                </div>
                <button onClick={() => setHowTo(true)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
                <VoiceChat />
            </header>

            {/* Territory split bar + player chips */}
            <div className="relative z-10 px-3" style={{ width: Math.min(vp.w, boardPx + 24) }}>
                <div className="h-3 w-full rounded-full overflow-hidden flex bg-white/10 border border-white/10 shadow-inner">
                    {sorted.map(p => {
                        const pct = ((gs.scores?.[p.id] || 0) / TOTAL) * 100;
                        const col = colorOf(gs.colors?.[p.id]);
                        return pct > 0 ? <div key={p.id} className="h-full origin-left transition-[width] duration-300" style={{ width: `${pct}%`, background: `linear-gradient(180deg, ${mix(col, 0.35)}, ${col} 55%, ${mix(col, -0.3)})` }} /> : null;
                    })}
                </div>
                <div className="flex justify-between text-[11px] text-white/50 font-semibold mt-0.5 px-0.5">
                    <span>Land owned</span><span>{Math.round(((TOTAL - claimed) / TOTAL) * 100)}% unclaimed</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 mt-1">
                    {sorted.slice(0, 8).map(p => {
                        const col = colorOf(gs.colors?.[p.id]);
                        const pct = Math.round(((gs.scores?.[p.id] || 0) / TOTAL) * 100);
                        const lead = status === 'playing' && leader?.id === p.id && (gs.scores?.[p.id] || 0) > 0;
                        return (
                            <div key={p.id} className={`flex items-center gap-2 rounded-xl px-2 py-1.5 border ${p.id === user?.id ? 'bg-white/15 border-white/25' : 'bg-white/5 border-white/10'} ${lead ? 'tw-breathe' : ''}`}
                                style={{ '--tw-glow': `${col}88` }}>
                                <Avatar p={p} color={col} size={28} />
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-1">
                                        <span className="text-xs font-semibold truncate">{p.id === user?.id ? 'You' : p.name}{stars[p.id] ? <span className="text-amber-300"> ★{stars[p.id]}</span> : null}</span>
                                        <span className="text-xs font-display font-extrabold tabular-nums">{pct}%</span>
                                    </div>
                                    <div className="h-1.5 mt-0.5 rounded-full bg-black/30 overflow-hidden">
                                        <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.max(pct, 0)}%`, background: col }} />
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Board */}
            <div className="relative z-10 flex-1 min-h-0 w-full flex flex-col items-center justify-center">
                <div className="relative" style={{ width: CW, height: CH }}>
                    <canvas ref={canvasRef} className="absolute inset-0 block" style={{ touchAction: 'none' }}
                        onPointerDown={onBoardDown} onPointerUp={onBoardUp} data-fx="off" />
                    <AnimatePresence>
                        {toast && (
                            <motion.div key={toast.id} initial={{ scale: 0.5, opacity: 0, y: 8 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}
                                transition={{ type: 'spring', stiffness: 460, damping: 18 }}
                                className="absolute inset-x-0 top-1 z-20 flex justify-center pointer-events-none">
                                <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full font-display font-extrabold text-sm border ${toast.mine ? 'bg-amber-300/30 border-amber-200/60 text-amber-50' : 'bg-black/55 border-white/15'}`}>
                                    <Star size={14} className="text-amber-300 fill-amber-300" /> {toast.text}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                    {/* lobby */}
                    {status === 'waiting' && (
                        <div className="absolute inset-0 z-40 grid place-items-center rounded-2xl bg-[#0b0e2a]/80">
                            <motion.div initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-center px-4">
                                <div className="font-display font-extrabold text-2xl">Paint the map</div>
                                <div className="text-xs text-indigo-100/70 mt-0.5">Most land when time runs out wins.</div>
                                <div className="mt-3 text-[11px] uppercase tracking-[0.2em] text-indigo-200/70 font-bold">Share this code</div>
                                <button onClick={copyCode} className="mt-1 mx-auto flex items-center gap-2 px-4 py-2 rounded-2xl bg-black/35 border border-white/15">
                                    <span className="font-mono font-extrabold text-3xl tracking-[0.25em]">{roomCode}</span>
                                    {copied ? <Check size={18} className="text-emerald-300" /> : <Copy size={18} className="text-white/70" />}
                                </button>
                                <div className="mt-2 text-xs text-white/60 flex items-center justify-center gap-1"><Users size={12} /> {players.length} / 8 players</div>
                                {isHost ? (
                                    <button onClick={startGame} className="btn-primary mt-3 px-8 text-lg" style={{ background: 'linear-gradient(135deg,#818cf8,#4f46e5)' }}>Start battle</button>
                                ) : (
                                    <div className="mt-3 text-indigo-100 font-semibold">Waiting for host…</div>
                                )}
                            </motion.div>
                        </div>
                    )}
                </div>
                <div className={`mt-2 text-sm font-bold text-center px-4 ${status === 'playing' ? 'text-indigo-100' : 'text-white/70'}`}>{statusLine}</div>
            </div>

            {/* Controls */}
            {status === 'playing' && amIPlaying && (
                <div className="relative z-10 w-full max-w-xl flex items-end justify-between px-3" style={{ height: ctrlH }}>
                    <FloatStick vecRef={joyRef} accent={myColor} size={joySize} className="h-full flex-1 max-w-[62%]" />
                    <div className="flex flex-col items-center gap-1 mb-2 pointer-events-none">
                        <div className="relative w-[84px] h-[84px] rounded-full grid place-items-center"
                            style={{ background: `conic-gradient(${myColor} ${myPct * 3.6}deg, rgba(255,255,255,0.1) 0deg)`, boxShadow: `0 0 18px ${myColor}55` }}>
                            <div className="w-[68px] h-[68px] rounded-full bg-[#141a46] grid place-items-center border border-white/10">
                                <div className="text-center leading-none">
                                    <div className="font-display font-extrabold text-xl tabular-nums">{myPct}%</div>
                                    <div className="text-[11px] uppercase tracking-wider text-white/55 font-bold mt-0.5">land</div>
                                </div>
                            </div>
                        </div>
                        <div className="text-[11px] text-white/45 font-semibold">Stick · swipe board</div>
                    </div>
                </div>
            )}

            <AnimatePresence>{howTo && <HowToCard onClose={closeHowTo} />}</AnimatePresence>

            {/* Game over */}
            <AnimatePresence>
                {status === 'finished' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 grid place-items-center p-4 bg-black/70">
                        <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                            className="w-full max-w-[360px] rounded-[28px] p-5 text-center bg-gradient-to-b from-[#2b3180] to-[#0d1031] border border-indigo-200/20 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                            {won ? <Crown size={46} className="mx-auto text-amber-300 drop-shadow-[0_0_14px_rgba(251,191,36,0.6)]" /> : <Trophy size={44} className="mx-auto text-indigo-200" />}
                            <div className="mt-2 font-display font-extrabold text-3xl">
                                {won ? 'You won! 🎉' : winner ? `${winner.name} wins` : 'Time up!'}
                            </div>
                            <div className="mt-1 text-sm text-indigo-100/75">
                                {myRank >= 0 ? <>You placed <b className="text-white">#{myRank + 1}</b> of {sorted.length} · <b className="text-white">{myPct}%</b> of the map{stars[user?.id] ? <> · <span className="text-amber-300">★{stars[user?.id]}</span></> : null}</> : winner ? `${Math.round(((gs.scores?.[winner.id] || 0) / TOTAL) * 100)}% of the map captured` : 'The map is split'}
                            </div>
                            <div className="mt-4 space-y-1.5 max-h-[36vh] overflow-y-auto no-scrollbar">
                                {sorted.map((p, i) => {
                                    const col = colorOf(gs.colors?.[p.id]);
                                    const sc = gs.scores?.[p.id] || 0;
                                    return (
                                        <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl border ${p.id === user?.id ? 'bg-indigo-400/15 border-indigo-300/40' : 'bg-white/5 border-white/10'}`}>
                                            <span className="w-5 font-extrabold text-white/60 tabular-nums">{i === 0 ? '👑' : i + 1}</span>
                                            <Avatar p={p} color={col} size={28} />
                                            <span className="flex-1 text-left font-semibold truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                            {stars[p.id] ? <span className="text-xs font-bold text-amber-300">★{stars[p.id]}</span> : null}
                                            <span className="text-xs text-white/60 tabular-nums">{sc} tiles</span>
                                            <span className="w-11 text-right font-display font-extrabold tabular-nums">{Math.round((sc / TOTAL) * 100)}%</span>
                                        </div>
                                    );
                                })}
                            </div>
                            <div className="mt-4 flex gap-2">
                                <button onClick={leaveRoom} className="min-h-[48px] px-4 rounded-2xl bg-white/10 border border-white/15 font-semibold flex items-center gap-1.5"><HomeIcon size={18} /> Home</button>
                                {isHost ? (
                                    <button onClick={restartGame} className="btn-primary flex-1" style={{ background: 'linear-gradient(135deg,#818cf8,#4f46e5)' }}><RotateCcw size={18} /> Play again</button>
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
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
}

function drawStar(ctx, x, y, R, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(Math.cos(rot) * 0.35 + 0.65, 1); // slow coin-like spin
    ctx.fillStyle = 'rgba(253,224,71,0.25)';
    ctx.beginPath(); ctx.arc(0, 0, R * 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const rr = i % 2 ? R * 0.45 : R;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fillStyle = '#facc15'; ctx.fill();
    ctx.lineWidth = Math.max(1, R * 0.12); ctx.strokeStyle = '#a16207'; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.ellipse(-R * 0.2, -R * 0.3, R * 0.22, R * 0.12, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
