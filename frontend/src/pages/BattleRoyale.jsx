import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Copy, Check, Crown, RotateCcw, Users, Skull, Timer, Crosshair, Heart, Shield, Zap, Lock, HelpCircle, Home as HomeIcon } from 'lucide-react';
import { AppContext } from '../context/AppContext';
import { playSound, shake } from '../utils/audio';
import VoiceChat from '../components/VoiceChat';
import EmojiOverlay from '../components/EmojiOverlay';
import PortraitAvatar from '../components/Avatar';
import { reportGame } from '../utils/rewards';

// ── Battle Royale ───────────────────────────────────────────────
// Server protocol (unchanged): moveBR {x,y,angle} · shootBR {angle} · startGame · restartGame
// World is 0..100 on both axes. Server ticks every 50ms.
// Smoothness: rivals are drawn from a snapshot buffer (interpolated ~1.4 ticks behind, short extrapolation),
// you are predicted locally; loot / bodies / vignette are cached sprites (no per-frame gradients or shadowBlur).
// Twist (client-only): "Bounty Crown" — the top fragger (2+ kills) wears a gold crown everyone can see;
// taking them out announces BOUNTY CLAIMED. Plus a kill-streak announcer for quick multi-kills.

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
const SEEN_KEY = 'sv_seen_battleroyale';

// ── snapshot interpolation buffer: [{ t, m: { id: { x, y, a, alive } } }] ──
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
        const k = clamp((t - A.t) / (B.t - A.t), 0, 1);
        if (Math.hypot(pb.x - pa.x, pb.y - pa.y) > 12) return k < 0.5 ? pa : pb;
        return { x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, a: lerpAngle(pa.a, pb.a, k), alive: true };
    }
    const p0 = buf[i - 1]?.m[id];
    if (!p0 || t <= A.t) return pa;
    const span = A.t - buf[i - 1].t;
    if (span <= 0 || Math.hypot(pa.x - p0.x, pa.y - p0.y) > 8) return pa;
    const k = Math.min(t - A.t, 90) / span;
    return { x: pa.x + (pa.x - p0.x) * k, y: pa.y + (pa.y - p0.y) * k, a: pa.a, alive: pa.alive };
}

