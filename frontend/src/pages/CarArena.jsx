import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Copy, Check, Crown, RotateCcw, Timer, Coins, Trophy, ChevronsUp, ChevronsDown, Flag, HelpCircle, Home as HomeIcon } from 'lucide-react';
import { AppContext } from '../context/AppContext';
import { playSound, shake } from '../utils/audio';
import VoiceChat from '../components/VoiceChat';
import EmojiOverlay from '../components/EmojiOverlay';
import PortraitAvatar from '../components/Avatar';
import { reportGame } from '../utils/rewards';

// ── Car Arena ───────────────────────────────────────────────────
// Server protocol (unchanged): carInput {accel, steer} · startGame · restartGame
// Server runs the physics at 20 ticks/s; world is 0..100, cars bounce at 2..98.
// Smoothness: every car is dead-reckoned with the SAME physics the server runs (simTick), from the latest
// snapshot's exact arrival time, using its current accel/steer (yours = your live input) → no 20 Hz stepping.
// Car bodies, coins, glows and the vignette are cached sprites (no per-frame gradients).
// Twist (client-only): "Revenge Mark" — whoever rams you is tagged with a red target for 8 s; ram them back
// in time for a REVENGE! callout.

const HEX = { red: '#ef4444', blue: '#3b82f6', green: '#22c55e', yellow: '#facc15', purple: '#a855f7', orange: '#f97316', pink: '#ec4899', cyan: '#22d3ee', gray: '#94a3b8' };
const colorOf = (c) => HEX[c] || (typeof c === 'string' && c.startsWith('#') ? c : '#94a3b8');
const mix = (hex, amt) => {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round(r + (t - r) * p); g = Math.round(g + (t - g) * p); b = Math.round(b + (t - b) * p);
    return `rgb(${r},${g},${b})`;
};
const initialOf = (p) => (p?.avatar && !/^a\d+$/.test(p.avatar) && String(p.avatar).length <= 2) ? p.avatar : (p?.name?.[0] || '?').toUpperCase();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = (s) => { const t = Math.max(0, Math.floor(s || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const rng = (seed) => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const normA = (d) => { while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

const TRACK_MIN = -12, TRACK_SPAN = 124, TRACK_PX = 1600;
const CAR_L = 5.2, CAR_W = 2.7;
const SEEN_KEY = 'sv_seen_cararena';
const REVENGE_MS = 8000;
const isPortrait = (a) => typeof a === 'string' && /^a\d+$/.test(a);

// one server physics tick (mirror of backend cararena loop, no collisions)
function simTick(c, accel, steer) {
    if (steer) {
        const moveSign = c.v >= 0 ? 1 : -1;
        const eff = Math.min(1, Math.abs(c.v) / 1.0);
        c.a += steer * 0.15 * moveSign * eff;
    }
    if (accel) c.v += accel * 0.15;
    c.v *= 0.95;
    c.v = Math.max(-1, Math.min(2, c.v));
    c.x += Math.cos(c.a) * c.v; c.y += Math.sin(c.a) * c.v;
    if (c.x < 2 || c.x > 98) { c.v *= -0.5; c.x = Math.max(2, Math.min(98, c.x)); }
    if (c.y < 2 || c.y > 98) { c.v *= -0.5; c.y = Math.max(2, Math.min(98, c.y)); }
}
function predict(s, accel, steer, ticks) {
    const c = { x: s.x, y: s.y, a: s.angle || 0, v: s.velocity || 0 };
    const whole = Math.floor(ticks), frac = ticks - whole;
    for (let i = 0; i < whole; i++) simTick(c, accel, steer);
    if (frac > 0) {
        const n = { ...c }; simTick(n, accel, steer);
        c.x += (n.x - c.x) * frac; c.y += (n.y - c.y) * frac; c.a += (n.a - c.a) * frac; c.v += (n.v - c.v) * frac;
    }
    return c;
}

// ── cached sprites (world units → px) ──
const sprites = new Map();
function sprite(key, wUnits, hUnits, ppu, paint) {
    const k = `${key}@${ppu}`;
    let c = sprites.get(k);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = Math.ceil(wUnits * ppu); c.height = Math.ceil(hUnits * ppu);
    const g = c.getContext('2d');
    g.setTransform(ppu, 0, 0, ppu, c.width / 2, c.height / 2);
    paint(g);
    sprites.set(k, c);
    return c;
}
// car body (no wheels / no lights state), centred, facing +x. Covers (CAR_L+0.4) × (CAR_W+0.4)
const carSprite = (col, ppu) => sprite(`car:${col}`, CAR_L + 0.4, CAR_W + 0.4, ppu, (g) => {
    const bg = g.createLinearGradient(0, -CAR_W / 2, 0, CAR_W / 2);
    bg.addColorStop(0, mix(col, -0.45)); bg.addColorStop(0.2, mix(col, 0.35)); bg.addColorStop(0.5, col); bg.addColorStop(0.8, mix(col, -0.1)); bg.addColorStop(1, mix(col, -0.55));
    rr(g, -CAR_L / 2, -CAR_W / 2, CAR_L, CAR_W, 0.95); g.fillStyle = bg; g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 0.12; g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 0.17; g.lineCap = 'butt';
    for (const sy of [-0.27, 0.27]) {
        g.beginPath(); g.moveTo(1.15, sy); g.lineTo(CAR_L / 2 - 0.25, sy); g.stroke();
        g.beginPath(); g.moveTo(-CAR_L / 2 + 0.55, sy); g.lineTo(-1.75, sy); g.stroke();
    }
    const gl = g.createLinearGradient(0.2, 0, 1.15, 0); gl.addColorStop(0, '#0b1220'); gl.addColorStop(1, '#3b4a63');
    g.fillStyle = gl; g.beginPath(); g.moveTo(1.15, -0.92); g.lineTo(1.15, 0.92); g.lineTo(0.25, 1.1); g.lineTo(0.25, -1.1); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 0.1; g.beginPath(); g.moveTo(0.95, -0.7); g.lineTo(0.5, -0.2); g.stroke();
    const rg = g.createLinearGradient(0, -1.05, 0, 1.05); rg.addColorStop(0, mix(col, 0.45)); rg.addColorStop(1, mix(col, -0.2));
    rr(g, -1.35, -1.02, 1.6, 2.04, 0.35); g.fillStyle = rg; g.fill();
    g.fillStyle = '#111827'; g.beginPath(); g.moveTo(-1.35, -0.95); g.lineTo(-1.35, 0.95); g.lineTo(-1.8, 0.8); g.lineTo(-1.8, -0.8); g.closePath(); g.fill();
    g.fillStyle = '#0f172a'; rr(g, -CAR_L / 2 - 0.08, -CAR_W / 2 + 0.08, 0.42, CAR_W - 0.16, 0.12); g.fill();
    g.fillStyle = '#fffbe6';
    for (const ly of [-0.85, 0.85]) { g.beginPath(); g.ellipse(CAR_L / 2 - 0.22, ly, 0.24, 0.2, 0, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#b91c1c';
    for (const ly of [-0.8, 0.8]) { rr(g, -CAR_L / 2 + 0.02, ly - 0.22, 0.22, 0.44, 0.08); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.ellipse(0.4, -CAR_W / 2 + 0.38, 1.9, 0.18, 0, 0, Math.PI * 2); g.fill();
});
const beamSprite = (ppu) => sprite('beam', 8.2, 6.2, ppu, (g) => { // headlight cone, origin at its left edge centre
    g.translate(-4.1, 0);
    const hg = g.createLinearGradient(0, 0, 8, 0);
    hg.addColorStop(0, 'rgba(255,246,200,0.26)'); hg.addColorStop(1, 'rgba(255,246,200,0)');
    g.fillStyle = hg;
    g.beginPath(); g.moveTo(0, -0.95); g.lineTo(8, -3); g.lineTo(8, 3); g.lineTo(0, 0.95); g.closePath(); g.fill();
});
const glowSprite = (rgb, ppu) => sprite(`glow:${rgb}`, 2, 2, ppu, (g) => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
});
const coinFace = (ppu) => sprite('coin', 2.6, 2.6, ppu, (g) => {
    g.fillStyle = '#a16207'; g.beginPath(); g.ellipse(0.12, 0, 1.25, 1.25, 0, 0, Math.PI * 2); g.fill();
    const cg = g.createLinearGradient(-1.2, -1.2, 1.2, 1.2);
    cg.addColorStop(0, '#fff7c2'); cg.addColorStop(0.45, '#facc15'); cg.addColorStop(1, '#ca8a04');
    g.fillStyle = cg; g.beginPath(); g.ellipse(0, 0, 1.2, 1.2, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(161,98,7,0.8)'; g.lineWidth = 0.12; g.beginPath(); g.ellipse(0, 0, 0.82, 0.82, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(161,98,7,0.85)'; g.font = '900 1.3px Outfit, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('$', 0, 0.08);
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
                className="w-full max-w-[330px] rounded-[28px] p-5 bg-[radial-gradient(ellipse_at_top,#713f12,#1a1103_75%)] border border-yellow-200/25 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                <div className="font-display font-extrabold text-2xl text-center">How to play</div>
                <div className="mt-4 space-y-3">
                    {[
                        ['🕹️', 'Point the stick where you want to drive. GAS floors it, BRAKE reverses.'],
                        ['🪙', 'Grab coins. Ram rivals at full speed to steal 20% of theirs.'],
                        ['🎯', 'Got rammed? The bully gets a red Revenge Mark — hit them back within 8 s!'],
                    ].map(([e, t]) => (
                        <div key={t} className="flex items-start gap-3 text-[14px] leading-snug text-yellow-50/90">
                            <span className="w-9 h-9 shrink-0 rounded-xl bg-white/10 grid place-items-center text-lg">{e}</span>
                            <span className="pt-1">{t}</span>
                        </div>
                    ))}
                </div>
                <button onClick={onClose} className="btn-primary w-full mt-5 text-lg text-amber-950" style={{ background: 'linear-gradient(135deg,#fde047,#eab308)' }}>Play</button>
            </motion.div>
        </motion.div>
    );
}

// ── the arena floor, painted once ───────────────────────────────
function buildTrack() {
    const U = TRACK_PX / TRACK_SPAN;
    const c = document.createElement('canvas');
    c.width = c.height = TRACK_PX;
    const g = c.getContext('2d');
    g.setTransform(U, 0, 0, U, -TRACK_MIN * U, -TRACK_MIN * U);
    const r = rng(4242);

    // grass with mow stripes
    g.fillStyle = '#2f6d35'; g.fillRect(-12, -12, 124, 124);
    for (let i = 0; i < 31; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)'; g.fillRect(-12 + i * 4, -12, 4, 124); }
    // run-off gravel
    rr(g, -5.2, -5.2, 110.4, 110.4, 7); g.fillStyle = '#b9a58a'; g.fill();
    for (let i = 0; i < 2500; i++) {
        const x = -5 + r() * 110, y = -5 + r() * 110;
        if (x > -1.5 && x < 101.5 && y > -1.5 && y < 101.5) continue;
        g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(60,40,20,0.2)';
        g.fillRect(x, y, 0.18, 0.18);
    }
    // tyre wall
    const tyre = (x, y, band) => {
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(x + 0.2, y + 0.3, 1.05, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#16161a'; g.beginPath(); g.arc(x, y, 1.0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = band; g.lineWidth = 0.28; g.beginPath(); g.arc(x, y, 0.72, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#2b2b31'; g.beginPath(); g.arc(x, y, 0.42, 0, Math.PI * 2); g.fill();
    };
    let ti = 0;
    for (let t = -3.2; t <= 103.2; t += 2.05) {
        const band = ti++ % 2 ? '#e11d48' : '#f8fafc';
        tyre(t, -3.4, band); tyre(t, 103.4, band); tyre(-3.4, t, band); tyre(103.4, t, band);
    }
    // concrete wall
    rr(g, -1.9, -1.9, 103.8, 103.8, 4.5);
    const wg = g.createLinearGradient(0, -2, 0, 102); wg.addColorStop(0, '#e2e8f0'); wg.addColorStop(1, '#94a3b8');
    g.fillStyle = wg; g.fill();
    // asphalt
    rr(g, -0.6, -0.6, 101.2, 101.2, 3.4);
    const ag = g.createRadialGradient(50, 45, 8, 50, 50, 80); ag.addColorStop(0, '#3a3f48'); ag.addColorStop(1, '#262a31');
    g.fillStyle = ag; g.fill();
    g.save(); g.clip();
    for (let i = 0; i < 14000; i++) {
        const x = r() * 101, y = r() * 101;
        g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.16)';
        g.fillRect(x, y, 0.1 + r() * 0.12, 0.1 + r() * 0.12);
    }
    for (let i = 0; i < 30; i++) { // patches + oil
        const x = r() * 100, y = r() * 100, rad = 2 + r() * 6;
        const pg = g.createRadialGradient(x, y, 0, x, y, rad);
        pg.addColorStop(0, r() < 0.4 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.035)'); pg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = pg; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    // baked old tyre marks
    g.strokeStyle = 'rgba(10,10,12,0.22)'; g.lineWidth = 0.5; g.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
        const x = 15 + r() * 70, y = 15 + r() * 70, rad = 6 + r() * 10, a0 = r() * 6.28;
        for (const o of [-0.7, 0.7]) { g.beginPath(); g.arc(x, y, rad + o, a0, a0 + 0.8 + r() * 0.8); g.stroke(); }
    }
    // racing loop lines
    g.setLineDash([2.2, 1.8]); g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 0.35;
    rr(g, 16, 16, 68, 68, 22); g.stroke();
    g.setLineDash([]);
    // chevrons along the loop
    g.fillStyle = 'rgba(250,204,21,0.25)';
    const chev = (x, y, a) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(1.2, 0); g.lineTo(-0.4, -1.1); g.lineTo(0.2, 0); g.lineTo(-0.4, 1.1); g.closePath(); g.fill(); g.restore(); };
    [[50, 16, 0], [84, 50, Math.PI / 2], [50, 84, Math.PI], [16, 50, -Math.PI / 2]].forEach(([x, y, a]) => { chev(x - 3, y, a); chev(x + 0, y, a); chev(x + 3, y, a); });
    // centre emblem
    g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 0.5;
    g.beginPath(); g.arc(50, 50, 11, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(50, 50, 9.6, 0, Math.PI * 2); g.fillStyle = 'rgba(250,204,21,0.06)'; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.16)'; g.font = '900 5px Outfit, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ARENA', 50, 50.3);
    // start / finish chequer
    for (let i = 0; i < 12; i++) for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? 'rgba(255,255,255,0.7)' : 'rgba(20,20,24,0.7)';
        g.fillRect(44 + i, 6 + j, 1, 1);
    }
    // spawn boxes
    g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 0.3;
    [[10, 10], [90, 90], [90, 10], [10, 90]].forEach(([x, y]) => { rr(g, x - 3.4, y - 2, 6.8, 4, 0.6); g.stroke(); });
    g.restore();
    // kerbs
    const K = 2, len = 3;
    for (let t = 0; t < 100; t += len) {
        const col = Math.round(t / len) % 2 ? '#f8fafc' : '#dc2626';
        g.fillStyle = col;
        g.fillRect(t, 0, len, K * 0.62); g.fillRect(t, 100 - K * 0.62, len, K * 0.62);
        g.fillRect(0, t, K * 0.62, len); g.fillRect(100 - K * 0.62, t, K * 0.62, len);
    }
    g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 0.3;
    g.strokeRect(K * 0.62 + 0.3, K * 0.62 + 0.3, 100 - K * 1.24 - 0.6, 100 - K * 1.24 - 0.6);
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
        <div ref={base} aria-label="Steering stick"
            onPointerDown={(e) => { e.preventDefault(); pid.current = e.pointerId; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } if (knob.current) knob.current.style.transition = 'none'; apply(e); }}
            onPointerMove={(e) => { if (pid.current === e.pointerId) apply(e); }}
            onPointerUp={end} onPointerCancel={end}
            className="relative rounded-full shrink-0"
            style={{ width: size, height: size, touchAction: 'none', background: 'radial-gradient(circle at 50% 35%, rgba(255,255,255,0.12), rgba(255,255,255,0.04) 58%, rgba(0,0,0,0.28))', border: '1.5px solid rgba(255,255,255,0.16)', boxShadow: 'inset 0 6px 18px rgba(0,0,0,.45), 0 12px 26px -12px rgba(0,0,0,.9)' }}>
            <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none opacity-40">
                <circle cx="50" cy="50" r="38" fill="none" stroke="#fff" strokeWidth="1.2" strokeDasharray="3 5" />
            </svg>
            <div ref={knob} className="absolute left-1/2 top-1/2 rounded-full pointer-events-none grid place-items-center"
                style={{ width: size * 0.46, height: size * 0.46, marginLeft: -size * 0.23, marginTop: -size * 0.23, background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,0.75), rgba(255,255,255,0) 38%), linear-gradient(160deg, ${mix(accent, 0.3)}, ${accent} 55%, ${mix(accent, -0.45)})`, boxShadow: `0 8px 18px -6px rgba(0,0,0,.8), inset 0 -4px 8px rgba(0,0,0,.25), 0 0 0 2px rgba(255,255,255,.35)` }}>
                <svg viewBox="0 0 24 24" width={size * 0.24} height={size * 0.24} className="opacity-70"><circle cx="12" cy="12" r="9" fill="none" stroke="#422006" strokeWidth="2.5" /><circle cx="12" cy="12" r="2.5" fill="#422006" /><path d="M3.5 11h6M14.5 11h6M12 14.5v6" stroke="#422006" strokeWidth="2.5" /></svg>
            </div>
        </div>
    );
}

export default function CarArena() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const vp = useViewport();
    const size = Math.max(240, Math.floor(Math.min(vp.w - 24, vp.h - 318, 620)));
    const joySize = Math.round(clamp(vp.w * 0.32, 108, 136));

    const gs = gameState && (!gameState.gameType || gameState.gameType === 'cararena') ? gameState : null;
    const status = gs?.status || 'waiting';
    const players = gs?.players || [];
    const ps = gs?.playersState || {};
    const myId = user?.id;
    const my = ps[myId];
    const isHost = gs?.hostId === myId;
    const amIPlaying = players.some(p => p.id === myId);

    const canvasRef = useRef(null);
    const sizeRef = useRef(size); sizeRef.current = size;
    const S = useRef({ gs: null, at: 0 });
    const disp = useRef({});
    const fx = useRef({ floats: [], sparks: [], skids: null, skidFadeAt: 0 });
    const cam = useRef({ x: 50, y: 50, span: 108 });
    const joy = useRef({ x: 0, y: 0, on: false });
    const keys = useRef({});
    const pedals = useRef({ gas: false, brake: false });
    const sent = useRef({ accel: 0, steer: 0, at: 0 });
    const seen = useRef({ hist: new Set(), init: false, prevStatus: null, lastBoost: 0, lastCrash: 0 });
    const live = useRef({});
    live.current = { socket, roomCode, myId, status };

    const [copied, setCopied] = useState(false);
    const [speed, setSpeed] = useState(0);
    const [howTo, setHowTo] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const [callout, setCallout] = useState(null);
    const snap = useRef({ t: 0, ps: {} });       // latest raw snapshot + exact arrival time
    const revenge = useRef({});                  // rammerId -> until (ms, performance.now)
    const revengeCount = useRef(0);
    const reported = useRef(false);
    const closeHowTo = () => { setHowTo(false); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ } };

    useEffect(() => {
        if (!socket) return;
        const on = (st) => {
            if (!st || st.gameType !== 'cararena') return;
            const copy = {};
            for (const [id, p] of Object.entries(st.playersState || {})) copy[id] = { x: p.x, y: p.y, angle: p.angle, velocity: p.velocity, accel: p.accel || 0, steer: p.steer || 0, isAlive: p.isAlive };
            snap.current = { t: performance.now(), ps: copy, playing: st.status === 'playing' };
        };
        socket.on('gameStateUpdate', on);
        return () => socket.off('gameStateUpdate', on);
    }, [socket]);

    useEffect(() => { if (!callout) return; const id = setTimeout(() => setCallout(null), 1500); return () => clearTimeout(id); }, [callout]);

    const addFloat = (x, y, text, color, big = false) => fx.current.floats.push({ x, y, text, color, big, t: performance.now() });
    const burst = (x, y, colors, n = 12, power = 10) => {
        const now = performance.now();
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, s = power * (0.5 + Math.random());
            fx.current.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: now, life: 380 + Math.random() * 320, color: colors[i % colors.length] });
        }
    };

    // ── diff server snapshots → feel ────────────────────────────
    useEffect(() => {
        if (!gs) return;
        const prev = S.current.gs;
        const now = performance.now();
        S.current = { gs, at: now };
        const sn = seen.current;

        if (sn.prevStatus !== gs.status) {
            if (gs.status === 'finished' && sn.prevStatus && !reported.current) {
                reported.current = true;
                const won = gs.winner && gs.winner === myId;
                if (amIPlaying) reportGame(won ? 'win' : 'lose', { bonus: Math.min(40, (gs.playersState?.[myId]?.coins || 0) + revengeCount.current * 5) });
                if (won) playSound('win'); else if (amIPlaying) playSound('lose');
            }
            if (gs.status === 'playing' && sn.prevStatus && sn.prevStatus !== 'playing') {
                disp.current = {}; fx.current.floats = []; fx.current.clearSkids = true;
                reported.current = false; revenge.current = {}; revengeCount.current = 0;
                playSound('turn');
            }
            sn.prevStatus = gs.status;
        }

        const fresh = (gs.history || []).filter(h => !sn.hist.has(h.id));
        fresh.forEach(h => sn.hist.add(h.id));
        if (!sn.init || !prev) { sn.init = true; return; }

        // coins picked up anywhere → sparkle
        const cur = new Set((gs.coins || []).map(c => c.id));
        (prev.coins || []).forEach(c => { if (!cur.has(c.id)) burst(c.x, c.y, ['#fde047', '#facc15', '#fff7cc'], 10, 9); });

        let ramGain = 0, ramLoss = 0;
        fresh.forEach(h => {
            if (h.type !== 'ram') return;
            const v = gs.playersState?.[h.victim];
            if (v) burst(v.x, v.y, ['#fff', '#fde68a', '#fb923c'], 16, 14);
            if (h.victim === myId) {
                ramLoss += h.amount;
                playSound('hit', { shakeScreen: false }); shake('soft');
                addFloat(v?.x ?? 50, (v?.y ?? 50) - 3, `-${h.amount}`, '#fca5a5', true);
                revenge.current[h.rammer] = now + REVENGE_MS; // Revenge Mark (twist)
            } else if (h.rammer === myId) {
                ramGain += h.amount;
                playSound('coin', { shakeScreen: false });
                const me = gs.playersState?.[myId];
                const isRevenge = (revenge.current[h.victim] || 0) > now;
                if (isRevenge) {
                    delete revenge.current[h.victim];
                    revengeCount.current++;
                    const nm = players.find(p => p.id === h.victim)?.name || 'them';
                    setCallout({ id: h.id, text: 'REVENGE!', sub: `You paid ${nm} back` });
                    playSound('combo', { shakeScreen: false });
                }
                addFloat(me?.x ?? 50, (me?.y ?? 50) - 3, `+${h.amount} ${isRevenge ? 'REVENGE' : 'STOLEN'}`, '#fde047', true);
            } else {
                const me = gs.playersState?.[myId];
                if (me && v && Math.hypot(v.x - me.x, v.y - me.y) < 34) playSound('hit', { haptic: false, shakeScreen: false });
            }
        });

        const o = prev.playersState?.[myId], m = gs.playersState?.[myId];
        if (o && m && gs.status === 'playing') {
            const gain = (m.coins - o.coins) - ramGain + ramLoss;
            if (gain > 0) { playSound('coin', { shakeScreen: false }); addFloat(m.x, m.y - 3, `+${gain}`, '#fde047'); }
            const crashed = o.velocity * m.velocity < 0 && Math.abs(o.velocity) > 0.9 && !fresh.some(h => h.type === 'ram' && (h.victim === myId || h.rammer === myId));
            if (crashed && now - sn.lastCrash > 400) {
                sn.lastCrash = now;
                playSound('hit', { shakeScreen: false }); shake('soft');
                burst(m.x + Math.cos(m.angle) * 2.4, m.y + Math.sin(m.angle) * 2.4, ['#fff', '#fde68a', '#cbd5e1'], 10, 9);
            }
            if (Math.abs(o.velocity) < 1.85 && Math.abs(m.velocity) >= 1.85 && now - sn.lastBoost > 3000) {
                sn.lastBoost = now;
                playSound('boost', { haptic: false, shakeScreen: false });
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gs]);

    // keyboard
    useEffect(() => {
        const down = (e) => { const k = e.key.toLowerCase(); if (k.startsWith('arrow') || k === ' ') e.preventDefault(); keys.current[k] = true; };
        const up = (e) => { keys.current[e.key.toLowerCase()] = false; };
        const blur = () => { keys.current = {}; pedals.current = { gas: false, brake: false }; };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        window.addEventListener('blur', blur);
        return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
    }, []);

    useEffect(() => {
        const cv = canvasRef.current; if (!cv) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
    }, [size]);

    // speedometer refresh (cheap, 6×/s)
    useEffect(() => {
        const id = setInterval(() => {
            const v = Math.abs(S.current.gs?.playersState?.[live.current.myId]?.velocity || 0);
            setSpeed(s => (Math.abs(s - v) > 0.02 ? v : s));
        }, 160);
        return () => clearInterval(id);
    }, []);

    // ── loop: inputs + rendering ────────────────────────────────
    useEffect(() => {
        const track = buildTrack();
        const skid = document.createElement('canvas');
        skid.width = skid.height = 1024;
        const sk = skid.getContext('2d');
        const SU = 1024 / TRACK_SPAN;
        sk.setTransform(SU, 0, 0, SU, -TRACK_MIN * SU, -TRACK_MIN * SU);
        let raf, last = performance.now();

        const sendInput = (now) => {
            const L = live.current;
            const st = S.current.gs;
            const mine = st?.playersState?.[L.myId];
            if (L.status !== 'playing' || !mine?.isAlive) return;
            const k = keys.current, pd = pedals.current, j = joy.current;
            let accel = 0, steer = 0;
            if (k.arrowup || k.w) accel = 1;
            if (k.arrowdown || k.s) accel = -1;
            if (k.arrowleft || k.a) steer -= 1;
            if (k.arrowright || k.d) steer += 1;
            const mag = Math.hypot(j.x, j.y);
            if (mag > 0.2) {
                if (pd.brake) steer = clamp(j.x * 1.4, -1, 1);
                else {
                    const d = disp.current[L.myId];
                    const carA = d ? d.a : mine.angle;
                    steer = clamp(normA(Math.atan2(j.y, j.x) - carA) * 2.4, -1, 1);
                    if (mag > 0.35) accel = 1;
                }
            }
            if (pd.gas) accel = 1;
            if (pd.brake) accel = -1;
            steer = Math.round(steer * 20) / 20;
            const s = sent.current;
            const changed = accel !== s.accel || Math.abs(steer - s.steer) >= 0.05;
            if ((changed && now - s.at >= 45) || ((accel || steer) && now - s.at >= 250)) {
                L.socket?.emit('carInput', { roomCode: L.roomCode, userId: L.myId, accel, steer });
                sent.current = { accel, steer, at: now };
            }
        };

        const drawCar = (g, d, s, col, isMe, now, ppu, pid) => {
            const braking = (s.accel || 0) < 0 && s.velocity > 0.1;
            g.save(); g.translate(d.x, d.y);
            if (isMe) {
                g.strokeStyle = `rgba(255,255,255,${0.35 + Math.sin(now / 300) * 0.12})`; g.lineWidth = 0.22;
                g.beginPath(); g.ellipse(0, 0, 4.1, 4.1, 0, 0, Math.PI * 2); g.stroke();
            }
            const marked = (revenge.current[pid] || 0) > now;
            if (marked) { // Revenge Mark target ring
                const k = 0.5 + 0.5 * Math.sin(now / 140);
                g.strokeStyle = `rgba(248,113,113,${0.55 + k * 0.35})`; g.lineWidth = 0.35;
                g.beginPath(); g.arc(0, 0, 4.4 + k * 0.3, 0, Math.PI * 2); g.stroke();
                g.beginPath();
                for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) { g.moveTo(Math.cos(a) * 3.6, Math.sin(a) * 3.6); g.lineTo(Math.cos(a) * 5.2, Math.sin(a) * 5.2); }
                g.stroke();
            }
            g.save(); g.translate(0.35, 0.6); g.rotate(d.a);
            g.fillStyle = 'rgba(0,0,0,0.38)'; rr(g, -CAR_L / 2 - 0.1, -CAR_W / 2 - 0.1, CAR_L + 0.2, CAR_W + 0.2, 1); g.fill();
            g.restore();
            g.rotate(d.a);
            if (s.velocity >= -0.05) g.drawImage(beamSprite(ppu), CAR_L / 2 - 0.1, -3.1, 8.2, 6.2);
            if (braking) { g.globalAlpha = 0.45; g.drawImage(glowSprite('255,40,40', ppu), -CAR_L / 2 - 2.2, -2.2, 4.4, 4.4); g.globalAlpha = 1; }
            if ((s.accel || 0) > 0 && Math.abs(s.velocity) > 1.45) {
                const fl = 0.9 + Math.sin(now / 45) * 0.25 + Math.abs(s.velocity) * 0.2;
                for (const oy of [-0.5, 0.5]) {
                    g.fillStyle = 'rgba(255,150,40,0.75)';
                    g.beginPath(); g.moveTo(-CAR_L / 2 + 0.05, oy - 0.22); g.lineTo(-CAR_L / 2 - fl, oy); g.lineTo(-CAR_L / 2 + 0.05, oy + 0.22); g.closePath(); g.fill();
                    g.fillStyle = 'rgba(255,250,210,0.95)';
                    g.beginPath(); g.moveTo(-CAR_L / 2 + 0.05, oy - 0.12); g.lineTo(-CAR_L / 2 - fl * 0.45, oy); g.lineTo(-CAR_L / 2 + 0.05, oy + 0.12); g.closePath(); g.fill();
                }
            }
            g.fillStyle = '#09090c';
            for (const wy of [-1, 1]) {
                rr(g, -1.6 - 0.62, wy * (CAR_W / 2 - 0.02) - 0.3, 1.24, 0.6, 0.2); g.fill();
                g.save(); g.translate(1.55, wy * (CAR_W / 2 - 0.02)); g.rotate((s.steer || 0) * 0.45);
                rr(g, -0.62, -0.3, 1.24, 0.6, 0.2); g.fill(); g.restore();
            }
            g.drawImage(carSprite(col, ppu), -(CAR_L + 0.4) / 2, -(CAR_W + 0.4) / 2, CAR_L + 0.4, CAR_W + 0.4);
            if (braking) { g.fillStyle = '#ff3b3b'; for (const ly of [-0.8, 0.8]) { rr(g, -CAR_L / 2 + 0.02, ly - 0.22, 0.22, 0.44, 0.08); g.fill(); } }
            g.restore();
        };

        let vig = null, vigW = 0;
        const draw = (now, dt) => {
            const cv = canvasRef.current; if (!cv) return;
            const g = cv.getContext('2d');
            const W = sizeRef.current, dpr = cv.width / W;
            const st = S.current.gs, L = live.current;
            const SN = snap.current;
            const ticks = SN.playing ? Math.min(3, Math.max(0, (now - SN.t) / 50)) : 0;
            const ppu = Math.max(4, Math.ceil((W / 60) * dpr)); // fixed sprite resolution per screen size

            if (fx.current.clearSkids) { sk.save(); sk.setTransform(1, 0, 0, 1, 0, 0); sk.clearRect(0, 0, 1024, 1024); sk.restore(); fx.current.clearSkids = false; }
            if (now - fx.current.skidFadeAt > 1200) {
                fx.current.skidFadeAt = now;
                sk.save(); sk.setTransform(1, 0, 0, 1, 0, 0); sk.globalCompositeOperation = 'destination-out'; sk.fillStyle = 'rgba(0,0,0,0.07)'; sk.fillRect(0, 0, 1024, 1024); sk.restore();
            }

            // update displayed cars: dead-reckon with the server's own physics from the latest snapshot, then smooth
            const k = 1 - Math.exp(-dt * 22);
            const cars = [];
            for (const p of st?.players || []) {
                const s = st.playersState?.[p.id];
                if (!s || !s.isAlive) continue;
                const base = SN.ps[p.id] || s;
                const isMine = p.id === L.myId;
                const pr = predict(base, isMine ? sent.current.accel : base.accel || 0, isMine ? sent.current.steer : base.steer || 0, ticks);
                const tx = pr.x, ty = pr.y;
                let d = disp.current[p.id];
                if (!d || Math.hypot(tx - d.x, ty - d.y) > 14) d = disp.current[p.id] = { x: tx, y: ty, a: pr.a, trail: [], rear: null };
                d.x += (tx - d.x) * k; d.y += (ty - d.y) * k; d.a += normA(pr.a - d.a) * k;
                cars.push({ p, s, d, isMe: p.id === L.myId, col: colorOf(st.colors?.[p.id]) });

                // skid marks
                const v = Math.abs(s.velocity);
                const skidding = L.status === 'playing' && ((Math.abs(s.steer || 0) > 0.35 && v > 1.05) || ((s.accel || 0) < 0 && s.velocity > 0.7));
                const ca = Math.cos(d.a), sa = Math.sin(d.a);
                const rear = [[d.x - ca * 1.6 - sa * 1.15, d.y - sa * 1.6 + ca * 1.15], [d.x - ca * 1.6 + sa * 1.15, d.y - sa * 1.6 - ca * 1.15]];
                if (skidding && d.rear) {
                    sk.strokeStyle = 'rgba(12,12,14,0.42)'; sk.lineWidth = 0.55; sk.lineCap = 'round';
                    for (let i = 0; i < 2; i++) { sk.beginPath(); sk.moveTo(d.rear[i][0], d.rear[i][1]); sk.lineTo(rear[i][0], rear[i][1]); sk.stroke(); }
                }
                d.rear = skidding ? rear : null;
                // boost trail
                if (v > 1.5) d.trail.push({ x: d.x - ca * 2.7, y: d.y - sa * 2.7, t: now });
                while (d.trail.length && now - d.trail[0].t > 300) d.trail.shift();
            }

            // camera
            const me = cars.find(c => c.isMe);
            const c = cam.current;
            const following = L.status === 'playing' && !!me;
            const tSpan = following ? 60 : 110;
            const kz = 1 - Math.exp(-dt * 4), kf = 1 - Math.exp(-dt * (following ? 10 : 4));
            const lookX = following ? me.d.x + Math.cos(me.d.a) * me.s.velocity * 3 : 50;
            const lookY = following ? me.d.y + Math.sin(me.d.a) * me.s.velocity * 3 : 50;
            c.span += (tSpan - c.span) * kz; c.x += (lookX - c.x) * kf; c.y += (lookY - c.y) * kf;
            const half = c.span / 2, lo = half - 7, hi = 107 - half;
            if (lo < hi) { c.x = clamp(c.x, lo, hi); c.y = clamp(c.y, lo, hi); } else { c.x = 50; c.y = 50; }
            const sc = W / c.span;
            const toS = (x, y) => [(x - c.x) * sc + W / 2, (y - c.y) * sc + W / 2];

            g.setTransform(dpr, 0, 0, dpr, 0, 0);
            g.fillStyle = '#2f6d35'; g.fillRect(0, 0, W, W);
            g.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * (W / 2 - c.x * sc), dpr * (W / 2 - c.y * sc));
            g.drawImage(track, TRACK_MIN, TRACK_MIN, TRACK_SPAN, TRACK_SPAN);
            g.drawImage(skid, TRACK_MIN, TRACK_MIN, TRACK_SPAN, TRACK_SPAN);

            // coins (spinning)
            for (const coin of st?.coins || []) {
                const ph = now / 260 + (typeof coin.id === 'number' ? coin.id * 1.7 : 0);
                const sx = Math.cos(ph), w = Math.max(0.12, Math.abs(sx)), bob = Math.sin(now / 400 + ph) * 0.18;
                g.save(); g.translate(coin.x, coin.y);
                g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(0.25, 1.35, 1.0 * (0.5 + w * 0.5), 0.35, 0, 0, Math.PI * 2); g.fill();
                g.globalAlpha = 0.35; g.drawImage(glowSprite('253,224,71', ppu), -2.6, -2.6, 5.2, 5.2); g.globalAlpha = 1;
                g.translate(0, bob - 0.15);
                g.save(); g.scale(w, 1); g.drawImage(coinFace(ppu), -1.3, -1.3, 2.6, 2.6); g.restore();
                const glint = (now / 900 + (coin.x || 0)) % 3;
                if (glint < 0.35) {
                    const a = glint / 0.35, gl = Math.sin(a * Math.PI);
                    g.fillStyle = `rgba(255,255,255,${0.9 * gl})`;
                    g.beginPath(); g.moveTo(-0.5, -0.9); g.lineTo(-0.38, -0.5); g.lineTo(0, -0.4); g.lineTo(-0.38, -0.3); g.lineTo(-0.5, 0.1); g.lineTo(-0.62, -0.3); g.lineTo(-1, -0.4); g.lineTo(-0.62, -0.5); g.closePath(); g.fill();
                }
                g.restore();
            }

            // boost trails
            for (const { d, col } of cars) {
                const tr = d.trail;
                if (tr.length < 2) continue;
                g.lineCap = 'round';
                for (let i = 1; i < tr.length; i++) {
                    const f = 1 - (now - tr[i].t) / 300;
                    g.strokeStyle = `rgba(255,255,255,${0.35 * f})`; g.lineWidth = 1.6 * f + 0.2;
                    g.beginPath(); g.moveTo(tr[i - 1].x, tr[i - 1].y); g.lineTo(tr[i].x, tr[i].y); g.stroke();
                    g.strokeStyle = col; g.globalAlpha = 0.5 * f; g.lineWidth = 0.8 * f + 0.1; g.stroke(); g.globalAlpha = 1;
                }
            }

            // cars (me on top)
            cars.sort((a, b) => a.isMe - b.isMe).forEach(({ p, d, s, col, isMe }) => drawCar(g, d, s, col, isMe, now, ppu, p.id));

            // sparks
            const sp = fx.current.sparks;
            for (let i = sp.length - 1; i >= 0; i--) {
                const p = sp[i], age = now - p.t;
                if (age > p.life) { sp.splice(i, 1); continue; }
                const f = age / 1000, damp = 1 - age / p.life;
                const x = p.x + p.vx * f * (1 - f), y = p.y + p.vy * f * (1 - f);
                g.globalAlpha = damp; g.fillStyle = p.color;
                g.beginPath(); g.arc(x, y, 0.3 * damp + 0.1, 0, Math.PI * 2); g.fill();
            }
            g.globalAlpha = 1;

            // ── screen pass: name tags, floats, minimap ─────────
            g.setTransform(dpr, 0, 0, dpr, 0, 0);
            g.textAlign = 'center'; g.textBaseline = 'middle';
            let leader = null;
            for (const cr of cars) if ((cr.s.coins || 0) > 0 && (!leader || cr.s.coins > leader.s.coins)) leader = cr;
            for (const cr of cars) {
                const [sx, sy0] = toS(cr.d.x, cr.d.y);
                if (sx < -50 || sy0 < -50 || sx > W + 50 || sy0 > W + 50) continue;
                const sy = sy0 - 3.6 * sc - 8;
                const label = `${cr.isMe ? 'You' : (cr.p.name.length > 9 ? cr.p.name.slice(0, 8) + '…' : cr.p.name)}  ${cr.s.coins || 0}`;
                g.font = '800 10.5px Outfit, system-ui, sans-serif';
                const tw = g.measureText(label).width + 22;
                rr(g, sx - tw / 2, sy - 9, tw, 18, 9);
                g.fillStyle = cr.isMe ? 'rgba(250,204,21,0.92)' : 'rgba(10,12,20,0.72)'; g.fill();
                g.strokeStyle = cr.isMe ? 'rgba(255,255,255,0.8)' : cr.col; g.lineWidth = 1.2; g.stroke();
                g.fillStyle = cr.isMe ? '#422006' : '#fff';
                g.fillText(label, sx - 5, sy + 0.5);
                g.fillStyle = '#facc15'; g.beginPath(); g.arc(sx + tw / 2 - 9, sy, 4, 0, Math.PI * 2); g.fill();
                g.strokeStyle = '#a16207'; g.lineWidth = 1; g.stroke();
                if (leader === cr) {
                    g.fillStyle = '#fde047';
                    const cx = sx, cy = sy - 15;
                    g.beginPath(); g.moveTo(cx - 7, cy + 4); g.lineTo(cx - 7, cy - 3); g.lineTo(cx - 3.5, cy); g.lineTo(cx, cy - 5); g.lineTo(cx + 3.5, cy); g.lineTo(cx + 7, cy - 3); g.lineTo(cx + 7, cy + 4); g.closePath(); g.fill();
                    g.strokeStyle = '#a16207'; g.lineWidth = 1; g.stroke();
                }
            }
            const fl = fx.current.floats;
            for (let i = fl.length - 1; i >= 0; i--) {
                const f = fl[i], age = now - f.t, life = f.big ? 1250 : 900;
                if (age > life) { fl.splice(i, 1); continue; }
                const [sx, sy] = toS(f.x, f.y);
                const e = age / life;
                g.globalAlpha = e < 0.75 ? 1 : 1 - (e - 0.75) / 0.25;
                const pop = e < 0.12 ? 0.7 + (e / 0.12) * 0.3 : 1;
                g.font = `900 ${Math.round((f.big ? 17 : 14) * pop)}px Outfit, system-ui, sans-serif`;
                g.lineWidth = 3.5; g.strokeStyle = 'rgba(0,0,0,0.55)';
                g.strokeText(f.text, sx, sy - e * 24); g.fillStyle = f.color; g.fillText(f.text, sx, sy - e * 24);
            }
            g.globalAlpha = 1;

            if (c.span < 90 && st) {
                const ms = Math.round(W * 0.21), mx0 = W - ms - 8, my0 = 8, u = (ms - 8) / 100;
                rr(g, mx0, my0, ms, ms, 10); g.fillStyle = 'rgba(8,10,16,0.62)'; g.fill();
                g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1; g.stroke();
                rr(g, mx0 + 4, my0 + 4, ms - 8, ms - 8, 4); g.fillStyle = '#30343c'; g.fill();
                g.strokeStyle = 'rgba(220,38,38,0.8)'; g.lineWidth = 1.2; g.stroke();
                g.fillStyle = '#facc15';
                for (const coin of st.coins || []) g.fillRect(mx0 + 4 + coin.x * u - 1, my0 + 4 + coin.y * u - 1, 2, 2);
                g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1;
                g.strokeRect(mx0 + 4 + (c.x - half) * u, my0 + 4 + (c.y - half) * u, c.span * u, c.span * u);
                for (const cr of cars) {
                    g.fillStyle = cr.col; g.beginPath(); g.arc(mx0 + 4 + cr.d.x * u, my0 + 4 + cr.d.y * u, cr.isMe ? 3 : 2.3, 0, Math.PI * 2); g.fill();
                    if (cr.isMe) { g.strokeStyle = '#fff'; g.lineWidth = 1.3; g.stroke(); }
                }
            }

            if (!vig || vigW !== W) {
                vigW = W; vig = document.createElement('canvas'); vig.width = vig.height = Math.max(1, Math.round(W));
                const vc = vig.getContext('2d');
                const vg = vc.createRadialGradient(W / 2, W / 2, W * 0.36, W / 2, W / 2, W * 0.76);
                vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.35)');
                vc.fillStyle = vg; vc.fillRect(0, 0, W, W);
            }
            g.drawImage(vig, 0, 0, W, W);
        };

        const loop = (now) => {
            raf = requestAnimationFrame(loop);
            const dt = Math.min(0.05, (now - last) / 1000); last = now;
            sendInput(now);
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

    const pedal = useCallback((which, on) => (e) => {
        if (on) e.preventDefault();
        pedals.current = { ...pedals.current, [which]: on };
    }, []);

    const ranked = [...players].sort((a, b) => (ps[b.id]?.coins || 0) - (ps[a.id]?.coins || 0));
    const myRank = ranked.findIndex(p => p.id === myId) + 1;
    const winnerName = players.find(p => p.id === gs?.winner)?.name;
    const iWon = gs?.winner && gs.winner === myId;
    const kmh = Math.round(speed * 90);
    const speedFrac = clamp(speed / 2, 0, 1);

    const statusText = status === 'waiting' ? 'Waiting for the race to start'
        : status === 'finished' ? 'Race over'
            : !amIPlaying ? 'Spectating'
                : players.length < 2 ? `Share code ${roomCode} so friends can race`
                    : 'Point the stick to drive · ram rivals to steal coins';

    const gasOn = '0 12px 26px -8px rgba(34,197,94,.8), inset 0 -5px 10px rgba(0,0,0,.25), 0 0 0 3px rgba(255,255,255,.25)';

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden select-none text-white bg-[radial-gradient(ellipse_at_top,#854d0e_0%,#3b2405_45%,#120c03_100%)]" style={{ touchAction: 'none' }}>
            <style>{`
                @keyframes ca-breathe { 0%,100% { box-shadow: 0 10px 28px -8px rgba(250,204,21,.7), 0 0 0 0 rgba(250,204,21,.4); } 50% { box-shadow: 0 10px 28px -8px rgba(250,204,21,.9), 0 0 0 8px rgba(250,204,21,0); } }
                .ca-breathe { animation: ca-breathe 2.2s ease-in-out infinite; }
                @keyframes ca-dot { 0%,80%,100% { opacity:.25; transform: translateY(0); } 40% { opacity:1; transform: translateY(-3px); } }
                .ca-dot { animation: ca-dot 1.2s ease-in-out infinite; }
                .ca-pedal:active { transform: translateY(3px) scale(.97); }
            `}</style>
            <EmojiOverlay />

            <header className="w-full max-w-xl mx-auto flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">Car Arena</div>
                    <button onClick={copyCode} className="mt-1 flex items-center gap-1.5 text-xs text-yellow-200/90 font-mono tracking-[0.25em]">
                        {roomCode} {copied ? <Check size={12} className="text-emerald-300" /> : <Copy size={11} className="opacity-70" />}
                    </button>
                </div>
                <button onClick={() => setHowTo(true)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
                <VoiceChat />
            </header>

            {/* HUD row */}
            <div className="mx-auto flex items-center gap-2 mb-2 shrink-0" style={{ width: size + 6 }}>
                <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-display font-extrabold text-base tabular-nums ${status === 'playing' && (gs?.timeLeft ?? 99) <= 10 ? 'bg-red-500/20 border-red-400/40 text-red-200' : 'bg-black/30 border-white/10'}`}>
                    <Timer size={15} className="text-yellow-300" />{fmtTime(gs?.timeLeft ?? 90)}
                </div>
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-yellow-400/15 border border-yellow-300/30 text-base font-display font-extrabold tabular-nums">
                    <Coins size={16} className="text-yellow-300" />{my?.coins || 0}
                </div>
                {amIPlaying && players.length > 1 && (
                    <div className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/30 border border-white/10 text-sm font-bold">
                        <Trophy size={14} className="text-amber-300" />#{myRank}<span className="text-white/45 font-semibold">/ {players.length}</span>
                    </div>
                )}
            </div>

            {/* Arena */}
            <div className="relative mx-auto shrink-0 rounded-[22px] p-[3px] shadow-[0_22px_50px_-14px_rgba(0,0,0,0.9)]" style={{ background: 'linear-gradient(155deg,#fef08a,#eab308 38%,#713f12 75%,#fde047)' }}>
                <div className="relative rounded-[19px] overflow-hidden" style={{ width: size, height: size }}>
                    <canvas ref={canvasRef} className="block" style={{ width: size, height: size, touchAction: 'none' }} />

                    {/* standings */}
                    {players.length > 0 && (
                        <div className="absolute left-2 top-2 rounded-xl bg-black/50 border border-white/10 px-2 py-1.5 pointer-events-none min-w-[104px]">
                            {ranked.slice(0, 4).map((p, i) => (
                                <div key={p.id} className="flex items-center gap-1.5 text-[11px] font-bold leading-[18px]">
                                    <span className="w-3 text-white/50">{i + 1}</span>
                                    <span className="w-2.5 h-2.5 rounded-full border border-white/70" style={{ background: colorOf(gs?.colors?.[p.id]) }} />
                                    <span className={`flex-1 truncate max-w-[70px] ${p.id === myId ? 'text-yellow-200' : ''}`}>{p.id === myId ? 'You' : p.name}</span>
                                    <span className="tabular-nums text-yellow-300">{ps[p.id]?.coins || 0}</span>
                                </div>
                            ))}
                        </div>
                    )}

                    <AnimatePresence>
                        {callout && (
                            <motion.div key={callout.id} initial={{ scale: 0.4, opacity: 0, y: 10 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ opacity: 0, y: -14 }}
                                transition={{ type: 'spring', stiffness: 420, damping: 16 }}
                                className="absolute inset-x-0 top-[24%] text-center pointer-events-none">
                                <div className="font-display font-black text-3xl tracking-wide text-rose-200 [text-shadow:0_3px_0_rgba(127,29,29,0.9),0_0_16px_rgba(248,113,113,0.6)]">{callout.text}</div>
                                <div className="text-xs font-bold text-white/85 mt-0.5">{callout.sub}</div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* speedometer */}
                    {status === 'playing' && amIPlaying && (
                        <div className="absolute left-2 bottom-2 w-[74px] h-[52px] rounded-xl bg-black/50 border border-white/10 pointer-events-none flex flex-col items-center justify-end pb-1">
                            <svg viewBox="0 0 60 34" className="absolute top-1 w-[62px]">
                                <path d="M6 30 A24 24 0 0 1 54 30" fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="5" strokeLinecap="round" />
                                <path d="M6 30 A24 24 0 0 1 54 30" fill="none" stroke="url(#caSpd)" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${75.4 * speedFrac} 80`} />
                                <defs><linearGradient id="caSpd"><stop offset="0" stopColor="#4ade80" /><stop offset=".6" stopColor="#facc15" /><stop offset="1" stopColor="#f97316" /></linearGradient></defs>
                            </svg>
                            <div className="relative font-display font-extrabold text-base leading-none tabular-nums">{kmh}</div>
                            <div className="relative text-[8px] font-bold text-white/55 tracking-widest">KM/H</div>
                        </div>
                    )}
                </div>
            </div>

            <div className="mx-auto mt-2 px-3 text-center text-[13px] font-bold text-yellow-50/85 shrink-0" style={{ width: size + 6 }}>{statusText}</div>

            {/* Controls */}
            <div className="flex-1 min-h-0 w-full max-w-xl mx-auto flex items-end justify-between gap-2 px-4 pb-[max(env(safe-area-inset-bottom),12px)]">
                <Joystick outRef={joy} size={joySize} accent="#facc15" />
                <div className="flex items-end gap-2.5">
                    <button data-fx="off" aria-label="Brake / reverse"
                        onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ } pedal('brake', true)(e); }}
                        onPointerUp={pedal('brake', false)} onPointerCancel={pedal('brake', false)} onLostPointerCapture={pedal('brake', false)}
                        onContextMenu={(e) => e.preventDefault()}
                        className="ca-pedal shrink-0 rounded-[20px] flex flex-col items-center justify-center transition-transform"
                        style={{ width: joySize * 0.5, height: joySize * 0.62, marginBottom: joySize * 0.3, touchAction: 'none', background: 'radial-gradient(circle at 35% 22%, rgba(255,255,255,0.5), rgba(255,255,255,0) 40%), linear-gradient(160deg,#fca5a5,#dc2626 55%,#7f1d1d)', boxShadow: '0 10px 22px -8px rgba(220,38,38,.8), inset 0 -5px 10px rgba(0,0,0,.25), 0 0 0 3px rgba(255,255,255,.2)' }}>
                        <ChevronsDown size={22} strokeWidth={2.8} className="pointer-events-none" />
                        <span className="text-[9px] font-black tracking-widest pointer-events-none">BRAKE</span>
                    </button>
                    <button data-fx="off" aria-label="Gas"
                        onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ } pedal('gas', true)(e); }}
                        onPointerUp={pedal('gas', false)} onPointerCancel={pedal('gas', false)} onLostPointerCapture={pedal('gas', false)}
                        onContextMenu={(e) => e.preventDefault()}
                        className="ca-pedal shrink-0 rounded-full grid place-items-center transition-transform"
                        style={{ width: joySize * 0.8, height: joySize * 0.8, marginBottom: joySize * 0.1, touchAction: 'none', background: 'radial-gradient(circle at 35% 28%, rgba(255,255,255,0.7), rgba(255,255,255,0) 36%), linear-gradient(160deg,#86efac,#22c55e 50%,#14532d)', boxShadow: gasOn }}>
                        <div className="flex flex-col items-center leading-none pointer-events-none">
                            <ChevronsUp size={32} strokeWidth={2.8} />
                            <span className="mt-0.5 text-[11px] font-black tracking-widest">GAS</span>
                        </div>
                    </button>
                </div>
            </div>

            {/* Lobby */}
            <AnimatePresence>
                {status === 'waiting' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 px-4">
                        <motion.div initial={{ scale: 0.92, y: 16 }} animate={{ scale: 1, y: 0 }} className="w-full max-w-sm rounded-[28px] p-[2px] bg-gradient-to-br from-yellow-200 via-yellow-500 to-amber-900">
                            <div className="rounded-[26px] bg-[radial-gradient(ellipse_at_top,#713f12,#1a1103_70%)] px-5 pt-5 pb-5 text-center">
                                <svg viewBox="0 0 80 56" className="w-20 h-14 mx-auto drop-shadow-[0_8px_14px_rgba(250,204,21,.45)]">
                                    <defs><linearGradient id="caBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fde047" /><stop offset=".5" stopColor="#facc15" /><stop offset="1" stopColor="#a16207" /></linearGradient></defs>
                                    <rect x="6" y="40" width="68" height="10" rx="5" fill="#000" opacity=".3" />
                                    <rect x="12" y="10" width="56" height="34" rx="11" fill="url(#caBody)" stroke="#713f12" strokeWidth="1.5" />
                                    <rect x="22" y="15" width="20" height="24" rx="4" fill="#1e293b" />
                                    <rect x="44" y="17" width="14" height="20" rx="4" fill="#fde68a" />
                                    <rect x="35" y="11" width="2.5" height="32" fill="#fff" opacity=".6" /><rect x="40" y="11" width="2.5" height="32" fill="#fff" opacity=".6" />
                                    <circle cx="66" cy="16" r="2.5" fill="#fffbe6" /><circle cx="66" cy="38" r="2.5" fill="#fffbe6" />
                                    <rect x="8" y="6" width="12" height="7" rx="2.5" fill="#111" /><rect x="8" y="41" width="12" height="7" rx="2.5" fill="#111" />
                                    <rect x="56" y="6" width="12" height="7" rx="2.5" fill="#111" /><rect x="56" y="41" width="12" height="7" rx="2.5" fill="#111" />
                                </svg>
                                <div className="mt-2 font-display font-extrabold text-2xl">Car Arena</div>
                                <div className="text-xs text-yellow-100/70 font-semibold">Most coins when the clock hits zero wins</div>
                                <div className="mt-4 text-[11px] uppercase tracking-[0.3em] text-yellow-200/70 font-bold">Share this code</div>
                                <button onClick={copyCode} className="mt-1.5 mx-auto flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-black/35 border border-white/15">
                                    <span className="font-mono font-black text-3xl tracking-[0.28em] text-white">{roomCode}</span>
                                    {copied ? <Check size={20} className="text-emerald-300" /> : <Copy size={18} className="text-yellow-200" />}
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
                                <div className="mt-4 text-[11px] text-white/60 leading-relaxed">Point the stick where you want to go · GAS to floor it · BRAKE to reverse · ram rivals at speed to steal their coins</div>
                                {isHost ? (
                                    <button onClick={startGame} className="btn-primary ca-breathe w-full mt-4 text-lg text-amber-950" style={{ background: 'linear-gradient(135deg,#fde047,#eab308)' }}>
                                        <Flag size={20} /> Start race
                                    </button>
                                ) : (
                                    <div className="mt-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-sm font-bold text-yellow-100/80 flex items-center justify-center gap-1">
                                        Waiting for host to start<span className="ca-dot">.</span><span className="ca-dot" style={{ animationDelay: '.15s' }}>.</span><span className="ca-dot" style={{ animationDelay: '.3s' }}>.</span>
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
                            className="w-full max-w-sm rounded-[28px] p-[2px] bg-gradient-to-br from-yellow-100 via-yellow-500 to-amber-900">
                            <div className="rounded-[26px] bg-[radial-gradient(ellipse_at_top,#713f12,#1a1103_70%)] px-5 pt-6 pb-5 text-center">
                                <div className="mx-auto w-16 h-16 rounded-2xl grid place-items-center bg-gradient-to-br from-yellow-200 to-amber-500 shadow-[0_10px_28px_-6px_rgba(250,204,21,.7)]">
                                    {iWon ? <Crown size={34} className="text-amber-900" /> : <Flag size={30} className="text-amber-900" />}
                                </div>
                                <div className="mt-3 font-display font-extrabold text-3xl">{iWon ? 'You won! 🎉' : winnerName ? `${winnerName} wins` : 'Race over'}</div>
                                <div className="text-sm text-yellow-100/75 font-semibold">
                                    {amIPlaying ? <>You placed <b className="text-white">#{myRank}</b> of {ranked.length} · <b className="text-white">{my?.coins || 0}</b> coins{revengeCount.current ? <> · <span className="text-rose-200">{revengeCount.current} revenge</span></> : null}</> : 'The dust has settled'}
                                </div>
                                <div className="mt-4 rounded-2xl bg-black/30 border border-white/10 divide-y divide-white/5 max-h-[38vh] overflow-y-auto no-scrollbar">
                                    {ranked.map((p, i) => {
                                        const col = colorOf(gs?.colors?.[p.id]);
                                        return (
                                            <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 ${p.id === myId ? 'bg-yellow-400/10' : ''}`}>
                                                <span className="w-5 text-sm font-black text-white/50">{i + 1}</span>
                                                <Avatar p={p} color={col} size={32} />
                                                <span className="flex-1 text-left text-sm font-bold truncate">{p.id === myId ? 'You' : p.name}</span>
                                                {p.id === gs?.winner && <Crown size={15} className="text-yellow-300" />}
                                                <span className="flex items-center gap-1 text-sm font-black tabular-nums"><Coins size={13} className="text-yellow-300" />{ps[p.id]?.coins || 0}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                                <div className="mt-4 flex gap-2">
                                    <button onClick={leaveRoom} className="min-h-[48px] px-4 rounded-2xl bg-white/10 border border-white/15 font-semibold flex items-center gap-1.5"><HomeIcon size={18} /> Home</button>
                                    {isHost ? (
                                        <button onClick={restartGame} className="btn-primary flex-1 text-amber-950" style={{ background: 'linear-gradient(135deg,#fde047,#eab308)' }}><RotateCcw size={18} /> Play again</button>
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
