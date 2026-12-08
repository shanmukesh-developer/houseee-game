import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../context/AppContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
    ArrowLeft, Copy, Check, RotateCcw, Clock, Users, Crosshair, Coins,
    Target, Shield, Crown, HelpCircle, Home as HomeIcon, Pause, Play, Bot,
} from 'lucide-react';
import VFXOverlay from '../components/VFXOverlay';
import EmojiOverlay from '../components/EmojiOverlay';
import VoiceChat from '../components/VoiceChat';
import PortraitAvatar from '../components/Avatar';
import { playSound } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { ringBurst, popText } from '../utils/rush';

// Core Defense — sci-fi base, pulsing core, glossy units/turrets, enemy waves with health bars.
// Server protocol (unchanged): moveTD { roomCode, userId, x, y }, shootTD { roomCode, userId, angle },
// buildTower { roomCode, userId } (50 gold), startGame / restartGame. World is 0–100, core at (50,50), 20 ticks/s.
// Smoothness: enemies & bullets move deterministically on the server, so they are extrapolated exactly from the
// last tick; squad-mates are interpolated from a snapshot buffer; all glossy art is cached sprites (no shadowBlur).
// Twist (client-only): "Squad Streak" — kills by anyone on the team within 2 s chain into a shared streak that
// overcharges the core visuals (gold ring, faster shield spin) and gets called out at milestones.

const SEEN_KEY = 'sv_seen_coredefense';
const STREAK_WINDOW = 2000;
const CORE_MAX = 1000;
const MATCH = 180;
const WAVES = 6;
const TOWER_COST = 50;
const TURRET_RANGE = 30;
const CORE_EXCLUSION_R = 8;
const TURRET_MIN_SEP = 7;

const PALETTE = {
    red: '#ff5d73', blue: '#4f8dff', green: '#34d399', yellow: '#fbbf24',
    purple: '#a78bfa', orange: '#fb923c', pink: '#f472b6', cyan: '#22d3ee', gray: '#94a3b8',
};
const colorOf = (c) => PALETTE[c] || (typeof c === 'string' && c.startsWith('#') ? c : PALETTE.gray);
const isPortrait = (a) => typeof a === 'string' && /^a\d+$/.test(a);
const initialOf = (p) => (p?.avatar && !isPortrait(p.avatar) && [...p.avatar].length <= 2 ? p.avatar : (p?.name || '?').trim().charAt(0).toUpperCase());

function shade(hex, amt) {
    const n = parseInt(hex.replace('#', ''), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt)))));
    return `rgb(${ch.join(',')})`;
}
const coreColor = (hp) => (hp > 0.6 ? '#22d3ee' : hp > 0.3 ? '#fbbf24' : '#fb7185');
const clampWorld = (v) => Math.max(4, Math.min(96, v));

function getBuildCheck(x, y, towers) {
    const cDist = Math.hypot(x - 50, y - 50);
    if (cDist < CORE_EXCLUSION_R) return { ok: false, reason: 'core', dist: cDist, turret: null };
    let nearest = null;
    let nd = Infinity;
    for (const tw of towers || []) {
        const d = Math.hypot(x - tw.x, y - tw.y);
        if (d < nd) { nd = d; nearest = tw; }
    }
    if (nd < TURRET_MIN_SEP) return { ok: false, reason: 'turret', dist: nd, turret: nearest };
    return { ok: true, reason: null, dist: nd, turret: null };
}

function nudgeClearOfBlock(x, y, check, faceAngle) {
    if (check.reason === 'core') {
        const d = check.dist;
        const ux = d > 0.2 ? (x - 50) / d : Math.cos(faceAngle);
        const uy = d > 0.2 ? (y - 50) / d : Math.sin(faceAngle);
        return { x: clampWorld(50 + ux * (CORE_EXCLUSION_R + 1.2)), y: clampWorld(50 + uy * (CORE_EXCLUSION_R + 1.2)) };
    }
    if (check.reason === 'turret' && check.turret) {
        const tw = check.turret;
        const d = check.dist;
        let ux = d > 0.2 ? (x - tw.x) / d : Math.cos(faceAngle);
        let uy = d > 0.2 ? (y - tw.y) / d : Math.sin(faceAngle);
        let nx = clampWorld(tw.x + ux * (TURRET_MIN_SEP + 0.8));
        let ny = clampWorld(tw.y + uy * (TURRET_MIN_SEP + 0.8));
        if (Math.hypot(nx - 50, ny - 50) < CORE_EXCLUSION_R + 0.5) {
            // Pivot tangentially away from the Core so nudging off a turret never lands inside the Core.
            const cd = Math.hypot(tw.x - 50, tw.y - 50) || 1;
            const px = -(tw.y - 50) / cd;
            const py = (tw.x - 50) / cd;
            const sgn = (x - tw.x) * px + (y - tw.y) * py >= 0 ? 1 : -1;
            ux = px * sgn;
            uy = py * sgn;
            nx = clampWorld(tw.x + ux * (TURRET_MIN_SEP + 0.8));
            ny = clampWorld(tw.y + uy * (TURRET_MIN_SEP + 0.8));
        }
        return { x: nx, y: ny };
    }
    return { x, y };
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

const hexRgb = (hex) => { const n = parseInt(String(hex).replace('#', ''), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; };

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
        if (Math.hypot(pb.x - pa.x, pb.y - pa.y) > 12) return k < 0.5 ? pa : pb;
        return { x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, alive: true };
    }
    const p0 = buf[i - 1]?.m[id];
    if (!p0 || t <= A.t) return pa;
    const span = A.t - buf[i - 1].t;
    if (span <= 0 || Math.hypot(pa.x - p0.x, pa.y - p0.y) > 8) return pa;
    const k = Math.min(t - A.t, 90) / span;
    return { x: pa.x + (pa.x - p0.x) * k, y: pa.y + (pa.y - p0.y) * k, alive: pa.alive };
}

// ---------- offline bots simulation (solo + Sentinel & Aegis AI squadmates) ----------
const BOT_SPECS = [
    { id: 'bot-sentinel', name: 'Sentinel', avatar: 'a4', color: 'purple', baseAngle: -2.35, sideY: -1, x: 41, y: 44 },
    { id: 'bot-aegis', name: 'Aegis', avatar: 'a7', color: 'yellow', baseAngle: 0.78, sideY: 1, x: 59, y: 44 },
];
const CORNERS = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }];

function snapshotCoreSim(sim) {
    const playersState = {};
    for (const [id, ps] of Object.entries(sim.playersState)) playersState[id] = { ...ps };
    return {
        gameType: 'coredefense',
        code: 'BOTS',
        hostId: sim.hostId,
        status: sim.status,
        coreHp: sim.coreHp,
        timeLeft: sim.timeLeft,
        players: sim.players,
        playersState,
        colors: sim.colors,
        enemies: sim.enemies.map(e => ({ ...e })),
        bullets: sim.bullets.map(b => ({ ...b })),
        towers: sim.towers.map(tw => ({ ...tw })),
        lasers: sim.lasers.map(l => ({ ...l })),
        history: sim.history.map(h => ({ ...h })),
        winner: sim.winner,
    };
}

function createCoreBotSim(meUser) {
    const players = [
        { id: meUser.id, name: meUser.name || 'You', avatar: meUser.avatar || 'a1' },
        ...BOT_SPECS.map(b => ({ id: b.id, name: b.name, avatar: b.avatar, isBot: true })),
    ];
    const colors = { [meUser.id]: 'cyan' };
    const playersState = {
        [meUser.id]: { x: 50, y: 60, isAlive: true, gold: 0, kills: 0 },
    };
    const botMeta = {};
    for (const b of BOT_SPECS) {
        colors[b.id] = b.color;
        playersState[b.id] = { x: b.x, y: b.y, isAlive: true, gold: 0, kills: 0 };
        botMeta[b.id] = { lastShotMs: 0 };
    }
    return {
        hostId: meUser.id,
        status: 'playing',
        coreHp: CORE_MAX,
        timeLeft: MATCH,
        tickCount: 0,
        elapsedMs: 0,
        lastWave: 1,
        nextId: 1,
        players,
        playersState,
        colors,
        enemies: [],
        bullets: [],
        towers: [],
        lasers: [],
        history: [],
        winner: null,
        botMeta,
    };
}

function spawnBotEnemy(sim, corner, waveBoost = 0) {
    const hpScale = Math.round(50 + ((MATCH - sim.timeLeft) * 1.85) + waveBoost * 15);
    const wave = Math.min(WAVES, Math.floor((MATCH - sim.timeLeft) / (MATCH / WAVES)) + 1);
    const speed = 0.28 + Math.random() * 0.18 + (wave - 1) * 0.015;
    sim.enemies.push({
        id: sim.nextId++,
        x: Math.max(0, Math.min(100, corner.x + (Math.random() * 8 - 4))),
        y: Math.max(0, Math.min(100, corner.y + (Math.random() * 8 - 4))),
        hp: hpScale,
        maxHp: hpScale,
        speed,
    });
}

