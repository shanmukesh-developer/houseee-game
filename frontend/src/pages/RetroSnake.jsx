import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home as HomeIcon, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Crown, HelpCircle } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Classic Snake ───────────────────────────────────────────────
// Two themes: "Neon" (dark CRT console, default) and "Classic" (pale-green
// LCD with pixel ghosting). Game logic lives in a plain engine object
// driven by requestAnimationFrame; React only renders the chrome + menus.

const BEST_KEY = 'sv_snake_best';
const WRAP_KEY = 'sv_snake_wrap';
const DPAD_KEY = 'sv_snake_dpad';
const THEME_KEY = 'sv_snake_theme';
const SEEN_KEY = 'sv_seen_snake';
const CHAIN_MAX = 5;

const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* storage blocked */ } },
};

const COLS = 18;
const DIRS = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const NEON = { bg0: '#073321', bg1: '#020c07', dot: 'rgba(90,255,170,0.10)', body: '#22e07c', head: '#8dffc0', food: '#ff3dc8', bonus: '#ffd23d', wall: '#2cf08a', dead: '#ff4d6d', text: '#d9ffe9' };
const LCD = { hi: '#c9dc9c', lo: '#a4bf76', ink: '#1c2a12', shadow: 'rgba(28,42,18,0.17)', grid: 'rgba(28,42,18,0.06)' };

// tiny 3x5 pixel font for the LCD
const PIX = {
    0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'],
    3: ['111', '001', '111', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
    6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '001', '001', '001'], 8: ['111', '101', '111', '101', '111'],
    9: ['111', '101', '111', '001', '111'], '+': ['000', '010', '111', '010', '000'], L: ['100', '100', '100', '100', '111'],
    E: ['111', '100', '110', '100', '111'], V: ['101', '101', '101', '101', '010'], C: ['111', '100', '100', '100', '111'],
    O: ['111', '101', '101', '101', '111'], S: ['111', '100', '111', '001', '111'], '!': ['010', '010', '010', '000', '010'],
    ' ': ['000', '000', '000', '000', '000'],
};
const pixW = (s, p) => s.length * 4 * p - p;
function pixText(ctx, s, x, y, p) {
    let cx = x;
    for (const ch of String(s)) {
        const g = PIX[ch] || PIX[' '];
        for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r][c] === '1') ctx.fillRect(cx + c * p, y + r * p, p, p);
        cx += 4 * p;
    }
}

// little bonus critter, two walking frames (7×5)
const BUG = [
    ['..X.X..', '.XXXXX.', 'XX.X.XX', 'XXXXXXX', 'X.X.X.X'],
    ['..X.X..', '.XXXXX.', 'XX.X.XX', 'XXXXXXX', '.X.X.X.'],
];
// snake head facing right (u = toward nose, v = across)
const HEAD = ['XXXX.', 'XXX.X', 'XXXXX', 'XXX.X', 'XXXX.'];