// ── cached sprites ──
const sprites = new Map();
function sprite(key, px, paint) {
    let c = sprites.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = px;
    paint(c.getContext('2d'), px);
    sprites.set(key, c);
    return c;
}
// loot crate incl. glow, world size 5.2 units centred
const lootSprite = (type) => sprite(`loot:${type}`, 112, (g, px) => {
    const info = LOOT[type] || LOOT.health;
    const u = px / 5.2;
    g.setTransform(u, 0, 0, u, px / 2, px / 2);
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 2.6);
    glow.addColorStop(0, info.color + '66'); glow.addColorStop(1, info.color + '00');
    g.fillStyle = glow; g.beginPath(); g.arc(0, 0, 2.6, 0, Math.PI * 2); g.fill();
    const lg = g.createLinearGradient(0, -1.2, 0, 1.2);
    lg.addColorStop(0, mix(info.color, 0.35)); lg.addColorStop(1, mix(info.color, -0.35));
    rr(g, -1.15, -1.15, 2.3, 2.3, 0.55); g.fillStyle = lg; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 0.14; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.3)'; rr(g, -0.95, -1.0, 1.9, 0.75, 0.35); g.fill();
    g.scale(0.82, 0.82); drawLootIcon(g, type);
});
// glossy body disc, world radius 1.55 → sprite covers 3.2 units
const bodySprite = (col) => sprite(`body:${col}`, 72, (g, px) => {
    const R = 1.55, u = px / 3.2;
    g.setTransform(u, 0, 0, u, px / 2, px / 2);
    const bg = g.createRadialGradient(-R * 0.35, -R * 0.45, R * 0.08, 0, 0, R);
    bg.addColorStop(0, mix(col, 0.55)); bg.addColorStop(0.55, col); bg.addColorStop(1, mix(col, -0.45));
    g.fillStyle = bg; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 0.22; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.42)';
    g.beginPath(); g.ellipse(-R * 0.3, -R * 0.48, R * 0.5, R * 0.26, -0.45, 0, Math.PI * 2); g.fill();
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
                className="w-full max-w-[330px] rounded-[28px] p-5 bg-[radial-gradient(ellipse_at_top,#7c2d12,#1c0a04_75%)] border border-orange-200/25 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                <div className="font-display font-extrabold text-2xl text-center">How to play</div>
                <div className="mt-4 space-y-3">
                    {[
                        ['🕹️', 'Move with the left stick. Grab an orange crate to get a gun.'],
                        ['🎯', 'Hold FIRE (aim locks on rivals ahead) or tap the map to shoot there.'],
                        ['👑', 'Stay inside the purple ring. Top fragger wears the Bounty Crown!'],
                    ].map(([e, t]) => (
                        <div key={t} className="flex items-start gap-3 text-[14px] leading-snug text-orange-50/90">
                            <span className="w-9 h-9 shrink-0 rounded-xl bg-white/10 grid place-items-center text-lg">{e}</span>
                            <span className="pt-1.5">{t}</span>
                        </div>
                    ))}
                </div>
                <button onClick={onClose} className="btn-primary w-full mt-5 text-lg" style={{ background: 'linear-gradient(135deg,#fb923c,#ea580c)' }}>Play</button>
            </motion.div>
        </motion.div>
    );
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = (s) => { const t = Math.max(0, Math.floor(s || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const rng = (seed) => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const lerpAngle = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

const LOOT = {
    health: { color: '#ef4444', label: '+25 HP', sound: 'coin' },
    shield: { color: '#3b82f6', label: 'SHIELD', sound: 'coin' },
    speed: { color: '#eab308', label: 'SPEED UP', sound: 'boost' },
    gun: { color: '#f97316', label: 'GUN!', sound: 'coin' },
};

// ── island terrain, painted once ────────────────────────────────
function buildTerrain() {
    const PX = 1700, U = PX / 120;
    const c = document.createElement('canvas');
    c.width = c.height = PX;
    const g = c.getContext('2d');
    g.setTransform(U, 0, 0, U, 10 * U, 10 * U);
    const r = rng(20261128);

    const wg = g.createLinearGradient(-10, -10, 110, 110);
    wg.addColorStop(0, '#0f5f83'); wg.addColorStop(1, '#0a3c5e');
    g.fillStyle = wg; g.fillRect(-10, -10, 120, 120);
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 0.22; g.lineCap = 'round';
    for (let i = 0; i < 140; i++) {
        const x = r() * 120 - 10, y = r() * 120 - 10;
        if (x > -4 && x < 104 && y > -4 && y < 104) continue;
        g.beginPath(); g.arc(x, y, 1.2 + r() * 1.5, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
    }
    // shallows + sand + foam
    rr(g, -6, -6, 112, 112, 16); g.fillStyle = 'rgba(56,189,218,0.35)'; g.fill();
    rr(g, -2.6, -2.6, 105.2, 105.2, 12);
    const sg = g.createLinearGradient(0, -3, 0, 103); sg.addColorStop(0, '#f4e2ac'); sg.addColorStop(1, '#ddc27f');
    g.fillStyle = sg; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 0.45; g.stroke();

    // grass
    g.save();
    rr(g, 0.8, 0.8, 98.4, 98.4, 9); g.clip();
    const gg = g.createRadialGradient(50, 45, 10, 50, 50, 75);
    gg.addColorStop(0, '#5cb35a'); gg.addColorStop(1, '#3d8a42');
    g.fillStyle = gg; g.fillRect(0, 0, 100, 100);
    for (let i = 0; i < 18; i++) { // soft mow bands
        g.fillStyle = i % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.025)';
        g.fillRect(i * 5.6, 0, 5.6, 100);
    }
    for (let i = 0; i < 240; i++) {
        const x = r() * 100, y = r() * 100, rad = 2 + r() * 6;
        const pg = g.createRadialGradient(x, y, 0, x, y, rad);
        const dark = r() < 0.55;
        pg.addColorStop(0, dark ? 'rgba(28,84,36,0.22)' : 'rgba(150,210,110,0.16)');
        pg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = pg; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    // dirt paths
    const path = (pts) => {
        [['rgba(92,64,34,0.55)', 3.2], ['#a78456', 2.4], ['#bf9c6c', 1.3]].forEach(([col, w]) => {
            g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
            g.beginPath(); g.moveTo(pts[0], pts[1]); g.bezierCurveTo(pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]); g.stroke();
        });
    };
    path([0, 28, 30, 18, 62, 70, 100, 60]);
    path([38, 0, 30, 40, 74, 58, 64, 100]);
    // tufts
    g.lineWidth = 0.13; g.lineCap = 'round';
    for (let i = 0; i < 900; i++) {
        const x = r() * 100, y = r() * 100;
        g.strokeStyle = r() < 0.5 ? 'rgba(34,96,40,0.55)' : 'rgba(170,220,120,0.35)';
        g.beginPath(); g.moveTo(x - 0.25, y - 0.45); g.lineTo(x, y); g.lineTo(x + 0.3, y - 0.5); g.stroke();
    }
    // flowers
    for (let i = 0; i < 110; i++) {
        const x = r() * 100, y = r() * 100;
        g.fillStyle = ['#fff7ed', '#fde047', '#f9a8d4', '#c4b5fd'][Math.floor(r() * 4)];
        g.beginPath(); g.arc(x, y, 0.22, 0, Math.PI * 2); g.fill();
    }
    // rocks
    for (let i = 0; i < 24; i++) {
        const x = 4 + r() * 92, y = 4 + r() * 92, s = 0.6 + r() * 0.9;
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(x + 0.25, y + 0.35, s * 1.1, s * 0.8, 0, 0, Math.PI * 2); g.fill();
        const rg = g.createRadialGradient(x - s * 0.3, y - s * 0.4, 0.1, x, y, s * 1.2);
        rg.addColorStop(0, '#e2e8f0'); rg.addColorStop(1, '#64748b');
        g.fillStyle = rg; g.beginPath(); g.ellipse(x, y, s * 1.1, s * 0.82, r(), 0, Math.PI * 2); g.fill();
    }
    // bushes
    for (let i = 0; i < 20; i++) {
        const x = 5 + r() * 90, y = 5 + r() * 90;
        g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(x + 0.4, y + 0.6, 2.1, 1.5, 0, 0, Math.PI * 2); g.fill();
        for (let k = 0; k < 5; k++) {
            const bx = x + (r() - 0.5) * 2.2, by = y + (r() - 0.5) * 1.6, br = 0.8 + r() * 0.6;
            const bg = g.createRadialGradient(bx - br * 0.4, by - br * 0.5, 0.05, bx, by, br);
            bg.addColorStop(0, '#7ccf6a'); bg.addColorStop(1, '#2b6e31');
            g.fillStyle = bg; g.beginPath(); g.arc(bx, by, br, 0, Math.PI * 2); g.fill();
        }
    }
    g.restore();
    return c;
}

function drawLootIcon(g, type) {
    g.fillStyle = '#fff'; g.strokeStyle = '#fff';
    if (type === 'health') {
        g.fillRect(-0.22, -0.65, 0.44, 1.3); g.fillRect(-0.65, -0.22, 1.3, 0.44);
    } else if (type === 'shield') {
        g.beginPath(); g.moveTo(0, -0.72); g.lineTo(0.62, -0.45); g.quadraticCurveTo(0.6, 0.35, 0, 0.75); g.quadraticCurveTo(-0.6, 0.35, -0.62, -0.45); g.closePath(); g.fill();
    } else if (type === 'speed') {
        g.beginPath(); g.moveTo(0.18, -0.78); g.lineTo(-0.5, 0.1); g.lineTo(-0.02, 0.1); g.lineTo(-0.2, 0.78); g.lineTo(0.5, -0.12); g.lineTo(0.02, -0.12); g.closePath(); g.fill();
    } else {
        g.lineWidth = 0.16; g.beginPath(); g.arc(0, 0, 0.5, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.moveTo(0, -0.8); g.lineTo(0, -0.25); g.moveTo(0, 0.25); g.lineTo(0, 0.8); g.moveTo(-0.8, 0); g.lineTo(-0.25, 0); g.moveTo(0.25, 0); g.lineTo(0.8, 0); g.stroke();
        g.beginPath(); g.arc(0, 0, 0.12, 0, Math.PI * 2); g.fill();
    }
}

// gold bounty crown (screen space, s = width in px)
function drawCrown(g, x, y, s) {
    g.save(); g.translate(x, y);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.ellipse(0, s * 0.42, s * 0.7, s * 0.16, 0, 0, Math.PI * 2); g.fill();
    g.beginPath();
    g.moveTo(-s * 0.65, s * 0.35); g.lineTo(-s * 0.75, -s * 0.35); g.lineTo(-s * 0.3, 0); g.lineTo(0, -s * 0.55);
    g.lineTo(s * 0.3, 0); g.lineTo(s * 0.75, -s * 0.35); g.lineTo(s * 0.65, s * 0.35); g.closePath();
    g.fillStyle = '#facc15'; g.fill();
    g.lineWidth = 1.2; g.strokeStyle = '#92400e'; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.65)'; g.fillRect(-s * 0.5, s * 0.08, s * 0.5, s * 0.1);
    g.fillStyle = '#ef4444'; g.beginPath(); g.arc(0, s * 0.15, s * 0.11, 0, Math.PI * 2); g.fill();
    g.restore();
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

// Floating thumb-stick. Writes {x,y} in -1..1 into `out`.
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
                    <div style={{ width: 0, height: 0, marginLeft: -5, marginTop: -4, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderBottom: '6px solid rgba(255,255,255,0.28)' }} />
                </div>
            ))}
            <div ref={knob} className="absolute left-1/2 top-1/2 rounded-full pointer-events-none"
                style={{ width: size * 0.46, height: size * 0.46, marginLeft: -size * 0.23, marginTop: -size * 0.23, background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,0.75), rgba(255,255,255,0) 38%), linear-gradient(160deg, ${mix(accent, 0.3)}, ${accent} 55%, ${mix(accent, -0.45)})`, boxShadow: `0 8px 18px -6px rgba(0,0,0,.8), inset 0 -4px 8px rgba(0,0,0,.25), 0 0 0 2px rgba(255,255,255,.35)` }} />
        </div>
    );
}

export default function BattleRoyale() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const vp = useViewport();
    const size = Math.max(240, Math.floor(Math.min(vp.w - 24, vp.h - 318, 620)));
    const joySize = Math.round(clamp(vp.w * 0.34, 112, 140));

    const gs = gameState && (!gameState.gameType || gameState.gameType === 'battleroyale') ? gameState : null;
    const status = gs?.status || 'waiting';
    const players = gs?.players || [];
    const ps = gs?.playersState || {};
    const myId = user?.id;
    const my = ps[myId];
    const isHost = gs?.hostId === myId;
    const amIPlaying = players.some(p => p.id === myId);
    const aliveCount = players.filter(p => ps[p.id]?.isAlive).length;
    const hasGun = my?.weapon === 'gun';
    const zone = gs?.zone || { cx: 50, cy: 50, radius: 100 };
    const outside = my?.isAlive && Math.hypot(my.x - zone.cx, my.y - zone.cy) > zone.radius;

    const canvasRef = useRef(null);
    const sizeRef = useRef(size); sizeRef.current = size;
    const S = useRef({ gs: null, at: 0 });
    const me = useRef({ x: 50, y: 50, a: 0, ready: false, lastEmit: 0, lastSent: null, lastMoveAt: 0, recoilAt: 0 });
    const disp = useRef({});
    const fx = useRef({ floats: [], sparks: [], deaths: {} });
    const cam = useRef({ x: 50, y: 50, span: 108 });
    const joy = useRef({ x: 0, y: 0, on: false });
    const keys = useRef({});
    const fireHeld = useRef(false);
    const lastShot = useRef(0);
    const lastNoGun = useRef(0);
    const seen = useRef({ hist: new Set(), bullets: new Set(), init: false, prevStatus: null, lastShotSnd: 0 });
    const live = useRef({});
    live.current = { socket, roomCode, myId, status };

    const [feed, setFeed] = useState([]);
    const [toast, setToast] = useState(null);
    const [copied, setCopied] = useState(false);
    const [howTo, setHowTo] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const [announce, setAnnounce] = useState(null);
    const snaps = useRef([]);
    const tickMs = useRef(50);
    const lastSnapAt = useRef(0);
    const bounty = useRef(null);            // current Bounty Crown holder
    const streak = useRef({ n: 0, at: 0 });
    const reported = useRef(false);
    const closeHowTo = () => { setHowTo(false); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ } };

    // raw snapshots straight from the socket (accurate arrival times for interpolation)
    useEffect(() => {
        if (!socket) return;
        const on = (st) => {
            if (!st || st.gameType !== 'battleroyale') return;
            const t = performance.now();
            const buf = snaps.current;
            const m = {};
            for (const [id, p] of Object.entries(st.playersState || {})) m[id] = { x: p.x, y: p.y, a: p.angle || 0, alive: p.isAlive };
            const last = buf[buf.length - 1];
            if (last) { const d = t - last.t; if (d > 10 && d < 300) tickMs.current += (d - tickMs.current) * 0.1; }
            buf.push({ t, m });
            if (buf.length > 16) buf.shift();
            lastSnapAt.current = t;
        };
        socket.on('gameStateUpdate', on);
        return () => socket.off('gameStateUpdate', on);
    }, [socket]);

    useEffect(() => { if (!announce) return; const id = setTimeout(() => setAnnounce(null), 1500); return () => clearTimeout(id); }, [announce]);

    const say = useCallback((text) => {
        setToast({ text, id: Date.now() });
        setTimeout(() => setToast(t => (t && Date.now() - t.id >= 1500 ? null : t)), 1600);
    }, []);

    const addFloat = (x, y, text, color, big = false) => fx.current.floats.push({ x, y, text, color, big, t: performance.now() });
    const burst = (x, y, color, n = 14) => {
        const now = performance.now();
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, s = 6 + Math.random() * 10;
            fx.current.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: now, life: 450 + Math.random() * 300, color });
        }
    };

    // ── diff every server snapshot → sounds, floats, kill feed ──
    useEffect(() => {
        if (!gs) return;
        const prev = S.current.gs;
        const now = performance.now();
        S.current = { gs, at: now };
        const sn = seen.current;
        const nameOf = (id) => (id === myId ? 'You' : players.find(p => p.id === id)?.name || 'Player');

        if (sn.prevStatus !== gs.status) {
            if (gs.status === 'finished' && sn.prevStatus && !reported.current) {
                reported.current = true;
                const won = gs.winner && gs.winner === myId;
                if (amIPlaying) reportGame(won ? 'win' : 'lose', { bonus: Math.min(40, (gs.playersState?.[myId]?.kills || 0) * 10) });
                if (won) playSound('win'); else if (amIPlaying) playSound('lose');
            }
            if (gs.status === 'playing' && sn.prevStatus && sn.prevStatus !== 'playing') {
                me.current.ready = false; disp.current = {}; fx.current.deaths = {}; fx.current.floats = [];
                reported.current = false; bounty.current = null; streak.current = { n: 0, at: 0 };
                playSound('turn');
            }
            sn.prevStatus = gs.status;
        }

        const hist = gs.history || [];
        const fresh = hist.filter(h => !sn.hist.has(h.id));
        fresh.forEach(h => sn.hist.add(h.id));
        const bullets = gs.bullets || [];
        const newBullets = bullets.filter(b => !sn.bullets.has(b.id));
        sn.bullets = new Set(bullets.map(b => b.id));

        const m = me.current;
        const mine = gs.playersState?.[myId];
        if (mine) {
            const far = Math.hypot(mine.x - m.x, mine.y - m.y) > 8 && now - m.lastMoveAt > 400;
            const revived = mine.isAlive && prev && !prev.playersState?.[myId]?.isAlive;
            if (!m.ready || far || revived) { m.x = mine.x; m.y = mine.y; m.a = mine.angle || 0; m.ready = true; }
        }

        if (!sn.init) { sn.init = true; return; }

        const pps = prev?.playersState || {};
        for (const [id, st] of Object.entries(gs.playersState || {})) {
            const o = pps[id];
            if (!o) continue;
            const isMe = id === myId;
            const px = isMe ? m.x : st.x, py = isMe ? m.y : st.y;
            if (o.isAlive && st.isAlive) {
                const dmg = o.hp - st.hp;
                const blocked = o.shield && !st.shield && dmg <= 0;
                if (dmg > 0 || blocked) {
                    const d = disp.current[id]; if (d) d.hitAt = now;
                    addFloat(px, py - 2.6, blocked ? 'BLOCKED' : `-${dmg}`, blocked ? '#93c5fd' : isMe ? '#fca5a5' : '#fde68a');
                    if (isMe) { playSound('hit', { shakeScreen: false }); shake('soft'); }
                    else if ((dmg === 25 || blocked) && Math.hypot(st.x - m.x, st.y - m.y) < 30) playSound('hit', { haptic: false, shakeScreen: false });
                }
            }
            if (o.isAlive && !st.isAlive) {
                fx.current.deaths[id] = { x: px, y: py, color: colorOf(gs.colors?.[id]) };
                burst(px, py, colorOf(gs.colors?.[id]), 22);
                if (isMe) { playSound('explode', { shakeScreen: false }); shake('hard'); }
            }
        }

        fresh.forEach(h => {
            if (h.type === 'kill' || h.type === 'zone_death') {
                const entry = { id: h.id, type: h.type, killer: h.type === 'kill' ? nameOf(h.killer) : null, victim: nameOf(h.victim), mine: h.killer === myId || h.victim === myId, kc: colorOf(gs.colors?.[h.killer]), vc: colorOf(gs.colors?.[h.victim]) };
                setFeed(f => [...f.slice(-2), entry]);
                setTimeout(() => setFeed(f => f.filter(x => x.id !== h.id)), 4500);
                if (h.type === 'kill' && h.killer === myId && h.victim !== myId) {
                    playSound('clear', { shakeScreen: false });
                    addFloat(m.x, m.y - 4, 'ELIMINATED!', '#fdba74', true);
                    const sk = streak.current;
                    sk.n = now - sk.at < 7000 ? sk.n + 1 : 1; sk.at = now;
                    const names = { 2: 'DOUBLE TAKE!', 3: 'TRIPLE THREAT!', 4: 'RAMPAGE!', 5: 'UNTOUCHABLE!' };
                    if (sk.n >= 2) { setAnnounce({ id: h.id, text: names[Math.min(5, sk.n)], sub: `${sk.n} quick eliminations`, gold: false }); playSound('combo', { shakeScreen: false }); }
                }
                if (h.type === 'kill' && bounty.current && h.victim === bounty.current && h.killer !== h.victim) {
                    setAnnounce({ id: `${h.id}b`, text: 'BOUNTY CLAIMED!', sub: `${nameOf(h.killer)} toppled ${nameOf(h.victim) === 'You' ? 'you' : nameOf(h.victim)}`, gold: true });
                    if (h.killer === myId) playSound('coin', { shakeScreen: false });
                }
            }
            if (h.type === 'pickup' && h.player === myId) {
                const info = LOOT[h.item] || LOOT.health;
                playSound(info.sound, { shakeScreen: false });
                addFloat(m.x, m.y - 3, info.label, mix(info.color, 0.35));
                burst(m.x, m.y, info.color, 10);
            }
        });

        // Bounty Crown: unique top fragger with 2+ kills who is still alive
        {
            let best = null, bk = 1, tie = false;
            for (const [id, st] of Object.entries(gs.playersState || {})) {
                if (!st.isAlive) continue;
                const k = st.kills || 0;
                if (k > bk) { bk = k; best = id; tie = false; } else if (k === bk && k > 1) tie = true;
            }
            const cur = bounty.current, cs = cur && gs.playersState?.[cur];
            const nb = tie ? (cs?.isAlive && (cs.kills || 0) === bk ? cur : null) : best;
            if (nb && nb !== cur && gs.status === 'playing') {
                const bs = gs.playersState[nb];
                addFloat(nb === myId ? m.x : bs.x, (nb === myId ? m.y : bs.y) - 4.5, nb === myId ? 'YOU WEAR THE CROWN' : 'NEW BOUNTY', '#fde047', true);
            }
            bounty.current = nb;
        }

        const near = newBullets.filter(b => b.ownerId !== myId && Math.hypot(b.x - m.x, b.y - m.y) < 32);
        if (near.length && now - sn.lastShotSnd > 90) { sn.lastShotSnd = now; playSound('shoot', { haptic: false, shakeScreen: false }); }
        newBullets.forEach(b => { const d = disp.current[b.ownerId]; if (d) d.flashAt = now; });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gs]);

    // ── shooting ────────────────────────────────────────────────
    const fire = useCallback((now, angle) => {
        const L = live.current;
        const st = S.current.gs;
        const mine = st?.playersState?.[L.myId];
        if (L.status !== 'playing' || !mine?.isAlive) return;
        if (mine.weapon !== 'gun') {
            if (now - lastNoGun.current > 1800) { lastNoGun.current = now; say('Grab an orange gun crate to shoot'); }
            return;
        }
        const m = me.current;
        let a = angle;
        if (a === undefined) {
            // gentle aim assist: nearest rival in front of you
            let best = null, bestD = 34;
            for (const [id, s] of Object.entries(st.playersState || {})) {
                if (id === L.myId || !s.isAlive) continue;
                const d = Math.hypot(s.x - m.x, s.y - m.y);
                let diff = Math.atan2(s.y - m.y, s.x - m.x) - m.a;
                while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
                if (d < bestD && Math.abs(diff) < 0.85) { bestD = d; best = Math.atan2(s.y - m.y, s.x - m.x); }
            }
            a = best ?? m.a;
        }
        m.a = a; m.recoilAt = now; lastShot.current = now;
        L.socket?.emit('shootBR', { roomCode: L.roomCode, userId: L.myId, angle: a });
        L.socket?.emit('moveBR', { roomCode: L.roomCode, userId: L.myId, x: m.x, y: m.y, angle: a });
        const d = disp.current[L.myId]; if (d) d.flashAt = now;
        playSound('shoot', { shakeScreen: false });
    }, [say]);

    // keyboard
    useEffect(() => {
        const down = (e) => {
            const k = e.key.toLowerCase();
            if (k === ' ') { e.preventDefault(); if (!e.repeat) { fireHeld.current = true; fire(performance.now()); } return; }
            keys.current[k] = true;
        };
        const up = (e) => {
            const k = e.key.toLowerCase();
            if (k === ' ') fireHeld.current = false;
            keys.current[k] = false;
        };
        const blur = () => { keys.current = {}; fireHeld.current = false; };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        window.addEventListener('blur', blur);
        return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
    }, [fire]);

    // canvas backing store follows the arena size
    useEffect(() => {
        const cv = canvasRef.current; if (!cv) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
    }, [size]);

    // ── game loop: local movement + rendering ───────────────────
    useEffect(() => {
        const terrain = buildTerrain();
        let raf, last = performance.now();

        const step = (now, dt) => {
            const L = live.current, m = me.current;
            const mine = S.current.gs?.playersState?.[L.myId];
            if (L.status !== 'playing' || !mine?.isAlive || !m.ready) return;
            let mx = joy.current.x, my = joy.current.y;
            const k = keys.current;
            if (k.arrowup || k.w) my -= 1;
            if (k.arrowdown || k.s) my += 1;
            if (k.arrowleft || k.a) mx -= 1;
            if (k.arrowright || k.d) mx += 1;
            const mag = Math.hypot(mx, my);
            if (mag > 0.14) {
                const n = Math.min(1, mag), ux = mx / mag, uy = my / mag;
                const spd = 10 * (mine.speed || 1) * n;
                m.x = clamp(m.x + ux * spd * dt, 0, 100);
                m.y = clamp(m.y + uy * spd * dt, 0, 100);
                if (now - m.recoilAt > 260) m.a = Math.atan2(uy, ux);
                m.lastMoveAt = now;
            }
            if (now - m.lastEmit >= 50) {
                const s = m.lastSent;
                if (!s || Math.abs(s.x - m.x) > 0.01 || Math.abs(s.y - m.y) > 0.01 || Math.abs(s.a - m.a) > 0.02) {
                    L.socket?.emit('moveBR', { roomCode: L.roomCode, userId: L.myId, x: m.x, y: m.y, angle: m.a });
                    m.lastSent = { x: m.x, y: m.y, a: m.a };
                    m.lastEmit = now;
                }
            }
            if (fireHeld.current && now - lastShot.current > 240) fire(now);
        };

        const drawPlayer = (g, d, s, col, isMe, now) => {
            const R = 1.55;
            g.save(); g.translate(d.x, d.y);
            g.fillStyle = 'rgba(0,0,0,0.3)';
            g.beginPath(); g.ellipse(0.35, 0.65, R * 1.05, R * 0.78, 0, 0, Math.PI * 2); g.fill();
            if (isMe) {
                const pr = R + 0.85 + Math.sin(now / 320) * 0.15;
                g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 0.2;
                g.beginPath(); g.arc(0, 0, pr, 0, Math.PI * 2); g.stroke();
            }
            if (s.speed > 1) {
                g.strokeStyle = 'rgba(253,224,71,0.55)'; g.lineWidth = 0.18; g.lineCap = 'round';
                for (let i = -1; i <= 1; i++) {
                    const bx = -Math.cos(d.a), by = -Math.sin(d.a), sx = -by * i * 0.75, sy = bx * i * 0.75;
                    g.beginPath(); g.moveTo(bx * (R + 0.3) + sx, by * (R + 0.3) + sy); g.lineTo(bx * (R + 1.5 - Math.abs(i) * 0.4) + sx, by * (R + 1.5 - Math.abs(i) * 0.4) + sy); g.stroke();
                }
            }
            g.save(); g.rotate(d.a);
            if (s.weapon === 'gun') {
                const rec = now - (d.flashAt || 0) < 90 ? 0.35 : 0;
                g.fillStyle = '#111827'; rr(g, R * 0.45 - rec, -0.33, 2.0, 0.66, 0.18); g.fill();
                g.fillStyle = '#4b5563'; rr(g, R * 0.45 - rec, -0.33, 2.0, 0.22, 0.1); g.fill();
                if (now - (d.flashAt || 0) < 80) {
                    const tx = R * 0.45 + 2.15 - rec;
                    const fg = g.createRadialGradient(tx, 0, 0, tx, 0, 1.1);
                    fg.addColorStop(0, 'rgba(255,250,220,0.95)'); fg.addColorStop(0.5, 'rgba(255,170,60,0.6)'); fg.addColorStop(1, 'rgba(255,120,0,0)');
                    g.fillStyle = fg; g.beginPath(); g.arc(tx, 0, 1.1, 0, Math.PI * 2); g.fill();
                }
            } else {
                g.fillStyle = 'rgba(255,255,255,0.92)';
                g.beginPath(); g.moveTo(R + 0.95, 0); g.lineTo(R + 0.2, -0.55); g.lineTo(R + 0.2, 0.55); g.closePath(); g.fill();
            }
            g.restore();
            const hit = now - (d.hitAt || 0);
            const pop = hit < 160 ? 1 + 0.12 * Math.sin((hit / 160) * Math.PI) : 1; // squash-pop on hit
            g.drawImage(bodySprite(col), -1.6 * pop, -1.6 * pop, 3.2 * pop, 3.2 * pop);
            if (hit < 240) { g.fillStyle = `rgba(255,70,70,${0.45 * (1 - hit / 240)})`; g.beginPath(); g.arc(0, 0, R * pop, 0, Math.PI * 2); g.fill(); }
            if (s.shield) {
                g.fillStyle = 'rgba(96,165,250,0.14)'; g.strokeStyle = 'rgba(165,205,255,0.9)'; g.lineWidth = 0.16;
                g.beginPath(); g.arc(0, 0, R + 0.62, 0, Math.PI * 2); g.fill(); g.stroke();
                g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 0.22;
                const sa = now / 500; g.beginPath(); g.arc(0, 0, R + 0.62, sa, sa + 0.9); g.stroke();
            }
            g.restore();
        };

        let vig = null, vigW = 0;
        const draw = (now, dt) => {
            const cv = canvasRef.current; if (!cv) return;
            const g = cv.getContext('2d');
            const W = sizeRef.current, dpr = cv.width / W;
            const st = S.current.gs, L = live.current, m = me.current;
            const mine = st?.playersState?.[L.myId];
            const following = L.status === 'playing' && mine?.isAlive && m.ready;
            const c = cam.current;

            const tSpan = following ? 46 : 108, tx = following ? m.x : 50, ty = following ? m.y : 50;
            const kz = 1 - Math.exp(-dt * 5), kf = 1 - Math.exp(-dt * (following ? 14 : 5));
            c.span += (tSpan - c.span) * kz; c.x += (tx - c.x) * kf; c.y += (ty - c.y) * kf;
            const half = c.span / 2, lo = half - 8, hi = 108 - half;
            if (lo < hi) { c.x = clamp(c.x, lo, hi); c.y = clamp(c.y, lo, hi); } else { c.x = 50; c.y = 50; }
            const sc = W / c.span;
            const toS = (x, y) => [(x - c.x) * sc + W / 2, (y - c.y) * sc + W / 2];

            g.setTransform(dpr, 0, 0, dpr, 0, 0);
            g.fillStyle = '#0a3c5e'; g.fillRect(0, 0, W, W);
            g.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (W / 2 - c.x * sc), dpr * (W / 2 - c.y * sc));
            g.drawImage(terrain, -10, -10, 120, 120);

            // death markers
            for (const dd of Object.values(fx.current.deaths)) {
                g.save(); g.translate(dd.x, dd.y); g.globalAlpha = 0.75;
                g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(0.2, 0.4, 1.2, 0.7, 0, 0, Math.PI * 2); g.fill();
                g.strokeStyle = dd.color; g.lineWidth = 0.45; g.lineCap = 'round';
                g.beginPath(); g.moveTo(-0.7, -0.7); g.lineTo(0.7, 0.7); g.moveTo(0.7, -0.7); g.lineTo(-0.7, 0.7); g.stroke();
                g.restore();
            }

            // loot
            g.fillStyle = 'rgba(0,0,0,0.3)';
            for (const l of st?.loot || []) {
                const bob = Math.sin(now / 380 + (l.id || 0)) * 0.22;
                g.beginPath(); g.ellipse(l.x + 0.2, l.y + 1.15, 1.15 - bob * 0.4, 0.45, 0, 0, Math.PI * 2); g.fill();
                g.drawImage(lootSprite(l.type), l.x - 2.6, l.y - 2.8 + bob, 5.2, 5.2);
            }

            // zone / storm
            const since = Math.min(80, now - (lastSnapAt.current || S.current.at));
            const z = st?.zone || { cx: 50, cy: 50, radius: 100 };
            const zr = Math.max(0.01, z.radius - (L.status === 'playing' ? (since / 1000) * 1 : 0));
            g.save();
            g.beginPath(); g.rect(-30, -30, 160, 160); g.arc(z.cx, z.cy, zr, 0, Math.PI * 2, true);
            g.fillStyle = 'rgba(109,40,217,0.30)'; g.fill('evenodd');
            g.clip('evenodd');
            g.strokeStyle = 'rgba(216,180,254,0.10)'; g.lineWidth = 1.2;
            const off = (now / 120) % 6;
            for (let i = -30; i < 160; i += 6) { g.beginPath(); g.moveTo(i + off - 30, -30); g.lineTo(i + off + 130, 130); g.stroke(); }
            g.restore();
            g.save();
            g.beginPath(); g.arc(z.cx, z.cy, zr, 0, Math.PI * 2);
            g.strokeStyle = 'rgba(192,132,252,0.28)'; g.lineWidth = 2.2; g.stroke();
            g.strokeStyle = 'rgba(221,190,255,0.95)'; g.lineWidth = 0.7; g.stroke();
            g.setLineDash([1.6, 1.6]); g.lineDashOffset = -now / 160;
            g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 0.22;
            g.beginPath(); g.arc(z.cx, z.cy, Math.max(0.01, zr - 0.9), 0, Math.PI * 2); g.stroke();
            g.restore();

            // bullets with tracers (extrapolated between ticks)
            const tk = since / 50;
            g.lineCap = 'round';
            for (const b of st?.bullets || []) {
                const x = b.x + b.vx * tk, y = b.y + b.vy * tk;
                const sx = x - b.vx * 2.4, sy = y - b.vy * 2.4;
                g.strokeStyle = 'rgba(255,160,50,0.35)'; g.lineWidth = 0.55;
                g.beginPath(); g.moveTo(sx, sy); g.lineTo(x, y); g.stroke();
                g.strokeStyle = 'rgba(255,225,140,0.95)'; g.lineWidth = 0.4;
                g.beginPath(); g.moveTo((sx + x) / 2, (sy + y) / 2); g.lineTo(x, y); g.stroke();
                g.fillStyle = 'rgba(255,170,60,0.35)'; g.beginPath(); g.arc(x, y, 0.9, 0, Math.PI * 2); g.fill();
                g.fillStyle = '#fffbe6'; g.beginPath(); g.arc(x, y, 0.36, 0, Math.PI * 2); g.fill();
            }

            // players (me on top)
            const list = (st?.players || []).filter(p => st.playersState?.[p.id]?.isAlive)
                .sort((a, b) => (a.id === L.myId) - (b.id === L.myId));
            const k = 1 - Math.exp(-dt * 28);
            const renderT = now - Math.min(160, tickMs.current * 1.4 + 10);
            const labels = [];
            for (const p of list) {
                const s = st.playersState[p.id];
                const isMe = p.id === L.myId;
                let d = disp.current[p.id];
                if (!d) d = disp.current[p.id] = { x: s.x, y: s.y, a: s.angle || 0 };
                if (isMe && m.ready) { d.x = m.x; d.y = m.y; d.a = m.a; }
                else {
                    const tgt = sampleSnap(snaps.current, p.id, renderT) || { x: s.x, y: s.y, a: s.angle || 0 };
                    if (Math.hypot(tgt.x - d.x, tgt.y - d.y) > 15) { d.x = tgt.x; d.y = tgt.y; d.a = tgt.a; }
                    else { d.x += (tgt.x - d.x) * k; d.y += (tgt.y - d.y) * k; d.a = lerpAngle(d.a, tgt.a, k); }
                }
                const col = colorOf(st.colors?.[p.id]);
                drawPlayer(g, d, s, col, isMe, now);
                labels.push({ p, s, d, isMe, col });
            }

            // zone arrow when outside
            if (following && Math.hypot(m.x - z.cx, m.y - z.cy) > zr) {
                const a = Math.atan2(z.cy - m.y, z.cx - m.x);
                g.save(); g.translate(m.x + Math.cos(a) * 4.2, m.y + Math.sin(a) * 4.2); g.rotate(a);
                g.globalAlpha = 0.65 + Math.sin(now / 200) * 0.25;
                g.fillStyle = '#e9d5ff';
                g.beginPath(); g.moveTo(1.1, 0); g.lineTo(-0.6, -0.8); g.lineTo(-0.2, 0); g.lineTo(-0.6, 0.8); g.closePath(); g.fill();
                g.restore();
            }

            // sparks
            const sp = fx.current.sparks;
            for (let i = sp.length - 1; i >= 0; i--) {
                const p = sp[i], age = now - p.t;
                if (age > p.life) { sp.splice(i, 1); continue; }
                const f = age / 1000, damp = 1 - age / p.life;
                const x = p.x + p.vx * f * (1 - f), y = p.y + p.vy * f * (1 - f);
                g.globalAlpha = damp; g.fillStyle = p.color;
                g.beginPath(); g.arc(x, y, 0.35 * damp + 0.1, 0, Math.PI * 2); g.fill();
            }
            g.globalAlpha = 1;

            // ── screen-space pass: letters, HP bars, names, floats ──
            g.setTransform(dpr, 0, 0, dpr, 0, 0);
            g.textAlign = 'center'; g.textBaseline = 'middle';
            for (const { p, s, d, isMe, col } of labels) {
                const [sx, sy] = toS(d.x, d.y);
                if (sx < -40 || sy < -40 || sx > W + 40 || sy > W + 40) continue;
                const R = 1.55 * sc;
                g.font = `800 ${Math.max(9, Math.round(R * 1.05))}px Outfit, system-ui, sans-serif`;
                g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillText(initialOf(p), sx + 0.5, sy + 1.2);
                g.fillStyle = '#fff'; g.fillText(initialOf(p), sx, sy + 0.5);
                const bw = Math.max(30, R * 2.5), by = sy - R - (s.shield ? 0.62 * sc : 0) - 9;
                rr(g, sx - bw / 2 - 1, by - 3, bw + 2, 6, 3); g.fillStyle = 'rgba(8,10,20,0.7)'; g.fill();
                const hp = clamp(s.hp, 0, 100) / 100;
                if (hp > 0) {
                    rr(g, sx - bw / 2, by - 2, Math.max(4, bw * hp), 4, 2); g.fillStyle = hp > 0.6 ? '#22c55e' : hp > 0.3 ? '#eab308' : '#ef4444'; g.fill();
                    rr(g, sx - bw / 2 + 1, by - 2, Math.max(2, bw * hp - 2), 1.5, 0.75); g.fillStyle = 'rgba(255,255,255,0.45)'; g.fill();
                }
                if (p.id === bounty.current) drawCrown(g, sx, by - (isMe ? 12 : 23), 9 + Math.sin(now / 240) * 0.8);
                if (!isMe) {
                    g.font = '700 10px Outfit, system-ui, sans-serif';
                    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.6)';
                    const name = p.name.length > 10 ? p.name.slice(0, 9) + '…' : p.name;
                    g.strokeText(name, sx, by - 10); g.fillStyle = mix(col, 0.65); g.fillText(name, sx, by - 10);
                }
            }
            const fl = fx.current.floats;
            for (let i = fl.length - 1; i >= 0; i--) {
                const f = fl[i], age = now - f.t, life = f.big ? 1300 : 950;
                if (age > life) { fl.splice(i, 1); continue; }
                const [sx, sy] = toS(f.x, f.y);
                const e = age / life;
                g.globalAlpha = e < 0.75 ? 1 : 1 - (e - 0.75) / 0.25;
                const pop = e < 0.12 ? 0.7 + (e / 0.12) * 0.3 : 1;
                g.font = `900 ${Math.round((f.big ? 17 : 13) * pop)}px Outfit, system-ui, sans-serif`;
                g.lineWidth = 3.5; g.strokeStyle = 'rgba(0,0,0,0.55)';
                g.strokeText(f.text, sx, sy - e * 22); g.fillStyle = f.color; g.fillText(f.text, sx, sy - e * 22);
            }
            g.globalAlpha = 1;

            // minimap
            if (c.span < 80 && st) {
                const ms = Math.round(W * 0.2), mx0 = W - ms - 8, my0 = 8, u = (ms - 8) / 100;
                rr(g, mx0, my0, ms, ms, 10); g.fillStyle = 'rgba(6,12,24,0.62)'; g.fill();
                g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1; g.stroke();
                g.save(); rr(g, mx0 + 4, my0 + 4, ms - 8, ms - 8, 6); g.clip();
                g.fillStyle = '#3f8f4a'; g.fillRect(mx0 + 4, my0 + 4, ms - 8, ms - 8);
                g.strokeStyle = '#d8b4fe'; g.lineWidth = 1.3;
                g.beginPath(); g.arc(mx0 + 4 + z.cx * u, my0 + 4 + z.cy * u, zr * u, 0, Math.PI * 2); g.stroke();
                g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1;
                g.strokeRect(mx0 + 4 + (c.x - half) * u, my0 + 4 + (c.y - half) * u, c.span * u, c.span * u);
                for (const { p, d, isMe, col } of labels) {
                    g.fillStyle = isMe ? '#fff' : col;
                    g.beginPath(); g.arc(mx0 + 4 + d.x * u, my0 + 4 + d.y * u, isMe ? 2.6 : 2, 0, Math.PI * 2); g.fill();
                    if (isMe) { g.strokeStyle = col; g.lineWidth = 1.2; g.stroke(); }
                    void p;
                }
                g.restore();
            }

            // vignette
            if (!vig || vigW !== W) {
                vigW = W; vig = document.createElement('canvas'); vig.width = vig.height = Math.max(1, Math.round(W));
                const vgc = vig.getContext('2d');
                const vg = vgc.createRadialGradient(W / 2, W / 2, W * 0.35, W / 2, W / 2, W * 0.75);
                vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.38)');
                vgc.fillStyle = vg; vgc.fillRect(0, 0, W, W);
            }
            g.drawImage(vig, 0, 0, W, W);
        };

        const loop = (now) => {
            raf = requestAnimationFrame(loop);
            const dt = Math.min(0.05, (now - last) / 1000); last = now;
            step(now, dt);
            draw(now, dt);
        };
        raf = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(raf);
    }, [fire]);

    const onArenaPointer = (e) => {
        if (status !== 'playing' || !my?.isAlive) return;
        const r = e.currentTarget.getBoundingClientRect();
        const c = cam.current, sc = size / c.span;
        const wx = c.x + (e.clientX - r.left - size / 2) / sc, wy = c.y + (e.clientY - r.top - size / 2) / sc;
        fire(performance.now(), Math.atan2(wy - me.current.y, wx - me.current.x));
    };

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

    const firePress = (e) => { e.preventDefault(); fireHeld.current = true; fire(performance.now()); };
    const fireRelease = () => { fireHeld.current = false; };

    const ranked = [...players].sort((a, b) => {
        const sa = ps[a.id] || {}, sb = ps[b.id] || {};
        if (a.id === gs?.winner) return -1; if (b.id === gs?.winner) return 1;
        return (sb.isAlive ? 1 : 0) - (sa.isAlive ? 1 : 0) || (sb.kills || 0) - (sa.kills || 0);
    });
    const myRank = ranked.findIndex(p => p.id === myId);
    const winnerName = players.find(p => p.id === gs?.winner)?.name;
    const iWon = gs?.winner && gs.winner === myId;

    const statusText = status === 'waiting' ? 'Waiting for the match to start'
        : status === 'finished' ? 'Match over'
            : !amIPlaying ? 'Spectating'
                : !my?.isAlive ? 'Eliminated — watching the survivors'
                    : outside ? 'Outside the safe zone! Follow the arrow'
                        : !hasGun ? 'Find an orange gun crate, then press FIRE'
                            : players.length < 2 ? `Share code ${roomCode} so friends can drop in`
                                : 'Hold FIRE — aim locks onto rivals in front';

    const hp = clamp(my?.hp ?? 0, 0, 100);

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden select-none text-white bg-[radial-gradient(ellipse_at_top,#9a3412_0%,#431407_42%,#140703_100%)]" style={{ touchAction: 'none' }}>
            <style>{`
                @keyframes br-breathe { 0%,100% { box-shadow: 0 10px 28px -8px rgba(249,115,22,.75), 0 0 0 0 rgba(251,146,60,.45); } 50% { box-shadow: 0 10px 28px -8px rgba(249,115,22,.95), 0 0 0 8px rgba(251,146,60,0); } }
                .br-breathe { animation: br-breathe 2.2s ease-in-out infinite; }
                @keyframes br-dot { 0%,80%,100% { opacity:.25; transform: translateY(0); } 40% { opacity:1; transform: translateY(-3px); } }
                .br-dot { animation: br-dot 1.2s ease-in-out infinite; }
            `}</style>
            <EmojiOverlay />

            {/* Header */}
            <header className="w-full max-w-xl mx-auto flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">Battle Royale</div>
                    <button onClick={copyCode} className="mt-1 flex items-center gap-1.5 text-xs text-orange-200/90 font-mono tracking-[0.25em]">
                        {roomCode} {copied ? <Check size={12} className="text-emerald-300" /> : <Copy size={11} className="opacity-70" />}
                    </button>
                </div>
                <button onClick={() => setHowTo(true)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
                <VoiceChat />
            </header>

            {/* HUD row */}
            <div className="mx-auto flex items-center gap-2 mb-2 shrink-0" style={{ width: size + 6 }}>
                <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-display font-extrabold text-base tabular-nums ${status === 'playing' && (gs?.timeLeft ?? 99) <= 10 ? 'bg-red-500/20 border-red-400/40 text-red-200' : 'bg-black/30 border-white/10'}`}>
                    <Timer size={15} className="text-orange-300" />{fmtTime(gs?.timeLeft ?? 90)}
                </div>
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/30 border border-white/10 text-sm font-bold">
                    <Users size={15} className="text-sky-300" />{aliveCount}<span className="text-white/45 font-semibold">alive</span>
                </div>
                <div className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/30 border border-white/10 text-sm font-bold">
                    <Skull size={15} className="text-rose-300" />{my?.kills || 0}<span className="text-white/45 font-semibold">kills</span>
                </div>
            </div>

            {/* Arena */}
            <div className="relative mx-auto shrink-0 rounded-[22px] p-[3px] shadow-[0_22px_50px_-14px_rgba(0,0,0,0.9)]" style={{ background: 'linear-gradient(155deg,#fed7aa,#ea580c 40%,#7c2d12 75%,#fdba74)' }}>
                <div className="relative rounded-[19px] overflow-hidden" style={{ width: size, height: size }}>
                    <canvas ref={canvasRef} onPointerDown={onArenaPointer} className="block" style={{ width: size, height: size, touchAction: 'none' }} />

                    {/* kill feed */}
                    <div className="absolute left-2 top-2 flex flex-col gap-1 pointer-events-none" style={{ maxWidth: size * 0.72 }}>
                        <AnimatePresence initial={false}>
                            {feed.map(f => (
                                <motion.div key={f.id} layout initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }}
                                    className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-bold truncate ${f.mine ? 'bg-orange-500/35 border border-orange-300/40' : 'bg-black/45 border border-white/10'}`}>
                                    {f.type === 'kill' ? (
                                        <>
                                            <span className="truncate max-w-[80px]" style={{ color: mix(f.kc, 0.55) }}>{f.killer}</span>
                                            <Crosshair size={11} className="text-orange-200 shrink-0" />
                                            <span className="truncate max-w-[80px]" style={{ color: mix(f.vc, 0.55) }}>{f.victim}</span>
                                        </>
                                    ) : (
                                        <>
                                            <span className="truncate max-w-[90px]" style={{ color: mix(f.vc, 0.55) }}>{f.victim}</span>
                                            <span className="text-violet-200 font-semibold">lost to the storm</span>
                                        </>
                                    )}
                                </motion.div>
                            ))}
                        </AnimatePresence>
                    </div>

                    <div className="absolute inset-x-0 bottom-3 flex justify-center pointer-events-none">
                        <AnimatePresence>
                            {toast && (
                                <motion.div key={toast.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                                    className="px-3 py-1.5 rounded-full bg-black/70 border border-white/15 text-xs font-bold whitespace-nowrap">
                                    {toast.text}
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>

                    <AnimatePresence>
                        {announce && (
                            <motion.div key={announce.id} initial={{ scale: 0.4, opacity: 0, y: 10 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }}
                                transition={{ type: 'spring', stiffness: 420, damping: 16 }}
                                className="absolute inset-x-0 top-[22%] text-center pointer-events-none">
                                <div className={`font-display font-black text-3xl tracking-wide ${announce.gold ? 'text-yellow-200 [text-shadow:0_3px_0_rgba(120,53,15,0.9),0_0_18px_rgba(250,204,21,0.6)]' : 'text-orange-100 [text-shadow:0_3px_0_rgba(124,45,18,0.9),0_0_16px_rgba(249,115,22,0.6)]'}`}>{announce.text}</div>
                                <div className="text-xs font-bold text-white/85 mt-0.5">{announce.sub}</div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {status === 'playing' && amIPlaying && my && !my.isAlive && (
                        <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                            className="absolute inset-x-0 top-1/3 mx-auto w-fit px-5 py-3 rounded-2xl bg-black/60 border border-red-400/30 text-center pointer-events-none">
                            <div className="font-display font-extrabold text-2xl text-red-300 tracking-wide">Eliminated</div>
                            <div className="text-xs text-white/70 font-semibold mt-0.5">{my.kills || 0} kills · spectating</div>
                        </motion.div>
                    )}
                </div>
            </div>

            <div className={`mx-auto mt-2 px-3 text-center text-[13px] font-bold shrink-0 ${outside ? 'text-violet-200' : 'text-orange-100/85'}`} style={{ width: size + 6 }}>{statusText}</div>

            {/* Controls */}
            <div className="flex-1 min-h-0 w-full max-w-xl mx-auto flex items-end justify-between gap-2 px-4 pb-[max(env(safe-area-inset-bottom),12px)]">
                <Joystick outRef={joy} size={joySize} accent="#f97316" />

                <div className="flex-1 min-w-0 self-end mb-3 flex flex-col items-center gap-1.5">
                    {amIPlaying && my?.isAlive && status === 'playing' && (
                        <>
                            <div className="w-full max-w-[150px]">
                                <div className="flex items-center justify-between text-[10px] font-bold text-white/70 mb-0.5"><span className="flex items-center gap-1"><Heart size={10} className="text-rose-300" fill="currentColor" />HP</span><span className="tabular-nums">{hp}</span></div>
                                <div className="h-2.5 rounded-full bg-black/45 border border-white/10 overflow-hidden">
                                    <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${hp}%`, background: hp > 60 ? 'linear-gradient(90deg,#16a34a,#86efac)' : hp > 30 ? 'linear-gradient(90deg,#ca8a04,#fde047)' : 'linear-gradient(90deg,#dc2626,#fca5a5)' }} />
                                </div>
                            </div>
                            <div className="flex gap-1.5">
                                {[[Shield, my.shield, '#60a5fa'], [Zap, my.speed > 1, '#facc15'], [Crosshair, hasGun, '#fb923c']].map(([icon, on, col], i) => (
                                    <div key={i} className="w-8 h-8 rounded-lg grid place-items-center border" style={{ background: on ? `${col}33` : 'rgba(0,0,0,0.3)', borderColor: on ? `${col}99` : 'rgba(255,255,255,0.08)', color: on ? col : 'rgba(255,255,255,0.25)' }}>
                                        {React.createElement(icon, { size: 15 })}
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>

                <button data-fx="off" aria-label="Fire"
                    onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ } firePress(e); }}
                    onPointerUp={fireRelease} onPointerCancel={fireRelease} onLostPointerCapture={fireRelease}
                    onContextMenu={(e) => e.preventDefault()}
                    className="relative shrink-0 rounded-full grid place-items-center active:scale-95 transition-transform"
                    style={{
                        width: joySize * 0.78, height: joySize * 0.78, touchAction: 'none', marginBottom: joySize * 0.11,
                        background: hasGun && my?.isAlive ? 'radial-gradient(circle at 35% 28%, rgba(255,255,255,0.7), rgba(255,255,255,0) 36%), linear-gradient(160deg,#fdba74,#f97316 50%,#9a3412)' : 'radial-gradient(circle at 35% 28%, rgba(255,255,255,0.35), rgba(255,255,255,0) 36%), linear-gradient(160deg,#78716c,#44403c 55%,#1c1917)',
                        boxShadow: hasGun && my?.isAlive ? '0 12px 26px -8px rgba(249,115,22,.85), inset 0 -5px 10px rgba(0,0,0,.25), 0 0 0 3px rgba(255,255,255,.25)' : '0 10px 22px -10px rgba(0,0,0,.9), inset 0 -5px 10px rgba(0,0,0,.3), 0 0 0 3px rgba(255,255,255,.1)',
                    }}>
                    <div className="flex flex-col items-center leading-none pointer-events-none">
                        {hasGun ? <Crosshair size={30} strokeWidth={2.6} /> : <Lock size={24} className="opacity-70" />}
                        <span className="mt-1 text-[11px] font-black tracking-widest">{hasGun ? 'FIRE' : 'NO GUN'}</span>
                    </div>
                </button>
            </div>

            {/* Lobby */}
            <AnimatePresence>
                {status === 'waiting' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 px-4">
                        <motion.div initial={{ scale: 0.92, y: 16 }} animate={{ scale: 1, y: 0 }} className="w-full max-w-sm rounded-[28px] p-[2px] bg-gradient-to-br from-orange-300 via-orange-600 to-amber-900">
                            <div className="rounded-[26px] bg-[radial-gradient(ellipse_at_top,#7c2d12,#1c0a04_70%)] px-5 pt-5 pb-5 text-center">
                                <svg viewBox="0 0 64 64" className="w-16 h-16 mx-auto drop-shadow-[0_6px_14px_rgba(249,115,22,.6)]">
                                    <defs><radialGradient id="brIsle" cx="40%" cy="35%"><stop offset="0" stopColor="#86efac" /><stop offset="1" stopColor="#15803d" /></radialGradient></defs>
                                    <circle cx="32" cy="32" r="29" fill="#0e7490" />
                                    <circle cx="32" cy="32" r="22" fill="#f4e2ac" />
                                    <circle cx="32" cy="32" r="19" fill="url(#brIsle)" />
                                    <circle cx="32" cy="32" r="13" fill="none" stroke="#e9d5ff" strokeWidth="2.2" strokeDasharray="4 3" />
                                    <circle cx="32" cy="32" r="5" fill="#f97316" stroke="#fff" strokeWidth="2" />
                                    <ellipse cx="22" cy="20" rx="7" ry="3.5" fill="#fff" opacity=".35" transform="rotate(-30 22 20)" />
                                </svg>
                                <div className="mt-2 font-display font-extrabold text-2xl">Battle Royale</div>
                                <div className="text-xs text-orange-100/70 font-semibold">Last one standing wins</div>
                                <div className="mt-4 text-[10px] uppercase tracking-[0.3em] text-orange-200/70 font-bold">Room code</div>
                                <button onClick={copyCode} className="mt-1.5 mx-auto flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-black/35 border border-white/15">
                                    <span className="font-mono font-black text-3xl tracking-[0.28em] text-white">{roomCode}</span>
                                    {copied ? <Check size={20} className="text-emerald-300" /> : <Copy size={18} className="text-orange-200" />}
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
                                <div className="mt-4 text-[11px] text-white/60 leading-relaxed">Move with the stick · grab an orange gun crate · hold FIRE · stay inside the glowing zone</div>
                                {isHost ? (
                                    <button onClick={startGame} className="btn-primary br-breathe w-full mt-4 text-lg" style={{ background: 'linear-gradient(135deg,#fb923c,#ea580c)' }}>
                                        <Crosshair size={20} /> Start match
                                    </button>
                                ) : (
                                    <div className="mt-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-sm font-bold text-orange-100/80 flex items-center justify-center gap-1">
                                        Waiting for host to start<span className="br-dot">.</span><span className="br-dot" style={{ animationDelay: '.15s' }}>.</span><span className="br-dot" style={{ animationDelay: '.3s' }}>.</span>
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
                            className="w-full max-w-sm rounded-[28px] p-[2px] bg-gradient-to-br from-yellow-200 via-orange-500 to-amber-900">
                            <div className="rounded-[26px] bg-[radial-gradient(ellipse_at_top,#7c2d12,#1c0a04_70%)] px-5 pt-6 pb-5 text-center">
                                <div className="mx-auto w-16 h-16 rounded-2xl grid place-items-center bg-gradient-to-br from-yellow-200 to-amber-500 shadow-[0_10px_28px_-6px_rgba(250,204,21,.7)]">
                                    {iWon ? <Crown size={34} className="text-amber-900" /> : <Skull size={32} className="text-amber-900" />}
                                </div>
                                <div className="mt-3 font-display font-extrabold text-3xl">{iWon ? 'You won! 🎉' : winnerName ? `${winnerName} wins` : 'No survivors'}</div>
                                <div className="text-sm text-orange-100/75 font-semibold">
                                    {amIPlaying && myRank >= 0 ? <>You placed <b className="text-white">#{myRank + 1}</b> of {ranked.length} · <b className="text-white">{my?.kills || 0}</b> kills</> : iWon ? 'Last one standing on the island' : 'The dust has settled'}
                                </div>
                                <div className="mt-4 rounded-2xl bg-black/30 border border-white/10 divide-y divide-white/5 max-h-[38vh] overflow-y-auto no-scrollbar">
                                    {ranked.map((p, i) => {
                                        const s = ps[p.id] || {};
                                        const col = colorOf(gs?.colors?.[p.id]);
                                        return (
                                            <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 ${p.id === myId ? 'bg-orange-400/10' : ''}`}>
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
                                        <button onClick={restartGame} className="btn-primary flex-1" style={{ background: 'linear-gradient(135deg,#fb923c,#ea580c)' }}><RotateCcw size={18} /> Play again</button>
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
