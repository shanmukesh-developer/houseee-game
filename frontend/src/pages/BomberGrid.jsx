import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Copy, Check, Crown, RotateCcw, Timer, Users, Skull, Flame, Zap, Bomb, HelpCircle, Home as HomeIcon } from 'lucide-react';
import { AppContext } from '../context/AppContext';
import { playSound, shake } from '../utils/audio';
import VoiceChat from '../components/VoiceChat';
import EmojiOverlay from '../components/EmojiOverlay';
import PortraitAvatar from '../components/Avatar';
import { reportGame } from '../utils/rewards';

// ── Bomber Grid ─────────────────────────────────────────────────
// Server protocol (unchanged): moveBomber {x,y} (cell coords, floats) · placeBomb · startGame · restartGame
// Grid 15×15: 0 floor · 1 steel · 2 crate. Bomb fuse 2.5s, blasts last 0.5s. Server ticks every 100ms.
// Smoothness: rivals come from an interpolated snapshot buffer (server is only 10 Hz); you are predicted locally;
// heroes, bombs, sparks and power-ups are cached sprites (no per-frame gradients).
// Twist (client-only): "Danger Lines" — every lit bomb previews its exact blast cross on the floor, glowing hotter as
// the fuse burns; dodge a blast by one tile and you get a CLOSE CALL! pop.

const N = 15;
const FUSE = 2500;
const HEX = { red: '#ef4444', blue: '#3b82f6', green: '#22c55e', yellow: '#facc15', purple: '#a855f7', orange: '#f97316', pink: '#ec4899', cyan: '#22d3ee', gray: '#94a3b8' };
const colorOf = (c) => HEX[c] || (typeof c === 'string' && c.startsWith('#') ? c : '#94a3b8');
const mix = (hex, amt) => {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round(r + (t - r) * p); g = Math.round(g + (t - g) * p); b = Math.round(b + (t - b) * p);
    return `rgb(${r},${g},${b})`;
};
const isPortrait = (a) => typeof a === 'string' && /^a\d+$/.test(a);
const initialOf = (p) => (p?.avatar && !isPortrait(p.avatar) && String(p.avatar).length <= 2) ? p.avatar : (p?.name?.[0] || '?').toUpperCase();
const SEEN_KEY = 'sv_seen_bombergrid';

// snapshot interpolation buffer: [{ t, m: { id: { x, y, alive } } }]
function sampleSnap(buf, id, t) {
    if (!buf.length) return null;
    let i = buf.length - 1;
    while (i > 0 && buf[i].t > t) i--;
    const A = buf[i], B = buf[i + 1];
    const pa = A.m[id];
    if (!pa) return B?.m[id] || null;
    if (B && B.t > A.t) {
        const pb = B.m[id];
        if (!pb || !pb.alive) return pa;
        const k = Math.max(0, Math.min(1, (t - A.t) / (B.t - A.t)));
        if (Math.hypot(pb.x - pa.x, pb.y - pa.y) > 3) return k < 0.5 ? pa : pb;
        return { x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, alive: true };
    }
    const p0 = buf[i - 1]?.m[id];
    if (!p0 || t <= A.t) return pa;
    const span = A.t - buf[i - 1].t;
    if (span <= 0 || Math.hypot(pa.x - p0.x, pa.y - p0.y) > 1.5) return pa;
    const k = Math.min(t - A.t, 100) / span;
    return { x: pa.x + (pa.x - p0.x) * k, y: pa.y + (pa.y - p0.y) * k, alive: pa.alive };
}

// exact blast cross of a bomb, same rules as the server (stops at steel, includes the first crate)
function blastCells(grid, b) {
    const out = [[b.x, b.y]];
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        for (let s = 1; s <= (b.radius || 1); s++) {
            const tx = b.x + dx * s, ty = b.y + dy * s;
            if (tx < 0 || tx > 14 || ty < 0 || ty > 14) break;
            const c = grid?.[ty]?.[tx];
            if (c === 1) break;
            out.push([tx, ty]);
            if (c === 2) break;
        }
    }
    return out;
}

// cached sprites (size in device px for one cell)
const spriteCache = new Map();
function cached(key, px, scale, paint) {
    const k = `${key}@${px}`;
    let c = spriteCache.get(k);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = Math.max(4, Math.round(px * scale));
    const g = c.getContext('2d');
    g.setTransform(c.width / scale, 0, 0, c.width / scale, c.width / 2, c.height / 2); // unit = one cell, origin centre
    paint(g);
    spriteCache.set(k, c);
    return c;
}
const heroBody = (col, px) => cached(`hero:${col}`, px, 1, (g) => {
    const R = 0.36;
    const bg = g.createRadialGradient(-R * 0.35, -R * 0.45, R * 0.08, 0, 0, R);
    bg.addColorStop(0, mix(col, 0.55)); bg.addColorStop(0.55, col); bg.addColorStop(1, mix(col, -0.45));
    g.fillStyle = bg; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 0.045; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.45)'; g.beginPath(); g.ellipse(-R * 0.35, -R * 0.55, R * 0.38, R * 0.18, -0.5, 0, Math.PI * 2); g.fill();
});
const bombBody = (px) => cached('bomb', px, 1, (g) => {
    const bg = g.createRadialGradient(-0.1, -0.08, 0.02, 0, 0.04, 0.33);
    bg.addColorStop(0, '#6b7280'); bg.addColorStop(0.45, '#1f2937'); bg.addColorStop(1, '#030712');
    g.fillStyle = bg; g.beginPath(); g.arc(0, 0.04, 0.31, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.ellipse(-0.11, -0.08, 0.1, 0.055, -0.6, 0, Math.PI * 2); g.fill();
    g.save(); g.translate(0.15, -0.2); g.rotate(0.6);
    g.fillStyle = '#9ca3af'; rr(g, -0.07, -0.05, 0.14, 0.1, 0.03); g.fill(); g.restore();
});
const glowDot = (rgb, px) => cached(`glow:${rgb}`, px, 1.3, (g) => {
    const sg = g.createRadialGradient(0, 0, 0, 0, 0, 0.64);
    sg.addColorStop(0, `rgba(${rgb},0.95)`); sg.addColorStop(0.35, `rgba(${rgb},0.45)`); sg.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = sg; g.beginPath(); g.arc(0, 0, 0.64, 0, Math.PI * 2); g.fill();
});
const powerSprite = (type, px) => cached(`pu:${type}`, px, 1.2, (g) => {
    const info = PU[type] || PU.bomb;
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 0.58);
    glow.addColorStop(0, info.color + '88'); glow.addColorStop(1, info.color + '00');
    g.fillStyle = glow; g.beginPath(); g.arc(0, 0, 0.58, 0, Math.PI * 2); g.fill();
    const tg = g.createLinearGradient(0, -0.34, 0, 0.34);
    tg.addColorStop(0, mix(info.color, 0.4)); tg.addColorStop(1, mix(info.color, -0.35));
    rr(g, -0.32, -0.32, 0.64, 0.64, 0.14); g.fillStyle = tg; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 0.04; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.3)'; rr(g, -0.26, -0.28, 0.52, 0.2, 0.08); g.fill();
    g.fillStyle = '#fff'; g.strokeStyle = '#fff';
    if (type === 'bomb') {
        g.beginPath(); g.arc(-0.02, 0.04, 0.15, 0, Math.PI * 2); g.fill();
        g.lineWidth = 0.04; g.beginPath(); g.moveTo(0.08, -0.08); g.quadraticCurveTo(0.15, -0.2, 0.2, -0.17); g.stroke();
    } else if (type === 'fire') {
        g.beginPath(); g.moveTo(0, -0.2); g.quadraticCurveTo(0.2, 0, 0.12, 0.16); g.quadraticCurveTo(0, 0.24, -0.12, 0.16); g.quadraticCurveTo(-0.2, 0, 0, -0.2); g.fill();
    } else {
        g.beginPath(); g.moveTo(0.05, -0.2); g.lineTo(-0.12, 0.03); g.lineTo(0, 0.03); g.lineTo(-0.05, 0.2); g.lineTo(0.13, -0.04); g.lineTo(0.01, -0.04); g.closePath(); g.fill();
    }
});

