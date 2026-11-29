import React, { useContext, useEffect, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Copy, Check, RotateCcw, Clock, Users, Crosshair, Coins, Target, Shield, Crown } from 'lucide-react';
import VFXOverlay from '../components/VFXOverlay';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import { playSound } from '../utils/audio';

// Core Defense — sci-fi base, pulsing core, glossy units/turrets, enemy waves with health bars.
// Server protocol (unchanged): moveTD { roomCode, userId, x, y }, shootTD { roomCode, userId, angle },
// buildTower { roomCode, userId } (50 gold), startGame / restartGame. World is 0–100, core at (50,50), 20 ticks/s.

const CORE_MAX = 1000;
const MATCH = 180;
const WAVES = 6;
const TOWER_COST = 50;

const PALETTE = {
    red: '#ff5d73', blue: '#4f8dff', green: '#34d399', yellow: '#fbbf24',
    purple: '#a78bfa', orange: '#fb923c', pink: '#f472b6', cyan: '#22d3ee', gray: '#94a3b8',
};
const colorOf = (c) => PALETTE[c] || (typeof c === 'string' && c.startsWith('#') ? c : PALETTE.gray);
const initialOf = (p) => (p?.avatar && !/^a\d+$/.test(p.avatar) && [...p.avatar].length <= 2 ? p.avatar : (p?.name || '?').trim().charAt(0).toUpperCase());

function shade(hex, amt) {
    const n = parseInt(hex.replace('#', ''), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt)))));
    return `rgb(${ch.join(',')})`;
}
const coreColor = (hp) => (hp > 0.6 ? '#22d3ee' : hp > 0.3 ? '#fbbf24' : '#fb7185');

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
            <div className="absolute inset-0 rounded-full border border-cyan-200/20"
                style={{ background: 'radial-gradient(circle at 50% 40%, rgba(120,220,255,0.14), rgba(6,10,30,0.7) 70%)', boxShadow: `inset 0 2px 10px rgba(0,0,0,0.6), 0 0 ${active ? 22 : 10}px ${accent}55` }} />
            <div className="absolute inset-[14%] rounded-full border border-dashed border-cyan-100/15" />
            {[0, 90, 180, 270].map(a => (
                <div key={a} className="absolute left-1/2 top-1/2 w-0 h-0" style={{ transform: `rotate(${a}deg) translateY(-${size * 0.41}px)` }}>
                    <div className="-translate-x-1/2 -translate-y-1/2 border-x-[5px] border-x-transparent border-b-[6px] border-b-cyan-100/40" />
                </div>
            ))}
            <div className="absolute left-1/2 top-1/2 rounded-full pointer-events-none"
                style={{
                    width: size * 0.44, height: size * 0.44, marginLeft: -size * 0.22, marginTop: -size * 0.22,
                    transform: `translate(${knob.x}px, ${knob.y}px)`, transition: active ? 'none' : 'transform 160ms ease-out',
                    background: `radial-gradient(circle at 35% 30%, #ffffff 0%, ${accent} 38%, ${shade(accent, -0.5)} 100%)`,
                    boxShadow: `0 6px 14px rgba(0,0,0,0.5), 0 0 18px ${accent}88`,
                }} />
        </div>
    );
}

