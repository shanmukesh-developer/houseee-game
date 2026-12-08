import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
    ArrowLeft, Copy, Check, Crown, RotateCcw, Timer, Users, Skull,
    Flame, Zap, Bomb, HelpCircle, Home as HomeIcon, Bot, Pause, Play, Target,
} from 'lucide-react';
import { AppContext } from '../context/AppContext';
import { playSound, shake } from '../utils/audio';
import VoiceChat from '../components/VoiceChat';
import EmojiOverlay from '../components/EmojiOverlay';
import VFXOverlay from '../components/VFXOverlay';
import PortraitAvatar from '../components/Avatar';
import { reportGame } from '../utils/rewards';
import { ringBurst, popText, comboSound } from '../utils/rush';

// ── Bomber Grid ─────────────────────────────────────────────────
// Server protocol (unchanged): moveBomber {x,y} (cell coords, floats) · placeBomb · startGame · restartGame
// Grid 15×15: 0 floor · 1 steel · 2 crate. Bomb fuse 2.5s, blasts last 0.5s. Server ticks every 100ms.
// Offline / AI Bots Mode (?mode=bots or Lobby button): 3 smart AI bombers (Blaze, Spark, Fuse) navigate the grid,
// blast crates, collect power-ups, evade danger lines/blast crosses, and trap rivals.
// Twist: "Danger Lines" — every lit bomb previews its exact blast cross on the floor, glowing hotter as
// the fuse burns; dodge a blast by one tile for a CLOSE CALL! bonus.

const N = 15;
const FUSE = 2500;
const HEX = {
    red: '#ef4444', blue: '#3b82f6', green: '#22c55e', yellow: '#facc15',
    purple: '#a855f7', orange: '#f97316', pink: '#ec4899', cyan: '#22d3ee', gray: '#94a3b8',
};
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
const BEST_KEY = 'sv_bombergrid_best';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = (s) => { const t = Math.max(0, Math.floor(s || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

const BOTS_INFO = [
    { id: 'bot-blaze', name: 'Blaze', avatar: 'a3', color: 'blue', style: 'hunter' },
    { id: 'bot-spark', name: 'Spark', avatar: 'a12', color: 'green', style: 'collector' },
    { id: 'bot-fuse', name: 'Fuse', avatar: 'a8', color: 'yellow', style: 'trapper' },
];
const BOT_SPAWNS = [{ x: 14, y: 14 }, { x: 14, y: 0 }, { x: 0, y: 14 }];

function loadBest() {
    try {
        const d = JSON.parse(localStorage.getItem(BEST_KEY) || 'null');
        if (d && typeof d.wins === 'number') return d;
    } catch { /* ignore */ }
    return { wins: 0, bestKills: 0, bestCloseCalls: 0 };
}
function saveBest(d) {
    try { localStorage.setItem(BEST_KEY, JSON.stringify(d)); } catch { /* ignore */ }
}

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

// ── Offline grid + smart bot AI helpers ─────────────────────────
function generateLocalGrid() {
    const grid = Array(N).fill(null).map(() => Array(N).fill(0));
    for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
            if (r % 2 === 1 && c % 2 === 1) {
                grid[r][c] = 1;
            } else {
                const isSafe = (r < 2 && c < 2) || (r < 2 && c > 12) || (r > 12 && c < 2) || (r > 12 && c > 12);
                if (!isSafe && Math.random() < 0.6) grid[r][c] = 2;
            }
        }
    }
    return grid;
}

function createBotMatchState(mePlayer) {
    const grid = generateLocalGrid();
    const players = [
        { id: mePlayer.id, name: mePlayer.name || 'You', avatar: mePlayer.avatar || 'a1' },
        ...BOTS_INFO.map(b => ({ id: b.id, name: b.name, avatar: b.avatar })),
    ];
    const colors = { [mePlayer.id]: 'red' };
    const playersState = {
        [mePlayer.id]: { x: 0, y: 0, isAlive: true, maxBombs: 1, currentBombs: 0, blastRadius: 1, speed: 1, kills: 0 },
    };
    BOTS_INFO.forEach((b, i) => {
        colors[b.id] = b.color;
        const sp = BOT_SPAWNS[i];
        playersState[b.id] = { x: sp.x, y: sp.y, isAlive: true, maxBombs: 1, currentBombs: 0, blastRadius: 1, speed: 1, kills: 0 };
    });
    return {
        gameType: 'bombergrid',
        code: 'BOTS',
        hostId: mePlayer.id,
        players,
        playersState,
        colors,
        grid,
        bombs: [],
        explosions: [],
        powerups: [],
        timeLeft: 120,
        status: 'playing',
        winner: null,
        history: [],
    };
}

function computeDangerMap(grid, bombs, explosions, simNow, extraBomb = null) {
    const danger = new Float64Array(N * N);
    danger.fill(Infinity);
    for (const e of explosions) {
        if (simNow < e.expires) danger[e.y * N + e.x] = 0;
    }
    const list = bombs.map(b => ({
        x: b.x, y: b.y, radius: b.radius || 1,
        left: Math.max(0, (b.explodeAt ?? (simNow + FUSE)) - simNow),
    }));
    if (extraBomb) list.push({ x: extraBomb.x, y: extraBomb.y, radius: extraBomb.radius || 1, left: FUSE });

    // propagate bomb chain reactions
    for (let pass = 0; pass < 4; pass++) {
        let changed = false;
        for (let i = 0; i < list.length; i++) {
            const a = list[i];
            const cells = blastCells(grid, a);
            for (const [cx, cy] of cells) {
                for (let j = 0; j < list.length; j++) {
                    if (i === j) continue;
                    const b = list[j];
                    if (b.x === cx && b.y === cy && b.left > a.left + 80) {
                        b.left = a.left + 80;
                        changed = true;
                    }
                }
            }
        }
        if (!changed) break;
    }
    for (const b of list) {
        for (const [cx, cy] of blastCells(grid, b)) {
            const idx = cy * N + cx;
            if (b.left < danger[idx]) danger[idx] = b.left;
        }
    }
    return danger;
}

const CARDINALS = [[0, 1], [0, -1], [1, 0], [-1, 0]];

function analyzeEscape(grid, bombs, danger, sx, sy, speed, extraBombPos = null) {
    const bombSet = new Set(bombs.map(b => `${b.x},${b.y}`));
    if (extraBombPos) bombSet.add(`${extraBombPos.x},${extraBombPos.y}`);

    const msPerTile = 1000 / (3 * (speed || 1));
    const vis = new Uint8Array(N * N);
    const parent = new Int16Array(N * N).fill(-1);
    const startIdx = sy * N + sx;
    vis[startIdx] = 1;
    const queue = [{ x: sx, y: sy, d: 0 }];
    let head = 0;
    let bestSafe = null;
    let safeCount = 0;
    let fallback = { x: sx, y: sy, d: 0, life: danger[startIdx] };

    while (head < queue.length) {
        const cur = queue[head++];
        const curIdx = cur.y * N + cur.x;
        const curDanger = danger[curIdx];
        if (curDanger === Infinity) {
            safeCount++;
            if (!bestSafe) bestSafe = { ...cur };
            if (safeCount >= 4) break;
        } else if (curDanger - cur.d * msPerTile > fallback.life - fallback.d * msPerTile) {
            fallback = { ...cur, life: curDanger };
        }

        for (const [dx, dy] of CARDINALS) {
            const nx = cur.x + dx, ny = cur.y + dy;
            if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
            const nIdx = ny * N + nx;
            if (vis[nIdx]) continue;
            if (grid[ny][nx] !== 0) continue;
            if (bombSet.has(`${nx},${ny}`)) continue;
            const arriveMs = (cur.d + 1) * msPerTile;
            const td = danger[nIdx];
            // never walk into active flames or a cell exploding before we clear it
            if (td <= 0) continue;
            if (td !== Infinity && td < arriveMs + 280) continue;
            vis[nIdx] = 1;
            parent[nIdx] = curIdx;
            queue.push({ x: nx, y: ny, d: cur.d + 1 });
        }
    }

    const firstStepTo = (target) => {
        if (!target || (target.x === sx && target.y === sy)) return null;
        let cur = target.y * N + target.x;
        while (parent[cur] !== -1 && parent[cur] !== startIdx) cur = parent[cur];
        if (parent[cur] !== startIdx) return null;
        return { x: cur % N, y: Math.floor(cur / N) };
    };

    return {
        safe: bestSafe,
        safeStep: firstStepTo(bestSafe),
        safeCount,
        fallback,
        fallbackStep: firstStepTo(fallback),
        msPerTile,
    };
}

function findSafeGoals(grid, bombs, danger, sx, sy, speed, maxDist = 18) {
    const bombSet = new Set(bombs.map(b => `${b.x},${b.y}`));
    const msPerTile = 1000 / (3 * (speed || 1));
    const vis = new Uint8Array(N * N);
    const parent = new Int16Array(N * N).fill(-1);
    const startIdx = sy * N + sx;
    vis[startIdx] = 1;
    const queue = [{ x: sx, y: sy, d: 0 }];
    const reached = [];
    let head = 0;

    while (head < queue.length) {
        const cur = queue[head++];
        reached.push(cur);
        if (cur.d >= maxDist) continue;
        for (const [dx, dy] of CARDINALS) {
            const nx = cur.x + dx, ny = cur.y + dy;
            if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
            const nIdx = ny * N + nx;
            if (vis[nIdx] || grid[ny][nx] !== 0 || bombSet.has(`${nx},${ny}`)) continue;
            const td = danger[nIdx];
            if (td !== Infinity && td < (cur.d + 1) * msPerTile + 550) continue;
            vis[nIdx] = 1;
            parent[nIdx] = cur.y * N + cur.x;
            queue.push({ x: nx, y: ny, d: cur.d + 1 });
        }
    }

    const firstStepTo = (tx, ty) => {
        let cur = ty * N + tx;
        if (cur === startIdx) return null;
        while (parent[cur] !== -1 && parent[cur] !== startIdx) cur = parent[cur];
        return parent[cur] === startIdx ? { x: cur % N, y: Math.floor(cur / N) } : null;
    };

    return { reached, firstStepTo };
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
    g.setTransform(c.width / scale, 0, 0, c.width / scale, c.width / 2, c.height / 2);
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
const PU = {
    bomb: { color: '#64748b', label: '+1 BOMB', sound: 'coin' },
    fire: { color: '#f97316', label: '+1 RANGE', sound: 'coin' },
    speed: { color: '#06b6d4', label: 'SPEED UP', sound: 'boost' },
};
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
            className="fixed inset-0 z-[60] grid place-items-center p-4 bg-black/60" onClick={onClose}>
            <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 380, damping: 22 }} onClick={e => e.stopPropagation()}
                className="w-full max-w-[330px] max-h-[calc(100dvh-24px)] overflow-y-auto no-scrollbar rounded-[28px] p-5 bg-[radial-gradient(ellipse_at_top,#7f1d1d,#1a0508_75%)] border border-red-200/25 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)]">
                <div className="font-display font-extrabold text-2xl text-center">How to play</div>
                <div className="mt-4 space-y-3">
                    {[
                        ['🕹️', 'Walk with the stick (or WASD / Arrows). Tap BOMB (or Space) to drop one where you stand.'],
                        ['🔥', 'Red danger lines show exactly where each blast will reach — dodge by one tile for a Close Call bonus!'],
                        ['🎁', 'Blast crates for +Bomb, +Range, and Speed power-ups. Last bomber standing wins.'],
                    ].map(([e, t]) => (
                        <div key={t} className="flex items-start gap-3 text-[14px] leading-snug text-red-50/90">
                            <span className="w-9 h-9 shrink-0 rounded-xl bg-white/10 grid place-items-center text-lg">{e}</span>
                            <span className="pt-1">{t}</span>
                        </div>
                    ))}
                </div>
                <button onClick={onClose} className="btn-primary w-full mt-5 min-h-[48px] text-lg" style={{ background: 'linear-gradient(135deg,#f87171,#dc2626)' }}>Play</button>
            </motion.div>
        </motion.div>
    );
}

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

