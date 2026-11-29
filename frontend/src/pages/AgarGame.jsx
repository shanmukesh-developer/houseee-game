import React, { useContext, useEffect, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Copy, Check, Trophy, RotateCcw, Clock, Users } from 'lucide-react';
import VFXOverlay from '../components/VFXOverlay';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import { playSound } from '../utils/audio';

// Blob Arena — soft "petri dish" arena, jelly blobs, glowing pellets.
// Server protocol (unchanged): emit moveAgar { roomCode, userId, x, y } (world 0–100),
// startGame / restartGame; state = gameStateUpdate { playersState, food, colors, history, timeLeft, status, winner }.

const PALETTE = {
    red: '#ff5d73', blue: '#4f8dff', green: '#34d399', yellow: '#fbbf24',
    purple: '#a78bfa', orange: '#fb923c', cyan: '#22d3ee', pink: '#f472b6', gray: '#94a3b8',
};
const colorOf = (c) => PALETTE[c] || (typeof c === 'string' && c.startsWith('#') ? c : PALETTE.gray);
const initialOf = (p) => (p?.avatar && !/^a\d+$/.test(p.avatar) && [...p.avatar].length <= 2 ? p.avatar : (p?.name || '?').trim().charAt(0).toUpperCase());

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

function Joystick({ size = 128, vecRef, accent = '#22d3ee' }) {
    const baseRef = useRef(null);
    const pid = useRef(null);
    const [knob, setKnob] = useState({ x: 0, y: 0 });
    const update = (e) => {
        const r = baseRef.current.getBoundingClientRect();
        let dx = e.clientX - (r.left + r.width / 2);
        let dy = e.clientY - (r.top + r.height / 2);
        const max = r.width * 0.36;
        const d = Math.hypot(dx, dy);
        if (d > max) { dx = (dx / d) * max; dy = (dy / d) * max; }
        setKnob({ x: dx, y: dy });
        vecRef.current = { x: dx / max, y: dy / max };
    };
    const down = (e) => { e.preventDefault(); pid.current = e.pointerId; try { baseRef.current.setPointerCapture(e.pointerId); } catch { /* */ } update(e); };
    const move = (e) => { if (pid.current === e.pointerId) update(e); };
    const up = (e) => { if (pid.current !== e.pointerId) return; pid.current = null; setKnob({ x: 0, y: 0 }); vecRef.current = { x: 0, y: 0 }; };
    const active = knob.x !== 0 || knob.y !== 0;
    return (
        <div ref={baseRef} data-fx="off" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            className="relative rounded-full select-none" style={{ width: size, height: size, touchAction: 'none' }} aria-label="Move joystick">
            <div className="absolute inset-0 rounded-full border border-white/20 backdrop-blur-sm"
                style={{ background: 'radial-gradient(circle at 50% 40%, rgba(255,255,255,0.14), rgba(8,30,40,0.55) 70%)', boxShadow: `inset 0 2px 10px rgba(0,0,0,0.5), 0 0 ${active ? 22 : 10}px ${accent}55` }} />
            {[0, 90, 180, 270].map(a => (
                <div key={a} className="absolute left-1/2 top-1/2 w-0 h-0" style={{ transform: `rotate(${a}deg) translateY(-${size * 0.4}px)` }}>
                    <div className="-translate-x-1/2 -translate-y-1/2 border-x-[5px] border-x-transparent border-b-[6px] border-b-white/40" />
                </div>
            ))}
            <div className="absolute left-1/2 top-1/2 rounded-full pointer-events-none"
                style={{
                    width: size * 0.44, height: size * 0.44, marginLeft: -size * 0.22, marginTop: -size * 0.22,
                    transform: `translate(${knob.x}px, ${knob.y}px)`, transition: active ? 'none' : 'transform 160ms ease-out',
                    background: `radial-gradient(circle at 35% 30%, #ffffff 0%, ${accent} 38%, ${shade(accent, -0.45)} 100%)`,
                    boxShadow: `0 6px 14px rgba(0,0,0,0.45), 0 0 18px ${accent}88`,
                }} />
        </div>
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

    // refs for the render loop
    const canvasRef = useRef(null);
    const frameRef = useRef(null);
    const stateRef = useRef(gs);
    const userIdRef = useRef(user?.id);
    const joyRef = useRef({ x: 0, y: 0 });
    const keysRef = useRef({});
    const localRef = useRef(null);          // predicted local position
    const lastSentRef = useRef({ x: -1, y: -1, t: 0 });
    const renderRef = useRef({});           // id -> {x,y,r}
    const camRef = useRef({ x: 50, y: 50, s: 12 });
    const particlesRef = useRef([]);
    const prevRef = useRef(null);
    const seenHistory = useRef(null);
    const lastPop = useRef(0);

    stateRef.current = gs;
    userIdRef.current = user?.id;

    // ---------- diff incoming state: sounds, particles, reconciliation ----------
    useEffect(() => {
        const prev = prevRef.current;
        const me = gs.playersState?.[user?.id];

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
                    if (victim) burst(victim.x, victim.y, colorOf(prev?.colors?.[h.prey]), 22, 1.6);
                    if (h.predator === user?.id) playSound('combo', { shakeScreen: false });
                    else if (h.prey === user?.id) playSound('hit'); // big hit → gentle shake
                }
            }
            if (seenHistory.current.size > 300) seenHistory.current = new Set(hist.map(h => h.id));
        }

        if (prev) {
            // pellets eaten → small sparkle where they were
            const nowIds = new Set((gs.food || []).map(f => f.id));
            for (const f of prev.food || []) if (!nowIds.has(f.id)) burst(f.x, f.y, f.color, 6, 0.6);

            const pm = prev.playersState?.[user?.id];
            if (pm && me && me.score > pm.score && me.score - pm.score <= 30 && Date.now() - lastPop.current > 90) {
                lastPop.current = Date.now();
                playSound('pop', { haptic: false });
            }
            if (pm?.isAlive && me && !me.isAlive) setDeadAt(Date.now());
            if (pm && !pm.isAlive && me?.isAlive) { setDeadAt(null); playSound('join', { haptic: false }); }

            if (prev.status !== 'playing' && gs.status === 'playing') playSound('boost', { shakeScreen: false });
            if (gs.status === 'playing' && gs.timeLeft !== prev.timeLeft && gs.timeLeft <= 5 && gs.timeLeft > 0) playSound('tick', { haptic: false });
            if (prev.status !== 'finished' && gs.status === 'finished') {
                if (gs.winner === user?.id) { playSound('win'); setVfx(v => v + 1); } else playSound('lose');
            }
        }
        prevRef.current = gs;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gameState]);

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

        const fit = () => {
            const el = frameRef.current;
            const cv = canvasRef.current;
            if (!el || !cv) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = el.clientWidth, h = el.clientHeight;
            cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
            cv.style.width = `${w}px`; cv.style.height = `${h}px`;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        fit();
        const ro = new ResizeObserver(fit);
        if (frameRef.current) ro.observe(frameRef.current);

        const loop = (t) => {
            const dt = Math.min(0.05, (t - last) / 1000);
            last = t;
            const s = stateRef.current;
            const uid = userIdRef.current;
            const ps = s.playersState || {};
            const me = ps[uid];
            const W = canvasRef.current ? canvasRef.current.clientWidth : 0;
            const H = canvasRef.current ? canvasRef.current.clientHeight : 0;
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

            // --- smooth render positions ---
            const rp = renderRef.current;
            const k = 1 - Math.exp(-dt * 12);
            for (const p of s.players || []) {
                const st = ps[p.id];
                if (!st || !st.isAlive) { delete rp[p.id]; continue; }
                const target = p.id === uid && localRef.current ? localRef.current : st;
                const cur = rp[p.id];
                if (!cur || Math.hypot(cur.x - target.x, cur.y - target.y) > 10) rp[p.id] = { x: target.x, y: target.y, r: st.radius };
                else {
                    const kk = p.id === uid ? 1 - Math.exp(-dt * 30) : k;
                    cur.x += (target.x - cur.x) * kk; cur.y += (target.y - cur.y) * kk;
                    cur.r += (st.radius - cur.r) * (1 - Math.exp(-dt * 6));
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
            ctx.clearRect(0, 0, W, H);
            const bg = ctx.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H / 2, Math.max(W, H) * 0.8);
            bg.addColorStop(0, '#0f3d47'); bg.addColorStop(0.6, '#08232c'); bg.addColorStop(1, '#041219');
            ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

            // dish (world) area
            const x0 = wx(0), y0 = wy(0), x1 = wx(100), y1 = wy(100);
            ctx.save();
            ctx.beginPath(); roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 3 * S);
            const dish = ctx.createRadialGradient((x0 + x1) / 2, (y0 + y1) / 2, 0, (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) * 0.75);
            dish.addColorStop(0, 'rgba(46,140,140,0.22)'); dish.addColorStop(1, 'rgba(10,50,60,0.25)');
            ctx.fillStyle = dish; ctx.fill();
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
            // floating "cells" decoration
            for (let i = 0; i < 14; i++) {
                const cx = ((i * 37.7) % 100), cy = ((i * 61.3 + 13) % 100);
                const r = (1.5 + (i % 4)) * S;
                const px = wx(cx + Math.sin(time * 0.2 + i) * 1.2), py = wy(cy + Math.cos(time * 0.17 + i) * 1.2);
                if (px < -r || px > W + r || py < -r || py > H + r) continue;
                ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
                ctx.strokeStyle = 'rgba(160,255,230,0.05)'; ctx.lineWidth = 2; ctx.stroke();
            }
            ctx.restore();
            // dish rim
            ctx.save();
            ctx.beginPath(); roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 3 * S);
            ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(120,240,225,0.35)';
            ctx.shadowColor = 'rgba(80,240,220,0.6)'; ctx.shadowBlur = 16; ctx.stroke();
            ctx.restore();

            // --- pellets ---
            const pr = Math.max(2.2, 0.42 * S);
            for (const f of s.food || []) {
                const px = wx(f.x), py = wy(f.y);
                if (px < -10 || px > W + 10 || py < -10 || py > H + 10) continue;
                const pulse = 1 + 0.18 * Math.sin(time * 3 + (typeof f.id === 'number' ? f.id * 1.7 : 0));
                ctx.globalAlpha = 0.28;
                ctx.fillStyle = f.color;
                ctx.beginPath(); ctx.arc(px, py, pr * 2.3 * pulse, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 1;
                ctx.beginPath(); ctx.arc(px, py, pr * pulse, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = 'rgba(255,255,255,0.75)';
                ctx.beginPath(); ctx.arc(px - pr * 0.3, py - pr * 0.3, pr * 0.35, 0, Math.PI * 2); ctx.fill();
            }

            // --- particles ---
            const parts = particlesRef.current;
            for (let i = parts.length - 1; i >= 0; i--) {
                const p = parts[i];
                p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92; p.life -= dt * 1.8;
                if (p.life <= 0) { parts.splice(i, 1); continue; }
                ctx.globalAlpha = Math.max(0, p.life) * 0.9;
                ctx.fillStyle = p.color;
                ctx.beginPath(); ctx.arc(wx(p.x), wy(p.y), Math.max(1.5, p.size * S * p.life), 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalAlpha = 1;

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
                drawBlob(ctx, cx, cy, R, col, time, phase, p.id === uid);
                // name + score
                const fs = Math.max(10, Math.min(28, R * 0.42));
                ctx.font = `800 ${fs}px Outfit, system-ui, sans-serif`;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                let name = p.name || 'Player';
                while (name.length > 2 && ctx.measureText(name).width > R * 1.7) name = name.slice(0, -1);
                if (name !== (p.name || 'Player')) name = name.slice(0, -1) + '…';
                ctx.lineWidth = Math.max(2, fs * 0.18); ctx.strokeStyle = 'rgba(0,0,0,0.45)';
                ctx.strokeText(name, cx, cy - fs * 0.15);
                ctx.fillStyle = '#fff'; ctx.fillText(name, cx, cy - fs * 0.15);
                if (R > 16) {
                    const fs2 = Math.max(9, fs * 0.6);
                    ctx.font = `700 ${fs2}px Outfit, system-ui, sans-serif`;
                    ctx.fillStyle = 'rgba(255,255,255,0.85)';
                    ctx.fillText(String(st?.score ?? 0), cx, cy + fs * 0.7);
                }
            }

            // edge vignette
            const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.75);
            vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)');
            ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);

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
    const joySize = Math.max(112, Math.min(140, vp.w * 0.34));

    return (
        <div className="fixed inset-0 overflow-hidden text-white select-none flex flex-col bg-[radial-gradient(ellipse_at_top,#0f4a55_0%,#082a33_50%,#03131a_100%)]"
            style={{ touchAction: 'none' }}>
            <style>{`
                @keyframes agarBreathe { 0%,100% { box-shadow: 0 0 0 0 rgba(45,212,191,0.0) } 50% { box-shadow: 0 0 18px 2px rgba(45,212,191,0.35) } }
                .agar-breathe { animation: agarBreathe 2.4s ease-in-out infinite; }
                @keyframes agarFloat { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
                .agar-float { animation: agarFloat 3.2s ease-in-out infinite; }
            `}</style>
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
                <VoiceChat />
            </header>

            {/* Arena */}
            <div className="relative flex-1 min-h-0 px-2 pb-[max(env(safe-area-inset-bottom),8px)]">
                <div className="relative h-full rounded-[26px] p-[2px] bg-gradient-to-b from-teal-200/50 via-cyan-500/20 to-teal-900/40 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.9)]">
                    <div ref={frameRef} className="relative h-full w-full rounded-[24px] overflow-hidden bg-[#06202a]">
                        <canvas ref={canvasRef} className="absolute inset-0 block" />

                        {/* mini leaderboard */}
                        {status !== 'waiting' && (
                            <div className="absolute top-2 right-2 w-[44%] max-w-[180px] rounded-2xl bg-black/35 border border-white/10 backdrop-blur-md p-2 pointer-events-none">
                                <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-teal-200/80 mb-1"><Trophy size={11} className="text-amber-300" /> Top blobs</div>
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

                        {/* my mass chip */}
                        {status === 'playing' && myState && (
                            <div className="absolute top-2 left-2 flex items-center gap-2 rounded-2xl bg-black/35 border border-white/10 backdrop-blur-md px-2.5 py-1.5 pointer-events-none">
                                <span className="w-6 h-6 rounded-full grid place-items-center text-[11px] font-extrabold"
                                    style={{ background: `radial-gradient(circle at 35% 30%, #fff, ${myColor} 45%, ${shade(myColor, -0.4)})` }}>{initialOf(user)}</span>
                                <div className="leading-tight">
                                    <div className="text-[10px] uppercase tracking-wider text-white/60 font-bold">Mass</div>
                                    <div className="font-display font-extrabold text-sm tabular-nums">{myState.score || 0}</div>
                                </div>
                            </div>
                        )}

                        {/* controls */}
                        {status === 'playing' && myState?.isAlive && (
                            <div className="absolute left-3 bottom-3 z-10">
                                <Joystick size={joySize} vecRef={joyRef} accent={myColor} />
                            </div>
                        )}
                        {status === 'playing' && myState?.isAlive && (
                            <div className="absolute right-3 bottom-4 z-10 text-right pointer-events-none">
                                <div className="text-[11px] font-semibold text-white/55 leading-tight">Eat glowing dots<br />Swallow smaller blobs</div>
                            </div>
                        )}

                        {/* eaten */}
                        <AnimatePresence>
                            {status === 'playing' && myState && !myState.isAlive && (
                                <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                                    className="absolute inset-0 z-20 grid place-items-center pointer-events-none">
                                    <div className="rounded-3xl px-7 py-5 text-center bg-black/55 border border-white/10 backdrop-blur-md">
                                        <div className="font-display font-extrabold text-2xl">You got swallowed!</div>
                                        <div className="mt-1 text-teal-200 font-semibold">Back in {respawnIn || 1}…</div>
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        {/* lobby */}
                        {status === 'waiting' && (
                            <div className="absolute inset-0 z-30 grid place-items-center p-4 bg-[#03131a]/55 backdrop-blur-[2px]">
                                <motion.div initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
                                    className="w-full max-w-[340px] rounded-[28px] p-5 text-center bg-gradient-to-b from-[#123f4a]/95 to-[#071f27]/95 border border-teal-200/20 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
                                    <div className="agar-float mx-auto w-20 h-20 relative">
                                        <div className="absolute inset-0 rounded-full" style={{ background: `radial-gradient(circle at 35% 30%, #fff 0%, ${myColor} 40%, ${shade(myColor, -0.45)} 100%)`, boxShadow: `0 0 30px ${myColor}88` }} />
                                        <div className="absolute -right-3 top-2 w-6 h-6 rounded-full" style={{ background: 'radial-gradient(circle at 35% 30%, #fff, #34d399 45%, #065f46)' }} />
                                        <div className="absolute -left-2 bottom-0 w-3 h-3 rounded-full bg-amber-300 shadow-[0_0_10px_#fbbf24]" />
                                    </div>
                                    <div className="mt-3 font-display font-extrabold text-2xl">Blob Arena</div>
                                    <div className="text-sm text-teal-100/70">Eat dots, grow big, swallow smaller blobs.</div>
                                    <div className="mt-4 text-[11px] uppercase tracking-[0.2em] text-teal-200/70 font-bold">Room code</div>
                                    <button onClick={copyCode} className="mt-1 mx-auto flex items-center gap-2 px-4 py-2 rounded-2xl bg-black/30 border border-white/15">
                                        <span className="font-mono font-extrabold text-3xl tracking-[0.25em]">{roomCode}</span>
                                        {copied ? <Check size={18} className="text-emerald-300" /> : <Copy size={18} className="text-white/70" />}
                                    </button>
                                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                                        {players.map(p => (
                                            <div key={p.id} className="flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-white/10 border border-white/10">
                                                <span className="w-6 h-6 rounded-full grid place-items-center text-[11px] font-extrabold" style={{ background: colorOf(gs.colors?.[p.id]) }}>{initialOf(p)}</span>
                                                <span className="text-xs font-semibold max-w-[90px] truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                                {p.id === gs.hostId && <span className="text-[9px] font-bold text-amber-300">HOST</span>}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="mt-2 text-xs text-white/60 flex items-center justify-center gap-1"><Users size={12} /> {players.length} in room</div>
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

            {/* Game over */}
            <AnimatePresence>
                {status === 'finished' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 grid place-items-center p-4 bg-black/70 backdrop-blur-sm">
                        <motion.div initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }}
                            className="w-full max-w-[360px] rounded-[28px] p-5 text-center bg-gradient-to-b from-[#134652] to-[#061c24] border border-teal-200/20 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                            <Trophy size={44} className="mx-auto text-amber-300 drop-shadow-[0_0_14px_rgba(251,191,36,0.6)]" />
                            <div className="mt-2 font-display font-extrabold text-3xl">
                                {gs.winner === user?.id ? 'You won! 🎉' : winner ? `${winner.name} wins` : 'Match over'}
                            </div>
                            <div className="text-sm text-teal-100/70">{gs.winner === user?.id ? 'Biggest blob in the dish.' : 'Grow faster next round!'}</div>
                            <div className="mt-4 space-y-1.5 max-h-[38vh] overflow-y-auto no-scrollbar">
                                {sorted.map((p, i) => (
                                    <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl border ${p.id === user?.id ? 'bg-teal-400/15 border-teal-300/40' : 'bg-white/5 border-white/10'}`}>
                                        <span className="w-5 font-extrabold text-white/60 tabular-nums">{i === 0 ? '👑' : i + 1}</span>
                                        <span className="w-7 h-7 rounded-full grid place-items-center text-xs font-extrabold" style={{ background: `radial-gradient(circle at 35% 30%, #fff, ${colorOf(gs.colors?.[p.id])} 45%, ${shade(colorOf(gs.colors?.[p.id]), -0.4)})` }}>{initialOf(p)}</span>
                                        <span className="flex-1 text-left font-semibold truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                        <span className="font-display font-extrabold tabular-nums">{pStates[p.id]?.score || 0}</span>
                                    </div>
                                ))}
                            </div>
                            <div className="mt-4 flex gap-2">
                                {isHost ? (
                                    <button onClick={restartGame} className="btn-primary flex-1" style={{ background: 'linear-gradient(135deg,#2dd4bf,#0891b2)' }}><RotateCcw size={18} /> Play again</button>
                                ) : (
                                    <div className="flex-1 py-3 rounded-2xl bg-white/5 border border-white/10 text-white/70 font-semibold">Waiting for host…</div>
                                )}
                                <button onClick={leaveRoom} className="px-4 rounded-2xl bg-white/10 border border-white/15 font-semibold">Leave</button>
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

// Jelly blob: wobbling outline, glossy radial fill, rim, highlight.
function drawBlob(ctx, cx, cy, R, col, time, phase, isMe) {
    const N = 28;
    const pts = [];
    for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const w = 1 + 0.028 * Math.sin(time * 3.1 + a * 3 + phase) + 0.018 * Math.sin(time * 4.7 - a * 5 + phase * 2);
        pts.push([cx + Math.cos(a) * R * w, cy + Math.sin(a) * R * w]);
    }
    const path = () => {
        ctx.beginPath();
        for (let i = 0; i < N; i++) {
            const p0 = pts[i], p1 = pts[(i + 1) % N];
            const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
            if (i === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(p0[0], p0[1], mx, my);
        }
        const p0 = pts[0], p1 = pts[1];
        ctx.quadraticCurveTo(p0[0], p0[1], (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
        ctx.closePath();
    };
    // soft shadow + glow
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(cx + R * 0.08, cy + R * 0.16, R * 0.98, R * 0.98, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.shadowColor = col; ctx.shadowBlur = isMe ? R * 0.6 : R * 0.35;
    path();
    const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.05, cx, cy, R * 1.05);
    g.addColorStop(0, shade(col, 0.55)); g.addColorStop(0.45, col); g.addColorStop(1, shade(col, -0.4));
    ctx.fillStyle = g; ctx.fill();
    ctx.restore();
    // rim
    path();
    ctx.lineWidth = Math.max(2, R * 0.08);
    ctx.strokeStyle = shade(col, -0.35);
    ctx.stroke();
    // inner membrane
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, R * 0.03); ctx.stroke();
    ctx.restore();
    // highlight
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(cx - R * 0.38, cy - R * 0.45, R * 0.32, R * 0.17, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.6;
    ctx.beginPath(); ctx.arc(cx - R * 0.08, cy - R * 0.66, R * 0.06, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}