export default function CoreDefense() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const vp = useViewport();

    const gs = gameState || {
        players: [], status: 'waiting', coreHp: CORE_MAX, enemies: [], bullets: [], towers: [], lasers: [],
        playersState: {}, colors: {}, history: [],
    };
    const players = gs.players || [];
    const pStates = gs.playersState || {};
    const isHost = gs.hostId === user?.id;
    const amIPlaying = players.some(p => p.id === user?.id);
    const myState = pStates[user?.id];
    const myColor = colorOf(gs.colors?.[user?.id] || 'cyan');
    const status = gs.status;
    const coreHp = Math.max(0, gs.coreHp ?? CORE_MAX);
    const hpPct = coreHp / CORE_MAX;

    const [copied, setCopied] = useState(false);
    const [vfx, setVfx] = useState(0);
    const [firing, setFiring] = useState(false);
    const [waveBanner, setWaveBanner] = useState(null);

    const canvasRef = useRef(null);
    const stateRef = useRef(gs);
    const uidRef = useRef(user?.id);
    const joyRef = useRef({ x: 0, y: 0 });
    const keysRef = useRef({});
    const fireRef = useRef(false);
    const localRef = useRef(null);
    const faceRef = useRef(0);
    const sentRef = useRef({ x: -1, y: -1, t: 0 });
    const lastShotRef = useRef(0);
    const rEnemies = useRef(new Map());
    const rBullets = useRef(new Map());
    const rPlayers = useRef({});
    const lasersRef = useRef([]);
    const seenLasers = useRef(new Set());
    const fxRef = useRef([]); // particles + rings
    const coreHitRef = useRef(0);
    const prevRef = useRef(null);
    const seenHist = useRef(null);
    const sndRef = useRef({ coin: 0, hit: 0, pop: 0, shoot: 0 });
    const sizeRef = useRef(300);

    stateRef.current = gs;
    uidRef.current = user?.id;

    const throttled = (key, ms, fn) => {
        const now = Date.now();
        if (now - sndRef.current[key] < ms) return;
        sndRef.current[key] = now;
        fn();
    };

    const wave = Math.min(WAVES, Math.floor((MATCH - (gs.timeLeft ?? MATCH)) / (MATCH / WAVES)) + 1);

    // ---------- diff incoming state ----------
    useEffect(() => {
        const prev = prevRef.current;
        const me = gs.playersState?.[user?.id];
        if (me?.isAlive) {
            const l = localRef.current;
            if (!l || Math.hypot(l.x - me.x, l.y - me.y) > 8) localRef.current = { x: me.x, y: me.y };
        } else localRef.current = null;

        // lasers (server clears them every tick) → keep locally for a short fade
        for (const l of gs.lasers || []) {
            if (seenLasers.current.has(l.id)) continue;
            seenLasers.current.add(l.id);
            lasersRef.current.push({ ...l, t: performance.now() });
        }
        if (seenLasers.current.size > 400) seenLasers.current = new Set((gs.lasers || []).map(l => l.id));

        // history
        const hist = gs.history || [];
        if (!seenHist.current) seenHist.current = new Set(hist.map(h => h.id));
        else {
            for (const h of hist) {
                if (seenHist.current.has(h.id)) continue;
                seenHist.current.add(h.id);
                if (h.type === 'core_damage') {
                    coreHitRef.current = performance.now();
                    ring(50, 50, '#fb7185', 10);
                    const big = (h.amount || 0) >= 200 || (gs.coreHp ?? CORE_MAX) < CORE_MAX * 0.3;
                    throttled('hit', 500, () => playSound(big ? 'explode' : 'hit', { shakeScreen: big }));
                } else if (h.type === 'build_tower' && h.player === user?.id) {
                    playSound('place', { shakeScreen: false });
                }
            }
            if (seenHist.current.size > 300) seenHist.current = new Set(hist.map(h => h.id));
        }

        if (prev) {
            // enemies destroyed away from the core → burst
            const nowIds = new Set((gs.enemies || []).map(e => e.id));
            for (const e of prev.enemies || []) {
                if (nowIds.has(e.id)) continue;
                if (Math.hypot(e.x - 50, e.y - 50) < 7) continue; // reached core (handled above)
                burst(e.x, e.y, '#f472b6', 12);
                ring(e.x, e.y, '#fda4af', 4);
                throttled('pop', 120, () => playSound('pop', { haptic: false }));
            }
            const pm = prev.playersState?.[user?.id];
            if (pm && me && me.gold > pm.gold) throttled('coin', 150, () => playSound('coin', { haptic: false }));

            if (prev.status !== 'playing' && gs.status === 'playing') playSound('boost', { shakeScreen: false });
            const pw = Math.min(WAVES, Math.floor((MATCH - (prev.timeLeft ?? MATCH)) / (MATCH / WAVES)) + 1);
            const nw = Math.min(WAVES, Math.floor((MATCH - (gs.timeLeft ?? MATCH)) / (MATCH / WAVES)) + 1);
            if (gs.status === 'playing' && nw > pw) {
                setWaveBanner(nw);
                playSound('combo', { shakeScreen: false });
                setTimeout(() => setWaveBanner(null), 1600);
            }
            if (gs.status === 'playing' && gs.timeLeft !== prev.timeLeft && gs.timeLeft <= 5 && gs.timeLeft > 0) playSound('tick', { haptic: false });
            if (prev.status !== 'finished' && gs.status === 'finished') {
                if (gs.winner === 'Enemies') playSound('lose');
                else { playSound('win'); setVfx(v => v + 1); }
            }
        }
        prevRef.current = gs;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gameState]);

    function burst(x, y, color, n) {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, v = 8 + Math.random() * 18;
            fxRef.current.push({ kind: 'p', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color, size: 0.4 + Math.random() * 0.5 });
        }
        if (fxRef.current.length > 300) fxRef.current.splice(0, fxRef.current.length - 300);
    }
    function ring(x, y, color, r) { fxRef.current.push({ kind: 'r', x, y, r, life: 1, color }); }

    // ---------- actions ----------
    const canAct = () => {
        const s = stateRef.current;
        const me = s.playersState?.[uidRef.current];
        return s.status === 'playing' && me?.isAlive && s.players?.some(p => p.id === uidRef.current);
    };
    const shoot = (angle) => {
        if (!canAct()) return;
        socket?.emit('shootTD', { roomCode, userId: uidRef.current, angle });
        lastShotRef.current = performance.now();
        throttled('shoot', 110, () => playSound('shoot', { haptic: false }));
    };
    const autoAngle = () => {
        const L = localRef.current || stateRef.current.playersState?.[uidRef.current];
        if (!L) return 0;
        let best = null, bd = Infinity;
        for (const e of stateRef.current.enemies || []) {
            const d = (e.x - L.x) ** 2 + (e.y - L.y) ** 2;
            if (d < bd) { bd = d; best = e; }
        }
        return best ? Math.atan2(best.y - L.y, best.x - L.x) : faceRef.current;
    };
    const buildTower = () => {
        if (!canAct()) return;
        const me = stateRef.current.playersState?.[uidRef.current];
        if ((me?.gold || 0) < TOWER_COST) { playSound('error', { shakeScreen: false }); return; }
        // send the latest predicted position first so the turret lands under the player
        const L = localRef.current;
        if (L) socket?.emit('moveTD', { roomCode, userId: uidRef.current, x: L.x, y: L.y });
        socket?.emit('buildTower', { roomCode, userId: uidRef.current });
    };
    const buildRef = useRef(buildTower);
    buildRef.current = buildTower;

    // keyboard: WASD/arrows move, Space hold = fire, B = build
    useEffect(() => {
        const map = { arrowup: 'u', w: 'u', arrowdown: 'd', s: 'd', arrowleft: 'l', a: 'l', arrowright: 'r', d: 'r' };
        const kd = (e) => {
            const k = map[e.key?.toLowerCase()];
            if (k) { keysRef.current[k] = true; e.preventDefault(); }
            if (e.code === 'Space') { e.preventDefault(); fireRef.current = true; setFiring(true); }
            if (e.code === 'KeyB' && !e.repeat) buildRef.current();
        };
        const ku = (e) => {
            const k = map[e.key?.toLowerCase()];
            if (k) keysRef.current[k] = false;
            if (e.code === 'Space') { fireRef.current = false; setFiring(false); }
        };
        window.addEventListener('keydown', kd);
        window.addEventListener('keyup', ku);
        return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
    }, []);

    // tap arena → shoot towards the tap
    const onArenaDown = (e) => {
        if (!canAct()) return;
        const r = e.currentTarget.getBoundingClientRect();
        const wx = ((e.clientX - r.left) / r.width) * 100, wy = ((e.clientY - r.top) / r.height) * 100;
        const L = localRef.current || myState;
        if (!L) return;
        const a = Math.atan2(wy - L.y, wx - L.x);
        faceRef.current = a;
        shoot(a);
    };

    // ---------- render / input loop ----------
    useEffect(() => {
        const cv = canvasRef.current;
        const ctx = cv?.getContext('2d');
        if (!ctx) return;
        let raf, last = performance.now();

        const fit = () => {
            const size = cv.parentElement?.clientWidth || 300;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
            cv.style.width = `${size}px`; cv.style.height = `${size}px`;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            sizeRef.current = size;
        };
        fit();
        const ro = new ResizeObserver(fit);
        if (cv.parentElement) ro.observe(cv.parentElement);

        const loop = (t) => {
            const dt = Math.min(0.05, (t - last) / 1000);
            last = t;
            const s = stateRef.current;
            const uid = uidRef.current;
            const ps = s.playersState || {};
            const me = ps[uid];
            const W = sizeRef.current, S = W / 100;
            const X = (v) => v * S;
            const time = t / 1000;
            const playing = s.status === 'playing';

            // --- movement prediction + emit ---
            if (playing && me?.isAlive && localRef.current) {
                const k = keysRef.current;
                let vx = joyRef.current.x + (k.r ? 1 : 0) - (k.l ? 1 : 0);
                let vy = joyRef.current.y + (k.d ? 1 : 0) - (k.u ? 1 : 0);
                const m = Math.hypot(vx, vy);
                if (m > 1) { vx /= m; vy /= m; }
                const L = localRef.current;
                if (m > 0.1) {
                    L.x = Math.max(0, Math.min(100, L.x + vx * 24 * dt));
                    L.y = Math.max(0, Math.min(100, L.y + vy * 24 * dt));
                    faceRef.current = Math.atan2(vy, vx);
                }
                const sn = sentRef.current;
                if (t - sn.t > 50 && (Math.abs(L.x - sn.x) > 0.02 || Math.abs(L.y - sn.y) > 0.02)) {
                    socket?.emit('moveTD', { roomCode, userId: uid, x: L.x, y: L.y });
                    sentRef.current = { x: L.x, y: L.y, t };
                }
                if (fireRef.current && t - lastShotRef.current > 200) shoot(autoAngle());
            }

            // --- smoothing ---
            const kS = 1 - Math.exp(-dt * 16);
            const em = rEnemies.current;
            const alive = new Set();
            for (const e of s.enemies || []) {
                alive.add(e.id);
                const c = em.get(e.id);
                if (!c) em.set(e.id, { x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, hpShown: e.hp / e.maxHp, born: t });
                else {
                    // drift toward core between server ticks, then ease to server position
                    const dx = 50 - c.x, dy = 50 - c.y, d = Math.hypot(dx, dy) || 1;
                    c.x += (dx / d) * (e.speed || 0.4) * 20 * dt * 0.6;
                    c.y += (dy / d) * (e.speed || 0.4) * 20 * dt * 0.6;
                    c.x += (e.x - c.x) * kS; c.y += (e.y - c.y) * kS;
                    c.hp = e.hp; c.maxHp = e.maxHp;
                    c.hpShown += (e.hp / e.maxHp - c.hpShown) * (1 - Math.exp(-dt * 10));
                }
            }
            for (const id of em.keys()) if (!alive.has(id)) em.delete(id);

            const bm = rBullets.current;
            const balive = new Set();
            for (const b of s.bullets || []) {
                balive.add(b.id);
                const c = bm.get(b.id);
                if (!c || c.sx !== b.x || c.sy !== b.y) bm.set(b.id, { x: b.x, y: b.y, sx: b.x, sy: b.y, vx: b.vx, vy: b.vy, owner: b.ownerId });
                else { c.x += c.vx * 20 * dt; c.y += c.vy * 20 * dt; }
            }
            for (const id of bm.keys()) if (!balive.has(id)) bm.delete(id);

            const rp = rPlayers.current;
            for (const p of s.players || []) {
                const st = ps[p.id];
                if (!st?.isAlive) { delete rp[p.id]; continue; }
                const target = p.id === uid && localRef.current ? localRef.current : st;
                const c = rp[p.id];
                if (!c || Math.hypot(c.x - target.x, c.y - target.y) > 15) rp[p.id] = { x: target.x, y: target.y, a: 0 };
                else {
                    const kk = p.id === uid ? 1 : 1 - Math.exp(-dt * 14);
                    const nx = c.x + (target.x - c.x) * kk, ny = c.y + (target.y - c.y) * kk;
                    if (Math.hypot(nx - c.x, ny - c.y) > 0.01) c.a = Math.atan2(ny - c.y, nx - c.x);
                    c.x = nx; c.y = ny;
                }
            }

            // --- draw: floor ---
            ctx.clearRect(0, 0, W, W);
            const bg = ctx.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W * 0.75);
            bg.addColorStop(0, '#14204f'); bg.addColorStop(0.55, '#0b1233'); bg.addColorStop(1, '#050817');
            ctx.fillStyle = bg; ctx.fillRect(0, 0, W, W);
            // panel grid
            ctx.strokeStyle = 'rgba(120,160,255,0.08)'; ctx.lineWidth = 1;
            ctx.beginPath();
            for (let g = 0; g <= 100; g += 10) { ctx.moveTo(X(g) + 0.5, 0); ctx.lineTo(X(g) + 0.5, W); ctx.moveTo(0, X(g) + 0.5); ctx.lineTo(W, X(g) + 0.5); }
            ctx.stroke();
            // lanes from portals to core
            ctx.save();
            ctx.setLineDash([X(1.2), X(1.8)]);
            ctx.lineDashOffset = -time * X(4);
            ctx.strokeStyle = 'rgba(251,113,133,0.16)'; ctx.lineWidth = X(1.6);
            ctx.beginPath();
            for (const [cx, cy] of [[0, 0], [100, 0], [0, 100], [100, 100]]) { ctx.moveTo(X(cx), X(cy)); ctx.lineTo(X(50), X(50)); }
            ctx.stroke();
            ctx.restore();
            // defense rings
            for (const [r, a] of [[14, 0.16], [26, 0.1], [38, 0.06]]) {
                ctx.beginPath(); ctx.arc(X(50), X(50), X(r), 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(103,232,249,${a})`; ctx.lineWidth = 1.5; ctx.stroke();
            }
            // spawn portals
            for (const [cx, cy] of [[0, 0], [100, 0], [0, 100], [100, 100]]) {
                const pr = X(9 + Math.sin(time * 2 + cx) * 0.8);
                const g = ctx.createRadialGradient(X(cx), X(cy), 0, X(cx), X(cy), pr);
                g.addColorStop(0, 'rgba(244,63,94,0.55)'); g.addColorStop(0.5, 'rgba(190,24,93,0.22)'); g.addColorStop(1, 'rgba(190,24,93,0)');
                ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X(cx), X(cy), pr, 0, Math.PI * 2); ctx.fill();
                ctx.save(); ctx.translate(X(cx), X(cy)); ctx.rotate(time * 0.8);
                ctx.strokeStyle = 'rgba(253,164,175,0.5)'; ctx.lineWidth = 2; ctx.setLineDash([4, 6]);
                ctx.beginPath(); ctx.arc(0, 0, X(5), 0, Math.PI * 2); ctx.stroke(); ctx.restore();
            }

            // --- core ---
            const hp = Math.max(0, (s.coreHp ?? CORE_MAX) / CORE_MAX);
            const cc = coreColor(hp);
            const hitAge = (t - coreHitRef.current) / 1000;
            const pulse = 1 + 0.05 * Math.sin(time * 3) + (hitAge < 0.35 ? 0.06 * (1 - hitAge / 0.35) : 0);
            ctx.save();
            ctx.translate(X(50), X(50));
            // hex base
            ctx.beginPath();
            for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; ctx.lineTo(Math.cos(a) * X(9.5), Math.sin(a) * X(9.5)); }
            ctx.closePath();
            const hb = ctx.createLinearGradient(0, -X(9.5), 0, X(9.5));
            hb.addColorStop(0, '#3b4a8a'); hb.addColorStop(1, '#151d45');
            ctx.fillStyle = hb; ctx.fill();
            ctx.strokeStyle = 'rgba(165,180,252,0.6)'; ctx.lineWidth = 2; ctx.stroke();
            // glow
            const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, X(14) * pulse);
            gl.addColorStop(0, `${cc}88`); gl.addColorStop(1, `${cc}00`);
            ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(0, 0, X(14) * pulse, 0, Math.PI * 2); ctx.fill();
            // rotating shield arcs (fewer as HP drops)
            ctx.save(); ctx.rotate(time * 0.9);
            ctx.strokeStyle = cc; ctx.lineWidth = X(0.7); ctx.lineCap = 'round';
            const segs = Math.max(1, Math.ceil(hp * 6));
            for (let i = 0; i < segs; i++) { ctx.beginPath(); ctx.arc(0, 0, X(7.6), i * Math.PI / 3 + 0.12, (i + 1) * Math.PI / 3 - 0.12); ctx.stroke(); }
            ctx.restore();
            // orb
            const orbR = X(5) * pulse;
            const og = ctx.createRadialGradient(-orbR * 0.35, -orbR * 0.4, orbR * 0.05, 0, 0, orbR);
            og.addColorStop(0, '#ffffff'); og.addColorStop(0.35, shade(cc, 0.3)); og.addColorStop(1, shade(cc, -0.45));
            ctx.shadowColor = cc; ctx.shadowBlur = 18;
            ctx.fillStyle = og; ctx.beginPath(); ctx.arc(0, 0, orbR, 0, Math.PI * 2); ctx.fill();
            ctx.shadowBlur = 0;
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.beginPath(); ctx.ellipse(-orbR * 0.35, -orbR * 0.45, orbR * 0.35, orbR * 0.18, -0.5, 0, Math.PI * 2); ctx.fill();
            ctx.restore();

            // --- turrets ---
            for (const tw of s.towers || []) {
                const col = colorOf(s.colors?.[tw.ownerId]);
                let aim = -Math.PI / 2, bd = 30 * 30;
                for (const e of em.values()) { const d = (e.x - tw.x) ** 2 + (e.y - tw.y) ** 2; if (d < bd) { bd = d; aim = Math.atan2(e.y - tw.y, e.x - tw.x); } }
                const tx = X(tw.x), ty = X(tw.y), R = X(3);
                ctx.save(); ctx.translate(tx, ty);
                ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(R * 0.15, R * 0.3, R * 1.05, R * 0.9, 0, 0, Math.PI * 2); ctx.fill();
                ctx.beginPath();
                for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R); }
                ctx.closePath();
                const tg = ctx.createLinearGradient(0, -R, 0, R); tg.addColorStop(0, '#64748b'); tg.addColorStop(1, '#1e293b');
                ctx.fillStyle = tg; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
                ctx.rotate(aim);
                ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, -R * 0.18, R * 1.25, R * 0.36);
                ctx.fillStyle = col; ctx.fillRect(R * 1.05, -R * 0.22, R * 0.3, R * 0.44);
                const dg = ctx.createRadialGradient(-R * 0.2, -R * 0.2, 0, 0, 0, R * 0.6);
                dg.addColorStop(0, '#fff'); dg.addColorStop(0.4, col); dg.addColorStop(1, shade(col, -0.5));
                ctx.fillStyle = dg; ctx.beginPath(); ctx.arc(0, 0, R * 0.58, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
            }

            // --- lasers (fade) ---
            const ls = lasersRef.current;
            for (let i = ls.length - 1; i >= 0; i--) {
                const l = ls[i];
                const age = (t - l.t) / 260;
                if (age >= 1) { ls.splice(i, 1); continue; }
                ctx.save();
                ctx.globalAlpha = 1 - age;
                ctx.strokeStyle = '#a5b4fc'; ctx.lineCap = 'round';
                ctx.shadowColor = '#818cf8'; ctx.shadowBlur = 12;
                ctx.lineWidth = X(0.9) * (1 - age * 0.5);
                ctx.beginPath(); ctx.moveTo(X(l.startX), X(l.startY)); ctx.lineTo(X(l.endX), X(l.endY)); ctx.stroke();
                ctx.lineWidth = X(0.3); ctx.strokeStyle = '#fff';
                ctx.beginPath(); ctx.moveTo(X(l.startX), X(l.startY)); ctx.lineTo(X(l.endX), X(l.endY)); ctx.stroke();
                ctx.restore();
            }

            // --- enemies ---
            for (const e of em.values()) {
                const big = e.maxHp >= 200;
                const R = X(big ? 2.9 : 2.3) * Math.min(1, (t - e.born) / 250 + 0.4);
                const ex = X(e.x), ey = X(e.y);
                const face = Math.atan2(50 - e.y, 50 - e.x);
                ctx.save(); ctx.translate(ex, ey);
                ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(R * 0.1, R * 0.35, R, R * 0.75, 0, 0, Math.PI * 2); ctx.fill();
                ctx.rotate(face);
                // legs
                ctx.strokeStyle = big ? '#7e22ce' : '#9f1239'; ctx.lineWidth = Math.max(1.2, R * 0.16); ctx.lineCap = 'round';
                const wig = Math.sin(time * 14 + e.x) * 0.25;
                for (const sgn of [-1, 1]) for (const off of [-0.5, 0, 0.5]) {
                    ctx.beginPath(); ctx.moveTo(off * R, 0); ctx.lineTo(off * R + (wig * sgn) * R, sgn * R * 1.25); ctx.stroke();
                }
                const eg = ctx.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.05, 0, 0, R);
                if (big) { eg.addColorStop(0, '#f5d0fe'); eg.addColorStop(0.45, '#a855f7'); eg.addColorStop(1, '#4c1d95'); }
                else { eg.addColorStop(0, '#fecdd3'); eg.addColorStop(0.45, '#f43f5e'); eg.addColorStop(1, '#881337'); }
                ctx.fillStyle = eg; ctx.beginPath(); ctx.ellipse(0, 0, R * 1.05, R * 0.85, 0, 0, Math.PI * 2); ctx.fill();
                // eyes
                ctx.fillStyle = '#fef08a';
                ctx.beginPath(); ctx.arc(R * 0.55, -R * 0.28, R * 0.16, 0, Math.PI * 2); ctx.arc(R * 0.55, R * 0.28, R * 0.16, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = 'rgba(255,255,255,0.45)';
                ctx.beginPath(); ctx.ellipse(-R * 0.3, -R * 0.35, R * 0.35, R * 0.16, -0.4, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
                // hp bar
                const bw = Math.max(16, R * 2.4), bh = 3.5;
                ctx.fillStyle = 'rgba(0,0,0,0.6)';
                roundRect(ctx, ex - bw / 2 - 1, ey - R - 9, bw + 2, bh + 2, 2.5); ctx.fill();
                const hpf = Math.max(0, Math.min(1, e.hpShown));
                ctx.fillStyle = hpf > 0.5 ? '#4ade80' : hpf > 0.25 ? '#facc15' : '#f87171';
                roundRect(ctx, ex - bw / 2, ey - R - 8, bw * hpf, bh, 2); ctx.fill();
            }

            // --- bullets (tracers) ---
            for (const b of bm.values()) {
                const col = colorOf(s.colors?.[b.owner] || 'cyan');
                const hx = X(b.x), hy = X(b.y);
                const tx = X(b.x - b.vx * 1.6), ty = X(b.y - b.vy * 1.6);
                const g = ctx.createLinearGradient(tx, ty, hx, hy);
                g.addColorStop(0, `${col}00`); g.addColorStop(1, col);
                ctx.strokeStyle = g; ctx.lineWidth = X(0.8); ctx.lineCap = 'round';
                ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
                ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx, hy, X(0.45), 0, Math.PI * 2); ctx.fill();
            }

            // --- players ---
            for (const p of s.players || []) {
                const c = rp[p.id];
                if (!c) continue;
                const col = colorOf(s.colors?.[p.id]);
                const isMe = p.id === uid;
                const px = X(c.x), py = X(c.y), R = X(2.6);
                const face = isMe ? faceRef.current : c.a;
                ctx.save(); ctx.translate(px, py);
                if (isMe) {
                    ctx.strokeStyle = `${col}55`; ctx.lineWidth = 2;
                    ctx.beginPath(); ctx.arc(0, 0, R * 1.6 + Math.sin(time * 4) * 1.5, 0, Math.PI * 2); ctx.stroke();
                }
                ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(R * 0.15, R * 0.35, R, R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
                ctx.save(); ctx.rotate(face);
                ctx.fillStyle = '#e2e8f0'; roundRect(ctx, R * 0.4, -R * 0.22, R * 1.0, R * 0.44, R * 0.15); ctx.fill();
                ctx.restore();
                const pg = ctx.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.05, 0, 0, R);
                pg.addColorStop(0, '#fff'); pg.addColorStop(0.35, shade(col, 0.2)); pg.addColorStop(1, shade(col, -0.5));
                ctx.shadowColor = col; ctx.shadowBlur = isMe ? 14 : 8;
                ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
                ctx.shadowBlur = 0;
                ctx.strokeStyle = isMe ? '#fff' : shade(col, -0.4); ctx.lineWidth = isMe ? 2 : 1.2; ctx.stroke();
                ctx.fillStyle = 'rgba(10,15,40,0.55)'; ctx.beginPath(); ctx.arc(0, 0, R * 0.42, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.ellipse(-R * 0.35, -R * 0.45, R * 0.32, R * 0.16, -0.5, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
                // label
                const name = isMe ? 'You' : (p.name || 'Player').slice(0, 10);
                ctx.font = '800 10px Outfit, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
                const tw = ctx.measureText(name).width + 8;
                ctx.fillStyle = 'rgba(0,0,0,0.55)'; roundRect(ctx, px - tw / 2, py - R - 17, tw, 13, 6); ctx.fill();
                ctx.fillStyle = isMe ? '#fff' : shade(col, 0.4); ctx.fillText(name, px, py - R - 5);
            }

            // --- fx ---
            const fx = fxRef.current;
            for (let i = fx.length - 1; i >= 0; i--) {
                const f = fx[i];
                if (f.kind === 'p') {
                    f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 0.9; f.vy *= 0.9; f.life -= dt * 2.2;
                    if (f.life <= 0) { fx.splice(i, 1); continue; }
                    ctx.globalAlpha = f.life; ctx.fillStyle = f.color;
                    ctx.beginPath(); ctx.arc(X(f.x), X(f.y), Math.max(1, X(f.size) * f.life), 0, Math.PI * 2); ctx.fill();
                } else {
                    f.life -= dt * 2.4;
                    if (f.life <= 0) { fx.splice(i, 1); continue; }
                    ctx.globalAlpha = f.life * 0.8; ctx.strokeStyle = f.color; ctx.lineWidth = 2;
                    ctx.beginPath(); ctx.arc(X(f.x), X(f.y), X(f.r * (1.6 - f.life * 0.6)), 0, Math.PI * 2); ctx.stroke();
                }
            }
            ctx.globalAlpha = 1;

            // vignette
            const vg = ctx.createRadialGradient(W / 2, W / 2, W * 0.4, W / 2, W / 2, W * 0.72);
            vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)');
            ctx.fillStyle = vg; ctx.fillRect(0, 0, W, W);

            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => { cancelAnimationFrame(raf); ro.disconnect(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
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

    const fireDown = (e) => { e.preventDefault(); fireRef.current = true; setFiring(true); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ } };
    const fireUp = () => { fireRef.current = false; setFiring(false); };

    const sorted = [...players].sort((a, b) => (pStates[b.id]?.kills || 0) - (pStates[a.id]?.kills || 0));
    const tl = Math.max(0, gs.timeLeft ?? MATCH);
    const timeStr = `${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}`;
    const low = status === 'playing' && tl <= 10;
    const gold = myState?.gold || 0;
    const canBuild = gold >= TOWER_COST;
    const lost = gs.winner === 'Enemies';
    const mvp = players.find(p => p.id === gs.winner);
    const cc = coreColor(hpPct);

    const arenaPx = Math.max(240, Math.min(vp.w - 24, vp.h - 330, 520));
    const joySize = Math.max(108, Math.min(132, vp.w * 0.32));
    const controls = status === 'playing' && amIPlaying && myState?.isAlive;

    let statusLine;
    if (status === 'waiting') statusLine = players.length < 2 ? `Share code ${roomCode} — up to 4 defenders` : (isHost ? 'Squad ready? Tap Start defense' : 'Waiting for host to start…');
    else if (status === 'playing') statusLine = !amIPlaying ? 'Watching the defense' : canBuild ? 'Turret ready — tap BUILD to place it here' : 'Hold FIRE to auto-aim · tap the map to aim';
    else statusLine = lost ? 'The core fell' : 'Core held!';

    return (
        <div className="fixed inset-0 overflow-hidden text-white select-none flex flex-col items-center bg-[radial-gradient(ellipse_at_top,#1e2a6e_0%,#0c1238_50%,#04061a_100%)] pb-[max(env(safe-area-inset-bottom),10px)]"
            style={{ touchAction: 'none' }}>
            <style>{`
                @keyframes cdBanner { 0% { transform: translateY(8px) scale(.94); opacity: 0 } 20% { transform: translateY(0) scale(1); opacity: 1 } 80% { opacity: 1 } 100% { opacity: 0; transform: translateY(-6px) } }
                .cd-banner { animation: cdBanner 1.6s ease-out forwards; }
                @keyframes cdReady { 0%,100% { box-shadow: 0 8px 0 #3730a3, 0 0 0 0 rgba(129,140,248,0) } 50% { box-shadow: 0 8px 0 #3730a3, 0 0 22px 2px rgba(129,140,248,.55) } }
                .cd-ready { animation: cdReady 1.8s ease-in-out infinite; }
            `}</style>
            <EmojiOverlay />
            <VFXOverlay type="victory" trigger={vfx} message="CORE HELD" />

            {/* Header */}
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={leaveRoom} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none">Core Defense</div>
                    <button onClick={copyCode} className="mt-1 flex items-center gap-1 text-xs text-cyan-200/90 font-mono tracking-[0.25em]">
                        {roomCode}{copied ? <Check size={11} /> : <Copy size={11} className="opacity-70" />}
                    </button>
                </div>
                <div className="flex-1 flex justify-center">
                    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-display font-extrabold tabular-nums text-base ${low ? 'bg-emerald-500/20 border-emerald-300/40 text-emerald-100' : 'bg-black/30 border-white/15'}`}>
                        <Clock size={14} className={low ? 'text-emerald-300' : 'text-cyan-300'} />{timeStr}
                    </div>
                </div>
                <VoiceChat />
            </header>

            {/* HUD: core HP + wave */}
            <div className="flex items-center gap-2 px-3 mb-2" style={{ width: Math.min(vp.w, arenaPx + 24) }}>
                <div className="flex-1 rounded-2xl bg-black/30 border border-white/10 px-3 py-2">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                        <span className="flex items-center gap-1 text-cyan-100/80"><Shield size={11} style={{ color: cc }} /> Core</span>
                        <span className="tabular-nums text-white/80">{coreHp} / {CORE_MAX}</span>
                    </div>
                    <div className="mt-1 h-3 rounded-full bg-black/50 overflow-hidden border border-white/10">
                        <div className="h-full rounded-full transition-[width] duration-300 relative"
                            style={{ width: `${hpPct * 100}%`, background: `linear-gradient(180deg, ${shade(cc, 0.35)}, ${cc} 55%, ${shade(cc, -0.35)})`, boxShadow: `0 0 10px ${cc}88` }}>
                            <div className="absolute inset-x-1 top-0.5 h-1 rounded-full bg-white/35" />
                        </div>
                    </div>
                </div>
                <div className="shrink-0 rounded-2xl bg-black/30 border border-white/10 px-3 py-1.5 text-center">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-rose-200/80">Wave</div>
                    <div className="font-display font-extrabold text-lg leading-tight tabular-nums">{wave}<span className="text-white/40 text-sm">/{WAVES}</span></div>
                </div>
            </div>

            {/* Arena */}
            <div className="relative rounded-[22px] p-[2px] bg-gradient-to-br from-cyan-200/60 via-indigo-400/30 to-rose-400/40 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.9)]">
                <div className="relative rounded-[20px] overflow-hidden" style={{ width: arenaPx, height: arenaPx, touchAction: 'none' }}
                    onPointerDown={onArenaDown} data-fx="off">
                    <canvas ref={canvasRef} className="absolute inset-0 block" />

                    {/* squad chips */}
                    {status !== 'waiting' && (
                        <div className="absolute top-2 right-2 flex flex-col items-end gap-1 pointer-events-none">
                            {sorted.slice(0, 4).map(p => {
                                const col = colorOf(gs.colors?.[p.id]);
                                return (
                                    <div key={p.id} className="flex items-center gap-1.5 rounded-full bg-black/45 border border-white/10 pl-0.5 pr-2 py-0.5 text-[10px] font-bold">
                                        <span className="w-4 h-4 rounded-full grid place-items-center text-[9px]" style={{ background: col }}>{initialOf(p)}</span>
                                        <span className="max-w-[60px] truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                        <span className="text-rose-200 tabular-nums">{pStates[p.id]?.kills || 0}</span>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {waveBanner && (
                        <div className="absolute inset-x-0 top-[38%] flex justify-center pointer-events-none">
                            <div className="cd-banner px-5 py-2 rounded-2xl bg-black/55 border border-rose-300/30 font-display font-extrabold text-2xl tracking-wide">
                                Wave {waveBanner}
                            </div>
                        </div>
                    )}

                    {/* lobby */}
                    {status === 'waiting' && (
                        <div className="absolute inset-0 z-30 grid place-items-center p-3 bg-[#050817]/75 backdrop-blur-[2px]">
                            <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-center w-full">
                                <div className="font-display font-extrabold text-2xl">Protect the core</div>
                                <div className="text-xs text-cyan-100/70 mt-0.5">Survive 6 waves together. Kills earn gold for turrets.</div>
                                <div className="mt-3 text-[11px] uppercase tracking-[0.2em] text-cyan-200/70 font-bold">Room code</div>
                                <button onClick={copyCode} className="mt-1 mx-auto flex items-center gap-2 px-4 py-2 rounded-2xl bg-black/35 border border-white/15">
                                    <span className="font-mono font-extrabold text-3xl tracking-[0.25em]">{roomCode}</span>
                                    {copied ? <Check size={18} className="text-emerald-300" /> : <Copy size={18} className="text-white/70" />}
                                </button>
                                <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                                    {players.map(p => (
                                        <div key={p.id} className="flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-white/10 border border-white/10">
                                            <span className="w-6 h-6 rounded-full grid place-items-center text-[11px] font-extrabold" style={{ background: colorOf(gs.colors?.[p.id]) }}>{initialOf(p)}</span>
                                            <span className="text-xs font-semibold max-w-[80px] truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-1.5 text-xs text-white/60 flex items-center justify-center gap-1"><Users size={12} /> {players.length} defender{players.length === 1 ? '' : 's'}</div>
                                {isHost ? (
                                    <button onClick={startGame} className="btn-primary mt-3 px-8 text-lg" style={{ background: 'linear-gradient(135deg,#22d3ee,#4f46e5)' }}>Start defense</button>
                                ) : (
                                    <div className="mt-3 text-cyan-100 font-semibold">Waiting for host…</div>
                                )}
                            </motion.div>
                        </div>
                    )}
                </div>
            </div>

            <div className="mt-2 text-sm font-bold text-center px-4 text-cyan-50/85 min-h-[20px]">{statusLine}</div>

            {/* Controls */}
            <div className="flex-1 min-h-0 w-full max-w-xl flex items-end justify-between px-4 pb-1">
                {controls ? (
                    <>
                        <Joystick size={joySize} vecRef={joyRef} accent={myColor} />
                        <div className="flex flex-col items-center gap-1.5">
                            <div className="flex items-center gap-2 text-xs font-bold">
                                <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-black/35 border border-amber-300/25 text-amber-200 tabular-nums"><Coins size={12} /> {gold}</span>
                                <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-black/35 border border-rose-300/25 text-rose-200 tabular-nums"><Target size={12} /> {myState?.kills || 0}</span>
                            </div>
                            <div className="flex items-end gap-3">
                                <button onClick={buildTower} data-fx="off" aria-label="Build turret"
                                    className={`relative w-[62px] h-[62px] rounded-2xl flex flex-col items-center justify-center font-extrabold text-[10px] transition-transform active:translate-y-1 ${canBuild ? 'cd-ready text-white' : 'text-white/45'}`}
                                    style={{
                                        touchAction: 'none',
                                        background: canBuild ? 'linear-gradient(180deg,#a5b4fc,#6366f1 45%,#4338ca)' : 'linear-gradient(180deg,#475569,#334155)',
                                        boxShadow: canBuild ? '0 8px 0 #3730a3' : '0 6px 0 #1e293b',
                                    }}>
                                    <Shield size={22} />
                                    <span>BUILD</span>
                                    <span className={`absolute -top-2 -right-2 px-1.5 rounded-full text-[9px] ${canBuild ? 'bg-amber-300 text-slate-900' : 'bg-slate-700 text-white/60'}`}>{TOWER_COST}</span>
                                    <span className="absolute inset-x-2 top-1 h-1/3 rounded-xl bg-white/20 pointer-events-none" />
                                </button>
                                <button onPointerDown={fireDown} onPointerUp={fireUp} onPointerCancel={fireUp} onLostPointerCapture={fireUp}
                                    data-fx="off" aria-label="Hold to fire"
                                    className="relative w-[92px] h-[92px] rounded-full flex flex-col items-center justify-center font-extrabold text-xs text-white"
                                    style={{
                                        touchAction: 'none',
                                        background: 'radial-gradient(circle at 35% 30%, #a5f3fc 0%, #06b6d4 40%, #0e7490 100%)',
                                        boxShadow: firing ? '0 3px 0 #155e75, 0 0 26px rgba(34,211,238,0.6)' : '0 9px 0 #155e75, 0 14px 22px rgba(0,0,0,0.5)',
                                        transform: firing ? 'translateY(6px)' : 'none',
                                        transition: 'transform 80ms, box-shadow 80ms',
                                    }}>
                                    <Crosshair size={30} />
                                    <span>FIRE</span>
                                    <span className="absolute left-4 top-2.5 w-8 h-4 rounded-full bg-white/40 -rotate-[25deg] pointer-events-none" />
                                </button>
                            </div>
                        </div>
                    </>
                ) : <div />}
            </div>

            {/* Game over */}
            <AnimatePresence>
                {status === 'finished' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 grid place-items-center p-4 bg-black/70 backdrop-blur-sm">
                        <motion.div initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }}
                            className={`w-full max-w-[360px] rounded-[28px] p-5 text-center border shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)] ${lost ? 'bg-gradient-to-b from-[#4a1730] to-[#14060d] border-rose-300/20' : 'bg-gradient-to-b from-[#1d3a7a] to-[#070c24] border-cyan-200/20'}`}>
                            {lost
                                ? <Shield size={44} className="mx-auto text-rose-300" />
                                : <Crown size={44} className="mx-auto text-amber-300 drop-shadow-[0_0_14px_rgba(251,191,36,0.6)]" />}
                            <div className="mt-2 font-display font-extrabold text-3xl">{lost ? 'Core destroyed' : 'You won! 🎉'}</div>
                            <div className="text-sm text-white/65">{lost ? `The swarm broke through on wave ${wave}.` : 'The core held through every wave.'}</div>
                            {!lost && mvp && (
                                <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-300/15 border border-amber-300/30 text-amber-100 text-sm font-bold">
                                    <Crown size={14} /> MVP: {mvp.id === user?.id ? 'You' : mvp.name}
                                </div>
                            )}
                            <div className="mt-4 space-y-1.5 max-h-[36vh] overflow-y-auto no-scrollbar">
                                {sorted.map((p, i) => {
                                    const col = colorOf(gs.colors?.[p.id]);
                                    return (
                                        <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl border ${p.id === user?.id ? 'bg-cyan-400/15 border-cyan-300/40' : 'bg-white/5 border-white/10'}`}>
                                            <span className="w-5 font-extrabold text-white/60 tabular-nums">{i + 1}</span>
                                            <span className="w-7 h-7 rounded-full grid place-items-center text-xs font-extrabold" style={{ background: col }}>{initialOf(p)}</span>
                                            <span className="flex-1 text-left font-semibold truncate">{p.id === user?.id ? 'You' : p.name}</span>
                                            <span className="flex items-center gap-1 text-xs text-amber-200/80 tabular-nums"><Coins size={11} />{pStates[p.id]?.gold || 0}</span>
                                            <span className="w-12 text-right font-display font-extrabold tabular-nums">{pStates[p.id]?.kills || 0} <span className="text-[10px] text-white/50">KO</span></span>
                                        </div>
                                    );
                                })}
                            </div>
                            <div className="mt-4 flex gap-2">
                                {isHost ? (
                                    <button onClick={restartGame} className="btn-primary flex-1" style={{ background: 'linear-gradient(135deg,#22d3ee,#4f46e5)' }}><RotateCcw size={18} /> Play again</button>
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
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
}