function Joystick({ outRef, size, accent, resetToken }) {
    const base = useRef(null);
    const knob = useRef(null);
    const pid = useRef(null);
    const clearStick = useCallback(() => {
        pid.current = null;
        outRef.current = { x: 0, y: 0, on: false };
        if (knob.current) {
            knob.current.style.transition = 'transform 140ms ease-out';
            knob.current.style.transform = 'translate(0px, 0px)';
        }
    }, [outRef]);
    useEffect(() => {
        clearStick();
    }, [resetToken, clearStick]);
    useEffect(() => {
        const onBlur = () => clearStick();
        const onVis = () => { if (document.hidden) clearStick(); };
        window.addEventListener('blur', onBlur);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            window.removeEventListener('blur', onBlur);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [clearStick]);

    const apply = (e) => {
        const r = base.current.getBoundingClientRect();
        let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        const max = r.width * 0.34, d = Math.hypot(dx, dy);
        if (d > max) { dx *= max / d; dy *= max / d; }
        outRef.current = { x: dx / max, y: dy / max, on: true };
        if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    const end = (e) => {
        if (e.type !== 'lostpointercapture' && pid.current !== e.pointerId) return;
        clearStick();
    };
    return (
        <div ref={base} aria-label="Move stick"
            onPointerDown={(e) => { e.preventDefault(); pid.current = e.pointerId; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } if (knob.current) knob.current.style.transition = 'none'; apply(e); }}
            onPointerMove={(e) => { if (pid.current === e.pointerId) apply(e); }}
            onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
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
    const location = useLocation();
    const vp = useViewport();

    const urlBots = new URLSearchParams(location.search).get('mode') === 'bots';
    const [botsMode, setBotsMode] = useState(urlBots);
    const activePlayer = useMemo(() => user || { id: 'local-bomber', name: 'You', avatar: 'a1' }, [user]);

    const isLandscape = vp.w > vp.h && vp.h < 560;
    const joySize = isLandscape
        ? Math.round(clamp(Math.min(vp.h * 0.30, vp.w * 0.18), 80, 122))
        : Math.round(clamp(Math.min(vp.w * 0.30, vp.h * 0.19), 84, 138));
    const avail = isLandscape
        ? Math.max(180, Math.floor(Math.min(vp.h - 102, vp.w - joySize * 2 - 76, 560)))
        : Math.max(180, Math.floor(Math.min(vp.w - 20, vp.h - (154 + joySize), 620)));
    const cell = Math.max(12, Math.floor(avail / N));
    const size = cell * N;

    const [botGs, setBotGs] = useState(() => (urlBots ? createBotMatchState(activePlayer) : null));
    const [paused, setPaused] = useState(false);
    const [howTo, setHowTo] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const [copied, setCopied] = useState(false);
    const [pendingUiCount, setPendingUiCount] = useState(0);
    const [closeCallCount, setCloseCallCount] = useState(0);
    const [vfx, setVfx] = useState(0);
    const [vfxMsg, setVfxMsg] = useState('VICTORY!');
    const [bestStats, setBestStats] = useState(loadBest);
    const [resetStick, setResetStick] = useState(0);

    const gs = botsMode
        ? botGs
        : (gameState && (!gameState.gameType || gameState.gameType === 'bombergrid') ? gameState : null);
    const status = gs?.status || 'waiting';
    const players = gs?.players || [];
    const ps = gs?.playersState || {};
    const myId = activePlayer.id;
    const my = ps[myId];
    const isHost = botsMode ? true : (gs?.hostId === myId);
    const amIPlaying = players.some(p => p.id === myId);
    const aliveCount = players.filter(p => ps[p.id]?.isAlive).length;
    const bombsLeft = my ? Math.max(0, (my.maxBombs || 1) - (my.currentBombs || 0) - (botsMode ? 0 : pendingUiCount)) : 0;

    const canvasRef = useRef(null);
    const cellRef = useRef(cell);
    const S = useRef({ gs: null, at: 0 });
    const me = useRef({ x: 0, y: 0, ready: false, lastEmit: 0, lastSent: null, lastMoveAt: 0, face: { x: 0, y: 1 } });
    const disp = useRef({});
    const fx = useRef({ floats: [], parts: [], blasts: new Map(), bombSeen: new Map(), deaths: {} });
    const joy = useRef({ x: 0, y: 0, on: false });
    const keys = useRef({});
    const seen = useRef({ hist: new Set(), init: false, prevStatus: null });
    const live = useRef({});
    const snaps = useRef([]);
    const tickMs = useRef(100);
    const reported = useRef(false);
    const closeCalls = useRef(0);
    const lastCloseCallAt = useRef(0);
    const pendingBombs = useRef([]);
    const lastDropAt = useRef(0);
    const pausedAtRef = useRef(0);
    const botSimRef = useRef(null);

    useEffect(() => { cellRef.current = cell; }, [cell]);
    useEffect(() => {
        live.current = { socket, roomCode, myId, status, botsMode, paused, howTo };
    });

    // Helper: grid coords -> screen coords for rush ringBurst/popText
    const gridToScreen = useCallback((gx, gy) => {
        const cv = canvasRef.current;
        if (!cv) return { x: window.innerWidth / 2, y: window.innerHeight * 0.4 };
        const r = cv.getBoundingClientRect();
        const c = r.width / N;
        return { x: r.left + (gx + 0.5) * c, y: r.top + (gy + 0.5) * c };
    }, []);

    // Shift effect timestamps after pause so fuse rings/flames resume seamlessly
    const shiftTimers = useCallback((deltaMs) => {
        if (deltaMs <= 0) return;
        const F = fx.current;
        for (const [id, t] of F.bombSeen) F.bombSeen.set(id, t + deltaMs);
        for (const b of F.blasts.values()) b.t += deltaMs;
        for (const fl of F.floats) fl.t += deltaMs;
        for (const p of F.parts) p.t += deltaMs;
        for (const d of Object.values(F.deaths)) d.t += deltaMs;
        me.current.lastMoveAt += deltaMs;
    }, []);

    const pauseMatch = useCallback(() => {
        if (!live.current.botsMode || live.current.status !== 'playing' || live.current.paused) return;
        pausedAtRef.current = performance.now();
        keys.current = {};
        joy.current = { x: 0, y: 0, on: false };
        setResetStick(r => r + 1);
        setPaused(true);
    }, []);

    const resumeMatch = useCallback(() => {
        if (!live.current.paused) return;
        if (pausedAtRef.current) shiftTimers(performance.now() - pausedAtRef.current);
        pausedAtRef.current = 0;
        setPaused(false);
    }, [shiftTimers]);

    const closeHowTo = () => {
        setHowTo(false);
        try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
        if (botsMode && paused) resumeMatch();
    };

    // Initialize bot simulation ref on mount when ?mode=bots
    useEffect(() => {
        if (urlBots && botGs && !botSimRef.current) {
            botSimRef.current = {
                gs: structuredClone(botGs),
                simNow: 0,
                secAcc: 0,
                lastSyncAt: 0,
                ai: {
                    'bot-blaze': { bombCd: 0, step: null },
                    'bot-spark': { bombCd: 0, step: null },
                    'bot-fuse': { bombCd: 0, step: null },
                },
            };
        }
    }, [urlBots, botGs]);

    // raw snapshots straight from the socket (accurate arrival times for interpolation)
    useEffect(() => {
        if (!socket) return;
        const on = (st) => {
            if (!st || st.gameType !== 'bombergrid' || live.current.botsMode) return;
            const t = performance.now();
            const buf = snaps.current;
            const m = {};
            for (const [id, p] of Object.entries(st.playersState || {})) m[id] = { x: p.x, y: p.y, alive: p.isAlive };
            const last = buf[buf.length - 1];
            if (last) { const d = t - last.t; if (d > 20 && d < 400) tickMs.current += (d - tickMs.current) * 0.1; }
            buf.push({ t, m });
            if (buf.length > 12) buf.shift();

            const myState = st.playersState?.[live.current.myId];
            const bombs = st.bombs || [];
            pendingBombs.current = pendingBombs.current.filter(
                p => t - p.at < 650 && !bombs.some(b => b.x === p.x && b.y === p.y && b.ownerId === live.current.myId)
            );
            if (myState && (myState.currentBombs || 0) >= (myState.maxBombs || 1)) pendingBombs.current = [];
            setPendingUiCount(pendingBombs.current.length);
        };
        socket.on('gameStateUpdate', on);
        return () => socket.off('gameStateUpdate', on);
    }, [socket]);

    const addFloat = (x, y, text, color, big = false) => fx.current.floats.push({ x, y, text, color, big, t: performance.now() });

    // Local bot bomb placement helper
    const placeLocalBomb = useCallback((ownerId, cx, cy) => {
        const sim = botSimRef.current;
        if (!sim || sim.gs.status !== 'playing') return false;
        const pState = sim.gs.playersState[ownerId];
        if (!pState || !pState.isAlive) return false;
        if ((pState.currentBombs || 0) >= (pState.maxBombs || 1)) return false;
        if (sim.gs.bombs.some(b => b.x === cx && b.y === cy)) return false;
        pState.currentBombs = (pState.currentBombs || 0) + 1;
        const id = Date.now() + Math.random();
        sim.gs.bombs.push({
            x: cx, y: cy, ownerId,
            radius: pState.blastRadius || 1,
            explodeAt: sim.simNow + FUSE,
            id,
        });
        sim.gs.history.push({ type: 'place_bomb', player: ownerId, x: cx, y: cy, id });
        if (sim.gs.history.length > 24) sim.gs.history.shift();
        setBotGs(structuredClone(sim.gs));
        return true;
    }, []);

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
                const myKills = gs.playersState?.[myId]?.kills || 0;
                if (amIPlaying) {
                    reportGame(won ? 'win' : 'lose', { bonus: Math.min(40, myKills * 10 + closeCalls.current * 2) });
                    setBestStats(prevBest => {
                        const nextBest = {
                            wins: prevBest.wins + (won ? 1 : 0),
                            bestKills: Math.max(prevBest.bestKills, myKills),
                            bestCloseCalls: Math.max(prevBest.bestCloseCalls, closeCalls.current),
                        };
                        saveBest(nextBest);
                        return nextBest;
                    });
                }
                if (won) {
                    playSound('win');
                    setVfxMsg('VICTORY!');
                    setVfx(v => v + 1);
                } else if (amIPlaying) {
                    playSound('lose');
                    setVfxMsg('DEFEAT');
                    setVfx(v => v + 1);
                }
            }
            if (gs.status === 'playing' && (!sn.prevStatus || sn.prevStatus !== 'playing')) {
                me.current.ready = false; disp.current = {}; F.floats = []; F.parts = []; F.blasts.clear(); F.bombSeen.clear(); F.deaths = {};
                pendingBombs.current = [];
                setPendingUiCount(0);
                reported.current = false; closeCalls.current = 0;
                setCloseCallCount(0);
                if (sn.prevStatus) playSound('turn');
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
        if (sn.hist.size > 200) sn.hist = new Set((gs.history || []).map(h => h.id));

        // explosions → flames (kept locally for a smooth 650ms animation)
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
                setCloseCallCount(closeCalls.current);
                addFloat(m.x + 0.5, m.y - 0.3, 'CLOSE CALL!', '#fde047', true);
                if (now - lastCloseCallAt.current > 900) {
                    lastCloseCallAt.current = now;
                    const pt = gridToScreen(m.x, m.y);
                    ringBurst(pt.x, pt.y, { color: '#22d3ee', size: 48, scale: 2.9, duration: 0.5 });
                    popText('CLOSE CALL!', { x: pt.x, y: pt.y - 22, size: 28, tone: 'cyan', duration: 0.85 });
                    comboSound(3, { base: 659.25, vol: 0.12 });
                }
            }
        }

        // crates destroyed → wood chips + crate chain celebration
        const pg = prev.grid || [];
        let brokenCount = 0, sumX = 0, sumY = 0;
        (gs.grid || []).forEach((row, y) => row.forEach((v, x) => {
            if (pg[y]?.[x] === 2 && v === 0) {
                brokenCount++; sumX += x; sumY += y;
                for (let i = 0; i < 9; i++) {
                    const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 2.5;
                    F.parts.push({ x: x + 0.5, y: y + 0.5, vx: Math.cos(a) * s, vy: Math.sin(a) * s, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, t: now, life: 600 + Math.random() * 300, kind: 'wood' });
                }
            }
        }));
        if (brokenCount >= 2) {
            const pt = gridToScreen(sumX / brokenCount, sumY / brokenCount);
            ringBurst(pt.x, pt.y, { color: '#fb923c', size: 46, scale: 3.1, duration: 0.55 });
            popText(brokenCount >= 4 ? `MEGA CLEAR ×${brokenCount}!` : `CRATE CHAIN ×${brokenCount}!`, {
                x: pt.x, y: pt.y - 16, size: brokenCount >= 4 ? 30 : 25, tone: 'gold', duration: 0.9,
            });
        }

        // deaths
        for (const [id, st] of Object.entries(gs.playersState || {})) {
            const o = prev.playersState?.[id];
            if (o?.isAlive && !st.isAlive) {
                const d = disp.current[id];
                F.deaths[id] = { x: d ? d.x : st.x, y: d ? d.y : st.y, t: now, color: colorOf(gs.colors?.[id]) };
                if (id === myId) { playSound('hit', { shakeScreen: false }); shake('hard'); }
            }
        }

        let koCount = 0;
        fresh.forEach(h => {
            if (h.type === 'pickup' && h.player === myId) {
                const info = PU[h.item] || PU.bomb;
                playSound(info.sound, { shakeScreen: false });
                addFloat(m.x + 0.5, m.y, info.label, mix(info.color, 0.45));
            }
            if (h.type === 'explosion_death' && h.killer === myId && h.victim !== myId) {
                koCount++;
                playSound('clear', { shakeScreen: false });
                addFloat(m.x + 0.5, m.y - 0.4, 'K.O.!', '#fdba74', true);
                const vpPos = disp.current[h.victim] || gs.playersState?.[h.victim];
                const pt = gridToScreen(vpPos?.x ?? m.x, vpPos?.y ?? m.y);
                ringBurst(pt.x, pt.y, { color: '#ef4444', size: 58, scale: 3.6, duration: 0.6 });
                popText(koCount >= 2 ? `DOUBLE K.O.!` : 'K.O.!', { x: pt.x, y: pt.y - 20, size: 36, tone: 'red', duration: 1.05 });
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
        if (L.status !== 'playing' || !mine?.isAlive || L.paused || L.howTo) return;
        const now = performance.now();
        if (now - lastDropAt.current < 90) return;

        const m = me.current, cx = Math.round(m.x), cy = Math.round(m.y);
        const bombs = st.bombs || [];
        if (L.botsMode) {
            if ((mine.currentBombs || 0) >= (mine.maxBombs || 1) || bombs.some(b => b.x === cx && b.y === cy)) {
                lastDropAt.current = now;
                playSound('tick', { haptic: false, shakeScreen: false });
                return;
            }
            lastDropAt.current = now;
            if (placeLocalBomb(L.myId, cx, cy)) playSound('place', { shakeScreen: false });
            return;
        }

        pendingBombs.current = pendingBombs.current.filter(
            p => now - p.at < 650 && !bombs.some(b => b.x === p.x && b.y === p.y && b.ownerId === L.myId)
        );
        const activeCount = (mine.currentBombs || 0) + pendingBombs.current.length;
        const occupied = bombs.some(b => b.x === cx && b.y === cy) || pendingBombs.current.some(p => p.x === cx && p.y === cy);
        if (activeCount >= (mine.maxBombs || 1) || occupied) {
            lastDropAt.current = now;
            playSound('tick', { haptic: false, shakeScreen: false });
            return;
        }

        lastDropAt.current = now;
        pendingBombs.current.push({ x: cx, y: cy, at: now });
        setPendingUiCount(pendingBombs.current.length);
        // make sure the server has our latest tile before the bomb lands on it
        L.socket?.emit('moveBomber', { roomCode: L.roomCode, userId: L.myId, x: m.x, y: m.y });
        L.socket?.emit('placeBomb', { roomCode: L.roomCode, userId: L.myId });
        playSound('place', { shakeScreen: false });
    }, [placeLocalBomb]);

    useEffect(() => {
        const down = (e) => {
            const k = e.key.toLowerCase();
            if ((k === 'p' || k === 'escape') && live.current.botsMode && live.current.status === 'playing' && !live.current.howTo) {
                e.preventDefault();
                if (live.current.paused) resumeMatch(); else pauseMatch();
                return;
            }
            if (k === ' ' || k === 'enter') { e.preventDefault(); if (!e.repeat) dropBomb(); return; }
            if (k.startsWith('arrow')) e.preventDefault();
            keys.current[k] = true;
        };
        const up = (e) => { keys.current[e.key.toLowerCase()] = false; };
        const resetInput = () => {
            keys.current = {};
            joy.current = { x: 0, y: 0, on: false };
            setResetStick(r => r + 1);
        };
        const onBlur = () => {
            resetInput();
            if (live.current.botsMode && live.current.status === 'playing') pauseMatch();
        };
        const onVis = () => {
            if (document.hidden) {
                resetInput();
                if (live.current.botsMode && live.current.status === 'playing') pauseMatch();
            }
        };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        window.addEventListener('blur', onBlur);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            window.removeEventListener('keydown', down);
            window.removeEventListener('keyup', up);
            window.removeEventListener('blur', onBlur);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [dropBomb, pauseMatch, resumeMatch]);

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

        const moveBody = (st, body, dx, dy, stepLen) => {
            const ignore = new Set();
            for (let cy = Math.round(body.y - H); cy <= Math.round(body.y + H); cy++)
                for (let cx = Math.round(body.x - H); cx <= Math.round(body.x + H); cx++) ignore.add(`${cx},${cy}`);
            const nx = clamp(body.x + dx * stepLen, 0, N - 1), ny = clamp(body.y + dy * stepLen, 0, N - 1);
            if (!collides(st, nx, ny, ignore)) { body.x = nx; body.y = ny; return true; }
            const lane = (across, aheadOf) => {
                let l = Math.round(across);
                if (aheadOf(l)) {
                    const alt = l + (across >= l ? 1 : -1);
                    l = Math.abs(across - Math.round(across)) > 0.12 && !aheadOf(alt) ? alt : null;
                }
                return l;
            };
            if (dx) {
                const ax = Math.round(body.x) + dx;
                const ly = lane(body.y, (r) => blockedAt(st, ax, r, ignore) || blockedAt(st, Math.round(body.x), r, ignore));
                if (ly !== null && Math.abs(ly - body.y) > 0.001) body.y += clamp(ly - body.y, -stepLen, stepLen);
            } else {
                const ay = Math.round(body.y) + dy;
                const lx = lane(body.x, (c) => blockedAt(st, c, ay, ignore) || blockedAt(st, c, Math.round(body.y), ignore));
                if (lx !== null && Math.abs(lx - body.x) > 0.001) body.x += clamp(lx - body.x, -stepLen, stepLen);
            }
            return false;
        };

        const pickupAt = (st, playerId, pState) => {
            const cx = Math.round(pState.x), cy = Math.round(pState.y);
            let picked = false;
            for (let i = st.powerups.length - 1; i >= 0; i--) {
                const pu = st.powerups[i];
                if (pu.x === cx && pu.y === cy) {
                    if (pu.type === 'bomb') pState.maxBombs = Math.min(5, (pState.maxBombs || 1) + 1);
                    else if (pu.type === 'fire') pState.blastRadius = Math.min(5, (pState.blastRadius || 1) + 1);
                    else if (pu.type === 'speed') pState.speed = Math.min(1.5, (pState.speed || 1) + 0.1);
                    st.powerups.splice(i, 1);
                    st.history.push({ type: 'pickup', item: pu.type, player: playerId, id: Date.now() + Math.random() });
                    if (st.history.length > 24) st.history.shift();
                    picked = true;
                }
            }
            return picked;
        };

        const stepBotsSim = (now, dt) => {
            const L = live.current, sim = botSimRef.current;
            if (!L.botsMode || !sim || sim.gs.status !== 'playing' || L.paused || L.howTo) return;
            const st = sim.gs;
            let dirty = false;
            const dtMs = dt * 1000;
            sim.simNow += dtMs;
            sim.secAcc += dtMs;
            if (sim.secAcc >= 1000) {
                sim.secAcc -= 1000;
                st.timeLeft = Math.max(0, st.timeLeft - 1);
                dirty = true;
            }

            // Sync human predicted position + power-ups into local simulation
            const mine = st.playersState[L.myId];
            if (mine?.isAlive && me.current.ready) {
                mine.x = me.current.x;
                mine.y = me.current.y;
                if (pickupAt(st, L.myId, mine)) dirty = true;
            }

            // Expire flames
            const beforeExp = st.explosions.length;
            st.explosions = st.explosions.filter(ex => sim.simNow < ex.expires);
            if (st.explosions.length !== beforeExp) dirty = true;

            // Detonate bombs (supports chain reactions)
            for (let i = st.bombs.length - 1; i >= 0; i--) {
                const b = st.bombs[i];
                if (sim.simNow < b.explodeAt) continue;
                dirty = true;
                st.bombs.splice(i, 1);
                if (st.playersState[b.ownerId]) {
                    st.playersState[b.ownerId].currentBombs = Math.max(0, (st.playersState[b.ownerId].currentBombs || 1) - 1);
                }
                const cells = blastCells(st.grid, b);
                const newPowerups = [];
                for (const [ptx, pty] of cells) {
                    if (st.grid[pty][ptx] === 2) {
                        st.grid[pty][ptx] = 0;
                        if (Math.random() < 0.44) {
                            newPowerups.push({
                                id: Date.now() + Math.random(),
                                x: ptx, y: pty,
                                type: ['bomb', 'fire', 'speed'][Math.floor(Math.random() * 3)],
                            });
                        }
                    }
                    // Pre-existing powerups destroyed by blast
                    st.powerups = st.powerups.filter(pu => pu.x !== ptx || pu.y !== pty);
                    // Chain react other bombs
                    for (const ob of st.bombs) {
                        if (ob.x === ptx && ob.y === pty) ob.explodeAt = Math.min(ob.explodeAt, sim.simNow + 75);
                    }
                    st.explosions.push({ x: ptx, y: pty, expires: sim.simNow + 500, id: Date.now() + Math.random() });
                    for (const [pid, ps0] of Object.entries(st.playersState)) {
                        if (ps0.isAlive && Math.round(ps0.x) === ptx && Math.round(ps0.y) === pty) {
                            ps0.isAlive = false;
                            st.history.push({ type: 'explosion_death', victim: pid, killer: b.ownerId, id: Date.now() + Math.random() });
                            if (st.history.length > 24) st.history.shift();
                            if (pid !== b.ownerId && st.playersState[b.ownerId]) st.playersState[b.ownerId].kills++;
                        }
                    }
                }
                if (newPowerups.length) st.powerups.push(...newPowerups);
            }

            // Smart AI step for Blaze, Spark, Fuse
            const danger = computeDangerMap(st.grid, st.bombs, st.explosions, sim.simNow);
            for (const botMeta of BOTS_INFO) {
                const bid = botMeta.id;
                const bs = st.playersState[bid];
                if (!bs || !bs.isAlive) continue;
                const ai = sim.ai[bid];
                ai.bombCd = Math.max(0, ai.bombCd - dtMs);

                if (pickupAt(st, bid, bs)) dirty = true;

                const bx = Math.round(bs.x), by = Math.round(bs.y);
                const curDanger = danger[by * N + bx];
                let desiredStep = null;

                // 1) Immediate danger escape (danger lines / blast crosses!)
                if (curDanger < Infinity) {
                    const esc = analyzeEscape(st.grid, st.bombs, danger, bx, by, bs.speed);
                    desiredStep = esc.safeStep || esc.fallbackStep;
                } else {
                    // Check if dropping a bomb right here is safe
                    const canBomb = (bs.currentBombs || 0) < (bs.maxBombs || 1)
                        && ai.bombCd <= 0
                        && !st.bombs.some(b => b.x === bx && b.y === by);
                    let droppedHere = false;

                    if (canBomb) {
                        const hypDanger = computeDangerMap(st.grid, st.bombs, st.explosions, sim.simNow, { x: bx, y: by, radius: bs.blastRadius || 1 });
                        const esc = analyzeEscape(st.grid, st.bombs, hypDanger, bx, by, bs.speed, { x: bx, y: by });
                        const safeOk = esc.safe && esc.safeCount >= 1 && (esc.safe.d * esc.msPerTile <= FUSE - 520);

                        if (safeOk) {
                            const myBlast = blastCells(st.grid, { x: bx, y: by, radius: bs.blastRadius || 1 });
                            const hitsCrate = myBlast.some(([tx, ty]) => st.grid[ty][tx] === 2);
                            const hitsRival = Object.entries(st.playersState).some(([pid, ps0]) =>
                                pid !== bid && ps0.isAlive && myBlast.some(([tx, ty]) => Math.round(ps0.x) === tx && Math.round(ps0.y) === ty)
                            );
                            // Also check trapping a rival near a corner/corridor (within blast + 1)
                            const trapsRival = Object.entries(st.playersState).some(([pid, ps0]) => {
                                if (pid === bid || !ps0.isAlive) return false;
                                const rx = Math.round(ps0.x), ry = Math.round(ps0.y);
                                const md = Math.abs(rx - bx) + Math.abs(ry - by);
                                if (md > (bs.blastRadius || 1) + 1) return false;
                                const rivalEsc = analyzeEscape(st.grid, st.bombs, hypDanger, rx, ry, ps0.speed, { x: bx, y: by });
                                return rivalEsc.safeCount <= 1;
                            });

                            const wantTrap = hitsRival || trapsRival;
                            const wantCrate = hitsCrate && (botMeta.style !== 'hunter' || !st.bombs.some(b => b.ownerId === bid));
                            if (wantTrap || wantCrate) {
                                bs.currentBombs = (bs.currentBombs || 0) + 1;
                                const bombId = Date.now() + Math.random();
                                st.bombs.push({ x: bx, y: by, ownerId: bid, radius: bs.blastRadius || 1, explodeAt: sim.simNow + FUSE, id: bombId });
                                st.history.push({ type: 'place_bomb', player: bid, x: bx, y: by, id: bombId });
                                if (st.history.length > 24) st.history.shift();
                                ai.bombCd = 650;
                                desiredStep = esc.safeStep;
                                droppedHere = true;
                                dirty = true;
                            }
                        }
                    }

                    // 2) Navigate toward powerups, crate spots, or rivals
                    if (!droppedHere) {
                        const { reached, firstStepTo } = findSafeGoals(st.grid, st.bombs, danger, bx, by, bs.speed, 16);
                        let bestTarget = null, bestScore = -Infinity;

                        for (const cellNode of reached) {
                            if (cellNode.d === 0) continue;
                            const { x: cx, y: cy, d } = cellNode;
                            let score = -d * 1.1;

                            // Power-up attraction
                            if (st.powerups.some(pu => pu.x === cx && pu.y === cy)) {
                                score += botMeta.style === 'collector' ? 18 : 13;
                            }

                            // Crate adjacency
                            let adjCrates = 0;
                            for (const [dx, dy] of CARDINALS) {
                                const nx = cx + dx, ny = cy + dy;
                                if (nx >= 0 && nx < N && ny >= 0 && ny < N && st.grid[ny][nx] === 2) adjCrates++;
                            }
                            if (adjCrates > 0) score += adjCrates * (botMeta.style === 'collector' ? 5.2 : 4.2);

                            // Rival proximity (hunting & trapping)
                            for (const [pid, ps0] of Object.entries(st.playersState)) {
                                if (pid === bid || !ps0.isAlive) continue;
                                const md = Math.abs(Math.round(ps0.x) - cx) + Math.abs(Math.round(ps0.y) - cy);
                                if (md <= 2) score += botMeta.style === 'hunter' ? 8 : 5;
                                else if (md <= 5) score += 2.5;
                            }

                            if (score > bestScore) { bestScore = score; bestTarget = cellNode; }
                        }

                        if (bestTarget) desiredStep = firstStepTo(bestTarget.x, bestTarget.y);
                    }
                }

                // Move smoothly along grid-aligned step
                const stepLen = 3 * (bs.speed || 1) * dt;
                if (desiredStep) {
                    const tx = desiredStep.x, ty = desiredStep.y;
                    let mx = 0, my = 0;
                    if (tx !== bx) {
                        if (Math.abs(bs.y - by) > 0.06) my = Math.sign(by - bs.y);
                        else { bs.y = by; mx = Math.sign(tx - bs.x); }
                    } else if (ty !== by) {
                        if (Math.abs(bs.x - bx) > 0.06) mx = Math.sign(bx - bs.x);
                        else { bs.x = bx; my = Math.sign(ty - bs.y); }
                    } else {
                        const dx = tx - bs.x, dy = ty - bs.y;
                        if (Math.abs(dx) > 0.02) mx = Math.sign(dx);
                        else if (Math.abs(dy) > 0.02) my = Math.sign(dy);
                    }
                    if (mx || my) {
                        moveBody(st, bs, mx, my, stepLen);
                        let dObj = disp.current[bid];
                        if (!dObj) dObj = disp.current[bid] = { x: bs.x, y: bs.y, face: { x: mx, y: my }, movedAt: now };
                        dObj.face = { x: mx, y: my };
                        dObj.movedAt = now;
                    }
                }
            }

            // Check match end
            let aliveN = 0, lastAlive = null;
            for (const [pid, ps0] of Object.entries(st.playersState)) {
                if (ps0.isAlive) { aliveN++; lastAlive = pid; }
            }
            if (aliveN <= 1 || st.timeLeft <= 0) {
                st.status = 'finished';
                if (aliveN === 1) st.winner = lastAlive;
                else {
                    // time expired: highest kills among alive players wins (null on tie)
                    let topKills = -1, topId = null, tie = false;
                    for (const [pid, ps0] of Object.entries(st.playersState)) {
                        if (!ps0.isAlive) continue;
                        if (ps0.kills > topKills) { topKills = ps0.kills; topId = pid; tie = false; }
                        else if (ps0.kills === topKills) tie = true;
                    }
                    st.winner = tie ? null : topId;
                }
                dirty = true;
            }

            if (dirty || now - sim.lastSyncAt >= 95) {
                sim.lastSyncAt = now;
                setBotGs(structuredClone(st));
            }
        };

        const step = (now, dt) => {
            const L = live.current, m = me.current, st = S.current.gs;
            const mine = st?.playersState?.[L.myId];
            if (L.status !== 'playing' || !mine?.isAlive || !m.ready || !st.grid || L.paused || L.howTo) return;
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
                moveBody(st, m, dx, dy, stepLen);
                m.lastMoveAt = now;
            }
            if (!L.botsMode && now - m.lastEmit >= 50) {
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
            const sq = moving ? (1 - Math.abs(Math.sin(ph))) * 0.08 : 0;
            g.save(); g.translate(d.x + 0.5, d.y + 0.5);
            g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(0.04, 0.3, R * 0.95, R * 0.42, 0, 0, Math.PI * 2); g.fill();
            if (isMe) {
                g.strokeStyle = `rgba(255,255,255,${0.45 + Math.sin(now / 300) * 0.15})`; g.lineWidth = 0.05;
                g.beginPath(); g.ellipse(0, 0.26, R * 1.25, R * 0.6, 0, 0, Math.PI * 2); g.stroke();
            }
            g.translate(0, -0.06 - hop);
            g.drawImage(heroBody(col, px), -0.5 * (1 + sq), -0.5 * (1 - sq) + sq * 0.2, 1 + sq, 1 - sq);
            g.strokeStyle = mix(col, -0.4); g.lineWidth = 0.05; g.lineCap = 'round';
            g.beginPath(); g.moveTo(0.05, -R); g.quadraticCurveTo(0.12, -R - 0.12, 0.2, -R - 0.1); g.stroke();
            g.fillStyle = '#fde047'; g.beginPath(); g.arc(0.21, -R - 0.1, 0.045, 0, Math.PI * 2); g.fill();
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

            g.fillStyle = 'rgba(0,0,0,0.22)';
            grid.forEach((row, y) => row.forEach((v, x) => { if (v) g.fillRect(x + 0.12, y + 0.85, 0.95, 0.2); }));

            for (const pu of st?.powerups || []) {
                const bob = Math.sin(now / 300 + pu.x * 1.3 + pu.y) * 0.05;
                g.drawImage(powerSprite(pu.type, px), pu.x + 0.5 - 0.6, pu.y + 0.5 - 0.6 + bob - 0.03, 1.2, 1.2);
            }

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

            grid.forEach((row, y) => row.forEach((v, x) => {
                if (v === 1) g.drawImage(cache.spr.steel, x, y, 1, 1);
                else if (v === 2) g.drawImage(cache.spr.crate, x, y, 1, 1);
            }));

            for (const dd of Object.values(F.deaths)) {
                const a = Math.min(1, (now - dd.t) / 300);
                g.save(); g.translate(dd.x + 0.5, dd.y + 0.5); g.globalAlpha = 0.7 * a;
                g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(0, 0.1, 0.34, 0.22, 0, 0, Math.PI * 2); g.fill();
                g.strokeStyle = dd.color; g.lineWidth = 0.08; g.lineCap = 'round';
                g.beginPath(); g.moveTo(-0.15, -0.05); g.lineTo(0.15, 0.25); g.moveTo(0.15, -0.05); g.lineTo(-0.15, 0.25); g.stroke();
                g.restore();
            }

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
                g.drawImage(glowDot('255,210,90', px), tipX - 0.2, tipY - 0.2, 0.4, 0.4);
                g.strokeStyle = 'rgba(255,220,120,0.9)'; g.lineWidth = 0.02;
                for (let i = 0; i < 4; i++) {
                    const a = now / 70 + i * 1.7, l = 0.08 + ((now / 37 + i * 13) % 7) / 70;
                    g.beginPath(); g.moveTo(tipX, tipY); g.lineTo(tipX + Math.cos(a) * l, tipY + Math.sin(a) * l); g.stroke();
                }
                g.restore();
                labels.push({ x: b.x + 0.5, y: b.y + 0.5, n: Math.ceil(left / 1000), frac });
            }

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
                                g.beginPath(); g.ellipse(cx + dx * 0.18, cy + dy * 0.18, dx ? w * 0.55 : w * 0.42, dy ? w * 0.55 : w * 0.42, 0, 0, Math.PI * 2); g.fill();
                                continue;
                            }
                            if (dx > 0 || dy > 0) {
                                if (dx) g.fillRect(cx, cy - w / 2, 1, w); else g.fillRect(cx - w / 2, cy, w, 1);
                            }
                        }
                    }
                }
                for (const e of active.values()) {
                    const p = e.age / 650;
                    if (p < 0.45) continue;
                    const s = (p - 0.45) / 0.55;
                    g.fillStyle = `rgba(80,80,90,${0.28 * (1 - s)})`;
                    g.beginPath(); g.arc(e.x + 0.5, e.y + 0.5 - s * 0.3, 0.25 + s * 0.3, 0, Math.PI * 2); g.fill();
                }
            }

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

            const k = 1 - Math.exp(-dt * 30);
            const renderT = now - Math.min(220, tickMs.current * 1.25 + 15);
            const liveSim = botSimRef.current?.gs;
            const renderPlayers = (L.botsMode && liveSim ? liveSim : st);
            const list = (renderPlayers?.players || []).filter(p => renderPlayers.playersState?.[p.id]?.isAlive)
                .sort((a, b) => (a.id === L.myId) - (b.id === L.myId));
            for (const p of list) {
                const s = renderPlayers.playersState[p.id];
                const isMe = p.id === L.myId;
                let d = disp.current[p.id];
                if (!d) d = disp.current[p.id] = { x: s.x, y: s.y, face: { x: 0, y: 1 }, movedAt: 0 };
                if (isMe && m.ready) {
                    d.moving = now - m.lastMoveAt < 120; d.x = m.x; d.y = m.y; d.face = m.face;
                } else if (L.botsMode) {
                    d.x = s.x; d.y = s.y;
                    d.moving = now - d.movedAt < 140;
                } else {
                    const tgt = sampleSnap(snaps.current, p.id, renderT) || s;
                    const ddx = tgt.x - d.x, ddy = tgt.y - d.y;
                    if (Math.abs(ddx) + Math.abs(ddy) > 0.01) { d.face = Math.abs(ddx) > Math.abs(ddy) ? { x: Math.sign(ddx), y: 0 } : { x: 0, y: Math.sign(ddy) }; d.movedAt = now; }
                    if (Math.hypot(ddx, ddy) > 3) { d.x = tgt.x; d.y = tgt.y; } else { d.x += ddx * k; d.y += ddy * k; }
                    d.moving = now - d.movedAt < 150;
                }
                drawHero(g, d, colorOf(renderPlayers.colors?.[p.id]), isMe, now, d.face, d.moving, px);
                labels.push({ hero: true, x: d.x + 0.5, y: d.y + 0.5, p, isMe, col: colorOf(renderPlayers.colors?.[p.id]) });
            }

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
            const frozen = live.current.paused || live.current.howTo;
            step(now, dt);
            stepBotsSim(now, dt);
            const drawNow = (frozen && pausedAtRef.current) ? pausedAtRef.current : now;
            draw(drawNow, frozen ? 0 : dt);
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

    const startBotsMatch = useCallback(() => {
        const fresh = createBotMatchState(activePlayer);
        setRoomCode(null);
        setGameType(null);
        seen.current = { hist: new Set(), init: false, prevStatus: null };
        botSimRef.current = {
            gs: structuredClone(fresh),
            simNow: 0,
            secAcc: 0,
            lastSyncAt: 0,
            ai: {
                'bot-blaze': { bombCd: 0, step: null },
                'bot-spark': { bombCd: 0, step: null },
                'bot-fuse': { bombCd: 0, step: null },
            },
        };
        pausedAtRef.current = 0;
        setPaused(false);
        setBotsMode(true);
        setBotGs(fresh);
        playSound('turn');
    }, [activePlayer, setGameType, setRoomCode]);

    const startGame = () => {
        if (botsMode) { startBotsMatch(); return; }
        socket.emit('startGame', { roomCode, userId: myId });
    };
    const restartGame = () => {
        if (botsMode) { startBotsMatch(); return; }
        socket.emit('restartGame', { roomCode, userId: myId });
    };

    const ranked = [...players].sort((a, b) => {
        if (a.id === gs?.winner) return -1; if (b.id === gs?.winner) return 1;
        const sa = ps[a.id] || {}, sb = ps[b.id] || {};
        return (sb.isAlive ? 1 : 0) - (sa.isAlive ? 1 : 0) || (sb.kills || 0) - (sa.kills || 0);
    });
    const myRank = ranked.findIndex(p => p.id === myId);
    const winnerName = players.find(p => p.id === gs?.winner)?.name;
    const iWon = gs?.winner && gs.winner === myId;

    const myKills = my?.kills || 0;
    const nextGoal = iWon
        ? (myKills >= 3
            ? `Next goal: Win with ${myKills + 1}+ K.O.s or 0 Close Calls!`
            : 'Next goal: Score 3 K.O.s in a single match to dominate the grid!')
        : (myRank === 1
            ? 'So close! Dodge late danger lines to take #1 next round!'
            : myKills === 0
                ? 'Next goal: Trap a rival in a corner blast for your first K.O.!'
                : 'Next goal: Grab +Bomb & +Range early to control the arena!');

    const statusText = status === 'waiting' ? 'Waiting for the match to start'
        : status === 'finished' ? 'Match over'
            : paused ? 'Paused'
                : !amIPlaying ? 'Spectating'
                    : !my?.isAlive ? 'Blown up! Watching the survivors'
                        : !botsMode && players.length < 2 ? `Share code ${roomCode} so friends can join`
                            : 'Blast crates for power-ups · trap your rivals';

    const canBomb = status === 'playing' && my?.isAlive && bombsLeft > 0 && !paused;

    const powerPills = amIPlaying && my?.isAlive && status === 'playing' ? (
        <div className={`flex ${isLandscape ? 'flex-col gap-1' : 'gap-1.5'}`}>
            {[[Bomb, my.maxBombs || 1, '#cbd5e1'], [Flame, my.blastRadius || 1, '#fb923c'], [Zap, `${(my.speed || 1).toFixed(1)}×`, '#22d3ee']].map(([Icon, v, col], i) => (
                <div key={i} className={`flex ${isLandscape ? 'flex-row gap-1.5 px-2 h-7 w-auto' : 'flex-col w-10 h-11'} items-center justify-center rounded-xl bg-black/35 border border-white/10`}>
                    <Icon size={isLandscape ? 12 : 14} style={{ color: col }} />
                    <span className="text-[11px] font-black tabular-nums leading-tight">{v}</span>
                </div>
            ))}
        </div>
    ) : null;

    const bombButton = (
        <button data-fx="off" aria-label="Drop bomb"
            onPointerDown={(e) => { e.preventDefault(); dropBomb(); }}
            onContextMenu={(e) => e.preventDefault()}
            className="relative shrink-0 rounded-full grid place-items-center active:scale-95 transition-transform"
            style={{
                width: joySize * 0.8, height: joySize * 0.8, touchAction: 'none', marginBottom: isLandscape ? 0 : joySize * 0.1,
                background: canBomb ? 'radial-gradient(circle at 35% 28%, rgba(255,255,255,0.7), rgba(255,255,255,0) 36%), linear-gradient(160deg,#fca5a5,#ef4444 50%,#7f1d1d)' : 'radial-gradient(circle at 35% 28%, rgba(255,255,255,0.35), rgba(255,255,255,0) 36%), linear-gradient(160deg,#78716c,#44403c 55%,#1c1917)',
                boxShadow: canBomb ? '0 12px 26px -8px rgba(239,68,68,.85), inset 0 -5px 10px rgba(0,0,0,.25), 0 0 0 3px rgba(255,255,255,.25)' : '0 10px 22px -10px rgba(0,0,0,.9), inset 0 -5px 10px rgba(0,0,0,.3), 0 0 0 3px rgba(255,255,255,.1)',
            }}>
            <div className="flex flex-col items-center leading-none pointer-events-none">
                <Bomb size={isLandscape ? 24 : 30} strokeWidth={2.4} />
                <span className="mt-0.5 text-[10px] font-black tracking-widest">BOMB</span>
            </div>
            {status === 'playing' && my?.isAlive && (
                <span className="absolute -top-1 -right-1 min-w-[26px] h-[26px] px-1 rounded-full grid place-items-center text-xs font-black bg-white text-red-700 border-2 border-red-500 shadow pointer-events-none">{bombsLeft}</span>
            )}
        </button>
    );

    const hudRow = (
        <div className={`mx-auto flex items-center gap-1.5 ${isLandscape ? 'mb-1' : 'mb-2'} shrink-0`} style={{ width: size + 6 }}>
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border font-display font-extrabold text-sm sm:text-base tabular-nums ${status === 'playing' && (gs?.timeLeft ?? 99) <= 10 ? 'bg-red-500/25 border-red-400/40 text-red-100' : 'bg-black/30 border-white/10'}`}>
                <Timer size={14} className="text-red-300" />{fmtTime(gs?.timeLeft ?? 120)}
            </div>
            <div className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-black/30 border border-white/10 text-xs sm:text-sm font-bold">
                <Users size={14} className="text-sky-300" />{aliveCount}<span className="text-white/45 font-semibold">alive</span>
            </div>
            {closeCallCount > 0 && (
                <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-yellow-400/15 border border-yellow-300/30 text-xs font-black text-yellow-200 tabular-nums">
                    ⚡{closeCallCount}
                </div>
            )}
            <div className="ml-auto flex items-center gap-1 px-2.5 py-1 rounded-xl bg-black/30 border border-white/10 text-xs sm:text-sm font-bold tabular-nums">
                <Skull size={14} className="text-rose-300" />{myKills}
            </div>
        </div>
    );

    const arenaEl = (
        <div className="relative mx-auto shrink-0 rounded-[18px] p-[3px] shadow-[0_22px_50px_-14px_rgba(0,0,0,0.9)]" style={{ background: 'linear-gradient(155deg,#fecaca,#dc2626 40%,#450a0a 75%,#fca5a5)' }}>
            <div className="relative rounded-[15px] overflow-hidden" style={{ width: size, height: size }}>
                <canvas ref={canvasRef} className="block" style={{ width: size, height: size, touchAction: 'none' }} />
                {status === 'playing' && amIPlaying && my && !my.isAlive && !paused && (
                    <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                        className="absolute inset-x-0 top-1/3 mx-auto w-fit px-5 py-3 rounded-2xl bg-black/65 border border-red-400/30 text-center pointer-events-none">
                        <div className="font-display font-extrabold text-2xl text-red-300 tracking-wide">Blown up!</div>
                        <div className="text-xs text-white/70 font-semibold mt-0.5">{myKills} K.O. · spectating</div>
                    </motion.div>
                )}
            </div>
        </div>
    );

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden select-none text-white bg-[radial-gradient(ellipse_at_top,#991b1b_0%,#3f0d12_45%,#12040a_100%)]" style={{ touchAction: 'none' }}>
            <style>{`
                @keyframes bg-breathe { 0%,100% { box-shadow: 0 10px 28px -8px rgba(239,68,68,.75), 0 0 0 0 rgba(248,113,113,.45); } 50% { box-shadow: 0 10px 28px -8px rgba(239,68,68,.95), 0 0 0 8px rgba(248,113,113,0); } }
                .bg-breathe { animation: bg-breathe 2.2s ease-in-out infinite; }
                @keyframes bg-dot { 0%,80%,100% { opacity:.25; transform: translateY(0); } 40% { opacity:1; transform: translateY(-3px); } }
                .bg-dot { animation: bg-dot 1.2s ease-in-out infinite; }
            `}</style>
            {!botsMode && <EmojiOverlay />}
            <VFXOverlay type="victory" trigger={vfx} message={vfxMsg} />

            <header className={`w-full max-w-4xl mx-auto flex items-center gap-2 px-3 ${isLandscape ? 'pt-1.5 pb-1' : 'pt-[max(env(safe-area-inset-top),8px)] pb-1.5'} shrink-0`}>
                <button onClick={leaveRoom} className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform" aria-label="Leave"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0 flex items-center gap-2">
                    <div className="min-w-0">
                        <div className="font-display font-extrabold text-base sm:text-lg leading-tight truncate">Bomber Grid</div>
                        {botsMode && <div className="text-[11px] font-bold text-red-200/80 leading-tight truncate">vs AI Bots · Offline</div>}
                    </div>
                    {!botsMode && roomCode && (
                        <button onClick={copyCode} aria-label="Copy room code"
                            className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-white/10 border border-white/15 inline-flex items-center justify-center gap-1.5 text-xs text-red-100 font-mono tracking-[0.2em] shrink-0 active:scale-95 transition-transform">
                            <span>{roomCode}</span>
                            {copied ? <Check size={14} className="text-emerald-300" /> : <Copy size={13} className="opacity-75" />}
                        </button>
                    )}
                </div>
                {botsMode && status === 'playing' && (
                    <button onClick={() => (paused ? resumeMatch() : pauseMatch())}
                        className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform"
                        aria-label={paused ? 'Resume' : 'Pause'}>
                        {paused ? <Play size={18} fill="currentColor" /> : <Pause size={18} />}
                    </button>
                )}
                <button onClick={() => { if (botsMode && status === 'playing') pauseMatch(); setHowTo(true); }}
                    className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform"
                    aria-label="How to play"><HelpCircle size={18} /></button>
                {!botsMode && <VoiceChat />}
            </header>

            {isLandscape ? (
                <div className="flex-1 min-h-0 w-full max-w-4xl mx-auto flex items-center justify-between gap-2 px-3 pb-[max(env(safe-area-inset-bottom),8px)]">
                    <div className="flex flex-col items-center justify-center gap-2 shrink-0">
                        <Joystick outRef={joy} size={joySize} accent="#ef4444" resetToken={resetStick} />
                    </div>
                    <div className="flex flex-col items-center justify-center min-w-0">
                        {hudRow}
                        {arenaEl}
                    </div>
                    <div className="flex flex-col items-center justify-center gap-2 shrink-0">
                        {powerPills}
                        {bombButton}
                    </div>
                </div>
            ) : (
                <>
                    {hudRow}
                    {arenaEl}
                    <div className="mx-auto mt-1.5 px-3 text-center text-xs sm:text-[13px] font-bold text-red-50/85 shrink-0 truncate" style={{ width: size + 6 }}>{statusText}</div>
                    <div className="flex-1 min-h-0 w-full max-w-xl mx-auto flex items-end justify-between gap-2 px-4 pb-[max(env(safe-area-inset-bottom),10px)]">
                        <Joystick outRef={joy} size={joySize} accent="#ef4444" resetToken={resetStick} />
                        <div className="flex-1 min-w-0 self-end mb-3 flex justify-center">
                            {powerPills}
                        </div>
                        {bombButton}
                    </div>
                </>
            )}

            {/* Pause Overlay (Offline / Bots Mode) */}
            <AnimatePresence>
                {botsMode && status === 'playing' && paused && !howTo && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 px-4">
                        <motion.div initial={{ scale: 0.9, y: 12 }} animate={{ scale: 1, y: 0 }}
                            className="w-full max-w-xs rounded-[28px] p-5 bg-[radial-gradient(ellipse_at_top,#7f1d1d,#1a0508_75%)] border border-red-200/25 text-center shadow-2xl">
                            <div className="font-display font-extrabold text-2xl">Game Paused</div>
                            <div className="mt-1 text-xs text-red-100/75 font-semibold">Take a breather — bots are waiting</div>
                            <div className="mt-5 flex flex-col gap-2.5">
                                <button onClick={resumeMatch} className="btn-primary w-full min-h-[48px]" style={{ background: 'linear-gradient(135deg,#f87171,#dc2626)' }}>
                                    <Play size={18} fill="currentColor" /> Resume
                                </button>
                                <button onClick={restartGame} className="w-full min-h-[46px] rounded-2xl bg-white/10 border border-white/15 font-bold flex items-center justify-center gap-2">
                                    <RotateCcw size={17} /> Restart match
                                </button>
                                <button onClick={leaveRoom} className="w-full min-h-[46px] rounded-2xl bg-white/5 border border-white/10 font-semibold text-white/80 flex items-center justify-center gap-2">
                                    <HomeIcon size={17} /> Home
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Lobby */}
            <AnimatePresence>
                {status === 'waiting' && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 px-4">
                        <motion.div initial={{ scale: 0.92, y: 16 }} animate={{ scale: 1, y: 0 }} className="w-full max-w-sm max-h-[calc(100dvh-24px)] overflow-y-auto no-scrollbar rounded-[28px] p-[2px] bg-gradient-to-br from-red-200 via-red-600 to-red-950">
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
                                {roomCode && (
                                    <>
                                        <div className="mt-4 text-[10px] uppercase tracking-[0.3em] text-red-200/70 font-bold">Room code</div>
                                        <button onClick={copyCode} className="mt-1.5 mx-auto min-h-[44px] min-w-[44px] flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-black/35 border border-white/15 active:scale-95 transition-transform">
                                            <span className="font-mono font-black text-3xl tracking-[0.28em] text-white">{roomCode}</span>
                                            {copied ? <Check size={20} className="text-emerald-300" /> : <Copy size={18} className="text-red-200" />}
                                        </button>
                                    </>
                                )}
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
                                    <button onClick={startGame} className="btn-primary bg-breathe w-full mt-4 min-h-[48px] text-lg" style={{ background: 'linear-gradient(135deg,#f87171,#dc2626)' }}>
                                        <Bomb size={20} /> Start match
                                    </button>
                                ) : (
                                    <div className="mt-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-sm font-bold text-red-100/80 flex items-center justify-center gap-1">
                                        Waiting for host to start<span className="bg-dot">.</span><span className="bg-dot" style={{ animationDelay: '.15s' }}>.</span><span className="bg-dot" style={{ animationDelay: '.3s' }}>.</span>
                                    </div>
                                )}
                                <button onClick={startBotsMatch}
                                    className="mt-2.5 w-full min-h-[46px] py-2.5 rounded-2xl font-extrabold text-sm bg-white/10 border border-white/20 text-white flex items-center justify-center gap-2 active:scale-[0.98] transition-transform">
                                    <Bot size={17} /> Practice vs AI Bots
                                </button>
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
                            className="w-full max-w-sm max-h-[calc(100dvh-24px)] overflow-y-auto no-scrollbar rounded-[28px] p-[2px] bg-gradient-to-br from-yellow-200 via-red-500 to-red-950">
                            <div className="rounded-[26px] bg-[radial-gradient(ellipse_at_top,#7f1d1d,#1a0508_70%)] px-5 pt-6 pb-5 text-center">
                                <div className="mx-auto w-16 h-16 rounded-2xl grid place-items-center bg-gradient-to-br from-yellow-200 to-amber-500 shadow-[0_10px_28px_-6px_rgba(250,204,21,.7)]">
                                    {iWon ? <Crown size={34} className="text-amber-900" /> : <Bomb size={30} className="text-amber-900" />}
                                </div>
                                <div className="mt-3 font-display font-extrabold text-3xl">{iWon ? 'You won! 🎉' : winnerName ? `${winnerName} wins` : "It's a draw"}</div>
                                <div className="text-sm text-red-100/75 font-semibold">
                                    {amIPlaying && myRank >= 0 ? <>You placed <b className="text-white">#{myRank + 1}</b> of {ranked.length} · <b className="text-white">{myKills}</b> K.O.{closeCallCount > 0 ? <> · <span className="text-yellow-200">{closeCallCount} close calls</span></> : null}</> : iWon ? 'Master of the grid' : 'The smoke has cleared'}
                                </div>
                                {(bestStats.wins > 0 || bestStats.bestKills > 0) && (
                                    <div className="mt-2 flex items-center justify-center gap-3 text-xs font-bold text-red-100/80">
                                        <span>🏆 {bestStats.wins} {bestStats.wins === 1 ? 'Win' : 'Wins'}</span>
                                        <span>💥 Best {bestStats.bestKills} K.O.</span>
                                    </div>
                                )}
                                <div className="mt-3 rounded-xl px-3 py-2 bg-amber-300/10 border border-amber-300/25 text-xs font-bold text-amber-100 leading-snug flex items-center justify-center gap-1.5">
                                    <Target size={14} className="shrink-0 text-amber-300" />
                                    <span>{nextGoal}</span>
                                </div>
                                <div className="mt-3 rounded-2xl bg-black/30 border border-white/10 divide-y divide-white/5 max-h-[32vh] overflow-y-auto no-scrollbar">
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
                                        <button onClick={restartGame} className="btn-primary flex-1 min-h-[48px]" style={{ background: 'linear-gradient(135deg,#f87171,#dc2626)' }}><RotateCcw size={18} /> Play again</button>
                                    ) : (
                                        <div className="flex-1 min-h-[48px] rounded-2xl bg-white/5 border border-white/10 text-sm font-bold text-white/70 grid place-items-center">Host can restart…</div>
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