function Avatar({ p, color, size = 28 }) {
    if (isPortrait(p?.avatar)) return <PortraitAvatar id={p.avatar} size={size} />;
    return (
        <div className="rounded-full grid place-items-center font-black border-2 border-white/80 shrink-0"
            style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(160deg, ${mix(color, 0.35)}, ${color} 60%, ${mix(color, -0.35)})` }}>{initialOf(p)}</div>
    );
}

function HowToCard({ onClose }) {
    return (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] grid place-items-center p-5 bg-black/60" onClick={onClose}>
            <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 380, damping: 22 }} onClick={e => e.stopPropagation()}
                className="w-full max-w-[330px] rounded-[28px] p-5 bg-[radial-gradient(ellipse_at_top,#7f1d1d,#1a0508_75%)] border border-red-200/25 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                <div className="font-display font-extrabold text-2xl text-center">How to play</div>
                <div className="mt-4 space-y-3">
                    {[
                        ['🕹️', 'Walk with the left stick. Tap BOMB to drop one where you stand.'],
                        ['🔥', 'Red danger lines show exactly where each blast will reach — get out!'],
                        ['🎁', 'Blast crates for power-ups. Last bomber standing wins.'],
                    ].map(([e, t]) => (
                        <div key={t} className="flex items-start gap-3 text-[14px] leading-snug text-red-50/90">
                            <span className="w-9 h-9 shrink-0 rounded-xl bg-white/10 grid place-items-center text-lg">{e}</span>
                            <span className="pt-1.5">{t}</span>
                        </div>
                    ))}
                </div>
                <button onClick={onClose} className="btn-primary w-full mt-5 text-lg" style={{ background: 'linear-gradient(135deg,#f87171,#dc2626)' }}>Play</button>
            </motion.div>
        </motion.div>
    );
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = (s) => { const t = Math.max(0, Math.floor(s || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
const PU = {
    bomb: { color: '#64748b', label: '+1 BOMB', sound: 'coin' },
    fire: { color: '#f97316', label: '+1 RANGE', sound: 'coin' },
    speed: { color: '#06b6d4', label: 'SPEED UP', sound: 'boost' },
};

// sprites drawn once per cell size
function makeSprites(cellPx) {
    const mk = (fn) => { const c = document.createElement('canvas'); c.width = c.height = cellPx; const g = c.getContext('2d'); g.scale(cellPx, cellPx); fn(g); return c; };
    const steel = mk((g) => {
        const bg = g.createLinearGradient(0, 0, 1, 1); bg.addColorStop(0, '#cbd5e1'); bg.addColorStop(1, '#64748b');
        rr(g, 0.02, 0.02, 0.96, 0.96, 0.1); g.fillStyle = '#334155'; g.fill();
        rr(g, 0.02, 0.02, 0.96, 0.9, 0.1); g.fillStyle = bg; g.fill();
        rr(g, 0.16, 0.14, 0.68, 0.62, 0.07);
        const ig = g.createLinearGradient(0, 0.14, 0, 0.76); ig.addColorStop(0, '#94a3b8'); ig.addColorStop(1, '#a8b5c7');
        g.fillStyle = ig; g.fill(); g.strokeStyle = 'rgba(30,41,59,0.45)'; g.lineWidth = 0.03; g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(0.08, 0.06, 0.84, 0.04);
        [[0.1, 0.1], [0.9, 0.1], [0.1, 0.8], [0.9, 0.8]].forEach(([x, y]) => {
            g.fillStyle = '#475569'; g.beginPath(); g.arc(x, y, 0.045, 0, Math.PI * 2); g.fill();
            g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.arc(x - 0.012, y - 0.012, 0.018, 0, Math.PI * 2); g.fill();
        });
    });
    const crate = mk((g) => {
        rr(g, 0.05, 0.06, 0.9, 0.9, 0.08); g.fillStyle = '#5b3412'; g.fill();
        rr(g, 0.05, 0.04, 0.9, 0.84, 0.08);
        const wg = g.createLinearGradient(0, 0, 0, 0.9); wg.addColorStop(0, '#e0a764'); wg.addColorStop(1, '#a9682e');
        g.fillStyle = wg; g.fill();
        g.strokeStyle = 'rgba(91,52,18,0.55)'; g.lineWidth = 0.025;
        for (const y of [0.3, 0.58]) { g.beginPath(); g.moveTo(0.12, y); g.lineTo(0.88, y); g.stroke(); }
        g.strokeStyle = '#8a5222'; g.lineWidth = 0.1;
        rr(g, 0.1, 0.09, 0.8, 0.74, 0.05); g.stroke();
        g.beginPath(); g.moveTo(0.16, 0.15); g.lineTo(0.84, 0.77); g.stroke();
        g.strokeStyle = 'rgba(255,230,180,0.45)'; g.lineWidth = 0.025;
        g.beginPath(); g.moveTo(0.1, 0.08); g.lineTo(0.9, 0.08); g.stroke();
        g.fillStyle = '#4b2a0c';
        [[0.15, 0.13], [0.85, 0.13], [0.15, 0.79], [0.85, 0.79]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 0.03, 0, Math.PI * 2); g.fill(); });
    });
    return { steel, crate };
}

function buildFloor(cellPx) {
    const c = document.createElement('canvas');
    c.width = c.height = cellPx * N;
    const g = c.getContext('2d');
    g.scale(cellPx, cellPx);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fg = g.createLinearGradient(x, y, x + 1, y + 1);
        const even = (x + y) % 2 === 0;
        fg.addColorStop(0, even ? '#4f9a72' : '#478f69'); fg.addColorStop(1, even ? '#43865f' : '#3d7d58');
        g.fillStyle = fg; g.fillRect(x, y, 1, 1);
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x, y, 1, 0.04); g.fillRect(x, y, 0.04, 1);
        g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, y + 0.96, 1, 0.04); g.fillRect(x + 0.96, y, 0.04, 1);
    }
    return c;
}

function useViewport() {
    const [vp, setVp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
    useEffect(() => {
        const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
        window.addEventListener('resize', on);
        window.addEventListener('orientationchange', on);
        return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on); };
    }, []);
    return vp;
}

function Joystick({ outRef, size, accent }) {
    const base = useRef(null);
    const knob = useRef(null);
    const pid = useRef(null);
    const apply = (e) => {
        const r = base.current.getBoundingClientRect();
        let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const max = r.width * 0.34, d = Math.hypot(dx, dy);
        if (d > max) { dx *= max / d; dy *= max / d; }
        outRef.current = { x: dx / max, y: dy / max, on: true };
        if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const end = (e) => {
        if (pid.current !== e.pointerId) return;
        pid.current = null;
        outRef.current = { x: 0, y: 0, on: false };
        if (knob.current) { knob.current.style.transition = 'transform 140ms ease-out'; knob.current.style.transform = 'translate(0px, 0px)'; }
    };
    return (
        <div ref={base} aria-label="Move stick"
            onPointerDown={(e) => { e.preventDefault(); pid.current = e.pointerId; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } if (knob.current) knob.current.style.transition = 'none'; apply(e); }}
            onPointerMove={(e) => { if (pid.current === e.pointerId) apply(e); }}
            onPointerUp={end} onPointerCancel={end}
            className="relative rounded-full shrink-0"
            style={{ width: size, height: size, touchAction: 'none', background: 'radial-gradient(circle at 50% 35%, rgba(255,255,255,0.12), rgba(255,255,255,0.04) 58%, rgba(0,0,0,0.28))', border: '1.5px solid rgba(255,255,255,0.16)', boxShadow: 'inset 0 6px 18px rgba(0,0,0,.45), 0 12px 26px -12px rgba(0,0,0,.9)' }}>
            {[0, 90, 180, 270].map(a => (
                <div key={a} className="absolute left-1/2 top-1/2" style={{ transform: `rotate(${a}deg) translateY(-${size * 0.4}px)` }}>
                    <div style={{ width: 0, height: 0, marginLeft: -5, marginTop: -4, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderBottom: '6px solid rgba(255,255,255,0.3)' }} />
                </div>
            ))}
            <div ref={knob} className="absolute left-1/2 top-1/2 rounded-full pointer-events-none"
                style={{ width: size * 0.46, height: size * 0.46, marginLeft: -size * 0.23, marginTop: -size * 0.23, background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,0.75), rgba(255,255,255,0) 38%), linear-gradient(160deg, ${mix(accent, 0.3)}, ${accent} 55%, ${mix(accent, -0.45)})`, boxShadow: `0 8px 18px -6px rgba(0,0,0,.8), inset 0 -4px 8px rgba(0,0,0,.25), 0 0 0 2px rgba(255,255,255,.35)` }} />
        </div>
    );
}