function stepCoreBotSim(sim) {
    if (sim.status !== 'playing') return;
    sim.tickCount += 1;
    sim.elapsedMs += 50;
    if (sim.tickCount % 20 === 0) sim.timeLeft = Math.max(0, sim.timeLeft - 1);
    sim.lasers = [];

    const wave = Math.min(WAVES, Math.floor((MATCH - sim.timeLeft) / (MATCH / WAVES)) + 1);
    if (wave > sim.lastWave) {
        sim.lastWave = wave;
        // Wave entry flankers from opposite corners
        const startIdx = wave % 2;
        spawnBotEnemy(sim, CORNERS[startIdx], wave);
        spawnBotEnemy(sim, CORNERS[(startIdx + 2) % 4], wave);
    }

    const spawnFrames = Math.max(10, Math.floor(42 * (sim.timeLeft / MATCH)));
    if (sim.tickCount % spawnFrames === 0) {
        spawnBotEnemy(sim, CORNERS[Math.floor(Math.random() * CORNERS.length)]);
    }

    // AI Squadmate defenders (Sentinel & Aegis)
    for (const spec of BOT_SPECS) {
        const bp = sim.playersState[spec.id];
        if (!bp?.isAlive) continue;
        const meta = sim.botMeta[spec.id];

        let target = null;
        let bestScore = Infinity;
        for (const e of sim.enemies) {
            const dc = Math.hypot(e.x - 50, e.y - 50);
            const sideBias = (e.y - 50) * spec.sideY > 0 ? 0.82 : 1.15;
            const score = dc * sideBias;
            if (score < bestScore) { bestScore = score; target = e; }
        }

        // Patrol / intercept outside core exclusion zone
        let tx;
        let ty;
        if (target) {
            const dx = target.x - 50;
            const dy = target.y - 50;
            const dist = Math.hypot(dx, dy) || 1;
            const interceptR = Math.min(25, Math.max(12.5, dist * 0.62));
            tx = 50 + (dx / dist) * interceptR;
            ty = 50 + (dy / dist) * interceptR;
        } else {
            const orbitA = spec.baseAngle + Math.sin(sim.elapsedMs / 1700) * 0.45;
            tx = 50 + Math.cos(orbitA) * 16;
            ty = 50 + Math.sin(orbitA) * 16;
        }
        // Keep bots separated from each other and from the player
        for (const [oid, ops] of Object.entries(sim.playersState)) {
            if (oid === spec.id || !ops.isAlive) continue;
            const odx = bp.x - ops.x;
            const ody = bp.y - ops.y;
            const od = Math.hypot(odx, ody);
            if (od > 0.01 && od < 7.5) {
                tx += (odx / od) * 4;
                ty += (ody / od) * 4;
            }
        }

        const mx = tx - bp.x;
        const my = ty - bp.y;
        const md = Math.hypot(mx, my);
        if (md > 0.4) {
            const step = Math.min(md, 0.9);
            bp.x = clampWorld(bp.x + (mx / md) * step);
            bp.y = clampWorld(bp.y + (my / md) * step);
        }
        // Core push-out safety
        const cdx = bp.x - 50;
        const cdy = bp.y - 50;
        const cd = Math.hypot(cdx, cdy);
        if (cd < 9.5) {
            const ux = cd > 0.1 ? cdx / cd : Math.cos(spec.baseAngle);
            const uy = cd > 0.1 ? cdy / cd : Math.sin(spec.baseAngle);
            bp.x = 50 + ux * 9.5;
            bp.y = 50 + uy * 9.5;
        }

        // Shoot closest enemy every ~360ms
        if (target && sim.elapsedMs - meta.lastShotMs >= 360) {
            const ang = Math.atan2(target.y - bp.y, target.x - bp.x);
            sim.bullets.push({
                id: sim.nextId++,
                x: bp.x,
                y: bp.y,
                vx: Math.cos(ang) * 3.0,
                vy: Math.sin(ang) * 3.0,
                ownerId: spec.id,
            });
            meta.lastShotMs = sim.elapsedMs;
        }

        // Place tactical turret (up to 3 per bot) when positioned cleanly
        const botTurrets = sim.towers.filter(tw => tw.ownerId === spec.id).length;
        if (bp.gold >= TOWER_COST && botTurrets < 3 && sim.towers.length < 10) {
            const cDist = Math.hypot(bp.x - 50, bp.y - 50);
            const chk = getBuildCheck(bp.x, bp.y, sim.towers);
            if (chk.ok && cDist >= 11 && cDist <= 30 && chk.dist >= 11) {
                bp.gold -= TOWER_COST;
                sim.towers.push({
                    id: sim.nextId++,
                    x: bp.x,
                    y: bp.y,
                    ownerId: spec.id,
                    lastFire: sim.elapsedMs - 1000,
                });
                sim.history.push({ id: sim.nextId++, type: 'build_tower', player: spec.id });
                if (sim.history.length > 20) sim.history.shift();
            }
        }
    }

    // Move Enemies toward Core (50, 50)
    for (let i = sim.enemies.length - 1; i >= 0; i--) {
        const e = sim.enemies[i];
        const dx = 50 - e.x;
        const dy = 50 - e.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 4) {
            sim.coreHp = Math.max(0, sim.coreHp - e.maxHp);
            sim.history.push({ id: sim.nextId++, type: 'core_damage', amount: e.maxHp });
            if (sim.history.length > 20) sim.history.shift();
            sim.enemies.splice(i, 1);
        } else {
            e.x += (dx / dist) * e.speed;
            e.y += (dy / dist) * e.speed;
        }
    }

    // Update Bullets
    for (let i = sim.bullets.length - 1; i >= 0; i--) {
        const b = sim.bullets[i];
        b.x += b.vx;
        b.y += b.vy;
        if (b.x < 0 || b.x > 100 || b.y < 0 || b.y > 100) {
            sim.bullets.splice(i, 1);
            continue;
        }
        let hit = false;
        for (let j = sim.enemies.length - 1; j >= 0; j--) {
            const e = sim.enemies[j];
            const dx = e.x - b.x;
            const dy = e.y - b.y;
            if (dx * dx + dy * dy < 16) {
                hit = true;
                e.hp -= 25;
                if (e.hp <= 0) {
                    sim.enemies.splice(j, 1);
                    if (sim.playersState[b.ownerId]) {
                        sim.playersState[b.ownerId].gold += 10;
                        sim.playersState[b.ownerId].kills += 1;
                    }
                }
                break;
            }
        }
        if (hit) sim.bullets.splice(i, 1);
    }

    // Update Turrets (Auto-fire lasers every 1s within 30u range)
    for (const tw of sim.towers) {
        if (sim.elapsedMs - tw.lastFire >= 1000) {
            let closest = null;
            let minDist = TURRET_RANGE;
            for (const e of sim.enemies) {
                const dist = Math.hypot(e.x - tw.x, e.y - tw.y);
                if (dist < minDist) { minDist = dist; closest = e; }
            }
            if (closest) {
                closest.hp -= 100;
                tw.lastFire = sim.elapsedMs;
                sim.lasers.push({ id: sim.nextId++, startX: tw.x, startY: tw.y, endX: closest.x, endY: closest.y });
                if (closest.hp <= 0) {
                    sim.enemies = sim.enemies.filter(en => en.id !== closest.id);
                    if (sim.playersState[tw.ownerId]) {
                        sim.playersState[tw.ownerId].gold += 10;
                        sim.playersState[tw.ownerId].kills += 1;
                    }
                }
            }
        }
    }

    // Win / Lose checks
    if (sim.coreHp <= 0) {
        sim.coreHp = 0;
        sim.status = 'finished';
        sim.winner = 'Enemies';
    } else if (sim.timeLeft <= 0) {
        sim.status = 'finished';
        let maxKills = -1;
        let mvp = null;
        for (const [pid, ps] of Object.entries(sim.playersState)) {
            if (ps.kills > maxKills) { maxKills = ps.kills; mvp = pid; }
        }
        sim.winner = mvp || sim.hostId;
    }
}

// ---------- cached sprites (shape fills the canvas: radius 1 = half its size) ----------
const sprites = new Map();
function sprite(key, px, paint) {
    const k = `${key}@${px}`;
    let c = sprites.get(k);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = c.height = Math.max(8, px);
    const g = c.getContext('2d');
    g.setTransform(c.width / 2, 0, 0, c.width / 2, c.width / 2, c.width / 2);
    paint(g);
    sprites.set(k, c);
    return c;
}
const glowSprite = (rgb, px) => sprite(`glow:${rgb}`, px, (g) => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, `rgba(${rgb},0.55)`); gr.addColorStop(0.5, `rgba(${rgb},0.2)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr; g.fillRect(-1, -1, 2, 2);
});
const orbSprite = (cc, px) => sprite(`orb:${cc}`, px, (g) => {
    const halo = g.createRadialGradient(0, 0, 0.7, 0, 0, 1);
    halo.addColorStop(0, `${cc}aa`); halo.addColorStop(1, `${cc}00`);
    g.fillStyle = halo; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
    const r = 0.8;
    const og = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r);
    og.addColorStop(0, '#ffffff'); og.addColorStop(0.35, shade(cc, 0.3)); og.addColorStop(1, shade(cc, -0.45));
    g.fillStyle = og; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath(); g.ellipse(-r * 0.35, -r * 0.45, r * 0.35, r * 0.18, -0.5, 0, Math.PI * 2); g.fill();
});
const turretBase = (px) => sprite('tbase', px, (g) => {
    const R = 0.9;
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; g.lineTo(Math.cos(a) * R, Math.sin(a) * R); }
    g.closePath();
    const tg = g.createLinearGradient(0, -R, 0, R); tg.addColorStop(0, '#64748b'); tg.addColorStop(1, '#1e293b');
    g.fillStyle = tg; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 0.04; g.stroke();
});
const ballSprite = (col, px) => sprite(`ball:${col}`, px, (g) => {
    const r = 0.98;
    const pg = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r);
    pg.addColorStop(0, '#fff'); pg.addColorStop(0.35, shade(col, 0.2)); pg.addColorStop(1, shade(col, -0.5));
    g.fillStyle = pg; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.ellipse(-r * 0.35, -r * 0.45, r * 0.32, r * 0.16, -0.5, 0, Math.PI * 2); g.fill();
});
const bugSprite = (big, px) => sprite(`bug:${big ? 1 : 0}`, px, (g) => {
    const R = 0.909;
    const eg = g.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.05, 0, 0, R);
    if (big) { eg.addColorStop(0, '#f5d0fe'); eg.addColorStop(0.45, '#a855f7'); eg.addColorStop(1, '#4c1d95'); }
    else { eg.addColorStop(0, '#fecdd3'); eg.addColorStop(0.45, '#f43f5e'); eg.addColorStop(1, '#881337'); }
    g.fillStyle = eg; g.beginPath(); g.ellipse(0, 0, R * 1.05, R * 0.85, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fef08a';
    g.beginPath(); g.arc(R * 0.55, -R * 0.28, R * 0.16, 0, Math.PI * 2); g.arc(R * 0.55, R * 0.28, R * 0.16, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath(); g.ellipse(-R * 0.3, -R * 0.35, R * 0.35, R * 0.16, -0.4, 0, Math.PI * 2); g.fill();
});

function Avatar({ p, color, size = 28 }) {
    if (isPortrait(p?.avatar)) return <PortraitAvatar id={p.avatar} size={size} />;
    return (
        <span className="rounded-full grid place-items-center font-extrabold shrink-0"
            style={{ width: size, height: size, fontSize: size * 0.42, background: `radial-gradient(circle at 35% 30%, #fff, ${color} 45%, ${shade(color, -0.45)})` }}>{initialOf(p)}</span>
    );
}