const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, k) => { const A = hexRgb(a), B = hexRgb(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`; };
const adj = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

function createSnakeEngine(canvas, emit) {
    const ctx = canvas.getContext('2d');
    const g = {
        phase: 'start', mode: 'neon', demo: true,
        cols: COLS, rows: 22, cell: 16, hb: 0, W: 0, H: 0, dpr: 1, availW: 280, availH: 380,
        snake: [], dir: DIRS.right, queue: [], grow: 0, tailPrev: null, food: null, bonus: null, gulp: null,
        score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, level: 1, eaten: 0, newBest: false,
        chain: 0, chainT: 0, chainMax: 1, bestChain: 0, spr: null,
        wrap: store.get(WRAP_KEY, '1') === '1',
        acc: 0, f: 0, deathT: 0, nearMissCd: 0, fx: [], popups: [], banner: null, bg: null, fresh: true, dirty: true,
    };
    let raf = 0, last = 0, lastKey = '', swipe = null;
    const lcd = () => g.mode === 'classic';

    function push() {
        const ui = {
            phase: g.phase, score: g.demo ? 0 : g.score, best: Math.max(g.best, g.demo ? 0 : g.score),
            level: g.demo ? 1 : g.level, length: g.snake.length, wrap: g.wrap, newBest: g.newBest,
            chain: g.demo ? 0 : g.chain, bestChain: g.bestChain,
        };
        const key = Object.values(ui).join('|');
        if (key !== lastKey) { lastKey = key; emit(ui); }
    }

    // ── sizing ────────────────────────────────────────────────
    function fit(newGrid) {
        const aw = Math.max(120, g.availW), ah = Math.max(120, g.availH);
        const band = lcd() ? 1.7 : 0;
        if (newGrid) {
            let cell = Math.max(8, Math.floor(aw / COLS));
            let rows = Math.floor((ah - Math.round(cell * band)) / cell);
            if (rows < 14) { rows = 14; cell = Math.max(6, Math.floor(ah / (14 + band))); }
            g.cols = COLS; g.rows = Math.min(rows, 40); g.cell = cell;
        } else {
            g.cell = Math.max(6, Math.min(Math.floor(aw / g.cols), Math.floor(ah / (g.rows + band))));
        }
        g.hb = Math.round(g.cell * band);
        g.W = g.cols * g.cell; g.H = g.hb + g.rows * g.cell;
        g.dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(g.W * g.dpr); canvas.height = Math.round(g.H * g.dpr);
        canvas.style.width = g.W + 'px'; canvas.style.height = g.H + 'px';
        buildBg();
        buildSprites();
        g.fresh = true; g.dirty = true;
    }

    function buildBg() {
        const b = document.createElement('canvas');
        b.width = Math.round(g.W * g.dpr); b.height = Math.round(g.H * g.dpr);
        const x = b.getContext('2d');
        x.scale(g.dpr, g.dpr);
        const { W, H, hb, cell: c } = g;
        if (lcd()) {
            const lg = x.createLinearGradient(0, 0, 0, H);
            lg.addColorStop(0, LCD.hi); lg.addColorStop(1, LCD.lo);
            x.fillStyle = lg; x.fillRect(0, 0, W, H);
            const rg = x.createRadialGradient(W * 0.35, H * 0.25, 0, W * 0.35, H * 0.25, Math.max(W, H) * 0.8);
            rg.addColorStop(0, 'rgba(255,255,225,0.22)'); rg.addColorStop(1, 'rgba(255,255,225,0)');
            x.fillStyle = rg; x.fillRect(0, 0, W, H);
            x.fillStyle = LCD.grid;
            for (let i = 1; i < g.cols; i++) x.fillRect(i * c, hb, 1, H - hb);
            for (let j = 1; j < g.rows; j++) x.fillRect(0, hb + j * c, W, 1);
            if (!g.wrap) {
                const t = Math.max(2, Math.round(c * 0.14));
                x.fillStyle = LCD.ink;
                x.fillRect(0, hb, W, t); x.fillRect(0, H - t, W, t); x.fillRect(0, hb, t, H - hb); x.fillRect(W - t, hb, t, H - hb);
            }
        } else {
            const rg = x.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, Math.max(W, H) * 0.75);
            rg.addColorStop(0, NEON.bg0); rg.addColorStop(1, NEON.bg1);
            x.fillStyle = rg; x.fillRect(0, 0, W, H);
            x.fillStyle = NEON.dot;
            const d = Math.max(1.2, c * 0.09);
            for (let i = 0; i < g.cols; i++) for (let j = 0; j < g.rows; j++) x.fillRect((i + 0.5) * c - d / 2, (j + 0.5) * c - d / 2, d, d);
            x.save();
            if (g.wrap) {
                x.strokeStyle = 'rgba(90,255,170,0.22)'; x.lineWidth = 1.5; x.setLineDash([4, 5]);
                x.strokeRect(1, 1, W - 2, H - 2);
            } else {
                x.shadowColor = NEON.wall; x.shadowBlur = 10;
                x.strokeStyle = NEON.wall; x.lineWidth = 2.5;
                x.strokeRect(1.5, 1.5, W - 3, H - 3);
            }
            x.restore();
        }
        g.bg = b;
    }

    // glowing art is drawn once per size into offscreen canvases, then blitted every frame
    function sprite(size, paint) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = Math.max(2, Math.ceil(size * g.dpr));
        const x = cv.getContext('2d');
        x.scale(g.dpr, g.dpr);
        paint(x, size / 2);
        return { cv, s: size };
    }
    function buildSprites() {
        const c = g.cell;
        const gem = (x, m) => {
            const s = c * 0.42;
            x.shadowColor = NEON.food; x.shadowBlur = c * 0.8;
            const gr = x.createLinearGradient(m - s, m - s, m + s, m + s);
            gr.addColorStop(0, '#ffc4f0'); gr.addColorStop(0.5, NEON.food); gr.addColorStop(1, '#9a1276');
            x.fillStyle = gr;
            x.beginPath(); x.moveTo(m, m - s); x.lineTo(m + s * 0.85, m); x.lineTo(m, m + s); x.lineTo(m - s * 0.85, m); x.closePath(); x.fill();
            x.shadowBlur = 0;
            x.fillStyle = 'rgba(255,255,255,0.7)';
            x.beginPath(); x.moveTo(m, m - s * 0.72); x.lineTo(m - s * 0.5, m - s * 0.05); x.lineTo(m - s * 0.12, m - s * 0.05); x.closePath(); x.fill();
            x.fillStyle = 'rgba(70,0,50,0.35)';
            x.beginPath(); x.moveTo(m, m + s * 0.9); x.lineTo(m + s * 0.75, m + s * 0.05); x.lineTo(m + s * 0.3, m + s * 0.05); x.closePath(); x.fill();
        };
        const head = (from, to, glow) => (x, m) => {
            x.shadowColor = glow; x.shadowBlur = c * 0.6;
            const hg = x.createRadialGradient(m - c * 0.15, m - c * 0.15, 0, m, m, c * 0.52);
            hg.addColorStop(0, from); hg.addColorStop(1, to);
            x.fillStyle = hg;
            x.beginPath(); x.arc(m, m, c * 0.5, 0, Math.PI * 2); x.fill();
            x.shadowBlur = 0;
            x.fillStyle = 'rgba(255,255,255,0.45)';
            x.beginPath(); x.ellipse(m - c * 0.14, m - c * 0.2, c * 0.2, c * 0.11, -0.5, 0, Math.PI * 2); x.fill();
        };
        const bug = (fr) => (x, m) => {
            const w = c * 1.35, p = w / 7, ox = m - w / 2, oy = m - w * 5 / 14;
            x.shadowColor = NEON.bonus; x.shadowBlur = c * 0.7;
            x.fillStyle = NEON.bonus;
            x.beginPath();
            for (let r = 0; r < 5; r++) for (let q = 0; q < 7; q++) if (BUG[fr][r][q] === 'X') x.rect(ox + q * p, oy + r * p, p + 0.3, p + 0.3);
            x.fill();
        };
        const halo = (x, m) => {
            const rg = x.createRadialGradient(m, m, 0, m, m, m);
            rg.addColorStop(0, 'rgba(255,61,200,0.35)'); rg.addColorStop(1, 'rgba(255,61,200,0)');
            x.fillStyle = rg; x.fillRect(0, 0, m * 2, m * 2);
        };
        g.spr = {
            gem: sprite(c * 2.2, gem),
            halo: sprite(c * 3.2, halo),
            head: sprite(c * 2, head('#eafff2', NEON.head, NEON.body)),
            headDead: sprite(c * 2, head('#ffd0d8', NEON.dead, NEON.dead)),
            bug: [sprite(c * 2.6, bug(0)), sprite(c * 2.6, bug(1))],
        };
    }
    const blit = (sp, cx, cy, k = 1) => ctx.drawImage(sp.cv, cx - (sp.s * k) / 2, cy - (sp.s * k) / 2, sp.s * k, sp.s * k);

    // ── game state ────────────────────────────────────────────
    function freeCell(avoid) {
        const used = new Set(g.snake.map(s => s.y * g.cols + s.x));
        for (const a of avoid) if (a) used.add(a.y * g.cols + a.x);
        const free = [];
        const m = g.wrap ? 0 : 1; // keep food off the wall cells when walls are on
        for (let y = m; y < g.rows - m; y++) for (let x = m; x < g.cols - m; x++) if (!used.has(y * g.cols + x)) free.push({ x, y });
        return free.length ? free[Math.floor(Math.random() * free.length)] : null;
    }
    function placeFood() {
        g.food = freeCell([g.bonus]);
        if (!g.food && !g.demo) die(true);
    }
    // twist: grab the next gem before its golden ring closes to chain the multiplier
    function armChain() {
        if (g.demo || !g.food || !g.snake.length || g.phase !== 'play') return;
        const h = g.snake[0];
        let dx = Math.abs(h.x - g.food.x), dy = Math.abs(h.y - g.food.y);
        if (g.wrap) { dx = Math.min(dx, g.cols - dx); dy = Math.min(dy, g.rows - dy); }
        g.chainMax = (dx + dy + 6) * interval() + 500;
        g.chainT = g.chainMax;
    }
    function spawnBonus() {
        const at = freeCell([g.food]);
        if (at) g.bonus = { ...at, left: 6000, total: 6000 };
    }

    function newRun(demo) {
        g.demo = demo;
        if (!demo) fit(true);
        const cy = Math.floor(g.rows / 2), cx = Math.max(5, Math.floor(g.cols / 2));
        g.snake = [];
        for (let i = 0; i < 4; i++) g.snake.push({ x: cx - i, y: cy });
        Object.assign(g, {
            dir: DIRS.right, queue: [], grow: 0, tailPrev: null, bonus: null, gulp: null, acc: 0, f: 0, deathT: 0, nearMissCd: 0,
            fx: [], popups: [], banner: null, score: 0, level: 1, eaten: 0, newBest: false, fresh: true, dirty: true,
            chain: 0, chainT: 0, chainMax: 1, bestChain: 0,
        });
        placeFood();
    }

    // gentle ramp: 160ms per step at level 1 down to 62ms at level 15
    function interval() { return g.phase === 'start' ? 115 : Math.max(62, 160 - (g.level - 1) * 7); }

    function wrapPos(p) { return { x: (p.x + g.cols) % g.cols, y: (p.y + g.rows) % g.rows }; }
    function hitsBody(p, growing) {
        const n = g.snake.length - (growing ? 0 : 1);
        for (let i = 0; i < n; i++) if (g.snake[i].x === p.x && g.snake[i].y === p.y) return true;
        return false;
    }

    function autopilot() {
        const h = g.snake[0];
        let best = null, bestScore = -Infinity;
        for (const d of Object.values(DIRS)) {
            if (d.x === -g.dir.x && d.y === -g.dir.y) continue;
            let p = { x: h.x + d.x, y: h.y + d.y };
            if (g.wrap) p = wrapPos(p);
            else if (p.x < 0 || p.y < 0 || p.x >= g.cols || p.y >= g.rows) continue;
            if (hitsBody(p, g.grow > 0)) continue;
            let dx = Math.abs(p.x - g.food.x), dy = Math.abs(p.y - g.food.y);
            if (g.wrap) { dx = Math.min(dx, g.cols - dx); dy = Math.min(dy, g.rows - dy); }
            const sc = -(dx + dy) + Math.random() * 0.6 + (d === g.dir ? 0.3 : 0);
            if (sc > bestScore) { bestScore = sc; best = d; }
        }
        if (best) g.dir = best;
    }

    function step() {
        const prevDir = g.dir;
        if (g.demo) { if (g.food) autopilot(); }
        else if (g.queue.length) g.dir = g.queue.shift();
        const h = g.snake[0];
        let p = { x: h.x + g.dir.x, y: h.y + g.dir.y };
        if (g.wrap) p = wrapPos(p);
        else if (p.x < 0 || p.y < 0 || p.x >= g.cols || p.y >= g.rows) { die(); return; }
        const growing = g.grow > 0;
        if (hitsBody(p, growing)) { die(); return; }
        const turned = g.dir.x !== prevDir.x || g.dir.y !== prevDir.y;
        let nearMiss = false;
        if (!g.demo && g.phase === 'play' && turned && g.nearMissCd <= 0) {
            let ahead = { x: h.x + prevDir.x, y: h.y + prevDir.y };
            const wallDanger = !g.wrap && (ahead.x < 0 || ahead.y < 0 || ahead.x >= g.cols || ahead.y >= g.rows);
            if (g.wrap) ahead = wrapPos(ahead);
            const bodyDanger = !wallDanger && hitsBody(ahead, growing);
            nearMiss = wallDanger || bodyDanger;
        }
        g.snake.unshift(p);
        if (growing) { g.grow--; g.tailPrev = null; } else g.tailPrev = g.snake.pop();
        g.gulp = null;
        let ate = false;
        if (g.food && p.x === g.food.x && p.y === g.food.y) { eatFood(); ate = true; }
        else if (g.bonus && p.x === g.bonus.x && p.y === g.bonus.y) { eatBonus(); ate = true; }
        if (nearMiss) {
            g.nearMissCd = 2000;
            g.score += 5;
            spark(h.x + prevDir.x * 0.42, h.y + prevDir.y * 0.42, lcd() ? LCD.ink : '#ffe57a', 7);
            popup(h.x, h.y, 'CLOSE! +5', false, true);
            if (!ate) playSound('tick', { haptic: false });
            push();
        }
    }

    function burst(cx, cy, color, n) {
        const c = g.cell;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, s = (0.6 + Math.random()) * c * 4;
            g.fx.push({ x: (cx + 0.5) * c, y: (cy + 0.5) * c, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 380 + Math.random() * 260, color, size: Math.max(2, c * (0.12 + Math.random() * 0.12)) });
        }
        if (g.fx.length > 90) g.fx.splice(0, g.fx.length - 90);
    }
    function spark(cx, cy, color, n) {
        const c = g.cell;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, s = (0.7 + Math.random() * 1.1) * c * 3.2;
            g.fx.push({ x: (cx + 0.5) * c, y: (cy + 0.5) * c, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 220 + Math.random() * 140, color, size: Math.max(1.5, c * (0.08 + Math.random() * 0.06)) });
        }
        if (g.fx.length > 90) g.fx.splice(0, g.fx.length - 90);
    }
    function popup(x, y, text, big, micro) { g.popups.push({ x: (x + 0.5) * g.cell, y: (y + 0.5) * g.cell, text, t: 0, big, micro }); }

    function eatFood() {
        const { x, y } = g.food;
        g.gulp = { x, y, kind: 'food' };
        g.grow += 1;
        if (g.demo) {
            burst(x, y, lcd() ? LCD.ink : NEON.food, 5);
            if (!g.bonus && Math.random() < 0.25) spawnBonus();
        } else {
            g.eaten++;
            g.chain = g.chainT > 0 ? Math.min(CHAIN_MAX, g.chain + 1) : 1;
            g.bestChain = Math.max(g.bestChain, g.chain);
            const pts = (10 + (g.level - 1) * 2) * g.chain;
            g.score += pts;
            popup(x, y, g.chain > 1 ? `+${pts} x${g.chain}` : '+' + pts, g.chain > 2);
            burst(x, y, lcd() ? LCD.ink : g.chain > 2 ? NEON.bonus : NEON.food, 8 + g.chain * 3);
            playSound(g.chain >= 3 ? 'combo' : 'coin', { shakeScreen: false });
            const lv = Math.min(15, 1 + Math.floor(g.eaten / 5));
            if (lv > g.level) { g.level = lv; g.banner = { text: 'LEVEL ' + lv, t: 0 }; playSound('boost', { haptic: false }); }
            if (!g.bonus && g.eaten % 5 === 3) spawnBonus();
        }
        placeFood();
        armChain();
        push();
    }
    function eatBonus() {
        const { x, y, left, total } = g.bonus;
        g.gulp = { x, y, kind: 'bonus' };
        g.bonus = null;
        g.grow += 2;
        burst(x, y, lcd() ? LCD.ink : NEON.bonus, g.demo ? 6 : 16);
        if (!g.demo) {
            const pts = 20 + 5 * Math.round(16 * (left / total));
            g.score += pts;
            popup(x, y, '+' + pts, true);
            playSound('combo', { shakeScreen: false });
        }
        push();
    }

    function die(filled) {
        if (g.demo) { newRun(true); return; }
        g.phase = 'dying'; g.deathT = 0; g.f = 1; g.chainT = 0;
        if (g.score > g.best) { g.best = g.score; g.newBest = true; store.set(BEST_KEY, g.best); }
        const bonus = Math.min(90, Math.floor(g.score / 40) + g.bestChain * 4);
        reportGame(filled ? 'win' : g.newBest ? 'best' : 'lose', { bonus });
        if (filled) playSound('win'); else { playSound('lose', { shakeScreen: false }); shake('soft'); }
        push();
    }

    // ── loop ──────────────────────────────────────────────────
    function update(dt) {
        const ph = g.phase;
        if (ph === 'play' || ph === 'start') {
            if (g.nearMissCd > 0) g.nearMissCd = Math.max(0, g.nearMissCd - dt);
            const iv = interval();
            g.acc += dt;
            let n = 0;
            while (g.acc >= iv && n < 4) { g.acc -= iv; step(); n++; if (g.phase !== ph) break; }
            if (g.acc >= iv) g.acc = 0;
            g.f = g.phase === ph ? Math.min(1, g.acc / iv) : 1;
            if (g.chainT > 0 && ph === 'play') {
                g.chainT -= dt;
                if (g.chainT <= 0) { g.chainT = 0; g.chain = 0; push(); }
            }
            if (g.bonus) {
                g.bonus.left -= dt;
                if (g.bonus.left <= 0) { burst(g.bonus.x, g.bonus.y, lcd() ? LCD.ink : NEON.bonus, 6); g.bonus = null; }
            }
        } else if (ph === 'dying') {
            g.deathT += dt;
            if (g.deathT >= 1000) { g.phase = 'over'; push(); }
        }
        if (ph !== 'pause') {
            const s = dt / 1000;
            const damp = Math.pow(0.9, s * 60); // 0.9 per 1/60 s, refresh-rate independent
            for (const p of g.fx) { p.life += dt; p.x += p.vx * s; p.y += p.vy * s; p.vx *= damp; p.vy *= damp; }
            g.fx = g.fx.filter(p => p.life < p.max);
            for (const p of g.popups) p.t += dt;
            g.popups = g.popups.filter(p => p.t < 800);
            if (g.banner) { g.banner.t += dt; if (g.banner.t > 1500) g.banner = null; }
        }
    }

    function frame(t) {
        raf = requestAnimationFrame(frame);
        const dt = last ? Math.min(50, t - last) : 16;
        last = t;
        if (g.phase === 'pause' && !g.dirty) return;
        g.dirty = false;
        update(dt);
        if (lcd()) renderClassic(t); else renderNeon(t);
    }

    // ── neon renderer ─────────────────────────────────────────
    function snakeRuns() {
        const s = g.snake, n = s.length, f = g.f;
        const pts = [];
        if (n > 1 && f < 1 && adj(s[0], s[1])) pts.push({ x: s[1].x + (s[0].x - s[1].x) * f, y: s[1].y + (s[0].y - s[1].y) * f });
        else pts.push(s[0]);
        for (let i = 1; i < n; i++) pts.push(s[i]);
        const tp = g.tailPrev;
        if (tp && f < 1 && adj(tp, s[n - 1])) pts.push({ x: tp.x + (s[n - 1].x - tp.x) * f, y: tp.y + (s[n - 1].y - tp.y) * f });
        const runs = [[pts[0]]];
        for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i];
            if (Math.abs(a.x - b.x) > 1.01 || Math.abs(a.y - b.y) > 1.01) runs.push([b]);
            else runs[runs.length - 1].push(b);
        }
        return runs;
    }

    function neonFood(t, x, y, scale) {
        const c = g.cell, cx = (x + 0.5) * c, cy = (y + 0.5) * c;
        const k = scale * (1 + 0.07 * Math.sin(t / 200));
        if (scale >= 1) { ctx.globalAlpha = 0.55 + 0.25 * Math.sin(t / 300); blit(g.spr.halo, cx, cy); ctx.globalAlpha = 1; }
        blit(g.spr.gem, cx, cy - (scale >= 1 ? Math.sin(t / 260) * c * 0.06 : 0), k);
        if (scale < 1) return;
        // chain window: a golden ring that closes around the gem
        if (!g.demo && g.chainT > 0 && g.chain > 0) {
            const frac = g.chainT / g.chainMax;
            ctx.lineCap = 'round';
            ctx.strokeStyle = 'rgba(255,210,61,0.18)'; ctx.lineWidth = Math.max(1.5, c * 0.1);
            ctx.beginPath(); ctx.arc(cx, cy, c * 0.78, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = frac < 0.25 ? '#ff7a59' : NEON.bonus;
            ctx.beginPath(); ctx.arc(cx, cy, c * 0.78, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
        }
        // two soft sparkles orbiting the gem
        for (let k = 0; k < 2; k++) {
            const a = t / 650 + k * Math.PI;
            const al = 0.5 + 0.5 * Math.sin(t / 240 + k * 2);
            const sx = cx + Math.cos(a) * c * 0.62, sy = cy + Math.sin(a) * c * 0.62, r = c * 0.16 * (0.6 + al * 0.4);
            ctx.globalAlpha = al;
            ctx.fillStyle = '#fff';
            ctx.fillRect(sx - r, sy - 0.75, r * 2, 1.5); ctx.fillRect(sx - 0.75, sy - r, 1.5, r * 2);
            ctx.globalAlpha = 1;
        }
    }


    function neonBonus(t) {
        const b = g.bonus, c = g.cell;
        const cx = (b.x + 0.5) * c, cy = (b.y + 0.5) * c;
        const bob = Math.sin(t / 170) * c * 0.08;
        const fr = Math.floor(t / 200) % 2;
        const frac = b.left / b.total;
        ctx.save();
        ctx.strokeStyle = 'rgba(255,210,61,0.18)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, cy, c * 0.98, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = NEON.bonus; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(cx, cy, c * 0.98, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
        ctx.restore();
        blit(g.spr.bug[fr], cx, cy + bob);
    }

    function renderNeon(t) {
        const c = g.cell;
        ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        ctx.drawImage(g.bg, 0, 0, g.W, g.H);
        if (g.food) neonFood(t, g.food.x, g.food.y, 1);
        if (g.gulp && g.gulp.kind === 'food' && g.f < 1) neonFood(t, g.gulp.x, g.gulp.y, 1 - g.f);
        if (g.bonus) neonBonus(t);

        if (g.snake.length) {
            const dead = g.phase === 'dying' || g.phase === 'over';
            const k = dead ? Math.min(1, g.deathT / 700) : 0;
            const col = k > 0 ? mix(NEON.body, NEON.dead, k) : NEON.body;
            const runs = snakeRuns();
            const P = (p) => [(p.x + 0.5) * c, (p.y + 0.5) * c];
            const stroke = (w, ox, oy) => {
                for (const run of runs) {
                    ctx.beginPath();
                    const [x0, y0] = P(run[0]);
                    ctx.moveTo(x0 + ox, y0 + oy);
                    if (run.length === 1) ctx.lineTo(x0 + ox + 0.01, y0 + oy);
                    for (let i = 1; i < run.length; i++) { const [x, y] = P(run[i]); ctx.lineTo(x + ox, y + oy); }
                    ctx.lineWidth = w; ctx.stroke();
                }
            };
            const superChain = !dead && !g.demo && g.chain >= 4 && g.chainT > 0;
            ctx.save();
            ctx.lineCap = 'round'; ctx.lineJoin = 'round';
            if (superChain) {
                const maxChain = g.chain >= 5;
                const pulse = 0.5 + 0.5 * Math.sin(t / (maxChain ? 85 : 120));
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                ctx.strokeStyle = maxChain ? '#ffd23d' : '#7affc2';
                ctx.globalAlpha = (maxChain ? 0.22 : 0.14) + pulse * (maxChain ? 0.18 : 0.1);
                stroke(c * ((maxChain ? 1.95 : 1.7) + pulse * 0.28), 0, 0);
                ctx.strokeStyle = maxChain ? '#ff5ee0' : '#ffd23d';
                ctx.globalAlpha = (maxChain ? 0.16 : 0.1) + pulse * 0.12;
                stroke(c * ((maxChain ? 1.35 : 1.2) + pulse * 0.16), 0, 0);
                ctx.restore();
            }
            ctx.strokeStyle = col;
            ctx.globalAlpha = 0.1; stroke(c * 1.5, 0, 0);
            ctx.globalAlpha = 0.2; stroke(c * 1.08, 0, 0);
            ctx.globalAlpha = 1; stroke(c * 0.74, 0, 0);
            ctx.strokeStyle = 'rgba(0,60,30,0.35)';
            stroke(c * 0.3, c * 0.06, c * 0.1);
            ctx.strokeStyle = 'rgba(225,255,238,0.5)';
            stroke(c * 0.18, -c * 0.08, -c * 0.1);
            ctx.restore();
            // scale dots
            ctx.fillStyle = 'rgba(0,50,25,0.35)';
            for (let i = 2; i < g.snake.length; i += 2) {
                const [x, y] = P(g.snake[i]);
                ctx.beginPath(); ctx.arc(x, y, c * 0.08, 0, Math.PI * 2); ctx.fill();
            }
            // pulsing energy trail segments at x4 / x5 chain
            if (superChain) {
                const maxChain = g.chain >= 5;
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                let idx = 0;
                for (const run of runs) {
                    for (let j = 0; j < run.length; j++, idx++) {
                        if (idx === 0) continue;
                        const [sx, sy] = P(run[j]);
                        const wave = 0.5 + 0.5 * Math.sin(t / (maxChain ? 75 : 110) - idx * 0.7);
                        const rad = c * (0.16 + wave * (maxChain ? 0.22 : 0.14));
                        ctx.globalAlpha = (0.25 + wave * 0.55) * Math.max(0.35, 1 - idx / (g.snake.length + 4));
                        ctx.fillStyle = maxChain ? (idx % 2 ? '#ffe57a' : '#ff6ee5') : '#ffe57a';
                        ctx.beginPath();
                        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
                ctx.restore();
            }
            // head
            const [hx, hy] = P(runs[0][0]);
            const d = g.dir, px = -d.y, py = d.x;
            if (k < 1) blit(g.spr.head, hx, hy);
            if (k > 0) { ctx.globalAlpha = k; blit(g.spr.headDead, hx, hy); ctx.globalAlpha = 1; }
            if (!dead && (t % 2600) < 260) {
                ctx.strokeStyle = '#ff5577'; ctx.lineWidth = Math.max(1.2, c * 0.07); ctx.lineCap = 'round';
                const tx = hx + d.x * c * 0.5, ty = hy + d.y * c * 0.5, ex = hx + d.x * c * 0.8, ey = hy + d.y * c * 0.8;
                ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(ex, ey);
                ctx.moveTo(ex, ey); ctx.lineTo(ex + (d.x + px) * c * 0.1, ey + (d.y + py) * c * 0.1);
                ctx.moveTo(ex, ey); ctx.lineTo(ex + (d.x - px) * c * 0.1, ey + (d.y - py) * c * 0.1);
                ctx.stroke();
            }
            for (const side of [-1, 1]) {
                const ex = hx + px * side * c * 0.22 + d.x * c * 0.12, ey = hy + py * side * c * 0.22 + d.y * c * 0.12;
                ctx.fillStyle = '#fff';
                ctx.beginPath(); ctx.arc(ex, ey, c * 0.14, 0, Math.PI * 2); ctx.fill();
                ctx.strokeStyle = '#06231a'; ctx.fillStyle = '#06231a';
                if (dead) {
                    const r = c * 0.08; ctx.lineWidth = Math.max(1, c * 0.05);
                    ctx.beginPath(); ctx.moveTo(ex - r, ey - r); ctx.lineTo(ex + r, ey + r); ctx.moveTo(ex + r, ey - r); ctx.lineTo(ex - r, ey + r); ctx.stroke();
                } else {
                    ctx.beginPath(); ctx.arc(ex + d.x * c * 0.05, ey + d.y * c * 0.05, c * 0.075, 0, Math.PI * 2); ctx.fill();
                }
            }
        }

        for (const p of g.fx) {
            ctx.globalAlpha = 1 - p.life / p.max;
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
        ctx.globalAlpha = 1;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const p of g.popups) {
            const k = p.t / 800;
            ctx.globalAlpha = 1 - k * k;
            const pop = k < 0.15 ? 0.7 + (k / 0.15) * 0.45 : k < 0.3 ? 1.15 - ((k - 0.15) / 0.15) * 0.15 : 1;
            const py = p.y - k * c * 1.6;
            const px = Math.max(c * 2.2, Math.min(g.W - c * 2.2, p.x));
            ctx.font = `900 ${Math.round(c * (p.big ? 1.15 : p.micro ? 0.65 : 0.85) * pop)}px ui-monospace, Menlo, monospace`;
            ctx.lineWidth = Math.max(2, c * 0.22); ctx.strokeStyle = 'rgba(0,20,10,0.75)';
            ctx.strokeText(p.text, px, py);
            ctx.fillStyle = p.big ? NEON.bonus : p.micro ? '#ffe57a' : NEON.text;
            ctx.fillText(p.text, px, py);
        }
        if (g.banner) {
            const bt = g.banner.t;
            ctx.globalAlpha = bt < 200 ? bt / 200 : bt > 1150 ? Math.max(0, 1 - (bt - 1150) / 350) : 1;
            ctx.font = `900 ${Math.round(c * 1.5)}px ui-monospace, Menlo, monospace`;
            const by = g.H * 0.4 - Math.min(1, bt / 300) * c * 0.4;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = 'rgba(44,240,138,0.25)'; ctx.lineWidth = c * 0.7; ctx.strokeText(g.banner.text, g.W / 2, by, g.W - 16);
            ctx.strokeStyle = 'rgba(0,30,15,0.85)'; ctx.lineWidth = c * 0.25; ctx.strokeText(g.banner.text, g.W / 2, by, g.W - 16);
            ctx.fillStyle = NEON.text;
            ctx.fillText(g.banner.text, g.W / 2, by, g.W - 16);
        }
        ctx.globalAlpha = 1;
    }

    // ── LCD renderer ──────────────────────────────────────────
    function lcdScene(t, ink) {
        const c = g.cell, p5 = c / 5;
        if (g.food) {
            const fx = g.food.x * c, fy = g.food.y * c;
            const pat = ['..X..', '.XXX.', 'XX.XX', '.XXX.', '..X..'];
            for (let r = 0; r < 5; r++) for (let q = 0; q < 5; q++) if (pat[r][q] === 'X') ctx.fillRect(fx + q * p5, fy + r * p5, p5, p5);
            if (ink) {
                // a sparkle pixel that drifts round the corners with a soft fade
                const ph = (t % 520) / 520, idx = Math.floor(t / 520) % 4;
                const pos = [[5.4, -0.9], [5.4, 5.4], [-0.9, 5.4], [-0.9, -0.9]][idx];
                ctx.globalAlpha = Math.sin(Math.PI * ph);
                ctx.fillRect(fx + pos[0] * p5, fy + pos[1] * p5, p5 * 0.8, p5 * 0.8);
                ctx.globalAlpha = 1;
            }
            if (!g.demo && g.chainT > 0 && g.chain > 0) {
                const pips = Math.ceil((g.chainT / g.chainMax) * 5);
                for (let i = 0; i < pips; i++) ctx.fillRect(fx + i * p5, fy + c + p5 * 0.4, p5 * 0.7, p5 * 0.7);
            }
        }
        if (g.bonus) {
            const b = g.bonus, w = c * 1.4, pp = w / 7;
            const fr = Math.floor(t / 220) % 2;
            const bx = (b.x + 0.5) * c - w / 2, by = (b.y + 0.5) * c - pp * 2.5 - (fr ? pp * 0.4 : 0);
            const pat = BUG[fr];
            for (let r = 0; r < 5; r++) for (let q = 0; q < 7; q++) if (pat[r][q] === 'X') ctx.fillRect(bx + q * pp, by + r * pp, pp, pp);
        }
        const s = g.snake, n = s.length;
        if (n) {
            const gap = Math.max(1, Math.round(c * 0.1));
            const dead = g.phase === 'dying' || g.phase === 'over';
            const hollowTo = dead ? Math.floor(Math.min(1, g.deathT / 750) * n) : -1;
            for (let i = n - 1; i >= 0; i--) {
                const x0 = s[i].x * c, y0 = s[i].y * c;
                const hollow = i < hollowTo;
                if (i > 0 && adj(s[i], s[i - 1]) && !hollow) {
                    const a = s[i], b = s[i - 1];
                    const lx = Math.min(a.x, b.x) * c, ly = Math.min(a.y, b.y) * c;
                    if (a.y === b.y) ctx.fillRect(lx + c - gap, ly + gap * 1.5, gap * 2, c - gap * 3);
                    else ctx.fillRect(lx + gap * 1.5, ly + c - gap, c - gap * 3, gap * 2);
                }
                if (i === 0) {
                    const d = g.dir;
                    for (let py = 0; py < 5; py++) for (let px = 0; px < 5; px++) {
                        let u = px, v = py;
                        if (d.x === -1) u = 4 - px; else if (d.y === 1) { u = py; v = px; } else if (d.y === -1) { u = 4 - py; v = px; }
                        const on = HEAD[v][u] === 'X';
                        if (hollow ? (on && (px === 0 || py === 0 || px === 4 || py === 4)) : on) ctx.fillRect(x0 + px * p5, y0 + py * p5, p5, p5);
                    }
                } else {
                    const inset = i === n - 1 ? gap * 2 : gap;
                    if (hollow) {
                        const lw = Math.max(1, gap);
                        ctx.fillRect(x0 + inset, y0 + inset, c - inset * 2, lw); ctx.fillRect(x0 + inset, y0 + c - inset - lw, c - inset * 2, lw);
                        ctx.fillRect(x0 + inset, y0 + inset, lw, c - inset * 2); ctx.fillRect(x0 + c - inset - lw, y0 + inset, lw, c - inset * 2);
                    } else {
                        ctx.fillRect(x0 + inset, y0 + inset, c - inset * 2, c - inset * 2);
                        if (ink && i !== n - 1 && (i % 2 === 0 || (!dead && !g.demo && g.chain >= 4 && g.chainT > 0 && (Math.floor(t / (g.chain >= 5 ? 70 : 100)) + i) % 3 === 0))) {
                            ctx.fillStyle = LCD.hi;
                            ctx.fillRect(x0 + c / 2 - p5 / 2, y0 + c / 2 - p5 / 2, p5, p5);
                            ctx.fillStyle = LCD.ink;
                        }
                    }
                }
            }
        }
        for (const p of g.fx) {
            ctx.globalAlpha = 1 - p.life / p.max;
            const sz = Math.max(2, Math.round(p5));
            ctx.fillRect(Math.round(p.x - sz / 2), Math.round(p.y - sz / 2), sz, sz);
        }
        ctx.globalAlpha = 1;
        const pf = Math.max(1, Math.floor(c / 6));
        for (const p of g.popups) {
            const k = p.t / 800;
            const pp = p.big ? pf + 1 : pf;
            const tw = pixW(p.text, pp);
            const px = Math.max(2, Math.min(g.W - tw - 2, Math.round(p.x - tw / 2)));
            ctx.globalAlpha = 1 - k * k;
            pixText(ctx, p.text, px, Math.round(p.y - c - k * c * 1.4), pp);
        }
        ctx.globalAlpha = 1;
    }

    function renderClassic(t) {
        const c = g.cell, hb = g.hb;
        ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        // LCD ghosting: old pixels fade out over a few frames instead of vanishing
        ctx.globalAlpha = g.fresh ? 1 : 0.42;
        g.fresh = false;
        ctx.drawImage(g.bg, 0, 0, g.W, g.H);
        ctx.globalAlpha = 1;
        const off = Math.max(1, Math.round(c * 0.09));
        ctx.save(); ctx.translate(off, hb + off); ctx.fillStyle = LCD.shadow; lcdScene(t, false); ctx.restore();
        ctx.save(); ctx.translate(0, hb); ctx.fillStyle = LCD.ink; lcdScene(t, true); ctx.restore();

        // status band: score left, bonus timer / level right
        ctx.fillStyle = LCD.ink;
        const ph = Math.max(1, Math.floor(hb / 8));
        const ty = Math.round((hb - 5 * ph) / 2) - 1;
        const sc = String(g.demo ? Math.max(g.best, 0) : g.score).padStart(4, '0');
        pixText(ctx, sc, Math.round(c * 0.4), ty, ph);
        if (g.bonus) {
            const secs = String(Math.max(0, Math.ceil(g.bonus.left / 1000)));
            const tw = pixW(secs, ph);
            const rx = g.W - Math.round(c * 0.4) - tw;
            pixText(ctx, secs, rx, ty, ph);
            const bw = ph * 7 * 0.9, bp = bw / 7;
            const fr = Math.floor(t / 220) % 2;
            for (let r = 0; r < 5; r++) for (let q = 0; q < 7; q++) if (BUG[fr][r][q] === 'X') ctx.fillRect(rx - bw - ph * 2 + q * bp, ty + r * ph * 0.9 + ph * 0.25, bp, ph * 0.9);
        } else {
            const lv = 'L' + (g.demo ? 1 : g.level);
            pixText(ctx, lv, g.W - Math.round(c * 0.4) - pixW(lv, ph), ty, ph);
        }
        for (let x = 0; x < g.W; x += ph * 2) ctx.fillRect(x, hb - Math.max(2, ph), ph, Math.max(1, Math.round(ph * 0.6)));

        if (g.banner) {
            const bt = g.banner.t;
            const pb = Math.max(2, Math.floor(c / 5));
            const tw = pixW(g.banner.text, pb);
            const bw = tw + pb * 6, bh = pb * 11;
            const bx = Math.round((g.W - bw) / 2), by = Math.round(hb + (g.H - hb) * 0.4 - bh / 2);
            ctx.globalAlpha = bt < 150 ? bt / 150 : bt > 1200 ? Math.max(0, 1 - (bt - 1200) / 300) : 1;
            ctx.fillStyle = LCD.ink; ctx.fillRect(bx, by, bw, bh);
            ctx.fillStyle = LCD.hi; ctx.fillRect(bx + pb, by + pb, bw - pb * 2, bh - pb * 2);
            ctx.fillStyle = LCD.ink; pixText(ctx, g.banner.text, bx + pb * 3, by + pb * 3, pb);
            ctx.globalAlpha = 1;
        }
    }

    // ── public API ────────────────────────────────────────────
    const api = {
        resize(aw, ah) {
            if (Math.abs(aw - g.availW) < 1 && Math.abs(ah - g.availH) < 1 && g.bg) return;
            g.availW = aw; g.availH = ah;
            if (g.phase === 'start') {
                const old = `${g.cols}x${g.rows}`;
                fit(true);
                if (old !== `${g.cols}x${g.rows}` || !g.snake.length) newRun(true);
            } else fit(false);
        },
        setMode(m) {
            if (m === g.mode) return;
            g.mode = m;
            fit(g.phase === 'start');
            if (g.phase === 'start') newRun(true);
            g.fx = []; g.popups = [];
        },
        setWrap(v) {
            if (g.phase !== 'start' && g.phase !== 'over') return;
            g.wrap = v; store.set(WRAP_KEY, v ? '1' : '0');
            buildBg(); g.fresh = true;
            if (g.phase === 'start') newRun(true);
            push();
        },
        start() {
            newRun(false);
            g.phase = 'play';
            last = 0;
            playSound('join', { haptic: false });
            push();
        },
        pause() { if (g.phase === 'play') { g.phase = 'pause'; g.dirty = true; push(); } },
        resume() { if (g.phase === 'pause') { g.phase = 'play'; last = 0; g.fresh = true; push(); } },
        togglePause() { if (g.phase === 'play') api.pause(); else if (g.phase === 'pause') api.resume(); },
        // "5" / call key: start, pause or resume depending on state
        primary() {
            if (g.phase === 'play') api.pause();
            else if (g.phase === 'pause') api.resume();
            else if (g.phase === 'start' || g.phase === 'over') api.start();
        },
        turn(name, silent) {
            if (g.phase !== 'play') return;
            const d = DIRS[name];
            const lastD = g.queue.length ? g.queue[g.queue.length - 1] : g.dir;
            if (!d || g.queue.length >= 3 || (d.x === lastD.x && d.y === lastD.y) || (d.x === -lastD.x && d.y === -lastD.y)) return;
            g.queue.push(d);
            if (!silent) playSound('step', { shakeScreen: false });
        },
        key(e) {
            const k = e.key;
            const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', 2: 'up', 8: 'down', 4: 'left', 6: 'right' };
            if (map[k]) { e.preventDefault(); api.turn(map[k]); return; }
            if (k === ' ' || k === 'p' || k === 'Escape' || k === '5') { e.preventDefault(); api.primary(); }
            else if (k === 'Enter' && (g.phase === 'start' || g.phase === 'over')) api.start();
        },
        pointerDown(e) {
            if (e.target.closest?.('button')) return;
            swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
        },
        pointerMove(e) {
            if (!swipe || swipe.id !== e.pointerId) return;
            const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
            api.turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
            swipe.x = e.clientX; swipe.y = e.clientY;
        },
        pointerUp() { swipe = null; },
        destroy() { cancelAnimationFrame(raf); },
    };

    fit(true);
    newRun(true);
    push();
    raf = requestAnimationFrame(frame);
    return api;
}

/// ── UI pieces ───────────────────────────────────────────────────
const ARROW = { up: ChevronUp, down: ChevronDown, left: ChevronLeft, right: ChevronRight };

// score counts up on the end card (writes text directly, no React re-render per frame)
function CountUp({ value }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        let raf = 0;
        const t0 = performance.now();
        const tick = (t) => {
            const k = Math.min(1, (t - t0) / 700);
            el.textContent = Math.round(value * (1 - Math.pow(1 - k, 3))).toLocaleString('en-IN');
            if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [value]);
    return <span ref={ref}>0</span>;
}

function EndCard({ open, kicker, score, best, newBest, stats, nextGoal, onHome, onAgain, children }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="end" className="fixed inset-0 z-[80] grid place-items-center px-6 bg-[#020b07]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.8, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                        className="w-full max-w-[320px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(180deg,#8dffc0,#22e07c 45%,#ff3dc8)' }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-6 text-center" style={{ background: 'linear-gradient(180deg,#0f3a28,#06170f)' }}>
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(141,255,192,0.22), transparent)' }} />
                            {newBest ? (
                                <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                    className="relative mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                    <Crown size={13} /> NEW BEST
                                </motion.div>
                            ) : <div className="relative text-[11px] font-black tracking-[0.35em] text-emerald-200/70">{kicker}</div>}
                            <div className="relative mt-2 font-display text-6xl font-black tabular-nums leading-none text-white" style={{ textShadow: '0 4px 0 rgba(0,0,0,.35), 0 0 24px rgba(44,240,138,.45)' }}><CountUp value={score} /></div>
                            <div className="relative mt-3 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {best.toLocaleString('en-IN')}</div>
                            {stats && (
                                <div className="relative mt-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0,1fr))` }}>
                                    {stats.map(([k, v]) => (
                                        <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                            <div className="text-[10px] font-black tracking-[0.2em] text-white/50">{k}</div>
                                            <div className="font-mono text-base font-black text-emerald-200">{v}</div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {nextGoal && (
                                <div className="relative mt-3 rounded-xl bg-emerald-400/10 border border-emerald-300/20 px-3 py-1.5 text-xs font-semibold text-emerald-100/90">
                                    {nextGoal}
                                </div>
                            )}
                            {children}
                            <div className="relative mt-5 flex gap-2">
                                <button onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><HomeIcon size={17} /> Home</button>
                                <button onClick={onAgain} className="flex-[1.5] min-h-[48px] rounded-2xl font-display text-lg font-black text-[#04200f] bg-gradient-to-b from-[#b6ffd6] to-[#22e07c] shadow-[0_4px_0_#0b7a3e] active:translate-y-[2px] active:shadow-[0_2px_0_#0b7a3e] flex items-center justify-center gap-1.5"><RotateCcw size={18} /> Play again</button>
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

function HowTo({ open, onPlay }) {
    const lines = [
        ['Swipe anywhere to turn', 'or switch on the arrow pad'],
        ['Eat gems to grow', 'your own tail ends the run (walls too, if on)'],
        ['Chain bonus', 'reach the next gem before its gold ring closes: x2 … x5'],
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="howto" className="fixed inset-0 z-[85] grid place-items-center px-6 bg-[#020b07]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        className="w-full max-w-[320px] rounded-[24px] p-[2px]" style={{ background: 'linear-gradient(160deg,#8dffc0,#1a5c3d 50%,#ff3dc8)' }}>
                        <div className="rounded-[22px] px-5 py-5" style={{ background: 'linear-gradient(180deg,#0f3a28,#06170f)' }}>
                            <div className="text-[11px] font-black tracking-[0.35em] text-emerald-300/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display text-2xl font-extrabold text-center">Classic Snake</div>
                            <div className="mt-4 space-y-2.5">
                                {lines.map(([a, b], i) => (
                                    <div key={a} className="flex items-start gap-3">
                                        <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#04200f]" style={{ background: i === 2 ? 'linear-gradient(180deg,#ffe58a,#ffd23d)' : 'linear-gradient(180deg,#b6ffd6,#22e07c)' }}>{i + 1}</span>
                                        <div className="min-w-0">
                                            <div className="font-bold text-[14px] leading-tight">{a}</div>
                                            <div className="text-[12px] text-white/60 leading-snug">{b}</div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <button onClick={onPlay} className="mt-5 w-full min-h-[48px] rounded-2xl font-display text-lg font-black text-[#04200f] bg-gradient-to-b from-[#b6ffd6] to-[#22e07c] shadow-[0_4px_0_#0b7a3e] flex items-center justify-center gap-1.5"><Play size={18} fill="currentColor" /> Play</button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

function HudTile({ label, value, classic, accent }) {
    return (
        <div className={`flex-1 min-w-0 rounded-xl px-2.5 py-1.5 border ${classic ? 'bg-[#0e1a12]/70 border-[#b9d98a]/20' : 'bg-black/40 border-emerald-300/20'}`}
            style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,.07)' }}>
            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/50 leading-none">{label}</div>
            <motion.div key={value} initial={{ scale: 1.25 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                className={`origin-left font-mono font-black text-[19px] leading-tight tabular-nums ${accent ? 'text-amber-300' : classic ? 'text-[#cfe9a6]' : 'text-emerald-300'}`}
                style={{ textShadow: accent ? '0 0 12px rgba(255,210,61,0.6)' : classic ? '0 0 10px rgba(201,220,156,0.35)' : '0 0 12px rgba(44,240,138,0.6)' }}>{value}</motion.div>
        </div>
    );
}

function Chip({ on, label, onClick, classic }) {
    const base = classic
        ? `border-2 border-[#1c2a12] ${on ? 'bg-[#1c2a12] text-[#c9dc9c]' : 'bg-transparent text-[#1c2a12]'}`
        : `border ${on ? 'border-emerald-300/70 bg-emerald-400/20 text-emerald-200' : 'border-white/15 bg-white/5 text-white/60'}`;
    return (
        <button onClick={onClick} className={`min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-mono font-bold uppercase tracking-wide whitespace-nowrap ${base}`}>{label}</button>
    );
}

export default function RetroSnake() {
    const navigate = useNavigate();
    const canvasRef = useRef(null);
    const slotRef = useRef(null);
    const engRef = useRef(null);
    const [ui, setUi] = useState(() => ({ phase: 'start', score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, level: 1, length: 4, wrap: store.get(WRAP_KEY, '1') === '1', newBest: false, chain: 0, bestChain: 0 }));
    const [theme, setTheme] = useState(() => (store.get(THEME_KEY, 'neon') === 'classic' ? 'classic' : 'neon'));
    const [dpad, setDpad] = useState(() => store.get(DPAD_KEY, '0') === '1');
    const [howto, setHowto] = useState(() => store.get(SEEN_KEY, '0') !== '1');

    useEffect(() => {
        const eng = createSnakeEngine(canvasRef.current, setUi);
        engRef.current = eng;
        const onVis = () => { if (document.hidden) eng.pause(); };
        const onKey = (e) => eng.key(e);
        const measure = () => { const s = slotRef.current; if (s) eng.resize(s.clientWidth, s.clientHeight); };
        const ro = new ResizeObserver(measure);
        if (slotRef.current) ro.observe(slotRef.current);
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('blur', onVis);
        window.addEventListener('keydown', onKey);
        return () => {
            ro.disconnect();
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('blur', onVis);
            window.removeEventListener('keydown', onKey);
            eng.destroy();
            engRef.current = null;
        };
    }, []);

    useEffect(() => { engRef.current?.setMode(theme); }, [theme]);

    const classic = theme === 'classic';
    const playing = ui.phase === 'play';
    const eng = () => engRef.current;
    const toggleTheme = () => { const t = classic ? 'neon' : 'classic'; setTheme(t); store.set(THEME_KEY, t); };
    const toggleDpad = () => { const v = !dpad; setDpad(v); store.set(DPAD_KEY, v ? '1' : '0'); };
    const openHelp = () => { eng()?.pause(); setHowto(true); };
    const playFromHelp = () => {
        store.set(SEEN_KEY, '1');
        setHowto(false);
        const e = eng();
        if (!e) return;
        if (ui.phase === 'pause') e.resume(); else if (ui.phase === 'start' || ui.phase === 'over') e.start();
    };

    const snakeGoal = !ui.newBest && ui.best > ui.score
        ? (ui.best - ui.score <= Math.max(200, Math.round(ui.best * 0.4))
            ? `Only ${(ui.best - ui.score).toLocaleString('en-IN')} pts from your best!`
            : ui.level < 15
                ? `Reach Level ${Math.min(15, ui.level + 1)} · Level 15 hits top speed!`
                : `Beat ${ui.best.toLocaleString('en-IN')} pts to set a new best!`)
        : ui.level < 15
            ? 'Reach Level 15 to hit top speed!'
            : ui.bestChain < CHAIN_MAX
                ? `Hit a x${CHAIN_MAX} gem chain for max multiplier!`
                : `Unstoppable! Push past ${ui.score.toLocaleString('en-IN')} pts!`;

    // ── overlays (inside the screen) ──
    const cardCls = classic
        ? 'bg-[#c9dc9c]/95 text-[#1c2a12] border-2 border-[#1c2a12] rounded-md shadow-[3px_3px_0_rgba(28,42,18,0.25)]'
        : 'bg-[#03130c]/92 text-white border border-emerald-300/30 rounded-2xl shadow-[0_0_30px_rgba(44,240,138,0.25)]';
    const btnMain = classic
        ? 'w-full min-h-[44px] py-2 rounded-md bg-[#1c2a12] text-[#c9dc9c] font-mono font-black uppercase tracking-widest text-sm active:translate-y-[1px]'
        : 'w-full min-h-[46px] rounded-2xl font-display text-base font-black text-[#04200f] bg-gradient-to-b from-[#b6ffd6] to-[#22e07c] shadow-[0_4px_0_#0b7a3e] active:translate-y-[2px] active:shadow-[0_2px_0_#0b7a3e] flex items-center justify-center';
    const btnSub = classic
        ? 'flex-1 min-h-[44px] py-1.5 rounded-md border-2 border-[#1c2a12] font-mono font-bold uppercase text-[11px] tracking-wide active:bg-[#1c2a12] active:text-[#c9dc9c] flex items-center justify-center gap-1'
        : 'flex-1 min-h-[44px] py-2 rounded-xl bg-white/10 border border-white/15 font-bold text-xs flex items-center justify-center gap-1 active:scale-95';
    const themeChip = <Chip classic={classic} on={classic} label={classic ? 'Theme: Classic' : 'Theme: Neon'} onClick={toggleTheme} />;
    const dpadChip = <Chip classic={classic} on={dpad} label={dpad ? 'Arrows: On' : 'Arrows: Off'} onClick={toggleDpad} />;
    const wallChip = <Chip classic={classic} on={!ui.wrap} label={ui.wrap ? 'Walls: Off' : 'Walls: On'} onClick={() => eng()?.setWrap(!ui.wrap)} />;

    const overlay = (
        <AnimatePresence>
            {(ui.phase === 'start' || ui.phase === 'pause') && (
                <motion.div key={ui.phase} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                    className={`absolute inset-0 overflow-y-auto no-scrollbar flex p-2 ${classic ? 'bg-[#c9dc9c]/25' : 'bg-black/45'}`}>
                    <motion.div initial={{ scale: 0.9, y: 10 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 20 }} className={`m-auto w-full max-w-[270px] p-3.5 text-center ${cardCls}`}>
                        {ui.phase === 'start' && (<>
                            <div className={`font-mono font-black uppercase leading-none text-[30px] tracking-[0.1em] ${classic ? '' : 'text-emerald-300'}`}
                                style={classic ? undefined : { textShadow: '0 0 14px rgba(44,240,138,0.8)' }}>Snake</div>
                            <div className={`text-[10px] font-mono font-bold uppercase tracking-[0.3em] mt-1 ${classic ? 'opacity-70' : 'text-white/50'}`}>Chain the gems</div>
                            <div className={`mt-2 font-mono text-xs font-bold flex items-center justify-center gap-1 ${classic ? '' : 'text-amber-200/90'}`}><Crown size={13} /> BEST {String(ui.best).padStart(4, '0')}</div>
                            <button onClick={() => eng()?.start()} className={`mt-3 ${btnMain}`}><Play size={15} className="inline -mt-0.5 mr-1" fill="currentColor" />Play</button>
                            <div className="mt-2.5 flex flex-wrap justify-center gap-1.5">{wallChip}{dpadChip}{themeChip}</div>
                        </>)}
                        {ui.phase === 'pause' && (<>
                            <div className={`font-mono font-black text-[22px] uppercase tracking-[0.15em] ${classic ? '' : 'text-emerald-300'}`}>Paused</div>
                            <div className={`font-mono text-[11px] font-bold mt-0.5 ${classic ? 'opacity-75' : 'text-white/60'}`}>SCORE {ui.score}</div>
                            <button onClick={() => eng()?.resume()} className={`mt-2.5 ${btnMain}`}><Play size={15} className="inline -mt-0.5 mr-1" fill="currentColor" />Resume</button>
                            <div className="mt-2 flex gap-1.5">
                                <button onClick={() => eng()?.start()} className={btnSub}><RotateCcw size={13} />Restart</button>
                                <button onClick={() => navigate('/')} className={btnSub}><HomeIcon size={13} />Home</button>
                            </div>
                            <div className="mt-2 flex flex-wrap justify-center gap-1.5">{dpadChip}{themeChip}</div>
                        </>)}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );

    return (
        <div className={`fixed inset-0 flex flex-col overflow-hidden select-none text-white ${classic ? 'bg-[radial-gradient(ellipse_at_top,#2f4424_0%,#18241a_48%,#090e0a_100%)]' : 'bg-[radial-gradient(ellipse_at_top,#14432f_0%,#0a2119_48%,#040b09_100%)]'}`}
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => eng()?.pointerDown(e)} onPointerMove={(e) => eng()?.pointerMove(e)}
            onPointerUp={() => eng()?.pointerUp()} onPointerCancel={() => eng()?.pointerUp()}>
            <style>{`
                .rs-scan { background: repeating-linear-gradient(0deg, rgba(0,0,0,0.22) 0px, rgba(0,0,0,0.22) 1px, transparent 1px, transparent 3px); }
                @keyframes rs-led { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
                .rs-led { animation: rs-led 2.4s ease-in-out infinite; }
                .rs-dpad { background: linear-gradient(180deg, rgba(44,240,138,0.16), rgba(44,240,138,0.05)); box-shadow: inset 0 1px 0 rgba(255,255,255,.15), 0 0 14px rgba(44,240,138,.18); }
                .rs-orb { position: absolute; border-radius: 9999px; will-change: transform; pointer-events: none; }
                @keyframes rs-drift1 { from { transform: translate3d(-6vw, -3vh, 0) scale(1); } to { transform: translate3d(8vw, 6vh, 0) scale(1.12); } }
                @keyframes rs-drift2 { from { transform: translate3d(5vw, 4vh, 0) scale(1.1); } to { transform: translate3d(-7vw, -5vh, 0) scale(0.95); } }
                .rs-orb1 { width: 90vmax; height: 90vmax; left: -45vmax; top: -40vmax; animation: rs-drift1 16s ease-in-out infinite alternate; }
                .rs-orb2 { width: 80vmax; height: 80vmax; right: -45vmax; bottom: -40vmax; animation: rs-drift2 19s ease-in-out infinite alternate; }
                @keyframes rs-chain { 0%,100% { transform: scale(1); } 50% { transform: scale(1.06); } }
                .rs-chain { animation: rs-chain .9s ease-in-out infinite; }
            `}</style>
            <div className="rs-orb rs-orb1" style={{ background: classic ? 'radial-gradient(closest-side, rgba(201,220,156,0.10), transparent)' : 'radial-gradient(closest-side, rgba(44,240,138,0.16), transparent)' }} />
            <div className="rs-orb rs-orb2" style={{ background: classic ? 'radial-gradient(closest-side, rgba(164,191,118,0.08), transparent)' : 'radial-gradient(closest-side, rgba(255,61,200,0.10), transparent)' }} />

            {/* header */}
            <header className="relative shrink-0 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight truncate">Classic Snake</div>
                    <div className="text-[10px] font-mono uppercase tracking-[0.25em] text-emerald-300/70">Retro · Offline</div>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button onClick={() => eng()?.togglePause()} disabled={!playing && ui.phase !== 'pause'}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30" aria-label={ui.phase === 'pause' ? 'Resume' : 'Pause'}>
                    {ui.phase === 'pause' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            {/* HUD */}
            <div className="relative shrink-0 flex gap-1.5 px-3 pb-2">
                <HudTile classic={classic} label="Score" value={ui.score} />
                <HudTile classic={classic} label="Best" value={ui.best} />
                <HudTile classic={classic} label="Level" value={ui.level} />
                <div className={ui.chain > 1 ? 'flex-1 min-w-0 flex rs-chain' : 'flex-1 min-w-0 flex'}>
                    <HudTile classic={classic} label="Chain" value={ui.chain > 1 ? `x${ui.chain}` : 'x1'} accent={ui.chain > 1} />
                </div>
            </div>

            {/* play area */}
            <div className="relative flex-1 min-h-0 w-full flex flex-col items-center gap-2 px-3 pb-[max(env(safe-area-inset-bottom),10px)]">
                <div className="flex-1 min-h-0 w-full max-w-[440px] rounded-[26px] p-[3px]"
                    style={{
                        background: classic ? 'linear-gradient(160deg,#c9dc9c 0%,#4a5f33 30%,#1b2414 70%,#a4bf76 100%)' : 'linear-gradient(160deg,#3ff59a 0%,#1a5c3d 30%,#0b1f17 70%,#2cf08a 100%)',
                        boxShadow: classic ? '0 18px 40px -14px rgba(0,0,0,.8)' : '0 18px 40px -14px rgba(0,0,0,.8), 0 0 30px rgba(44,240,138,.15)',
                    }}>
                    <div className="h-full rounded-[23px] flex flex-col px-[10px] pt-[7px] pb-[10px]" style={{ background: classic ? 'linear-gradient(180deg,#26301f,#12180f)' : 'linear-gradient(180deg,#14221c,#0a120f)' }}>
                        <div className="shrink-0 h-[18px] flex items-center justify-between px-1 mb-[6px]">
                            <div className="flex items-center gap-1.5">
                                <span className={`rs-led w-2 h-2 rounded-full ${classic ? 'bg-lime-300 shadow-[0_0_8px_#bef264]' : 'bg-emerald-400 shadow-[0_0_8px_#34d399]'}`} />
                                <span className="text-[10px] font-mono font-bold tracking-[0.3em] text-white/40">SV·RETRO</span>
                            </div>
                            <div className="flex gap-[3px]">{[0, 1, 2, 3, 4].map(i => <span key={i} className="w-[12px] h-[3px] rounded-full transition-colors duration-300" style={{ background: i < ui.chain ? '#ffd23d' : 'rgba(255,255,255,0.1)', boxShadow: i < ui.chain ? '0 0 6px #ffd23d' : 'none' }} />)}</div>
                        </div>
                        <div className="flex-1 min-h-0 rounded-[14px] bg-black p-1" style={{ boxShadow: 'inset 0 0 18px rgba(0,0,0,.9), inset 0 0 0 1px rgba(255,255,255,.06)' }}>
                            <div ref={slotRef} className="relative h-full w-full">
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <div className="relative" style={{ boxShadow: classic ? '0 0 0 2px rgba(0,0,0,0.35)' : '0 0 24px rgba(44,240,138,0.18)' }}>
                                        <canvas ref={canvasRef} className="block touch-none select-none" />
                                        {classic ? (
                                            <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(135deg, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0) 38%), radial-gradient(ellipse at center, rgba(0,0,0,0) 60%, rgba(28,42,18,0.22) 100%)', boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.35)' }} />
                                        ) : (<>
                                            <div className="absolute inset-0 pointer-events-none rs-scan" />
                                            <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%), linear-gradient(160deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0) 30%)' }} />
                                        </>)}
                                        {overlay}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                {dpad ? (
                    <div className="shrink-0 grid grid-cols-3 gap-1.5" style={{ width: 3 * 54 + 12 }}>
                        {[null, 'up', null, 'left', 'mid', 'right', null, 'down', null].map((d, i) => {
                            if (!d) return <span key={i} />;
                            if (d === 'mid') return <span key={i} className="m-auto w-4 h-4 rounded-full bg-emerald-300/15 border border-emerald-300/25" />;
                            const Ic = ARROW[d];
                            return (
                                <button key={i} data-fx="off" aria-label={d} onPointerDown={() => eng()?.turn(d)}
                                    className="rs-dpad h-[54px] rounded-2xl border border-emerald-300/40 flex items-center justify-center text-emerald-200 active:scale-90 transition-transform">
                                    <Ic size={28} strokeWidth={3} />
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <div className="shrink-0 text-center text-[11px] font-mono text-emerald-200/55">Swipe anywhere to turn · chain gems for x5</div>
                )}
            </div>

            <EndCard open={ui.phase === 'over' && !howto} kicker="GAME OVER" score={ui.score} best={ui.best} newBest={ui.newBest}
                stats={[['LENGTH', ui.length], ['LEVEL', ui.level], ['CHAIN', `x${Math.max(1, ui.bestChain)}`]]}
                nextGoal={snakeGoal}
                onHome={() => navigate('/')} onAgain={() => eng()?.start()}>
                <div className="relative mt-3 flex flex-wrap justify-center gap-1.5"><Chip on={!ui.wrap} label={ui.wrap ? 'Walls: Off' : 'Walls: On'} onClick={() => eng()?.setWrap(!ui.wrap)} /><Chip on={classic} label={classic ? 'Theme: Classic' : 'Theme: Neon'} onClick={toggleTheme} /></div>
            </EndCard>
            <HowTo open={howto} onPlay={playFromHelp} />
        </div>
    );
}