export default function BomberGrid() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const vp = useViewport();
    const avail = Math.max(225, Math.floor(Math.min(vp.w - 24, vp.h - 318, 620)));
    const cell = Math.floor(avail / N);
    const size = cell * N;
    const joySize = Math.round(clamp(vp.w * 0.34, 112, 140));

    const gs = gameState && (!gameState.gameType || gameState.gameType === 'bombergrid') ? gameState : null;
    const status = gs?.status || 'waiting';
    const players = gs?.players || [];
    const ps = gs?.playersState || {};
    const myId = user?.id;
    const my = ps[myId];
    const isHost = gs?.hostId === myId;
    const amIPlaying = players.some(p => p.id === myId);
    const aliveCount = players.filter(p => ps[p.id]?.isAlive).length;
    const bombsLeft = my ? Math.max(0, (my.maxBombs || 1) - (my.currentBombs || 0)) : 0;

    const canvasRef = useRef(null);
    const cellRef = useRef(cell); cellRef.current = cell;
    const S = useRef({ gs: null, at: 0 });
    const me = useRef({ x: 0, y: 0, ready: false, lastEmit: 0, lastSent: null, lastMoveAt: 0, face: { x: 0, y: 1 } });
    const disp = useRef({});
    const fx = useRef({ floats: [], parts: [], blasts: new Map(), bombSeen: new Map(), deaths: {} });
    const joy = useRef({ x: 0, y: 0, on: false });
    const keys = useRef({});
    const seen = useRef({ hist: new Set(), init: false, prevStatus: null });
    const live = useRef({});
    live.current = { socket, roomCode, myId, status };

    const [copied, setCopied] = useState(false);
    const [howTo, setHowTo] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const snaps = useRef([]);
    const tickMs = useRef(100);
    const reported = useRef(false);
    const closeCalls = useRef(0);
    const closeHowTo = () => { setHowTo(false); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ } };

    // raw snapshots straight from the socket (accurate arrival times for interpolation)
    useEffect(() => {
        if (!socket) return;
        const on = (st) => {
            if (!st || st.gameType !== 'bombergrid') return;
            const t = performance.now();
            const buf = snaps.current;
            const m = {};
            for (const [id, p] of Object.entries(st.playersState || {})) m[id] = { x: p.x, y: p.y, alive: p.isAlive };
            const last = buf[buf.length - 1];
            if (last) { const d = t - last.t; if (d > 20 && d < 400) tickMs.current += (d - tickMs.current) * 0.1; }
            buf.push({ t, m });
            if (buf.length > 12) buf.shift();
        };
        socket.on('gameStateUpdate', on);
        return () => socket.off('gameStateUpdate', on);
    }, [socket]);

    const addFloat = (x, y, text, color, big = false) => fx.current.floats.push({ x, y, text, color, big, t: performance.now() });

    // ── diff snapshots → feel ───────────────────────────────────
    useEffect(() => {
        if (!gs) return;
        const prev = S.current.gs;
        const now = performance.now();
        S.current = { gs, at: now };
        const sn = seen.current, F = fx.current;

        if (sn.prevStatus !== gs.status) {
            if (gs.status === 'finished' && sn.prevStatus && !reported.current) {
                reported.current = true;
                const won = gs.winner && gs.winner === myId;
                if (amIPlaying) reportGame(won ? 'win' : 'lose', { bonus: Math.min(40, (gs.playersState?.[myId]?.kills || 0) * 10 + closeCalls.current * 2) });
                if (won) playSound('win'); else if (amIPlaying) playSound('lose');
            }
            if (gs.status === 'playing' && sn.prevStatus && sn.prevStatus !== 'playing') {
                me.current.ready = false; disp.current = {}; F.floats = []; F.parts = []; F.blasts.clear(); F.bombSeen.clear(); F.deaths = {};
                reported.current = false; closeCalls.current = 0;
                playSound('turn');
            }
            sn.prevStatus = gs.status;
        }

        // first-seen time of each bomb drives the local fuse countdown
        const ids = new Set();
        (gs.bombs || []).forEach(b => { ids.add(b.id); if (!F.bombSeen.has(b.id)) F.bombSeen.set(b.id, now - 60); });
        for (const id of [...F.bombSeen.keys()]) if (!ids.has(id)) F.bombSeen.delete(id);

        const m = me.current;
        const mine = gs.playersState?.[myId];
        if (mine) {
            const far = Math.hypot(mine.x - m.x, mine.y - m.y) > 1.6 && now - m.lastMoveAt > 500;
            const revived = mine.isAlive && prev && !prev.playersState?.[myId]?.isAlive;
            if (!m.ready || far || revived) { m.x = mine.x; m.y = mine.y; m.ready = true; }
        }

        const fresh = (gs.history || []).filter(h => !sn.hist.has(h.id));
        fresh.forEach(h => sn.hist.add(h.id));

        // explosions → flames (kept locally for a smooth 600ms animation)
        const newCells = (gs.explosions || []).filter(e => !F.blasts.has(e.id));
        newCells.forEach(e => F.blasts.set(e.id, { x: e.x, y: e.y, t: now }));
        if (!sn.init || !prev) { sn.init = true; return; }

        if (newCells.length) {
            const near = m.ready && mine?.isAlive !== false && newCells.some(e => Math.abs(e.x - Math.round(m.x)) + Math.abs(e.y - Math.round(m.y)) <= 3);
            playSound('explode', { shakeScreen: false, haptic: near });
            if (near) shake('hard');
            // CLOSE CALL: a flame landed right next to you and you're still standing
            const cx = Math.round(m.x), cy = Math.round(m.y);
            if (mine?.isAlive && m.ready && newCells.some(e => Math.abs(e.x - cx) + Math.abs(e.y - cy) === 1) && !newCells.some(e => e.x === cx && e.y === cy)) {
                closeCalls.current++;
                addFloat(m.x + 0.5, m.y - 0.3, 'CLOSE CALL!', '#fde047', true);
            }
        }

        // crates destroyed → wood chips
        const pg = prev.grid || [];
        (gs.grid || []).forEach((row, y) => row.forEach((v, x) => {
            if (pg[y]?.[x] === 2 && v === 0) {
                for (let i = 0; i < 9; i++) {
                    const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 2.5;
                    F.parts.push({ x: x + 0.5, y: y + 0.5, vx: Math.cos(a) * s, vy: Math.sin(a) * s, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, t: now, life: 600 + Math.random() * 300, kind: 'wood' });
                }
            }
        }));

        // deaths
        for (const [id, st] of Object.entries(gs.playersState || {})) {
            const o = prev.playersState?.[id];
            if (o?.isAlive && !st.isAlive) {
                const d = disp.current[id];
                F.deaths[id] = { x: d ? d.x : st.x, y: d ? d.y : st.y, t: now, color: colorOf(gs.colors?.[id]) };
                if (id === myId) { playSound('hit', { shakeScreen: false }); shake('hard'); }
            }
        }

        fresh.forEach(h => {
            if (h.type === 'pickup' && h.player === myId) {
                const info = PU[h.item] || PU.bomb;
                playSound(info.sound, { shakeScreen: false });
                addFloat(m.x + 0.5, m.y, info.label, mix(info.color, 0.45));
            }
            if (h.type === 'explosion_death' && h.killer === myId && h.victim !== myId) {
                playSound('clear', { shakeScreen: false });
                addFloat(m.x + 0.5, m.y - 0.4, 'K.O.!', '#fdba74', true);
            }
            if (h.type === 'place_bomb' && h.player !== myId) {
                const p = gs.playersState?.[h.player];
                if (p && mine && Math.abs(p.x - mine.x) + Math.abs(p.y - mine.y) < 6) playSound('place', { haptic: false, shakeScreen: false });
            }
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gs]);

    const dropBomb = useCallback(() => {
        const L = live.current, st = S.current.gs, mine = st?.playersState?.[L.myId];
        if (L.status !== 'playing' || !mine?.isAlive) return;
        const m = me.current, cx = Math.round(m.x), cy = Math.round(m.y);
        if ((mine.currentBombs || 0) >= (mine.maxBombs || 1) || (st.bombs || []).some(b => b.x === cx && b.y === cy)) {
            playSound('tick', { haptic: false, shakeScreen: false });
            return;
        }
        // make sure the server has our latest tile before the bomb lands on it
        L.socket?.emit('moveBomber', { roomCode: L.roomCode, userId: L.myId, x: m.x, y: m.y });
        L.socket?.emit('placeBomb', { roomCode: L.roomCode, userId: L.myId });
        playSound('place', { shakeScreen: false });
    }, []);

    useEffect(() => {
        const down = (e) => {
            const k = e.key.toLowerCase();
            if (k === ' ' || k === 'enter') { e.preventDefault(); if (!e.repeat) dropBomb(); return; }
            if (k.startsWith('arrow')) e.preventDefault();
            keys.current[k] = true;
        };
        const up = (e) => { keys.current[e.key.toLowerCase()] = false; };
        const blur = () => { keys.current = {}; };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        window.addEventListener('blur', blur);
        return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
    }, [dropBomb]);

    useEffect(() => {
        const cv = canvasRef.current; if (!cv) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
    }, [size]);

    // ── loop ────────────────────────────────────────────────────
    useEffect(() => {
        let raf, last = performance.now();
        let cache = { px: 0, floor: null, spr: null };

        const blockedAt = (st, cx, cy, ignore) => {
            if (cx < 0 || cy < 0 || cx >= N || cy >= N) return true;
            const v = st.grid?.[cy]?.[cx];
            if (v === 1 || v === 2) return true;
            return (st.bombs || []).some(b => b.x === cx && b.y === cy && !ignore.has(`${cx},${cy}`));
        };
        const H = 0.38; // half body size (cells)
        const collides = (st, x, y, ignore) => {
            for (let cy = Math.round(y - H); cy <= Math.round(y + H); cy++)
                for (let cx = Math.round(x - H); cx <= Math.round(x + H); cx++)
                    if (blockedAt(st, cx, cy, ignore)) return true;
            return false;
        };

        const step = (now, dt) => {
            const L = live.current, m = me.current, st = S.current.gs;
            const mine = st?.playersState?.[L.myId];
            if (L.status !== 'playing' || !mine?.isAlive || !m.ready || !st.grid) return;
            let jx = joy.current.x, jy = joy.current.y;
            const k = keys.current;
            if (k.arrowup || k.w) jy -= 1;
            if (k.arrowdown || k.s) jy += 1;
            if (k.arrowleft || k.a) jx -= 1;
            if (k.arrowright || k.d) jx += 1;
            if (Math.hypot(jx, jy) > 0.3) {
                const horiz = Math.abs(jx) >= Math.abs(jy);
                const dx = horiz ? Math.sign(jx) : 0, dy = horiz ? 0 : Math.sign(jy);
                m.face = { x: dx, y: dy };
                const stepLen = 3 * (mine.speed || 1) * dt;
                // bombs under our body stay walkable until we step off them
                const ignore = new Set();
                for (let cy = Math.round(m.y - H); cy <= Math.round(m.y + H); cy++)
                    for (let cx = Math.round(m.x - H); cx <= Math.round(m.x + H); cx++) ignore.add(`${cx},${cy}`);
                const nx = clamp(m.x + dx * stepLen, 0, N - 1), ny = clamp(m.y + dy * stepLen, 0, N - 1);
                if (!collides(st, nx, ny, ignore)) { m.x = nx; m.y = ny; }
                else {
                    // corner assist: slide toward the open lane
                    // pick the lane (row/column) whose next cell is open, nudge toward it
                    const lane = (along, across, aheadOf) => {
                        let l = Math.round(across);
                        if (aheadOf(l)) {
                            const alt = l + (across >= l ? 1 : -1);
                            l = Math.abs(across - Math.round(across)) > 0.12 && !aheadOf(alt) ? alt : null;
                        }
                        return l;
                    };
                    if (dx) {
                        const ax = Math.round(m.x) + dx;
                        const ly = lane(m.x, m.y, (r) => blockedAt(st, ax, r, ignore) || blockedAt(st, Math.round(m.x), r, ignore));
                        if (ly !== null && Math.abs(ly - m.y) > 0.001) m.y += clamp(ly - m.y, -stepLen, stepLen);
                    } else {
                        const ay = Math.round(m.y) + dy;
                        const lx = lane(m.y, m.x, (c) => blockedAt(st, c, ay, ignore) || blockedAt(st, c, Math.round(m.y), ignore));
                        if (lx !== null && Math.abs(lx - m.x) > 0.001) m.x += clamp(lx - m.x, -stepLen, stepLen);
                    }
                }
                m.lastMoveAt = now;
            }
            if (now - m.lastEmit >= 50) {
                const s = m.lastSent;
                if (!s || Math.abs(s.x - m.x) > 0.005 || Math.abs(s.y - m.y) > 0.005) {
                    L.socket?.emit('moveBomber', { roomCode: L.roomCode, userId: L.myId, x: m.x, y: m.y });
                    m.lastSent = { x: m.x, y: m.y }; m.lastEmit = now;
                }
            }
        };

        const drawHero = (g, d, col, isMe, now, face, moving, px) => {
            const R = 0.36;
            const ph = now / 90;
            const hop = moving ? Math.abs(Math.sin(ph)) * 0.06 : Math.sin(now / 500) * 0.015;
            const sq = moving ? (1 - Math.abs(Math.sin(ph))) * 0.08 : 0; // squash at the bottom of each hop
            g.save(); g.translate(d.x + 0.5, d.y + 0.5);
            g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(0.04, 0.3, R * 0.95, R * 0.42, 0, 0, Math.PI * 2); g.fill();
            if (isMe) {
                g.strokeStyle = `rgba(255,255,255,${0.45 + Math.sin(now / 300) * 0.15})`; g.lineWidth = 0.05;
                g.beginPath(); g.ellipse(0, 0.26, R * 1.25, R * 0.6, 0, 0, Math.PI * 2); g.stroke();
            }
            g.translate(0, -0.06 - hop);
            g.drawImage(heroBody(col, px), -0.5 * (1 + sq), -0.5 * (1 - sq) + sq * 0.2, 1 + sq, 1 - sq);
            // little antenna fuse
            g.strokeStyle = mix(col, -0.4); g.lineWidth = 0.05; g.lineCap = 'round';
            g.beginPath(); g.moveTo(0.05, -R); g.quadraticCurveTo(0.12, -R - 0.12, 0.2, -R - 0.1); g.stroke();
            g.fillStyle = '#fde047'; g.beginPath(); g.arc(0.21, -R - 0.1, 0.045, 0, Math.PI * 2); g.fill();
            // eyes look where we go
            const ex = face.x * 0.09, ey = face.y * 0.07;
            for (const sx of [-0.12, 0.12]) {
                g.fillStyle = '#fff'; g.beginPath(); g.ellipse(sx + ex * 0.5, -0.04 + ey * 0.5, 0.085, 0.105, 0, 0, Math.PI * 2); g.fill();
                g.fillStyle = '#111827'; g.beginPath(); g.arc(sx + ex, -0.03 + ey, 0.045, 0, Math.PI * 2); g.fill();
            }
            g.restore();
        };

        const draw = (now, dt) => {
            const cv = canvasRef.current; if (!cv) return;
            const g = cv.getContext('2d');
            const C = cellRef.current, W = C * N, dpr = cv.width / W;
            const px = Math.round(C * dpr);
            if (cache.px !== px) cache = { px, floor: buildFloor(px), spr: makeSprites(px) };
            const st = S.current.gs, L = live.current, m = me.current, F = fx.current;

            g.setTransform(dpr * C, 0, 0, dpr * C, 0, 0);
            g.drawImage(cache.floor, 0, 0, N, N);
            const grid = st?.grid || [];

            // shadows of blocks onto the floor
            g.fillStyle = 'rgba(0,0,0,0.22)';
            grid.forEach((row, y) => row.forEach((v, x) => { if (v) g.fillRect(x + 0.12, y + 0.85, 0.95, 0.2); }));

            // power-ups
            for (const pu of st?.powerups || []) {
                const bob = Math.sin(now / 300 + pu.x * 1.3 + pu.y) * 0.05;
                g.drawImage(powerSprite(pu.type, px), pu.x + 0.5 - 0.6, pu.y + 0.5 - 0.6 + bob - 0.03, 1.2, 1.2);
            }

            // Danger Lines (twist): preview every lit bomb's blast cross, hotter as the fuse burns down
            if (st?.bombs?.length && L.status === 'playing') {
                const heat = new Map();
                for (const b of st.bombs) {
                    const seenAt = F.bombSeen.get(b.id) ?? now;
                    const urg = clamp((now - seenAt) / FUSE, 0, 1);
                    for (const [x, y] of blastCells(grid, b)) {
                        const key = y * N + x;
                        if ((heat.get(key) ?? -1) < urg) heat.set(key, urg);
                    }
                }
                const pulse = 0.5 + 0.5 * Math.sin(now / 110);
                for (const [key, urg] of heat) {
                    const x = key % N, y = (key - x) / N;
                    g.fillStyle = `rgba(255,${Math.round(120 - urg * 90)},60,${0.1 + urg * 0.22 + (urg > 0.7 ? pulse * 0.1 : 0)})`;
                    g.fillRect(x + 0.06, y + 0.06, 0.88, 0.88);
                    g.strokeStyle = `rgba(255,180,120,${0.25 + urg * 0.45})`; g.lineWidth = 0.035;
                    g.strokeRect(x + 0.1, y + 0.1, 0.8, 0.8);
                }
            }

            // blocks
            grid.forEach((row, y) => row.forEach((v, x) => {
                if (v === 1) g.drawImage(cache.spr.steel, x, y, 1, 1);
                else if (v === 2) g.drawImage(cache.spr.crate, x, y, 1, 1);
            }));

            // death marks
            for (const dd of Object.values(F.deaths)) {
                const a = Math.min(1, (now - dd.t) / 300);
                g.save(); g.translate(dd.x + 0.5, dd.y + 0.5); g.globalAlpha = 0.7 * a;
                g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(0, 0.1, 0.34, 0.22, 0, 0, Math.PI * 2); g.fill();
                g.strokeStyle = dd.color; g.lineWidth = 0.08; g.lineCap = 'round';
                g.beginPath(); g.moveTo(-0.15, -0.05); g.lineTo(0.15, 0.25); g.moveTo(0.15, -0.05); g.lineTo(-0.15, 0.25); g.stroke();
                g.restore();
            }

            // bombs
            const labels = [];
            for (const b of st?.bombs || []) {
                const seenAt = F.bombSeen.get(b.id) ?? now;
                const left = clamp(FUSE - (now - seenAt), 0, FUSE), frac = left / FUSE;
                const rate = 4 + (1 - frac) * 14;
                const pulse = 1 + Math.sin(now / 1000 * rate) * (0.03 + (1 - frac) * 0.05);
                g.save(); g.translate(b.x + 0.5, b.y + 0.5);
                g.globalAlpha = 0.2 + (1 - frac) * 0.5;
                g.drawImage(glowDot('255,60,30', px), -0.65, -0.6, 1.3, 1.3);
                g.globalAlpha = 1;
                g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(0.03, 0.3, 0.3, 0.12, 0, 0, Math.PI * 2); g.fill();
                // countdown ring
                g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 0.06;
                g.beginPath(); g.arc(0, 0.03, 0.44, 0, Math.PI * 2); g.stroke();
                g.strokeStyle = frac > 0.4 ? 'rgba(255,255,255,0.85)' : 'rgba(255,170,120,0.95)';
                g.beginPath(); g.arc(0, 0.03, 0.44, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); g.stroke();
                g.scale(pulse, pulse);
                g.drawImage(bombBody(px), -0.5, -0.5, 1, 1);
                g.fillStyle = `rgba(255,80,40,${(1 - frac) * 0.35})`; g.beginPath(); g.arc(0, 0.04, 0.31, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#d6b98c'; g.lineWidth = 0.035; g.lineCap = 'round';
                const fuseLen = 0.08 + frac * 0.14;
                const tipX = 0.2 + fuseLen * 0.8, tipY = -0.27 - fuseLen * 0.6;
                g.beginPath(); g.moveTo(0.19, -0.25); g.quadraticCurveTo(0.22 + fuseLen * 0.3, -0.36, tipX, tipY); g.stroke();
                // fuse sparks
                g.drawImage(glowDot('255,210,90', px), tipX - 0.2, tipY - 0.2, 0.4, 0.4);
                g.strokeStyle = 'rgba(255,220,120,0.9)'; g.lineWidth = 0.02;
                for (let i = 0; i < 4; i++) {
                    const a = now / 70 + i * 1.7, l = 0.08 + ((now / 37 + i * 13) % 7) / 70;
                    g.beginPath(); g.moveTo(tipX, tipY); g.lineTo(tipX + Math.cos(a) * l, tipY + Math.sin(a) * l); g.stroke();
                }
                g.restore();
                labels.push({ x: b.x + 0.5, y: b.y + 0.5, n: Math.ceil(left / 1000), frac });
            }

            // explosions: cross-shaped flames
            const active = new Map();
            for (const [id, e] of F.blasts) {
                const age = now - e.t;
                if (age > 650) { F.blasts.delete(id); continue; }
                const key = `${e.x},${e.y}`, prevE = active.get(key);
                if (!prevE || prevE.age > age) active.set(key, { x: e.x, y: e.y, age });
            }
            if (active.size) {
                const layers = [['rgba(239,68,68,0.85)', 1], ['rgba(251,146,60,0.95)', 0.72], ['rgba(253,224,71,1)', 0.46], ['rgba(255,252,230,1)', 0.22]];
                for (const [col, wMul] of layers) {
                    g.fillStyle = col;
                    for (const e of active.values()) {
                        const p = e.age / 650;
                        const inten = p < 0.15 ? p / 0.15 : 1 - Math.pow((p - 0.15) / 0.85, 1.6);
                        const w = 0.86 * Math.max(0, inten) * wMul;
                        if (w <= 0.01) continue;
                        const cx = e.x + 0.5, cy = e.y + 0.5;
                        g.beginPath(); g.arc(cx, cy, w * 0.62, 0, Math.PI * 2); g.fill();
                        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                            if (!active.has(`${e.x + dx},${e.y + dy}`)) {
                                // flame tip
                                g.beginPath(); g.ellipse(cx + dx * 0.18, cy + dy * 0.18, dx ? w * 0.55 : w * 0.42, dy ? w * 0.55 : w * 0.42, 0, 0, Math.PI * 2); g.fill();
                                continue;
                            }
                            if (dx > 0 || dy > 0) {
                                if (dx) g.fillRect(cx, cy - w / 2, 1, w); else g.fillRect(cx - w / 2, cy, w, 1);
                            }
                        }
                    }
                }
                // smoke puffs as flames die down
                for (const e of active.values()) {
                    const p = e.age / 650;
                    if (p < 0.45) continue;
                    const s = (p - 0.45) / 0.55;
                    g.fillStyle = `rgba(80,80,90,${0.28 * (1 - s)})`;
                    g.beginPath(); g.arc(e.x + 0.5, e.y + 0.5 - s * 0.3, 0.25 + s * 0.3, 0, Math.PI * 2); g.fill();
                }
            }

            // wood chips
            for (let i = F.parts.length - 1; i >= 0; i--) {
                const p = F.parts[i], age = now - p.t;
                if (age > p.life) { F.parts.splice(i, 1); continue; }
                const f = age / 1000, damp = 1 - age / p.life;
                const x = p.x + p.vx * f * (1 - f * 0.8), y = p.y + p.vy * f * (1 - f * 0.8);
                g.save(); g.translate(x, y); g.rotate(p.rot + p.vr * f); g.globalAlpha = damp;
                g.fillStyle = i % 3 ? '#c98a48' : '#8a5222'; g.fillRect(-0.08, -0.03, 0.16, 0.06);
                g.restore();
            }
            g.globalAlpha = 1;

            // players
            const k = 1 - Math.exp(-dt * 30);
            const renderT = now - Math.min(220, tickMs.current * 1.25 + 15);
            const list = (st?.players || []).filter(p => st.playersState?.[p.id]?.isAlive)
                .sort((a, b) => (a.id === L.myId) - (b.id === L.myId));
            for (const p of list) {
                const s = st.playersState[p.id];
                const isMe = p.id === L.myId;
                let d = disp.current[p.id];
                if (!d) d = disp.current[p.id] = { x: s.x, y: s.y, face: { x: 0, y: 1 }, movedAt: 0 };
                if (isMe && m.ready) { d.moving = now - m.lastMoveAt < 120; d.x = m.x; d.y = m.y; d.face = m.face; }
                else {
                    const tgt = sampleSnap(snaps.current, p.id, renderT) || s;
                    const ddx = tgt.x - d.x, ddy = tgt.y - d.y;
                    if (Math.abs(ddx) + Math.abs(ddy) > 0.01) { d.face = Math.abs(ddx) > Math.abs(ddy) ? { x: Math.sign(ddx), y: 0 } : { x: 0, y: Math.sign(ddy) }; d.movedAt = now; }
                    if (Math.hypot(ddx, ddy) > 3) { d.x = tgt.x; d.y = tgt.y; } else { d.x += ddx * k; d.y += ddy * k; }
                    d.moving = now - d.movedAt < 150;
                }
                drawHero(g, d, colorOf(st.colors?.[p.id]), isMe, now, d.face, d.moving, px);
                labels.push({ hero: true, x: d.x + 0.5, y: d.y + 0.5, p, isMe, col: colorOf(st.colors?.[p.id]) });
            }

            // ── screen pass ──
            g.setTransform(dpr, 0, 0, dpr, 0, 0);
            g.textAlign = 'center'; g.textBaseline = 'middle';
            for (const lb of labels) {
                const sx = lb.x * C, sy = lb.y * C;
                if (lb.hero) {
                    const name = lb.isMe ? 'YOU' : (lb.p.name.length > 8 ? lb.p.name.slice(0, 7) + '…' : lb.p.name);
                    g.font = `800 ${Math.max(8, Math.round(C * 0.36))}px Outfit, system-ui, sans-serif`;
                    const tw = g.measureText(name).width + 8, ty = Math.max(8, sy - C * 0.78);
                    rr(g, sx - tw / 2, ty - 6.5, tw, 13, 6.5);
                    g.fillStyle = lb.isMe ? 'rgba(255,255,255,0.92)' : 'rgba(10,12,20,0.7)'; g.fill();
                    g.fillStyle = lb.isMe ? '#7f1d1d' : mix(lb.col, 0.6); g.fillText(name, sx, ty + 0.5);
                } else if (lb.n > 0) {
                    g.font = `900 ${Math.max(9, Math.round(C * 0.42))}px Outfit, system-ui, sans-serif`;
                    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.6)';
                    g.strokeText(String(lb.n), sx + C * 0.3, Math.max(8, sy - C * 0.38));
                    g.fillStyle = lb.frac > 0.4 ? '#fff' : '#fdba74'; g.fillText(String(lb.n), sx + C * 0.3, Math.max(8, sy - C * 0.38));
                }
            }
            const fl = F.floats;
            for (let i = fl.length - 1; i >= 0; i--) {
                const f = fl[i], age = now - f.t, life = f.big ? 1200 : 950;
                if (age > life) { fl.splice(i, 1); continue; }
                const e = age / life;
                g.globalAlpha = e < 0.75 ? 1 : 1 - (e - 0.75) / 0.25;
                g.font = `900 ${f.big ? 17 : 13}px Outfit, system-ui, sans-serif`;
                g.lineWidth = 3.5; g.strokeStyle = 'rgba(0,0,0,0.55)';
                const fy = f.y * C - e * 22;
                g.strokeText(f.text, f.x * C, fy); g.fillStyle = f.color; g.fillText(f.text, f.x * C, fy);
            }
            g.globalAlpha = 1;
        };

        const loop = (now) => {
            raf = requestAnimationFrame(loop);
            const dt = Math.min(0.05, (now - last) / 1000); last = now;
            step(now, dt);
            draw(now, dt);
        };
        raf = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(raf);
    }, []);

    const copyCode = async () => {
        try { await navigator.clipboard.writeText(roomCode || ''); }
        catch {
            const ta = document.createElement('textarea'); ta.value = roomCode || ''; document.body.appendChild(ta); ta.select();
            try { document.execCommand('copy'); } catch { /* ignore */ }
            ta.remove();
        }
        setCopied(true); playSound('pop', { shakeScreen: false });
        setTimeout(() => setCopied(false), 1500);
    };
    const leaveRoom = () => { setRoomCode(null); setGameType(null); navigate('/'); };
    const startGame = () => socket.emit('startGame', { roomCode, userId: myId });
    const restartGame = () => socket.emit('restartGame', { roomCode, userId: myId });

    const ranked = [...players].sort((a, b) => {
        if (a.id === gs?.winner) return -1; if (b.id === gs?.winner) return 1;
        const sa = ps[a.id] || {}, sb = ps[b.id] || {};
        return (sb.isAlive ? 1 : 0) - (sa.isAlive ? 1 : 0) || (sb.kills || 0) - (sa.kills || 0);
    });
    const myRank = ranked.findIndex(p => p.id === myId);
    const winnerName = players.find(p => p.id === gs?.winner)?.name;
    const iWon = gs?.winner && gs.winner === myId;

    const statusText = status === 'waiting' ? 'Waiting for the match to start'
        : status === 'finished' ? 'Match over'
            : !amIPlaying ? 'Spectating'
                : !my?.isAlive ? 'Blown up! Watching the survivors'
                    : players.length < 2 ? `Share code ${roomCode} so friends can join`
                        : 'Blast crates for power-ups · trap your rivals';

    const canBomb = status === 'playing' && my?.isAlive && bombsLeft > 0;

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden select-none text-white bg-[radial-gradient(ellipse_at_top,#991b1b_0%,#3f0d12_45%,#12040a_100%)]" style={{ touchAction: 'none' }}>
            <style>{`
                @keyframes bg-breathe { 0%,100% { box-shadow: 0 10px 28px -8px rgba(239,68,68,.75), 0 0 0 0 rgba(248,113,113,.45); } 50% { box-shadow: 0 10px 28px -8px rgba(239,68,68,.95), 0 0 0 8px rgba(248,113,113,0); } }
                .bg-breathe { animation: bg-breathe 2.2s ease-in-out infinite; }
                @keyframes bg-dot { 0%,80%,100% { opacity:.25; transform: translateY(0); } 40% { opacity:1; transform: translateY(-3px); } }
                .bg-dot { animation: bg-dot 1.2s ease-in-out infinite; }
            `}</style>
            <EmojiOverlay />

            <header className="w-full max-w-xl mx-auto flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">Bomber Grid</div>
                    <button onClick={copyCode} className="mt-1 flex items-center gap-1.5 text-xs text-red-200/90 font-mono tracking-[0.25em]">
                        {roomCode} {copied ? <Check size={12} className="text-emerald-300" /> : <Copy size={11} className="opacity-70" />}
                    </button>
                </div>
                <button onClick={() => setHowTo(true)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
                <VoiceChat />
            </header>

            {/* HUD row */}
            <div className="mx-auto flex items-center gap-2 mb-2 shrink-0" style={{ width: size + 6 }}>
                <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-display font-extrabold text-base tabular-nums ${status === 'playing' && (gs?.timeLeft ?? 99) <= 10 ? 'bg-red-500/25 border-red-400/40 text-red-100' : 'bg-black/30 border-white/10'}`}>
                    <Timer size={15} className="text-red-300" />{fmtTime(gs?.timeLeft ?? 120)}
                </div>
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/30 border border-white/10 text-sm font-bold">
                    <Users size={15} className="text-sky-300" />{aliveCount}<span className="text-white/45 font-semibold">alive</span>
                </div>
                <div className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/30 border border-white/10 text-sm font-bold">
                    <Skull size={15} className="text-rose-300" />{my?.kills || 0}
                </div>
            </div>

            {/* Arena */}
            <div className="relative mx-auto shrink-0 rounded-[18px] p-[3px] shadow-[0_22px_50px_-14px_rgba(0,0,0,0.9)]" style={{ background: 'linear-gradient(155deg,#fecaca,#dc2626 40%,#450a0a 75%,#fca5a5)' }}>
                <div className="relative rounded-[15px] overflow-hidden" style={{ width: size, height: size }}>
                    <canvas ref={canvasRef} className="block" style={{ width: size, height: size, touchAction: 'none' }} />
                    {status === 'playing' && amIPlaying && my && !my.isAlive && (
                        <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                            className="absolute inset-x-0 top-1/3 mx-auto w-fit px-5 py-3 rounded-2xl bg-black/65 border border-red-400/30 text-center pointer-events-none">
                            <div className="font-display font-extrabold text-2xl text-red-300 tracking-wide">Blown up!</div>
                            <div className="text-xs text-white/70 font-semibold mt-0.5">{my.kills || 0} K.O. · spectating</div>
                        </motion.div>
                    )}
                </div>
            </div>

            <div className="mx-auto mt-2 px-3 text-center text-[13px] font-bold text-red-50/85 shrink-0" style={{ width: size + 6 }}>{statusText}</div>

            {/* Controls */}
            <div className="flex-1 min-h-0 w-full max-w-xl mx-auto flex items-end justify-between gap-2 px-4 pb-[max(env(safe-area-inset-bottom),12px)]">
                <Joystick outRef={joy} size={joySize} accent="#ef4444" />

                <div className="flex-1 min-w-0 self-end mb-4 flex justify-center">
                    {amIPlaying && my?.isAlive && status === 'playing' && (
                        <div className="flex gap-1.5">
                            {[[Bomb, my.maxBombs || 1, '#cbd5e1'], [Flame, my.blastRadius || 1, '#fb923c'], [Zap, `${(my.speed || 1).toFixed(1)}×`, '#22d3ee']].map(([icon, v, col], i) => (
                                <div key={i} className="flex flex-col items-center justify-center w-10 h-11 rounded-xl bg-black/35 border border-white/10">
                                    {React.createElement(icon, { size: 14, style: { color: col } })}
                                    <span className="text-[11px] font-black tabular-nums leading-tight">{v}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <button data-fx="off" aria-label="Drop bomb"
                    onPointerDown={(e) => { e.preventDefault(); dropBomb(); }}
                    onContextMenu={(e) => e.preventDefault()}
                    className="relative shrink-0 rounded-full grid place-items-center active:scale-95 transition-transform"
                    style={{
                        width: joySize * 0.8, height: joySize * 0.8, touchAction: 'none', marginBottom: joySize * 0.1,
                        background: canBomb ? 'radial-gradient(circle at 35% 28%, rgba(255,255,255,0.7), rgba(255,255,255,0) 36%), linear-gradient(160deg,#fca5a5,#ef4444 50%,#7f1d1d)' : 'radial-gradient(circle at 35% 28%, rgba(255,255,255,0.35), rgba(255,255,255,0) 36%), linear-gradient(160deg,#78716c,#44403c 55%,#1c1917)',
                        boxShadow: canBomb ? '0 12px 26px -8px rgba(239,68,68,.85), inset 0 -5px 10px rgba(0,0,0,.25), 0 0 0 3px rgba(255,255,255,.25)' : '0 10px 22px -10px rgba(0,0,0,.9), inset 0 -5px 10px rgba(0,0,0,.3), 0 0 0 3px rgba(255,255,255,.1)',
                    }}>
                    <div className="flex flex-col items-center leading-none pointer-events-none">
                        <Bomb size={30} strokeWidth={2.4} />
                        <span className="mt-1 text-[11px] font-black tracking-widest">BOMB</span>
                    </div>
                    {status === 'playing' && my?.isAlive && (
                        <span className="absolute -top-1 -right-1 min-w-[26px] h-[26px] px-1 rounded-full grid place-items-center text-xs font-black bg-white text-red-700 border-2 border-red-500 shadow pointer-events-none">{bombsLeft}</span>
                    )}
                </button>
            </div>

            {/* Lobby */}
            <AnimatePresence>
                {status === 'waiting' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 px-4">
                        <motion.div initial={{ scale: 0.92, y: 16 }} animate={{ scale: 1, y: 0 }} className="w-full max-w-sm rounded-[28px] p-[2px] bg-gradient-to-br from-red-200 via-red-600 to-red-950">
                            <div className="rounded-[26px] bg-[radial-gradient(ellipse_at_top,#7f1d1d,#1a0508_70%)] px-5 pt-5 pb-5 text-center">
                                <svg viewBox="0 0 64 64" className="w-16 h-16 mx-auto drop-shadow-[0_8px_14px_rgba(239,68,68,.5)]">
                                    <defs><radialGradient id="bgBomb" cx="38%" cy="35%" r="65%"><stop offset="0" stopColor="#6b7280" /><stop offset=".5" stopColor="#1f2937" /><stop offset="1" stopColor="#030712" /></radialGradient>
                                        <radialGradient id="bgSpark"><stop offset="0" stopColor="#fffbe6" /><stop offset=".5" stopColor="#fb923c" /><stop offset="1" stopColor="#f97316" stopOpacity="0" /></radialGradient></defs>
                                    <ellipse cx="30" cy="57" rx="17" ry="4" fill="#000" opacity=".35" />
                                    <circle cx="30" cy="36" r="20" fill="url(#bgBomb)" />
                                    <ellipse cx="22" cy="27" rx="7" ry="4" fill="#fff" opacity=".45" transform="rotate(-35 22 27)" />
                                    <rect x="39" y="12" width="10" height="8" rx="2" fill="#9ca3af" transform="rotate(35 44 16)" />
                                    <path d="M47 13 Q52 5 57 8" stroke="#d6b98c" strokeWidth="2.5" fill="none" strokeLinecap="round" />
                                    <circle cx="57" cy="8" r="6" fill="url(#bgSpark)" />
                                </svg>
                                <div className="mt-2 font-display font-extrabold text-2xl">Bomber Grid</div>
                                <div className="text-xs text-red-100/70 font-semibold">Last bomber standing wins</div>
                                <div className="mt-4 text-[10px] uppercase tracking-[0.3em] text-red-200/70 font-bold">Room code</div>
                                <button onClick={copyCode} className="mt-1.5 mx-auto flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-black/35 border border-white/15">
                                    <span className="font-mono font-black text-3xl tracking-[0.28em] text-white">{roomCode}</span>
                                    {copied ? <Check size={20} className="text-emerald-300" /> : <Copy size={18} className="text-red-200" />}
                                </button>
                                <div className="mt-4 flex flex-wrap justify-center gap-2">
                                    {players.map(p => (
                                        <div key={p.id} className="flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-white/10 border border-white/10">
                                            <Avatar p={p} color={colorOf(gs?.colors?.[p.id])} size={24} />
                                            <span className="text-xs font-bold max-w-[90px] truncate">{p.id === myId ? 'You' : p.name}</span>
                                            {p.id === gs?.hostId && <Crown size={12} className="text-yellow-300" />}
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-4 text-[11px] text-white/60 leading-relaxed">Move with the stick · BOMB to drop one · blasts break crates and drop power-ups · don't stand in the cross!</div>
                                {isHost ? (
                                    <button onClick={startGame} className="btn-primary bg-breathe w-full mt-4 text-lg" style={{ background: 'linear-gradient(135deg,#f87171,#dc2626)' }}>
                                        <Bomb size={20} /> Start match
                                    </button>
                                ) : (
                                    <div className="mt-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-sm font-bold text-red-100/80 flex items-center justify-center gap-1">
                                        Waiting for host to start<span className="bg-dot">.</span><span className="bg-dot" style={{ animationDelay: '.15s' }}>.</span><span className="bg-dot" style={{ animationDelay: '.3s' }}>.</span>
                                    </div>
                                )}
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            <AnimatePresence>{howTo && <HowToCard onClose={closeHowTo} />}</AnimatePresence>

            {/* Results */}
            <AnimatePresence>
                {status === 'finished' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 px-4">
                        <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 22 }}
                            className="w-full max-w-sm rounded-[28px] p-[2px] bg-gradient-to-br from-yellow-200 via-red-500 to-red-950">
                            <div className="rounded-[26px] bg-[radial-gradient(ellipse_at_top,#7f1d1d,#1a0508_70%)] px-5 pt-6 pb-5 text-center">
                                <div className="mx-auto w-16 h-16 rounded-2xl grid place-items-center bg-gradient-to-br from-yellow-200 to-amber-500 shadow-[0_10px_28px_-6px_rgba(250,204,21,.7)]">
                                    {iWon ? <Crown size={34} className="text-amber-900" /> : <Bomb size={30} className="text-amber-900" />}
                                </div>
                                <div className="mt-3 font-display font-extrabold text-3xl">{iWon ? 'You won! 🎉' : winnerName ? `${winnerName} wins` : "It's a draw"}</div>
                                <div className="text-sm text-red-100/75 font-semibold">
                                    {amIPlaying && myRank >= 0 ? <>You placed <b className="text-white">#{myRank + 1}</b> of {ranked.length} · <b className="text-white">{my?.kills || 0}</b> K.O.{closeCalls.current ? <> · <span className="text-yellow-200">{closeCalls.current} close calls</span></> : null}</> : iWon ? 'Master of the grid' : 'The smoke has cleared'}
                                </div>
                                <div className="mt-4 rounded-2xl bg-black/30 border border-white/10 divide-y divide-white/5 max-h-[38vh] overflow-y-auto no-scrollbar">
                                    {ranked.map((p, i) => {
                                        const s = ps[p.id] || {};
                                        const col = colorOf(gs?.colors?.[p.id]);
                                        return (
                                            <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 ${p.id === myId ? 'bg-red-400/10' : ''}`}>
                                                <span className="w-5 text-sm font-black text-white/50">{i + 1}</span>
                                                <Avatar p={p} color={col} size={32} />
                                                <span className="flex-1 text-left text-sm font-bold truncate">{p.id === myId ? 'You' : p.name}</span>
                                                {p.id === gs?.winner && <Crown size={15} className="text-yellow-300" />}
                                                <span className="flex items-center gap-1 text-sm font-black tabular-nums"><Skull size={13} className="text-rose-300" />{s.kills || 0}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                                <div className="mt-4 flex gap-2">
                                    <button onClick={leaveRoom} className="min-h-[48px] px-4 rounded-2xl bg-white/10 border border-white/15 font-semibold flex items-center gap-1.5"><HomeIcon size={18} /> Home</button>
                                    {isHost ? (
                                        <button onClick={restartGame} className="btn-primary flex-1" style={{ background: 'linear-gradient(135deg,#f87171,#dc2626)' }}><RotateCcw size={18} /> Play again</button>
                                    ) : (
                                        <div className="flex-1 py-3 rounded-2xl bg-white/5 border border-white/10 text-sm font-bold text-white/70 grid place-items-center">Host can restart…</div>
                                    )}
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