// Floating joystick: touch anywhere in its zone, the stick re-centres under your thumb (no React state per move).
function FloatStick({ vecRef, accent = '#22d3ee', size = 120, className = '' }) {
    const zoneRef = useRef(null), baseRef = useRef(null), knobRef = useRef(null);
    const st = useRef({ id: null, ox: 0, oy: 0, rect: null });
    const place = (x, y, active) => {
        const b = baseRef.current; if (!b) return;
        b.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px)`;
        b.style.opacity = active ? '1' : '0.65';
    };
    const knob = (dx, dy) => { if (knobRef.current) knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`; };
    const reset = useCallback(() => {
        const z = zoneRef.current; if (!z) return;
        const b = baseRef.current;
        const y = Math.max(size / 2 + 6, z.clientHeight - 6 - size / 2);
        if (b) {
            b.style.transform = `translate(${8}px, ${y - size / 2}px)`;
            b.style.opacity = '0.65';
        }
        if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)';
        vecRef.current = { x: 0, y: 0 };
    }, [size, vecRef]);

    useLayoutEffect(() => {
        reset();
    }, [reset]);

    useEffect(() => {
        const cancelActive = () => {
            if (st.current.id !== null) {
                st.current.id = null;
                reset();
            }
        };
        const onVis = () => { if (document.hidden) cancelActive(); };
        window.addEventListener('blur', cancelActive);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            window.removeEventListener('blur', cancelActive);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [reset]);

    const down = (e) => {
        e.preventDefault();
        if (st.current.id !== null) return;
        const z = zoneRef.current; if (!z) return;
        const rect = z.getBoundingClientRect();
        st.current = { id: e.pointerId, ox: e.clientX - rect.left, oy: e.clientY - rect.top, rect };
        try { z.setPointerCapture(e.pointerId); } catch { /* */ }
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
    const up = (e) => {
        if (st.current.id !== e.pointerId) return;
        st.current.id = null;
        try {
            if (zoneRef.current?.hasPointerCapture?.(e.pointerId)) {
                zoneRef.current.releasePointerCapture(e.pointerId);
            }
        } catch { /* */ }
        reset();
    };
    return (
        <div ref={zoneRef} data-fx="off" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
            className={`relative ${className}`} style={{ touchAction: 'none' }} aria-label="Move joystick">
            <div ref={baseRef} className="absolute left-0 top-0 rounded-full pointer-events-none transition-opacity duration-150" style={{ width: size, height: size }}>
                <div className="absolute inset-0 rounded-full border border-cyan-200/20"
                    style={{ background: 'radial-gradient(circle at 50% 40%, rgba(120,220,255,0.14), rgba(6,10,30,0.7) 70%)', boxShadow: `inset 0 2px 10px rgba(0,0,0,0.6), 0 0 14px ${accent}44` }} />
                <div className="absolute inset-[14%] rounded-full border border-dashed border-cyan-100/15" />
                {[0, 90, 180, 270].map(a => (
                    <div key={a} className="absolute left-1/2 top-1/2 w-0 h-0" style={{ transform: `rotate(${a}deg) translateY(-${size * 0.41}px)` }}>
                        <div className="-translate-x-1/2 -translate-y-1/2 border-x-[5px] border-x-transparent border-b-[6px] border-b-cyan-100/40" />
                    </div>
                ))}
                <div className="absolute left-1/2 top-1/2" style={{ width: 0, height: 0 }}>
                    <div ref={knobRef} className="absolute rounded-full"
                        style={{
                            width: size * 0.44, height: size * 0.44, left: -size * 0.22, top: -size * 0.22,
                            background: `radial-gradient(circle at 35% 30%, #ffffff 0%, ${accent} 38%, ${shade(accent, -0.5)} 100%)`,
                            boxShadow: `0 6px 14px rgba(0,0,0,0.5), 0 0 18px ${accent}88`,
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
                className="w-full max-w-[330px] rounded-[28px] p-5 bg-gradient-to-b from-[#1d3a7a] to-[#070c24] border border-cyan-200/25 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                <div className="font-display font-extrabold text-2xl text-center">How to play</div>
                <div className="mt-4 space-y-3">
                    {[
                        ['🕹️', 'Move with the left stick (or WASD). Hold FIRE to auto-aim, or tap the map to shoot there.'],
                        ['🛡️', 'Kills earn gold. At 50g tap BUILD (or B) outside the Core to drop a 30u laser turret.'],
                        ['⚡', 'Chain kills as a squad to overcharge the core. Hold out through Wave 6 (3:00)!'],
                    ].map(([e, t]) => (
                        <div key={t} className="flex items-start gap-3 text-[14px] leading-snug text-cyan-50/90">
                            <span className="w-9 h-9 shrink-0 rounded-xl bg-white/10 grid place-items-center text-lg">{e}</span>
                            <span className="pt-1">{t}</span>
                        </div>
                    ))}
                </div>
                <button onClick={onClose} className="btn-primary w-full mt-5 text-lg" style={{ background: 'linear-gradient(135deg,#22d3ee,#4f46e5)' }}>Play</button>
            </motion.div>
        </motion.div>
    );
}

export default function CoreDefense() {
    const { user, socket, roomCode, gameState, setRoomCode, setGameType } = useContext(AppContext);
    const navigate = useNavigate();
    const location = useLocation();
    const vp = useViewport();

    const initialBots = useMemo(() => new URLSearchParams(location.search).get('mode') === 'bots', [location.search]);
    const meUser = useMemo(() => user || { id: 'local-player', name: 'You', avatar: 'a1' }, [user]);

    const [botsMode, setBotsMode] = useState(initialBots);
    const [botState, setBotState] = useState(() => (initialBots ? createCoreBotSim(meUser) : null));
    const [paused, setPaused] = useState(false);

    const gs = useMemo(() => {
        if (botsMode && botState) return botState;
        return gameState || {
            players: [], status: 'waiting', coreHp: CORE_MAX, enemies: [], bullets: [], towers: [], lasers: [],
            playersState: {}, colors: {}, history: [],
        };
    }, [botsMode, botState, gameState]);

    const myId = botsMode ? meUser.id : user?.id;
    const players = useMemo(() => gs.players || [], [gs.players]);
    const pStates = useMemo(() => gs.playersState || {}, [gs.playersState]);
    const isHost = botsMode ? true : gs.hostId === myId;
    const amIPlaying = players.some(p => p.id === myId);
    const myState = pStates[myId];
    const myColor = colorOf(gs.colors?.[myId] || 'cyan');
    const status = gs.status;
    const coreHp = Math.max(0, gs.coreHp ?? CORE_MAX);
    const hpPct = coreHp / CORE_MAX;

    const [copied, setCopied] = useState(false);
    const [vfx, setVfx] = useState(0);
    const [firing, setFiring] = useState(false);
    const [waveBanner, setWaveBanner] = useState(null);
    const [bestStreak, setBestStreak] = useState(0);
    const [howTo, setHowTo] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const [callout, setCallout] = useState(null);

    const canvasRef = useRef(null);
    const stateRef = useRef(gs);
    const uidRef = useRef(myId);
    const botsModeRef = useRef(botsMode);
    const pausedRef = useRef(paused);
    const howToRef = useRef(howTo);
    const simRef = useRef(null);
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
    const fxRef = useRef([]); // particles + rings + floating text
    const buildWarnRef = useRef({ until: 0, reason: null, turret: null });
    const coreHitRef = useRef(0);
    const prevRef = useRef(null);
    const seenHist = useRef(null);
    const sndRef = useRef({ coin: 0, hit: 0, pop: 0, shoot: 0 });
    const sizeRef = useRef(300);
    const snapsRef = useRef([]);
    const tickMs = useRef(50);
    const lastSnapAt = useRef(0);
    const streakRef = useRef({ n: 0, at: 0, best: 0 });
    const reportedRef = useRef(false);
    const buildRef = useRef(null);
    const togglePauseRef = useRef(null);

    const closeHowTo = () => { setHowTo(false); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* */ } };

    useLayoutEffect(() => {
        stateRef.current = gs;
        uidRef.current = myId;
        botsModeRef.current = botsMode;
        pausedRef.current = paused;
        howToRef.current = howTo;
    });

    // Initialize simulation ref once when entering bots mode from URL
    useEffect(() => {
        if (botsMode && !simRef.current) {
            const sim = createCoreBotSim(meUser);
            simRef.current = sim;
            localRef.current = { ...sim.playersState[meUser.id] };
        }
    }, [botsMode, meUser]);

    // raw snapshots straight from the socket (accurate arrival times for interpolation / extrapolation)
    useEffect(() => {
        if (!socket || botsMode) return;
        const on = (st) => {
            if (!st || st.gameType !== 'coredefense') return;
            const t = performance.now();
            const buf = snapsRef.current;
            const m = {};
            for (const [id, p] of Object.entries(st.playersState || {})) m[id] = { x: p.x, y: p.y, alive: p.isAlive };
            const last = buf[buf.length - 1];
            if (last) { const d = t - last.t; if (d > 10 && d < 300) tickMs.current += (d - tickMs.current) * 0.1; }
            buf.push({ t, m });
            if (buf.length > 16) buf.shift();
            lastSnapAt.current = t;
        };
        socket.on('gameStateUpdate', on);
        return () => socket.off('gameStateUpdate', on);
    }, [socket, botsMode]);

    // Offline AI Bots 20Hz simulation loop
    useEffect(() => {
        if (!botsMode) return;
        const id = setInterval(() => {
            const sim = simRef.current;
            if (!sim || sim.status !== 'playing' || pausedRef.current || howToRef.current) return;
            stepCoreBotSim(sim);
            const t = performance.now();
            const m = {};
            for (const [pid, ps] of Object.entries(sim.playersState)) m[pid] = { x: ps.x, y: ps.y, alive: ps.isAlive };
            snapsRef.current.push({ t, m });
            if (snapsRef.current.length > 16) snapsRef.current.shift();
            lastSnapAt.current = t;
            setBotState(snapshotCoreSim(sim));
        }, 50);
        return () => clearInterval(id);
    }, [botsMode]);

    useEffect(() => { if (!callout) return; const id = setTimeout(() => setCallout(null), 1400); return () => clearTimeout(id); }, [callout]);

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
        const me = gs.playersState?.[myId];
        if (me?.isAlive) {
            const l = localRef.current;
            if (!l || Math.hypot(l.x - me.x, l.y - me.y) > 8) localRef.current = { x: me.x, y: me.y };
        } else localRef.current = null;

        // lasers (server clears them every tick) -> keep locally for a short fade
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
                } else if (h.type === 'build_tower' && h.player === myId) {
                    playSound('place', { shakeScreen: false });
                }
            }
            if (seenHist.current.size > 300) seenHist.current = new Set(hist.map(h => h.id));
        }

        if (prev) {
            // enemies destroyed away from the core -> burst
            const nowIds = new Set((gs.enemies || []).map(e => e.id));
            let killed = 0;
            for (const e of prev.enemies || []) {
                if (nowIds.has(e.id)) continue;
                if (Math.hypot(e.x - 50, e.y - 50) < 7) continue; // reached core (handled above)
                killed++;
                burst(e.x, e.y, '#f472b6', 12);
                ring(e.x, e.y, '#fda4af', 4);
                throttled('pop', 120, () => playSound('pop', { haptic: false }));
            }
            // Squad Streak (twist)
            if (killed && gs.status === 'playing') {
                const sk = streakRef.current, tn = performance.now();
                const before = tn - sk.at < STREAK_WINDOW ? sk.n : 0;
                sk.n = before + killed; sk.at = tn;
                if (sk.n > sk.best) {
                    sk.best = sk.n;
                    setTimeout(() => setBestStreak(sk.best), 0);
                }
                const marks = { 5: 'SQUAD STREAK ×5', 10: 'CORE OVERCHARGED!', 20: 'UNBREAKABLE ×20', 30: 'LEGENDARY DEFENSE' };
                const hit = Object.keys(marks).map(Number).filter(k => sk.n >= k && before < k).pop();
                if (hit) {
                    const rect = canvasRef.current?.getBoundingClientRect();
                    const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
                    const cy = rect ? rect.top + rect.height / 2 : window.innerHeight * 0.42;
                    const overcharged = hit >= 10;
                    ringBurst(cx, cy, { color: overcharged ? '#fde047' : '#22d3ee', size: overcharged ? 76 : 56, scale: overcharged ? 4.4 : 3.2, duration: 0.7 });
                    if (overcharged) setTimeout(() => ringBurst(cx, cy, { color: '#38bdf8', size: 54, scale: 3.6, duration: 0.65 }), 110);
                    popText(marks[hit], { x: cx, y: Math.max(84, cy - 34), size: overcharged ? 34 : 28, tone: overcharged ? 'gold' : 'cyan', duration: 1.15 });
                    setTimeout(() => setCallout({ id: tn, text: overcharged ? 'Shield Boost Active!' : `${sk.n}× Team Chain` }), 0);
                    playSound('combo', { shakeScreen: false });
                }
            }
            const pm = prev.playersState?.[myId];
            if (pm && me && me.gold > pm.gold) {
                throttled('coin', 150, () => playSound('coin', { haptic: false }));
                const L = localRef.current || me;
                fxRef.current.push({ kind: 't', x: L.x, y: L.y - 4, text: `+${me.gold - pm.gold}g`, color: '#fde68a', life: 1 });
            }

            if (prev.status !== 'playing' && gs.status === 'playing') {
                playSound('boost', { shakeScreen: false });
                reportedRef.current = false;
                streakRef.current = { n: 0, at: 0, best: 0 };
                setTimeout(() => setBestStreak(0), 0);
            }
            const pw = Math.min(WAVES, Math.floor((MATCH - (prev.timeLeft ?? MATCH)) / (MATCH / WAVES)) + 1);
            const nw = Math.min(WAVES, Math.floor((MATCH - (gs.timeLeft ?? MATCH)) / (MATCH / WAVES)) + 1);
            if (gs.status === 'playing' && nw > pw) {
                setTimeout(() => setWaveBanner(nw), 0);
                playSound('combo', { shakeScreen: false });
                setTimeout(() => setWaveBanner(null), 1600);
            }
            if (gs.status === 'playing' && gs.timeLeft !== prev.timeLeft && gs.timeLeft <= 5 && gs.timeLeft > 0) playSound('tick', { haptic: false });
            if (prev.status !== 'finished' && gs.status === 'finished' && !reportedRef.current) {
                reportedRef.current = true;
                const held = gs.winner !== 'Enemies';
                if (gs.players?.some(p => p.id === myId)) reportGame(held ? 'win' : 'lose', { bonus: Math.min(40, (me?.kills || 0) * 2 + (gs.winner === myId ? 10 : 0)) });
                if (!held) playSound('lose');
                else { playSound('win'); setTimeout(() => setVfx(v => v + 1), 0); }
            }
        }
        prevRef.current = gs;
    }, [gs, myId]);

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
        if (botsModeRef.current && (pausedRef.current || howToRef.current)) return false;
        return s.status === 'playing' && me?.isAlive && s.players?.some(p => p.id === uidRef.current);
    };
    const shoot = (angle) => {
        if (!canAct()) return;
        const uid = uidRef.current;
        if (botsModeRef.current && simRef.current) {
            const sim = simRef.current;
            const ps = sim.playersState[uid];
            const L = localRef.current || ps;
            if (ps && L) {
                ps.x = L.x;
                ps.y = L.y;
                sim.bullets.push({
                    id: sim.nextId++,
                    x: L.x,
                    y: L.y,
                    vx: Math.cos(angle) * 3.0,
                    vy: Math.sin(angle) * 3.0,
                    ownerId: uid,
                });
            }
        } else {
            socket?.emit('shootTD', { roomCode, userId: uid, angle });
        }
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
        const uid = uidRef.current;
        const me = stateRef.current.playersState?.[uid];
        if ((me?.gold || 0) < TOWER_COST) {
            playSound('error', { shakeScreen: false });
            const L = localRef.current || me;
            if (L) fxRef.current.push({ kind: 't', x: L.x, y: L.y - 4, text: `Need ${TOWER_COST}g!`, color: '#fde68a', life: 0.9 });
            return;
        }
        const L = localRef.current || me;
        const chk = getBuildCheck(L.x, L.y, stateRef.current.towers);
        if (!chk.ok) {
            const nudged = nudgeClearOfBlock(L.x, L.y, chk, faceRef.current);
            localRef.current = nudged;
            if (botsModeRef.current && simRef.current?.playersState?.[uid]) {
                simRef.current.playersState[uid].x = nudged.x;
                simRef.current.playersState[uid].y = nudged.y;
                setBotState(snapshotCoreSim(simRef.current));
            } else {
                socket?.emit('moveTD', { roomCode, userId: uid, x: nudged.x, y: nudged.y });
            }
            buildWarnRef.current = { until: performance.now() + 950, reason: chk.reason, turret: chk.turret };
            playSound('error', { shakeScreen: false });
            fxRef.current.push({
                kind: 't',
                x: nudged.x,
                y: Math.max(8, nudged.y - 4),
                text: chk.reason === 'core' ? 'Step clear of Core!' : 'Too close to turret!',
                color: '#fda4af',
                life: 1.15,
            });
            return;
        }

        if (botsModeRef.current && simRef.current) {
            const sim = simRef.current;
            const ps = sim.playersState[uid];
            if (!ps || ps.gold < TOWER_COST) return;
            ps.x = L.x;
            ps.y = L.y;
            ps.gold -= TOWER_COST;
            sim.towers.push({
                id: sim.nextId++,
                x: L.x,
                y: L.y,
                ownerId: uid,
                lastFire: sim.elapsedMs - 1000,
            });
            sim.history.push({ id: sim.nextId++, type: 'build_tower', player: uid });
            if (sim.history.length > 20) sim.history.shift();
            ring(L.x, L.y, '#a5b4fc', 8);
            setBotState(snapshotCoreSim(sim));
        } else {
            socket?.emit('moveTD', { roomCode, userId: uid, x: L.x, y: L.y });
            socket?.emit('buildTower', { roomCode, userId: uid });
            ring(L.x, L.y, '#a5b4fc', 8);
        }
    };

    const togglePause = useCallback(() => {
        if (!botsModeRef.current || stateRef.current.status !== 'playing') return;
        setPaused(p => {
            const next = !p;
            if (next) {
                keysRef.current = {};
                fireRef.current = false;
                setFiring(false);
                joyRef.current = { x: 0, y: 0 };
            } else {
                lastSnapAt.current = performance.now();
            }
            return next;
        });
    }, []);

    useLayoutEffect(() => {
        buildRef.current = buildTower;
        togglePauseRef.current = togglePause;
    });

    // keyboard: WASD/arrows move, Space hold = fire, B = build, P/Esc = pause (bots mode)
    // Also clear stuck keys/fire on window.blur and visibilitychange
    useEffect(() => {
        const map = { arrowup: 'u', w: 'u', arrowdown: 'd', s: 'd', arrowleft: 'l', a: 'l', arrowright: 'r', d: 'r' };
        const clearInputs = () => {
            keysRef.current = {};
            fireRef.current = false;
            setFiring(false);
            joyRef.current = { x: 0, y: 0 };
        };
        const kd = (e) => {
            if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
            const k = map[e.key?.toLowerCase()];
            if (k) { keysRef.current[k] = true; e.preventDefault(); }
            if (e.code === 'Space') { e.preventDefault(); fireRef.current = true; setFiring(true); }
            if (e.code === 'KeyB' && !e.repeat) buildRef.current?.();
            if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat && botsModeRef.current && stateRef.current.status === 'playing') {
                e.preventDefault();
                togglePauseRef.current?.();
            }
        };
        const ku = (e) => {
            const k = map[e.key?.toLowerCase()];
            if (k) keysRef.current[k] = false;
            if (e.code === 'Space') { fireRef.current = false; setFiring(false); }
        };
        const onVis = () => {
            if (document.hidden) {
                clearInputs();
                if (botsModeRef.current && stateRef.current.status === 'playing') setPaused(true);
            }
        };
        window.addEventListener('keydown', kd);
        window.addEventListener('keyup', ku);
        window.addEventListener('blur', clearInputs);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            window.removeEventListener('keydown', kd);
            window.removeEventListener('keyup', ku);
            window.removeEventListener('blur', clearInputs);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, []);

    // tap arena -> shoot towards the tap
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
        let bgC = null, vigC = null, dprNow = 1;

        // static backdrop (floor, grid, rings, core base) + vignette, rendered once per size
        const buildStatic = (W, dpr) => {
            const mk = () => { const c = document.createElement('canvas'); c.width = Math.round(W * dpr); c.height = Math.round(W * dpr); const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); return [c, g]; };
            const X = (v) => v * W / 100;
            const [b, g] = mk();
            const bg = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W * 0.75);
            bg.addColorStop(0, '#14204f'); bg.addColorStop(0.55, '#0b1233'); bg.addColorStop(1, '#050817');
            g.fillStyle = bg; g.fillRect(0, 0, W, W);
            g.strokeStyle = 'rgba(120,160,255,0.08)'; g.lineWidth = 1;
            g.beginPath();
            for (let k = 0; k <= 100; k += 10) { g.moveTo(X(k) + 0.5, 0); g.lineTo(X(k) + 0.5, W); g.moveTo(0, X(k) + 0.5); g.lineTo(W, X(k) + 0.5); }
            g.stroke();
            // hex floor plates
            g.strokeStyle = 'rgba(165,180,252,0.05)';
            for (let i = 0; i < 40; i++) {
                const hx = X((i * 37.3) % 100), hy = X((i * 59.1 + 7) % 100), hr = X(2.4);
                g.beginPath();
                for (let j = 0; j < 6; j++) { const a = j * Math.PI / 3; g.lineTo(hx + Math.cos(a) * hr, hy + Math.sin(a) * hr); }
                g.closePath(); g.stroke();
            }
            for (const [r, a] of [[14, 0.16], [26, 0.1], [38, 0.06]]) {
                g.beginPath(); g.arc(X(50), X(50), X(r), 0, Math.PI * 2);
                g.strokeStyle = `rgba(103,232,249,${a})`; g.lineWidth = 1.5; g.stroke();
            }
            g.save(); g.translate(X(50), X(50));
            g.beginPath();
            for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; g.lineTo(Math.cos(a) * X(9.5), Math.sin(a) * X(9.5)); }
            g.closePath();
            const hb = g.createLinearGradient(0, -X(9.5), 0, X(9.5));
            hb.addColorStop(0, '#3b4a8a'); hb.addColorStop(1, '#151d45');
            g.fillStyle = hb; g.fill();
            g.strokeStyle = 'rgba(165,180,252,0.6)'; g.lineWidth = 2; g.stroke();
            g.restore();
            const [v, vg] = mk();
            const gr = vg.createRadialGradient(W / 2, W / 2, W * 0.4, W / 2, W / 2, W * 0.72);
            gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.45)');
            vg.fillStyle = gr; vg.fillRect(0, 0, W, W);
            bgC = b; vigC = v;
        };

        const fit = () => {
            const size = cv.parentElement?.clientWidth || 300;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
            cv.style.width = `${size}px`; cv.style.height = `${size}px`;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            sizeRef.current = size; dprNow = dpr;
            buildStatic(size, dpr);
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
            const isPaused = botsModeRef.current && (pausedRef.current || howToRef.current);
            const playing = s.status === 'playing' && !isPaused;
            const spx = Math.round(X(6) * dprNow); // sprite resolution for unit-sized things
            const since = playing ? Math.min(120, t - (lastSnapAt.current || t)) : 0;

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
                if (botsModeRef.current && simRef.current?.playersState?.[uid]) {
                    simRef.current.playersState[uid].x = L.x;
                    simRef.current.playersState[uid].y = L.y;
                } else {
                    const sn = sentRef.current;
                    if (t - sn.t > 50 && (Math.abs(L.x - sn.x) > 0.02 || Math.abs(L.y - sn.y) > 0.02)) {
                        socket?.emit('moveTD', { roomCode, userId: uid, x: L.x, y: L.y });
                        sentRef.current = { x: L.x, y: L.y, t };
                    }
                }
                if (fireRef.current && t - lastShotRef.current > 200) shoot(autoAngle());
            }

            // --- enemies: server motion is deterministic (straight at the core), so extrapolate exactly ---
            const kS = 1 - Math.exp(-dt * 30);
            const em = rEnemies.current;
            const alive = new Set();
            for (const e of s.enemies || []) {
                alive.add(e.id);
                const dx = 50 - e.x, dy = 50 - e.y, d = Math.hypot(dx, dy) || 1;
                const adv = Math.min(d - 4, (e.speed || 0.4) * (playing ? since / 50 : 0));
                const tx = e.x + (dx / d) * Math.max(0, adv), ty = e.y + (dy / d) * Math.max(0, adv);
                const c = em.get(e.id);
                if (!c) em.set(e.id, { x: tx, y: ty, hp: e.hp, maxHp: e.maxHp, hpShown: e.hp / e.maxHp, born: t, flash: 0 });
                else {
                    if (Math.hypot(tx - c.x, ty - c.y) > 10) { c.x = tx; c.y = ty; } else { c.x += (tx - c.x) * kS; c.y += (ty - c.y) * kS; }
                    if (e.hp < c.hp) c.flash = t; // hit flash
                    c.hp = e.hp; c.maxHp = e.maxHp;
                    c.hpShown += (e.hp / e.maxHp - c.hpShown) * (1 - Math.exp(-dt * 10));
                }
            }
            for (const id of em.keys()) if (!alive.has(id)) em.delete(id);

            // --- bullets: exact straight-line extrapolation from the last tick ---
            const bm = rBullets.current;
            const balive = new Set();
            for (const b of s.bullets || []) {
                balive.add(b.id);
                const k = playing ? since / 50 : 0;
                bm.set(b.id, { x: b.x + b.vx * k, y: b.y + b.vy * k, vx: b.vx, vy: b.vy, owner: b.ownerId });
            }
            for (const id of bm.keys()) if (!balive.has(id)) bm.delete(id);

            // --- players: me = prediction, squad = interpolated snapshots ---
            const rp = rPlayers.current;
            const renderT = t - Math.min(160, tickMs.current * 1.4 + 10);
            for (const p of s.players || []) {
                const st = ps[p.id];
                if (!st?.isAlive) { delete rp[p.id]; continue; }
                const target = p.id === uid && localRef.current ? localRef.current : (sampleSnap(snapsRef.current, p.id, renderT) || st);
                const c = rp[p.id];
                if (!c || Math.hypot(c.x - target.x, c.y - target.y) > 15) rp[p.id] = { x: target.x, y: target.y, a: 0 };
                else {
                    const kk = p.id === uid ? 1 : 1 - Math.exp(-dt * 28);
                    const nx = c.x + (target.x - c.x) * kk, ny = c.y + (target.y - c.y) * kk;
                    if (Math.hypot(nx - c.x, ny - c.y) > 0.01) c.a = Math.atan2(ny - c.y, nx - c.x);
                    c.x = nx; c.y = ny;
                }
            }

            // --- draw: static floor ---
            if (bgC) ctx.drawImage(bgC, 0, 0, W, W); else ctx.clearRect(0, 0, W, W);
            // lanes from portals to core
            ctx.save();
            ctx.setLineDash([X(1.2), X(1.8)]);
            ctx.lineDashOffset = -time * X(4);
            ctx.strokeStyle = 'rgba(251,113,133,0.16)'; ctx.lineWidth = X(1.6);
            ctx.beginPath();
            for (const [cx, cy] of [[0, 0], [100, 0], [0, 100], [100, 100]]) { ctx.moveTo(X(cx), X(cy)); ctx.lineTo(X(50), X(50)); }
            ctx.stroke();
            ctx.restore();
            // spawn portals (cached glow + spinning ring)
            const portal = glowSprite('244,63,94', spx);
            for (const [cx, cy] of [[0, 0], [100, 0], [0, 100], [100, 100]]) {
                const pr = X(9 + Math.sin(time * 2 + cx) * 0.8);
                ctx.drawImage(portal, X(cx) - pr, X(cy) - pr, pr * 2, pr * 2);
                ctx.save(); ctx.translate(X(cx), X(cy)); ctx.rotate(time * 0.8);
                ctx.strokeStyle = 'rgba(253,164,175,0.5)'; ctx.lineWidth = 2; ctx.setLineDash([4, 6]);
                ctx.beginPath(); ctx.arc(0, 0, X(5), 0, Math.PI * 2); ctx.stroke(); ctx.restore();
            }

            // --- turret range rings (30u coverage) + player build preview ---
            const warn = buildWarnRef.current;
            const warnActive = warn.until > t;
            for (const tw of s.towers || []) {
                const col = colorOf(s.colors?.[tw.ownerId]);
                const rgb = hexRgb(col);
                const blockedHere = warnActive && warn.reason === 'turret' && warn.turret && Math.hypot(warn.turret.x - tw.x, warn.turret.y - tw.y) < 0.5;
                ctx.save();
                ctx.beginPath();
                ctx.arc(X(tw.x), X(tw.y), X(TURRET_RANGE), 0, Math.PI * 2);
                ctx.fillStyle = `rgba(${rgb},0.025)`;
                ctx.fill();
                ctx.setLineDash([X(1.3), X(1.7)]);
                ctx.strokeStyle = `rgba(${rgb},0.22)`;
                ctx.lineWidth = 1.2;
                ctx.stroke();
                if (blockedHere) {
                    ctx.setLineDash([]);
                    ctx.strokeStyle = 'rgba(251,113,133,0.75)';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(X(tw.x), X(tw.y), X(TURRET_MIN_SEP), 0, Math.PI * 2);
                    ctx.stroke();
                }
                ctx.restore();
            }

            const myPos = rp[uid] || localRef.current;
            if (s.status === 'playing' && me?.isAlive && (me?.gold || 0) >= TOWER_COST && myPos) {
                const chk = getBuildCheck(myPos.x, myPos.y, s.towers);
                ctx.save();
                ctx.beginPath();
                ctx.arc(X(myPos.x), X(myPos.y), X(TURRET_RANGE), 0, Math.PI * 2);
                ctx.fillStyle = chk.ok ? 'rgba(129,140,248,0.06)' : 'rgba(251,113,133,0.07)';
                ctx.fill();
                ctx.setLineDash([X(1.6), X(1.4)]);
                ctx.lineDashOffset = -time * X(3);
                ctx.strokeStyle = chk.ok ? 'rgba(165,180,252,0.45)' : 'rgba(251,113,133,0.6)';
                ctx.lineWidth = 1.5;
                ctx.stroke();
                // Footprint ring at player's feet
                ctx.setLineDash([]);
                ctx.strokeStyle = chk.ok ? 'rgba(165,180,252,0.55)' : 'rgba(251,113,133,0.75)';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(X(myPos.x), X(myPos.y), X(3.2), 0, Math.PI * 2);
                ctx.stroke();
                // Show Core exclusion boundary when inside dist < 8
                if (!chk.ok && chk.reason === 'core') {
                    ctx.setLineDash([X(1.1), X(1.1)]);
                    ctx.strokeStyle = 'rgba(251,113,133,0.7)';
                    ctx.lineWidth = 1.6;
                    ctx.beginPath();
                    ctx.arc(X(50), X(50), X(CORE_EXCLUSION_R), 0, Math.PI * 2);
                    ctx.stroke();
                } else if (!chk.ok && chk.reason === 'turret' && chk.turret) {
                    ctx.setLineDash([X(1), X(1)]);
                    ctx.strokeStyle = 'rgba(251,113,133,0.7)';
                    ctx.lineWidth = 1.6;
                    ctx.beginPath();
                    ctx.arc(X(chk.turret.x), X(chk.turret.y), X(TURRET_MIN_SEP), 0, Math.PI * 2);
                    ctx.stroke();
                }
                ctx.restore();
            } else if (warnActive && warn.reason === 'core') {
                ctx.save();
                ctx.setLineDash([X(1.1), X(1.1)]);
                ctx.strokeStyle = 'rgba(251,113,133,0.7)';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(X(50), X(50), X(CORE_EXCLUSION_R), 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }

            // --- core ---
            const hp = Math.max(0, (s.coreHp ?? CORE_MAX) / CORE_MAX);
            const cc = coreColor(hp);
            const ccRgb = cc === '#22d3ee' ? '34,211,238' : cc === '#fbbf24' ? '251,191,36' : '251,113,133';
            const hitAge = (t - coreHitRef.current) / 1000;
            const pulse = 1 + 0.05 * Math.sin(time * 3) + (hitAge < 0.35 ? 0.06 * (1 - hitAge / 0.35) : 0);
            const streak = streakRef.current;
            const streakLive = playing && streak.n >= 3 && t - streak.at < STREAK_WINDOW;
            ctx.save();
            ctx.translate(X(50), X(50));
            const gR = X(14) * pulse * (streakLive ? 1 + Math.min(0.35, streak.n * 0.015) : 1);
            ctx.drawImage(glowSprite(ccRgb, spx), -gR, -gR, gR * 2, gR * 2);
            // rotating shield arcs (fewer as HP drops)
            ctx.save(); ctx.rotate(time * (streakLive ? 2.2 : 0.9));
            ctx.strokeStyle = cc; ctx.lineWidth = X(0.7); ctx.lineCap = 'round';
            const segs = Math.max(1, Math.ceil(hp * 6));
            for (let i = 0; i < segs; i++) { ctx.beginPath(); ctx.arc(0, 0, X(7.6), i * Math.PI / 3 + 0.12, (i + 1) * Math.PI / 3 - 0.12); ctx.stroke(); }
            ctx.restore();
            // Squad Streak ring (twist): fills as the team chains kills, drains with the timer
            if (streakLive) {
                const frac = 1 - (t - streak.at) / STREAK_WINDOW;
                ctx.strokeStyle = 'rgba(253,224,71,0.9)'; ctx.lineWidth = X(0.55); ctx.lineCap = 'round';
                ctx.beginPath(); ctx.arc(0, 0, X(10.6), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
            }
            const orbR = X(5) * pulse;
            ctx.drawImage(orbSprite(cc, spx), -orbR * 1.25, -orbR * 1.25, orbR * 2.5, orbR * 2.5);
            ctx.restore();

            // --- turrets ---
            for (const tw of s.towers || []) {
                const col = colorOf(s.colors?.[tw.ownerId]);
                let aim = -Math.PI / 2, bd = TURRET_RANGE * TURRET_RANGE;
                for (const e of em.values()) { const d = (e.x - tw.x) ** 2 + (e.y - tw.y) ** 2; if (d < bd) { bd = d; aim = Math.atan2(e.y - tw.y, e.x - tw.x); } }
                const tx = X(tw.x), ty = X(tw.y), R = X(3);
                ctx.save(); ctx.translate(tx, ty);
                ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(R * 0.15, R * 0.3, R * 1.05, R * 0.9, 0, 0, Math.PI * 2); ctx.fill();
                ctx.drawImage(turretBase(spx), -R * 1.1, -R * 1.1, R * 2.2, R * 2.2);
                ctx.strokeStyle = col; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.arc(0, 0, R * 0.95, 0, Math.PI * 2); ctx.stroke();
                ctx.rotate(aim);
                ctx.fillStyle = '#cbd5e1'; ctx.fillRect(0, -R * 0.18, R * 1.25, R * 0.36);
                ctx.fillStyle = col; ctx.fillRect(R * 1.05, -R * 0.22, R * 0.3, R * 0.44);
                ctx.drawImage(ballSprite(col, spx), -R * 0.62, -R * 0.62, R * 1.24, R * 1.24);
                ctx.restore();
            }

            // --- lasers (fade; layered strokes instead of shadowBlur) ---
            const ls = lasersRef.current;
            ctx.lineCap = 'round';
            for (let i = ls.length - 1; i >= 0; i--) {
                const l = ls[i];
                const age = (t - l.t) / 260;
                if (age >= 1) { ls.splice(i, 1); continue; }
                ctx.globalAlpha = 1 - age;
                ctx.strokeStyle = 'rgba(129,140,248,0.35)'; ctx.lineWidth = X(2.2) * (1 - age * 0.5);
                ctx.beginPath(); ctx.moveTo(X(l.startX), X(l.startY)); ctx.lineTo(X(l.endX), X(l.endY)); ctx.stroke();
                ctx.strokeStyle = '#a5b4fc'; ctx.lineWidth = X(0.9) * (1 - age * 0.5); ctx.stroke();
                ctx.strokeStyle = '#fff'; ctx.lineWidth = X(0.3); ctx.stroke();
            }
            ctx.globalAlpha = 1;

            // --- enemies ---
            for (const e of em.values()) {
                const big = e.maxHp >= 200;
                const R = X(big ? 2.9 : 2.3) * Math.min(1, (t - e.born) / 250 + 0.4);
                const ex = X(e.x), ey = X(e.y);
                const face = Math.atan2(50 - e.y, 50 - e.x);
                ctx.save(); ctx.translate(ex, ey);
                ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(R * 0.1, R * 0.35, R, R * 0.75, 0, 0, Math.PI * 2); ctx.fill();
                ctx.rotate(face);
                ctx.strokeStyle = big ? '#7e22ce' : '#9f1239'; ctx.lineWidth = Math.max(1.2, R * 0.16); ctx.lineCap = 'round';
                const wig = Math.sin(time * 14 + e.x) * 0.25;
                ctx.beginPath();
                for (const sgn of [-1, 1]) for (const off of [-0.5, 0, 0.5]) { ctx.moveTo(off * R, 0); ctx.lineTo(off * R + (wig * sgn) * R, sgn * R * 1.25); }
                ctx.stroke();
                const fl = t - e.flash < 120 ? 1.12 : 1; // squash-pop when hit
                ctx.drawImage(bugSprite(big, spx), -R * 1.1 * fl, -R * 1.1 / fl, R * 2.2 * fl, R * 2.2 / fl);
                if (t - e.flash < 120) { ctx.globalAlpha = 0.5 * (1 - (t - e.flash) / 120); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(0, 0, R * 1.05, R * 0.85, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
                ctx.restore();
                const bw = Math.max(16, R * 2.4), bh = 3.5;
                ctx.fillStyle = 'rgba(0,0,0,0.6)';
                roundRect(ctx, ex - bw / 2 - 1, ey - R - 9, bw + 2, bh + 2, 2.5); ctx.fill();
                const hpf = Math.max(0, Math.min(1, e.hpShown));
                ctx.fillStyle = hpf > 0.5 ? '#4ade80' : hpf > 0.25 ? '#facc15' : '#f87171';
                roundRect(ctx, ex - bw / 2, ey - R - 8, bw * hpf, bh, 2); ctx.fill();
            }

            // --- bullets (two-layer tracers) ---
            ctx.lineCap = 'round';
            for (const b of bm.values()) {
                const col = colorOf(s.colors?.[b.owner] || 'cyan');
                const hx = X(b.x), hy = X(b.y);
                const tx = X(b.x - b.vx * 1.6), ty = X(b.y - b.vy * 1.6);
                ctx.globalAlpha = 0.35; ctx.strokeStyle = col; ctx.lineWidth = X(0.9);
                ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
                ctx.globalAlpha = 1; ctx.lineWidth = X(0.5);
                ctx.beginPath(); ctx.moveTo((tx + hx) / 2, (ty + hy) / 2); ctx.lineTo(hx, hy); ctx.stroke();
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
                const hR = R * (isMe ? 2.1 : 1.7);
                ctx.drawImage(glowSprite(hexRgb(col), spx), -hR, -hR, hR * 2, hR * 2);
                if (isMe) {
                    ctx.strokeStyle = `${col}55`; ctx.lineWidth = 2;
                    ctx.beginPath(); ctx.arc(0, 0, R * 1.6 + Math.sin(time * 4) * 1.5, 0, Math.PI * 2); ctx.stroke();
                }
                ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(R * 0.15, R * 0.35, R, R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
                ctx.save(); ctx.rotate(face);
                const recoil = isMe && t - lastShotRef.current < 90 ? R * 0.2 : 0;
                ctx.fillStyle = '#e2e8f0'; roundRect(ctx, R * 0.4 - recoil, -R * 0.22, R * 1.0, R * 0.44, R * 0.15); ctx.fill();
                ctx.restore();
                ctx.drawImage(ballSprite(col, spx), -R, -R, R * 2, R * 2);
                ctx.strokeStyle = isMe ? '#fff' : shade(col, -0.4); ctx.lineWidth = isMe ? 2 : 1.2;
                ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
                ctx.fillStyle = 'rgba(10,15,40,0.55)'; ctx.beginPath(); ctx.arc(0, 0, R * 0.42, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
                const name = isMe ? 'You' : (p.name || 'Player').slice(0, 10);
                ctx.font = '800 11px Outfit, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
                const tw = ctx.measureText(name).width + 8;
                ctx.fillStyle = 'rgba(0,0,0,0.55)'; roundRect(ctx, px - tw / 2, py - R - 18, tw, 14, 7); ctx.fill();
                ctx.fillStyle = isMe ? '#fff' : shade(col, 0.4); ctx.fillText(name, px, py - R - 5);
            }

            // --- fx: particles, rings, floating text ---
            const fx = fxRef.current;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            for (let i = fx.length - 1; i >= 0; i--) {
                const f = fx[i];
                if (f.kind === 'p') {
                    f.x += f.vx * dt; f.y += f.vy * dt; const fd = Math.pow(0.9, dt * 60); f.vx *= fd; f.vy *= fd; f.life -= dt * 2.2;
                    if (f.life <= 0) { fx.splice(i, 1); continue; }
                    ctx.globalAlpha = f.life; ctx.fillStyle = f.color;
                    ctx.beginPath(); ctx.arc(X(f.x), X(f.y), Math.max(1, X(f.size) * f.life), 0, Math.PI * 2); ctx.fill();
                } else if (f.kind === 't') {
                    f.life -= dt * 1.1;
                    if (f.life <= 0) { fx.splice(i, 1); continue; }
                    const e = 1 - f.life;
                    const sc = e < 0.15 ? 0.6 + e / 0.15 * 0.5 : 1.1 - Math.min(0.1, (e - 0.15));
                    ctx.globalAlpha = Math.min(1, f.life * 3);
                    ctx.font = `900 ${Math.round((f.big ? 16 : 12) * sc)}px Outfit, system-ui, sans-serif`;
                    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.55)';
                    ctx.strokeText(f.text, X(f.x), X(f.y) - e * 22);
                    ctx.fillStyle = f.color; ctx.fillText(f.text, X(f.x), X(f.y) - e * 22);
                } else {
                    f.life -= dt * 2.4;
                    if (f.life <= 0) { fx.splice(i, 1); continue; }
                    ctx.globalAlpha = f.life * 0.8; ctx.strokeStyle = f.color; ctx.lineWidth = 2;
                    ctx.beginPath(); ctx.arc(X(f.x), X(f.y), X(f.r * (1.6 - f.life * 0.6)), 0, Math.PI * 2); ctx.stroke();
                }
            }
            ctx.globalAlpha = 1;

            if (vigC) ctx.drawImage(vigC, 0, 0, W, W);

            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return () => { cancelAnimationFrame(raf); ro.disconnect(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [socket, roomCode]);

    const resetVisualRefs = () => {
        lasersRef.current = [];
        seenLasers.current = new Set();
        fxRef.current = [];
        rEnemies.current.clear();
        rBullets.current.clear();
        rPlayers.current = {};
        snapsRef.current = [];
        seenHist.current = null;
        prevRef.current = null;
        streakRef.current = { n: 0, at: 0, best: 0 };
        reportedRef.current = false;
        buildWarnRef.current = { until: 0, reason: null, turret: null };
        setBestStreak(0);
        setWaveBanner(null);
        setCallout(null);
    };

    const startBotsMatch = () => {
        if (roomCode) { setRoomCode(null); setGameType(null); }
        resetVisualRefs();
        const sim = createCoreBotSim(meUser);
        simRef.current = sim;
        localRef.current = { ...sim.playersState[meUser.id] };
        setBotsMode(true);
        setPaused(false);
        setBotState(snapshotCoreSim(sim));
        playSound('boost', { shakeScreen: false });
    };

    const leaveRoom = () => { setRoomCode(null); setGameType(null); navigate('/'); };
    const startGame = () => { if (!botsMode && isHost && status === 'waiting') socket.emit('startGame', { roomCode, userId: user?.id }); };
    const restartGame = () => {
        if (botsMode) {
            startBotsMatch();
            return;
        }
        socket.emit('restartGame', { roomCode, userId: user?.id });
    };
    const copyCode = async () => {
        if (!roomCode) return;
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
    const myRank = sorted.findIndex(p => p.id === myId);
    const cc = coreColor(hpPct);
    const myKills = myState?.kills || 0;
    const topKills = sorted[0] ? (pStates[sorted[0].id]?.kills || 0) : 0;

    const nextGoal = lost
        ? (wave >= 5
            ? `Reached Wave ${wave}/${WAVES} — so close! Place extra turrets before Wave 5.`
            : (gs.towers || []).filter(tw => tw.ownerId === myId).length === 0
                ? 'Build a 50g laser turret outside the Core early to hold the lanes!'
                : `Fell on Wave ${wave}/${WAVES} — chain kills for Core Overcharge!`)
        : hpPct < 0.55
            ? `Core held at ${Math.round(hpPct * 100)}% HP — aim for 80%+ Core integrity next run!`
            : bestStreak < 10
                ? 'Chain 10 fast kills together to trigger Core Overcharged!'
                : myRank > 0
                    ? `Outscore ${sorted[0]?.name || 'MVP'} (${topKills + 1}+ KO) to take #1 MVP!`
                    : `MVP defense at ${Math.round(hpPct * 100)}% Core HP! Beat ${myKills + 5} KO next round.`;

    const arenaPx = Math.max(240, Math.min(vp.w - 24, vp.h - 336, 520));
    const joySize = Math.max(108, Math.min(132, vp.w * 0.32));
    const controls = status === 'playing' && amIPlaying && myState?.isAlive;

    let statusLine;
    if (status === 'waiting') statusLine = roomCode ? (players.length < 2 ? `Share code ${roomCode} — or Practice vs AI Bots` : (isHost ? 'Squad ready? Tap Start defense' : 'Waiting for host to start…')) : 'Play solo with AI squadmates or join a room';
    else if (paused && botsMode) statusLine = 'Defense paused';
    else if (status === 'playing') statusLine = !amIPlaying ? 'Watching the defense' : canBuild ? 'Turret ready (30u ring) — tap BUILD outside the Core' : 'Hold FIRE to auto-aim · tap the map to aim';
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
            {!botsMode && <EmojiOverlay />}
            <VFXOverlay type="victory" trigger={vfx} message="CORE HELD" />

            {/* Header */}
            <header className="w-full max-w-xl flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-1.5">
                <button onClick={leaveRoom} className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-white/10 border border-white/15" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="min-w-0 flex items-center gap-2">
                    <div className="min-w-0">
                        <div className="font-display font-extrabold text-base sm:text-lg leading-none truncate">Core Defense</div>
                        {botsMode && (
                            <div className="mt-0.5 text-[11px] font-bold text-cyan-200/85 tracking-wide">AI Squad · Offline</div>
                        )}
                    </div>
                    {!botsMode && roomCode && (
                        <button onClick={copyCode} aria-label="Copy room code"
                            className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-white/5 border border-white/15 flex items-center gap-1.5 text-xs text-cyan-200/95 font-mono tracking-[0.2em] active:bg-white/15">
                            <span>{roomCode}</span>
                            {copied ? <Check size={12} className="text-emerald-300" /> : <Copy size={12} className="opacity-70" />}
                        </button>
                    )}
                </div>
                <div className="flex-1 flex justify-center">
                    <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-display font-extrabold tabular-nums text-base ${low ? 'bg-emerald-500/20 border-emerald-300/40 text-emerald-100' : 'bg-black/30 border-white/15'}`}>
                        <Clock size={14} className={low ? 'text-emerald-300' : 'text-cyan-300'} />{timeStr}
                    </div>
                </div>
                {botsMode && status === 'playing' && (
                    <button onClick={togglePause} className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-white/10 border border-white/15" aria-label={paused ? 'Resume' : 'Pause'}>
                        {paused ? <Play size={18} /> : <Pause size={18} />}
                    </button>
                )}
                <button onClick={() => setHowTo(true)} className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={18} /></button>
                {!botsMode && <VoiceChat />}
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
                                    <div key={p.id} className="flex items-center gap-1.5 rounded-full bg-black/45 border border-white/10 pl-0.5 pr-2 py-0.5 text-[11px] font-bold">
                                        <Avatar p={p} color={col} size={18} />
                                        <span className="max-w-[60px] truncate">{p.id === myId ? 'You' : p.name}</span>
                                        <span className="text-rose-200 tabular-nums">{pStates[p.id]?.kills || 0}</span>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <AnimatePresence>
                        {callout && (
                            <motion.div key={callout.id} initial={{ scale: 0.6, opacity: 0, y: 6 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
                                transition={{ type: 'spring', stiffness: 420, damping: 18 }}
                                className="absolute inset-x-0 top-3 flex justify-center pointer-events-none">
                                <div className="px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/45 text-xs font-extrabold tracking-wide text-amber-100">
                                    ⚡ {callout.text}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {waveBanner && (
                        <div className="absolute inset-x-0 top-[38%] flex justify-center pointer-events-none">
                            <div className="cd-banner px-5 py-2 rounded-2xl bg-black/55 border border-rose-300/30 font-display font-extrabold text-2xl tracking-wide">
                                Wave {waveBanner}
                            </div>
                        </div>
                    )}

                    {/* Pause overlay (Bots Mode) */}
                    <AnimatePresence>
                        {botsMode && paused && status === 'playing' && (
                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                                onPointerDown={(e) => e.stopPropagation()}
                                className="absolute inset-0 z-30 grid place-items-center p-4 bg-[#050817]/82">
                                <motion.div initial={{ scale: 0.9, y: 12 }} animate={{ scale: 1, y: 0 }}
                                    className="w-full max-w-[260px] rounded-[24px] p-4 text-center bg-gradient-to-b from-[#1a2c6b] to-[#080d28] border border-cyan-200/25 shadow-2xl">
                                    <div className="font-display font-extrabold text-2xl text-cyan-100">Paused</div>
                                    <div className="mt-0.5 text-xs text-cyan-100/70 font-semibold">Wave {wave}/{WAVES} · Core {Math.round(hpPct * 100)}%</div>
                                    <button onClick={togglePause} className="btn-primary w-full mt-3.5 min-h-[46px] text-base" style={{ background: 'linear-gradient(135deg,#22d3ee,#4f46e5)' }}>
                                        <Play size={17} fill="currentColor" /> Resume
                                    </button>
                                    <div className="mt-2 flex gap-2">
                                        <button onClick={startBotsMatch} className="flex-1 min-h-[44px] rounded-xl bg-white/10 border border-white/15 font-bold text-xs flex items-center justify-center gap-1"><RotateCcw size={14} /> Restart</button>
                                        <button onClick={leaveRoom} className="flex-1 min-h-[44px] rounded-xl bg-white/10 border border-white/15 font-bold text-xs flex items-center justify-center gap-1"><HomeIcon size={14} /> Home</button>
                                    </div>
                                </motion.div>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* lobby */}
                    {status === 'waiting' && (
                        <div className="absolute inset-0 z-30 flex items-center justify-center p-3 bg-[#050817]/84 overflow-y-auto no-scrollbar" onPointerDown={(e) => e.stopPropagation()}>
                            <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-center w-full max-w-[290px] my-auto">
                                <div className="font-display font-extrabold text-2xl">Protect the core</div>
                                <div className="text-xs text-cyan-100/70 mt-0.5">Survive 6 waves together. Kills earn gold for turrets.</div>
                                {roomCode && (
                                    <>
                                        <div className="mt-2.5 text-[11px] uppercase tracking-[0.2em] text-cyan-200/70 font-bold">Share this code</div>
                                        <button onClick={copyCode} className="mt-1 mx-auto min-h-[44px] min-w-[44px] flex items-center justify-center gap-2 px-4 py-2 rounded-2xl bg-black/35 border border-white/15">
                                            <span className="font-mono font-extrabold text-2xl sm:text-3xl tracking-[0.25em]">{roomCode}</span>
                                            {copied ? <Check size={18} className="text-emerald-300" /> : <Copy size={18} className="text-white/70" />}
                                        </button>
                                    </>
                                )}
                                {players.length > 0 && (
                                    <>
                                        <div className="mt-2.5 flex flex-wrap justify-center gap-1.5">
                                            {players.map(p => (
                                                <div key={p.id} className="flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-white/10 border border-white/10">
                                                    <Avatar p={p} color={colorOf(gs.colors?.[p.id])} size={22} />
                                                    <span className="text-xs font-semibold max-w-[80px] truncate">{p.id === myId ? 'You' : p.name}</span>
                                                </div>
                                            ))}
                                        </div>
                                        <div className="mt-1 text-xs text-white/60 flex items-center justify-center gap-1"><Users size={12} /> {players.length} defender{players.length === 1 ? '' : 's'}</div>
                                    </>
                                )}
                                {roomCode && (
                                    isHost ? (
                                        <button onClick={startGame} className="btn-primary w-full mt-2.5 px-6 text-base min-h-[46px]" style={{ background: 'linear-gradient(135deg,#22d3ee,#4f46e5)' }}>Start defense</button>
                                    ) : (
                                        <div className="mt-2.5 text-cyan-100 font-semibold text-sm">Waiting for host…</div>
                                    )
                                )}
                                <button onClick={startBotsMatch}
                                    className="mt-2 w-full min-h-[44px] px-4 py-2 rounded-2xl font-extrabold text-sm bg-gradient-to-r from-violet-500/30 to-cyan-500/25 border border-cyan-300/35 text-white flex items-center justify-center gap-2 active:scale-[0.98] transition-transform">
                                    <Bot size={17} className="text-cyan-300" /> Practice vs AI Bots
                                </button>
                            </motion.div>
                        </div>
                    )}
                </div>
            </div>

            <div className="mt-2 text-sm font-bold text-center px-4 text-cyan-50/85 min-h-[20px]">{statusLine}</div>

            {/* Controls */}
            <div className="flex-1 min-h-0 w-full max-w-xl flex items-end justify-between px-3 pb-1">
                {controls ? (
                    <>
                        <FloatStick size={joySize} vecRef={joyRef} accent={myColor} className="self-stretch flex-1 max-w-[52%] min-h-[120px]" />
                        <div className="flex flex-col items-center gap-1.5">
                            <div className="flex items-center gap-2 text-xs font-bold">
                                <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-black/35 border border-amber-300/25 text-amber-200 tabular-nums"><Coins size={12} /> {gold}</span>
                                <span className="flex items-center gap-1 px-2 py-1 rounded-full bg-black/35 border border-rose-300/25 text-rose-200 tabular-nums"><Target size={12} /> {myKills}</span>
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

            <AnimatePresence>{howTo && <HowToCard onClose={closeHowTo} />}</AnimatePresence>

            {/* Game over */}
            <AnimatePresence>
                {status === 'finished' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 grid place-items-center p-4 bg-black/75">
                        <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                            className={`w-full max-w-[360px] rounded-[28px] p-5 text-center border shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)] ${lost ? 'bg-gradient-to-b from-[#4a1730] to-[#14060d] border-rose-300/20' : 'bg-gradient-to-b from-[#1d3a7a] to-[#070c24] border-cyan-200/20'}`}>
                            {lost
                                ? <Shield size={44} className="mx-auto text-rose-300" />
                                : <Crown size={44} className="mx-auto text-amber-300 drop-shadow-[0_0_14px_rgba(251,191,36,0.6)]" />}
                            <div className="mt-2 font-display font-extrabold text-3xl">{lost ? 'Core destroyed' : 'You won! 🎉'}</div>
                            <div className="text-sm text-white/65">{lost ? `The swarm broke through on wave ${wave}.` : 'The core held through every wave.'}</div>
                            {myRank >= 0 && (
                                <div className="mt-1 text-sm text-white/75">You ranked <b className="text-white">#{myRank + 1}</b> of {sorted.length} · <b className="text-white">{myKills}</b> kills{bestStreak >= 5 ? <> · <span className="text-amber-200">best streak ×{bestStreak}</span></> : null}</div>
                            )}
                            {!lost && mvp && (
                                <div className="mt-2.5 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-300/15 border border-amber-300/30 text-amber-100 text-xs font-bold">
                                    <Crown size={14} /> MVP: {mvp.id === myId ? 'You' : mvp.name}
                                </div>
                            )}
                            {nextGoal && (
                                <div className="mt-2.5 mx-auto max-w-[290px] rounded-xl px-3 py-1.5 bg-amber-300/10 border border-amber-300/25 text-[12px] font-bold text-amber-100 leading-snug">
                                    🎯 {nextGoal}
                                </div>
                            )}
                            <div className="mt-3 space-y-1.5 max-h-[32vh] overflow-y-auto no-scrollbar">
                                {sorted.map((p, i) => {
                                    const col = colorOf(gs.colors?.[p.id]);
                                    return (
                                        <div key={p.id} className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl border ${p.id === myId ? 'bg-cyan-400/15 border-cyan-300/40' : 'bg-white/5 border-white/10'}`}>
                                            <span className="w-5 font-extrabold text-white/60 tabular-nums">{i + 1}</span>
                                            <Avatar p={p} color={col} size={28} />
                                            <span className="flex-1 text-left font-semibold truncate">{p.id === myId ? 'You' : p.name}</span>
                                            <span className="flex items-center gap-1 text-xs text-amber-200/80 tabular-nums"><Coins size={11} />{pStates[p.id]?.gold || 0}</span>
                                            <span className="w-12 text-right font-display font-extrabold tabular-nums">{pStates[p.id]?.kills || 0} <span className="text-[10px] text-white/50">KO</span></span>
                                        </div>
                                    );
                                })}
                            </div>
                            <div className="mt-4 flex gap-2">
                                <button onClick={leaveRoom} className="min-h-[48px] px-4 rounded-2xl bg-white/10 border border-white/15 font-semibold flex items-center gap-1.5"><HomeIcon size={18} /> Home</button>
                                {isHost ? (
                                    <button onClick={restartGame} className="btn-primary flex-1" style={{ background: 'linear-gradient(135deg,#22d3ee,#4f46e5)' }}><RotateCcw size={18} /> Play again</button>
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
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
}
