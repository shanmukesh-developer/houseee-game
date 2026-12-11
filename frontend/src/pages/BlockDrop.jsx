import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, RotateCw, Home as HomeIcon, ChevronLeft, ChevronRight, ChevronDown, ArrowDownToLine, Archive, Crown, HelpCircle, Star } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Block Drop ──────────────────────────────────────────────────
// Falling 4-block pieces on a 10×20 well. Engine is a plain object driven by
// requestAnimationFrame; React renders the chrome, HUD, controls and menus.

const BEST_KEY = 'sv_blockdrop_best';
const SEEN_KEY = 'sv_seen_blockdrop';
const STAR_EVERY = 7;     // every 7th piece carries a star block
const CALM_MS = 8000;     // clearing a star line slows gravity for a while
const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* storage blocked */ } },
};

const COLS = 10, ROWS = 22, HIDDEN = 2; // 20 visible rows + 2 spawn rows above
const TYPES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
const SHAPES = {
    I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
    O: [[1, 1], [1, 1]],
    T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
    S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
    Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
    J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
    L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
};
const COLORS = { I: '#3df2ff', O: '#ffe03d', T: '#c25cff', S: '#3dff7a', Z: '#ff3d6e', J: '#4d84ff', L: '#ff9a3d', X: '#59627a' };
const GRAVITY = [800, 717, 633, 550, 467, 383, 300, 217, 133, 100, 83, 83, 83, 67, 67, 67, 50, 50, 50, 33];
const KICKS = [[0, 0], [-1, 0], [1, 0], [0, -1], [-1, -1], [1, -1], [-2, 0], [2, 0]];
const LINE_PTS = [0, 100, 300, 500, 800];
const LINE_NAME = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'QUAD!'];

const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, k) => { const A = hexRgb(a), B = hexRgb(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`; };
const rotCW = (m) => m.map((row, r) => row.map((_, c) => m[m.length - 1 - c][r]));
const rotCCW = (m) => m.map((row, r) => row.map((_, c) => m[c][m.length - 1 - r]));
const emptyBoard = () => Array.from({ length: ROWS }, () => Array(COLS).fill(0));

function createDropEngine(canvas, emit) {
    const ctx = canvas.getContext('2d');
    const g = {
        phase: 'start', demo: true, board: emptyBoard(), cur: null, held: null, canHold: true, queue: [], bag: [],
        score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, level: 1, lines: 0, combo: -1, newBest: false,
        dropAcc: 0, lockT: 0, lockResets: 0, clearing: null, fx: [], popups: [], banner: null, slams: [], deathT: 0,
        cell: 18, dpr: 1, W: 0, H: 0, side: 0, gap: 0, wellX: 0, availW: 300, availH: 400,
        rep: { left: null, right: null, down: null }, plan: null, planT: 0, bg: null, sprites: {}, dirty: true,
        pieces: 0, heldStar: false, calmT: 0, stars: 0, kick: 0, starSpr: null, streak: null,
    };
    let raf = 0, last = 0, lastKey = '', touch = null;

    function push() {
        const ui = { phase: g.phase, score: g.demo ? 0 : g.score, best: Math.max(g.best, g.demo ? 0 : g.score), level: g.demo ? 1 : g.level, lines: g.demo ? 0 : g.lines, newBest: g.newBest, canHold: g.canHold, stars: g.stars, calm: g.calmT > 0 };
        const key = Object.values(ui).join('|');
        if (key !== lastKey) { lastKey = key; emit(ui); }
    }
    const sfx = (type, opts) => { if (!g.demo) playSound(type, { shakeScreen: false, ...opts }); };

    // ── sizing / art ──────────────────────────────────────────
    function fit() {
        const c = Math.max(8, Math.min(Math.floor(g.availW / 15.5), Math.floor(g.availH / 20)));
        g.cell = c; g.side = Math.round(c * 2.5); g.gap = Math.round(c * 0.25);
        g.wellX = g.side + g.gap;
        g.W = g.wellX * 2 + COLS * c; g.H = 20 * c;
        g.dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(g.W * g.dpr); canvas.height = Math.round(g.H * g.dpr);
        canvas.style.width = g.W + 'px'; canvas.style.height = g.H + 'px';
        g.sprites = {};
        buildBg();
        buildFx();
        g.dirty = true;
    }
    const mini = () => Math.max(5, Math.min(Math.floor(g.cell * 0.55), Math.floor((g.side - g.cell * 0.3) / 4)));
    const holdBox = () => ({ x: 0, y: Math.round(g.cell * 0.95), w: g.side, h: Math.round(g.cell * 2.6) });
    const nextBox = () => ({ x: g.wellX + COLS * g.cell + g.gap, y: Math.round(g.cell * 0.95), w: g.side, h: Math.round(g.cell * 7.3) });

    function buildBg() {
        const b = document.createElement('canvas');
        b.width = canvas.width; b.height = canvas.height;
        const x = b.getContext('2d');
        x.scale(g.dpr, g.dpr);
        const c = g.cell, wx = g.wellX, ww = COLS * c, wh = 20 * c;
        const lg = x.createLinearGradient(0, 0, 0, wh);
        lg.addColorStop(0, '#0a1030'); lg.addColorStop(1, '#060818');
        x.fillStyle = lg; x.fillRect(wx, 0, ww, wh);
        const rg = x.createRadialGradient(wx + ww / 2, wh * 0.35, 0, wx + ww / 2, wh * 0.35, wh * 0.7);
        rg.addColorStop(0, 'rgba(80,120,255,0.13)'); rg.addColorStop(1, 'rgba(80,120,255,0)');
        x.fillStyle = rg; x.fillRect(wx, 0, ww, wh);
        x.fillStyle = 'rgba(130,170,255,0.07)';
        for (let i = 1; i < COLS; i++) x.fillRect(wx + i * c, 0, 1, wh);
        for (let j = 1; j < 20; j++) x.fillRect(wx, j * c, ww, 1);
        x.save();
        x.shadowColor = '#3df2ff'; x.shadowBlur = 10; x.strokeStyle = 'rgba(61,242,255,0.75)'; x.lineWidth = 1.5;
        x.strokeRect(wx - 0.75, -2, ww + 1.5, wh + 2.75);
        x.restore();
        const label = (t, bx, by, bw) => {
            x.font = `800 ${Math.max(8, Math.round(c * 0.48))}px ui-monospace, Menlo, monospace`;
            x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = 'rgba(200,220,255,0.6)';
            x.fillText(t, bx + bw / 2, by - c * 0.45);
        };
        for (const [bx, t] of [[holdBox(), 'HOLD'], [nextBox(), 'NEXT']]) {
            x.fillStyle = 'rgba(10,16,48,0.85)';
            x.beginPath(); x.roundRect?.(bx.x + 0.5, bx.y + 0.5, bx.w - 1, bx.h - 1, Math.max(3, c * 0.25)); x.fill();
            x.strokeStyle = 'rgba(194,92,255,0.45)'; x.lineWidth = 1; x.stroke();
            label(t, bx.x, bx.y, bx.w);
        }
        g.bg = b;
    }

    // star badge + hard-drop streak, painted once per size
    function buildFx() {
        const c = g.cell, s = Math.ceil(c * 1.6);
        const st = document.createElement('canvas');
        st.width = st.height = Math.ceil(s * g.dpr);
        const x = st.getContext('2d');
        x.scale(g.dpr, g.dpr);
        const m = s / 2, R1 = c * 0.34, R2 = c * 0.15;
        x.shadowColor = '#fff3a0'; x.shadowBlur = c * 0.35;
        const gr = x.createLinearGradient(0, m - R1, 0, m + R1);
        gr.addColorStop(0, '#fffbe0'); gr.addColorStop(0.6, '#ffd23d'); gr.addColorStop(1, '#ff9d1a');
        x.fillStyle = gr;
        x.beginPath();
        for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? R2 : R1; x.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r); }
        x.closePath(); x.fill();
        x.shadowBlur = 0; x.strokeStyle = 'rgba(120,60,0,0.55)'; x.lineWidth = Math.max(0.8, c * 0.05); x.stroke();
        g.starSpr = { cv: st, s };
        const sk = document.createElement('canvas');
        sk.width = 4; sk.height = 64;
        const y = sk.getContext('2d');
        const lg = y.createLinearGradient(0, 0, 0, 64);
        lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(255,255,255,0.32)');
        y.fillStyle = lg; y.fillRect(0, 0, 4, 64);
        g.streak = sk;
    }
    function starAt(px, py, k = 1) {
        const sp = g.starSpr, s = sp.s * k, c = g.cell;
        ctx.drawImage(sp.cv, px + c / 2 - s / 2, py + c / 2 - s / 2, s, s);
    }
    const colorOf = (v) => COLORS[v[0]] || '#fff';

    function sprite(color, size) {
        const key = color + size;
        if (g.sprites[key]) return g.sprites[key];
        const pad = Math.ceil(size * 0.4), full = size + pad * 2;
        const c = document.createElement('canvas');
        c.width = Math.ceil(full * g.dpr); c.height = c.width;
        const x = c.getContext('2d');
        x.scale(g.dpr, g.dpr);
        const s = size - 1, o = pad + 0.5;
        x.shadowColor = color; x.shadowBlur = size * 0.5;
        x.fillStyle = color; x.fillRect(o, o, s, s);
        x.shadowBlur = 0;
        const b = Math.max(1.5, size * 0.15);
        x.fillStyle = mix(color, '#ffffff', 0.55); x.fillRect(o, o, s, b); x.fillRect(o, o, b, s);
        x.fillStyle = mix(color, '#000000', 0.42); x.fillRect(o, o + s - b, s, b); x.fillRect(o + s - b, o, b, s);
        const ig = x.createLinearGradient(0, o + b, 0, o + s - b);
        ig.addColorStop(0, mix(color, '#ffffff', 0.18)); ig.addColorStop(1, mix(color, '#000000', 0.12));
        x.fillStyle = ig; x.fillRect(o + b, o + b, s - 2 * b, s - 2 * b);
        x.fillStyle = 'rgba(255,255,255,0.75)'; x.fillRect(o + b, o + b, Math.max(1, b * 0.9), Math.max(1, b * 0.9));
        const sp = { c, pad, full };
        g.sprites[key] = sp;
        return sp;
    }
    function block(color, px, py, size) {
        const sp = sprite(color, size);
        ctx.drawImage(sp.c, px - sp.pad, py - sp.pad, sp.full, sp.full);
    }

    // ── pieces ────────────────────────────────────────────────
    function collide(m, x, y) {
        for (let r = 0; r < m.length; r++) for (let c = 0; c < m.length; c++) {
            if (!m[r][c]) continue;
            const bx = x + c, by = y + r;
            if (bx < 0 || bx >= COLS || by >= ROWS) return true;
            if (by >= 0 && g.board[by][bx]) return true;
        }
        return false;
    }
    // the preview queue is g.queue[0..2]; a 7-bag keeps it fair
    function takeNext() { const t = g.queue.shift(); while (g.queue.length < 4) refill(); return t; }
    function refill() {
        if (!g.bag.length) {
            g.bag = [...TYPES];
            for (let i = g.bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [g.bag[i], g.bag[j]] = [g.bag[j], g.bag[i]]; }
        }
        g.queue.push(g.bag.pop());
    }

    const onGround = () => g.cur && collide(g.cur.m, g.cur.x, g.cur.y + 1);
    function touchLock() {
        if (onGround() && g.lockResets < 15) { g.lockT = 0; g.lockResets++; }
    }
    function tryMove(dx, dy) {
        const p = g.cur;
        if (!p || collide(p.m, p.x + dx, p.y + dy)) return false;
        p.x += dx; p.y += dy;
        if (dx) touchLock();
        return true;
    }
    function rotate(dir) {
        const p = g.cur;
        if (!p || p.type === 'O') return false;
        const m = dir > 0 ? rotCW(p.m) : rotCCW(p.m);
        const kicks = p.type === 'I' ? [...KICKS, [0, 1], [0, -2]] : KICKS;
        for (const [kx, ky] of kicks) {
            if (!collide(m, p.x + kx, p.y + ky)) { p.m = m; p.x += kx; p.y += ky; touchLock(); return true; }
        }
        return false;
    }
    function ghostY() {
        const p = g.cur;
        let y = p.y;
        while (!collide(p.m, p.x, y + 1)) y++;
        return y;
    }
    function hardDrop() {
        const p = g.cur;
        if (!p) return;
        const gy = ghostY();
        const dist = gy - p.y;
        g.slams.push({ type: p.type, m: p.m, x: p.x, y0: p.y, y1: gy, t: 0 });
        p.y = gy;
        if (!g.demo) {
            g.score += dist * 2;
            g.kick = 1;
            // dust puffs under the piece where it lands
            for (let cc = 0; cc < p.m.length; cc++) {
                let low = -1;
                for (let r = 0; r < p.m.length; r++) if (p.m[r][cc]) low = r;
                if (low < 0) continue;
                const X = g.wellX + (p.x + cc + 0.5) * g.cell, Y = (gy + low + 1 - HIDDEN) * g.cell;
                for (let i = 0; i < 3; i++) g.fx.push({ x: X + (Math.random() - 0.5) * g.cell, y: Y, vx: (Math.random() - 0.5) * 90, vy: -30 - Math.random() * 70, life: 0, max: 260 + Math.random() * 160, color: COLORS[p.type] });
            }
        }
        sfx('place');
        lock(true);
    }
    function lock(silent) {
        const p = g.cur;
        let above = true;
        for (let r = 0; r < p.m.length; r++) for (let c = 0; c < p.m.length; c++) {
            if (!p.m[r][c]) continue;
            const by = p.y + r;
            if (by >= 0) g.board[by][p.x + c] = p.m[r][c] === 2 ? p.type + '*' : p.type;
            if (by >= HIDDEN) above = false;
        }
        g.cur = null;
        if (!silent) sfx('place', { haptic: false });
        if (above) { topOut(); return; }
        const full = [];
        for (let y = 0; y < ROWS; y++) if (g.board[y].every(Boolean)) full.push(y);
        if (full.length) {
            g.clearing = { rows: full, t: 0 };
            const n = full.length;
            g.combo++;
            if (!g.demo) {
                let starHits = 0;
                for (const y of full) for (let x = 0; x < COLS; x++) if (String(g.board[y][x]).length > 1) starHits++;
                const pts = (LINE_PTS[n] * g.level + (g.combo > 0 ? 50 * g.combo * g.level : 0)) * (starHits ? 2 : 1);
                g.score += pts;
                g.lines += n;
                const midY = (full[0] + full[full.length - 1]) / 2 - HIDDEN;
                g.popups.push({ text: LINE_NAME[n], sub: `+${pts}`, y: midY, t: 0, big: n === 4 });
                if (g.combo > 0) g.popups.push({ text: `COMBO x${g.combo + 1}`, y: midY + 1.6, t: -120, small: true });
                if (starHits) {
                    g.stars += starHits;
                    g.calmT = CALM_MS;
                    g.popups.push({ text: 'STAR x2 · CALM', y: midY - 1.6, t: -60, small: true, gold: true });
                    for (const y of full) for (let x = 0; x < COLS; x++) if (String(g.board[y][x]).length > 1) {
                        for (let i = 0; i < 14; i++) { const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 160; g.fx.push({ x: g.wellX + (x + 0.5) * g.cell, y: (y - HIDDEN + 0.5) * g.cell, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 0, max: 600 + Math.random() * 300, color: i % 2 ? '#ffd23d' : '#fff3a0' }); }
                    }
                }
                if (n === 4 || starHits) playSound('combo'); else sfx('clear');
                const lv = 1 + Math.floor(g.lines / 10);
                if (lv > g.level) { g.level = lv; g.banner = { text: `LEVEL ${lv}`, t: 0 }; setTimeout(() => playSound('boost', { haptic: false, shakeScreen: false }), 260); }
            }
            for (const y of full) for (let x = 0; x < COLS; x++) {
                if (Math.random() < 0.55) g.fx.push({ x: g.wellX + (x + 0.5) * g.cell, y: (y - HIDDEN + 0.5) * g.cell, vx: (Math.random() - 0.5) * 220, vy: -60 - Math.random() * 160, life: 0, max: 450 + Math.random() * 300, color: colorOf(g.board[y][x]) });
            }
        } else {
            g.combo = -1;
            spawnNext();
        }
        push();
    }
    function spawnNext() {
        g.canHold = true;
        g.pieces++;
        spawnType(takeNext(), !g.demo && g.pieces % STAR_EVERY === 0);
    }
    function spawnType(type, star) {
        const m = SHAPES[type].map(r => [...r]);
        if (star) {
            const cells = [];
            for (let r = 0; r < m.length; r++) for (let c = 0; c < m.length; c++) if (m[r][c]) cells.push([r, c]);
            const [sr, sc] = cells[Math.floor(Math.random() * cells.length)];
            m[sr][sc] = 2;
        }
        g.cur = { type, m, x: type === 'O' ? 4 : 3, y: type === 'I' ? HIDDEN - 1 : HIDDEN };
        g.dropAcc = 0; g.lockT = 0; g.lockResets = 0;
        if (collide(g.cur.m, g.cur.x, g.cur.y)) {
            g.cur.y -= 1;
            if (collide(g.cur.m, g.cur.x, g.cur.y)) { topOut(); return; }
        }
        if (g.demo) planDemo();
    }
    function finishClear() {
        const rows = new Set(g.clearing.rows);
        const kept = g.board.filter((_, y) => !rows.has(y));
        while (kept.length < ROWS) kept.unshift(Array(COLS).fill(0));
        g.board = kept;
        g.clearing = null;
        spawnNext();
    }
    function holdPiece() {
        if (!g.cur || !g.canHold || g.clearing) return;
        const t = g.cur.type;
        const hadStar = g.cur.m.some(row => row.includes(2));
        g.canHold = false;
        if (g.held) { const h = g.held, hs = g.heldStar; g.held = t; g.heldStar = hadStar; spawnType(h, hs); }
        else { g.held = t; g.heldStar = hadStar; spawnType(takeNext()); }
        sfx('pop');
        push();
    }
    function topOut() {
        g.cur = null;
        if (g.demo) { resetBoard(); return; }
        g.phase = 'dying'; g.deathT = 0; g.calmT = 0;
        if (g.score > g.best) { g.best = g.score; g.newBest = true; store.set(BEST_KEY, g.best); }
        reportGame(g.newBest ? 'best' : 'lose', { bonus: Math.min(90, g.lines * 2 + g.stars * 3) });
        playSound('lose', { shakeScreen: false });
        shake('soft');
        push();
    }

    function resetBoard() {
        g.board = emptyBoard(); g.held = null; g.heldStar = false; g.canHold = true; g.queue = []; g.bag = [];
        while (g.queue.length < 4) refill();
        g.clearing = null; g.combo = -1; g.slams = [];
        spawnNext();
    }
    function newGame(demo) {
        Object.assign(g, { demo, score: 0, level: 1, lines: 0, newBest: false, fx: [], popups: [], banner: null, deathT: 0, rep: { left: null, right: null, down: null }, pieces: 0, calmT: 0, stars: 0, kick: 0 });
        resetBoard();
    }

    // ── demo autopilot (start screen) ─────────────────────────
    function planDemo() {
        const p = g.cur;
        let best = null;
        let m = p.m;
        for (let rot = 0; rot < 4; rot++) {
            for (let x = -2; x < COLS; x++) {
                if (collide(m, x, p.y)) continue;
                let y = p.y;
                while (!collide(m, x, y + 1)) y++;
                const b = g.board.map(r => [...r]);
                for (let r = 0; r < m.length; r++) for (let c = 0; c < m.length; c++) if (m[r][c] && y + r >= 0) b[y + r][x + c] = 1;
                let lines = 0, holes = 0, agg = 0, bump = 0, prevH = -1;
                for (let yy = 0; yy < ROWS; yy++) if (b[yy].every(Boolean)) lines++;
                for (let cc = 0; cc < COLS; cc++) {
                    let h = 0, seen = false;
                    for (let yy = 0; yy < ROWS; yy++) { if (b[yy][cc]) { if (!seen) { h = ROWS - yy; seen = true; } } else if (seen) holes++; }
                    agg += h; if (prevH >= 0) bump += Math.abs(h - prevH); prevH = h;
                }
                const score = -0.51 * agg + 0.76 * lines - 0.36 * holes - 0.18 * bump + Math.random() * 0.05;
                if (!best || score > best.score) best = { score, rot, x };
            }
            m = rotCW(m);
        }
        g.plan = best ? { rot: best.rot, x: best.x } : null;
        g.planT = 0;
    }
    function demoStep() {
        const p = g.cur, pl = g.plan;
        if (!p || !pl) return;
        if (pl.rot > 0) { if (rotate(1)) pl.rot--; else pl.rot = 0; return; }
        if (p.x !== pl.x) { if (!tryMove(Math.sign(pl.x - p.x), 0)) pl.x = p.x; return; }
        tryMove(0, 1);
    }

    // ── held-button auto repeat ───────────────────────────────
    function press(action) {
        if (g.phase !== 'play' || g.demo) return;
        if (action === 'rotate' || action === 'rotateL') { if (g.cur && !g.clearing && rotate(action === 'rotate' ? 1 : -1)) sfx('step', { haptic: false }); return; }
        if (action === 'hard') { if (g.cur && !g.clearing) hardDrop(); return; }
        if (action === 'hold') { holdPiece(); return; }
        if (g.rep[action]) return;
        g.rep[action] = { t: 0, n: 0 };
        stepRepeat(action, true);
    }
    function release(action) { if (g.rep[action]) g.rep[action] = null; }
    function stepRepeat(action, first) {
        if (!g.cur || g.clearing) return;
        if (action === 'left' || action === 'right') {
            if (tryMove(action === 'left' ? -1 : 1, 0)) sfx('move', { haptic: first });
        } else if (action === 'down') {
            if (tryMove(0, 1)) { g.score += 1; g.dropAcc = 0; }
        }
    }

    // ── update / render ───────────────────────────────────────
    function update(dt) {
        const ph = g.phase;
        if (ph === 'play' || ph === 'start') {
            if (g.clearing) {
                g.clearing.t += dt;
                if (g.clearing.t >= 260) finishClear();
            } else if (g.cur) {
                for (const k of ['left', 'right', 'down']) {
                    const r = g.rep[k];
                    if (!r) continue;
                    r.t += dt;
                    const delay = k === 'down' ? 0 : 165, every = k === 'down' ? 38 : 48;
                    while (r.t >= delay + every * (r.n + 1)) { r.n++; stepRepeat(k, false); }
                }
                if (g.demo) {
                    g.planT += dt;
                    while (g.planT >= 70 && g.cur) { g.planT -= 70; demoStep(); }
                }
                if (g.calmT > 0) { g.calmT -= dt; if (g.calmT <= 0) { g.calmT = 0; push(); } }
                if (g.cur) {
                    const iv = g.demo ? 420 : GRAVITY[Math.min(g.level - 1, GRAVITY.length - 1)] * (g.calmT > 0 ? 1.7 : 1);
                    g.dropAcc += dt;
                    while (g.dropAcc >= iv) { g.dropAcc -= iv; if (!tryMove(0, 1)) { g.dropAcc = 0; break; } }
                    if (onGround()) {
                        g.lockT += dt;
                        if (g.lockT >= (g.demo ? 120 : 500)) lock(false);
                    } else g.lockT = 0;
                }
            }
            push();
        } else if (ph === 'dying') {
            g.deathT += dt;
            if (g.deathT >= 1200) { g.phase = 'over'; push(); }
        }
        if (ph !== 'pause') {
            const s = dt / 1000;
            for (const f of g.fx) { f.life += dt; f.x += f.vx * s; f.y += f.vy * s; f.vy += 520 * s; }
            g.fx = g.fx.filter(f => f.life < f.max);
            for (const q of g.popups) q.t += dt;
            g.popups = g.popups.filter(q => q.t < 1100);
            g.kick = Math.max(0, g.kick - dt / 140);
            for (const sl of g.slams) sl.t += dt;
            g.slams = g.slams.filter(sl => sl.t < 180);
            if (g.banner) { g.banner.t += dt; if (g.banner.t > 1500) g.banner = null; }
        }
    }

    function drawMini(type, box, dim, slotY, slotH) {
        if (!type) return;
        const m = SHAPES[type], ms = mini();
        let minR = 9, maxR = -1, minC = 9, maxC = -1;
        for (let r = 0; r < m.length; r++) for (let c = 0; c < m.length; c++) if (m[r][c]) { minR = Math.min(minR, r); maxR = Math.max(maxR, r); minC = Math.min(minC, c); maxC = Math.max(maxC, c); }
        const w = (maxC - minC + 1) * ms, h = (maxR - minR + 1) * ms;
        const ox = box.x + (box.w - w) / 2, oy = slotY + (slotH - h) / 2;
        const color = dim ? COLORS.X : COLORS[type];
        for (let r = minR; r <= maxR; r++) for (let c = minC; c <= maxC; c++) if (m[r][c]) block(color, ox + (c - minC) * ms, oy + (r - minR) * ms, ms);
    }

    function render() {
        const c = g.cell, wx = g.wellX;
        ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
        ctx.clearRect(0, 0, g.W, g.H);
        ctx.drawImage(g.bg, 0, 0, g.W, g.H);
        ctx.save();
        ctx.beginPath(); ctx.rect(wx, 0, COLS * c, 20 * c); ctx.clip();
        if (g.calmT > 0) {
            // star calm: soft gold wash over the well while gravity is slowed
            ctx.fillStyle = `rgba(255,210,61,${(0.05 * Math.min(1, g.calmT / 800)).toFixed(3)})`;
            ctx.fillRect(wx, 0, COLS * c, 20 * c);
        }
        ctx.translate(0, g.kick * g.kick * c * 0.18);
        const deadRows = g.phase === 'dying' || g.phase === 'over' ? Math.floor(Math.min(1, g.deathT / 1000) * 20) : 0;
        for (let y = HIDDEN; y < ROWS; y++) {
            const vy = y - HIDDEN;
            const grey = vy >= 20 - deadRows;
            for (let x = 0; x < COLS; x++) {
                const v = g.board[y][x];
                if (v) {
                    block(grey ? COLORS.X : colorOf(v), wx + x * c, vy * c, c);
                    if (v.length > 1 && !grey) starAt(wx + x * c, vy * c, 1 + 0.08 * Math.sin(performance.now() / 260 + x));
                }
            }
        }
        // hard drop slam streaks
        for (const sl of g.slams) {
            const a = 1 - sl.t / 180;
            for (let r = 0; r < sl.m.length; r++) for (let cc = 0; cc < sl.m.length; cc++) {
                if (!sl.m[r][cc]) continue;
                const top = (sl.y0 + r - HIDDEN) * c, bot = (sl.y1 + r - HIDDEN) * c;
                if (bot - top < 1) continue;
                ctx.globalAlpha = a;
                ctx.drawImage(g.streak, wx + (sl.x + cc) * c + c * 0.2, top, c * 0.6, bot - top);
                ctx.globalAlpha = 1;
            }
        }
        const p = g.cur;
        if (p && (g.phase === 'play' || g.phase === 'start' || g.phase === 'pause')) {
            const gy = ghostY();
            const col = COLORS[p.type];
            ctx.strokeStyle = col; ctx.lineWidth = 1.5;
            ctx.fillStyle = col.replace(/^#(..)(..)(..)$/, (_, r, gg, b) => `rgba(${parseInt(r, 16)},${parseInt(gg, 16)},${parseInt(b, 16)},0.12)`);
            for (let r = 0; r < p.m.length; r++) for (let cc = 0; cc < p.m.length; cc++) {
                if (!p.m[r][cc] || gy + r < HIDDEN) continue;
                const X = wx + (p.x + cc) * c, Y = (gy + r - HIDDEN) * c;
                ctx.fillRect(X + 1.5, Y + 1.5, c - 3, c - 3);
                ctx.strokeRect(X + 2, Y + 2, c - 4, c - 4);
            }
            const fall = !g.demo && GRAVITY[Math.min(g.level - 1, GRAVITY.length - 1)] >= 200 && !onGround() ? Math.min(1, g.dropAcc / GRAVITY[Math.min(g.level - 1, GRAVITY.length - 1)]) * 0.25 : 0;
            for (let r = 0; r < p.m.length; r++) for (let cc = 0; cc < p.m.length; cc++) {
                if (!p.m[r][cc] || p.y + r < HIDDEN) continue;
                block(col, wx + (p.x + cc) * c, (p.y + r - HIDDEN + fall) * c, c);
                if (p.m[r][cc] === 2) starAt(wx + (p.x + cc) * c, (p.y + r - HIDDEN + fall) * c, 1 + 0.12 * Math.sin(performance.now() / 160));
            }
            // lock-delay hint: piece edges brighten softly while it settles
            if (onGround() && !g.demo) {
                ctx.fillStyle = `rgba(255,255,255,${(Math.min(1, g.lockT / 500) * 0.25).toFixed(3)})`;
                for (let r = 0; r < p.m.length; r++) for (let cc = 0; cc < p.m.length; cc++) if (p.m[r][cc] && p.y + r >= HIDDEN) ctx.fillRect(wx + (p.x + cc) * c + 1, (p.y + r - HIDDEN) * c + 1, c - 2, c - 2);
            }
        }
        if (g.clearing) {
            const k = Math.min(1, g.clearing.t / 260);
            for (const y of g.clearing.rows) {
                const vy = (y - HIDDEN) * c;
                ctx.fillStyle = `rgba(255,255,255,${(0.25 + 0.6 * Math.sin(Math.PI * Math.min(1, k * 1.2) / 2)).toFixed(3)})`;
                ctx.fillRect(wx, vy + c * 0.3 * k, COLS * c, c * (1 - k * 0.6));
            }
        }
        ctx.restore();

        for (const f of g.fx) {
            ctx.globalAlpha = 1 - f.life / f.max;
            ctx.fillStyle = f.color;
            const sz = Math.max(2, c * 0.2);
            ctx.fillRect(f.x - sz / 2, f.y - sz / 2, sz, sz);
        }
        ctx.globalAlpha = 1;

        // hold + next
        const hb = holdBox();
        drawMini(g.held, hb, !g.canHold, hb.y, hb.h);
        if (g.held && g.heldStar) starAt(hb.x + hb.w - c * 0.95, hb.y + c * 0.05, 0.7);
        const nb = nextBox();
        const slot = nb.h / 3;
        for (let i = 0; i < 3; i++) {
            ctx.globalAlpha = i === 0 ? 1 : 0.72;
            drawMini(g.queue[i], nb, false, nb.y + i * slot, slot);
        }
        ctx.globalAlpha = 1;
        if (!g.demo) {
            ctx.font = `800 ${Math.max(8, Math.round(c * 0.42))}px ui-monospace, Menlo, monospace`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            const sx = nb.x + nb.w / 2;
            let yy = nb.y + nb.h + c * 0.9;
            for (const [lab, val] of [['LINES', g.lines], ['LEVEL', g.level]]) {
                if (yy + c > g.H) break;
                ctx.fillStyle = 'rgba(200,220,255,0.55)'; ctx.fillText(lab, sx, yy);
                ctx.fillStyle = '#e6f4ff'; ctx.font = `900 ${Math.max(9, Math.round(c * 0.62))}px ui-monospace, Menlo, monospace`;
                ctx.fillText(String(val), sx, yy + c * 0.62);
                ctx.font = `800 ${Math.max(8, Math.round(c * 0.42))}px ui-monospace, Menlo, monospace`;
                yy += c * 1.7;
            }
        }

        // popups + banner
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const cx = wx + COLS * c / 2;
        for (const q of g.popups) {
            if (q.t < 0) continue;
            const k = q.t / 1100;
            ctx.globalAlpha = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
            const y = (q.y + 0.5) * c - k * c * 1.2;
            const pop = k < 0.1 ? 0.6 + (k / 0.1) * 0.55 : k < 0.2 ? 1.15 - ((k - 0.1) / 0.1) * 0.15 : 1;
            ctx.font = `900 ${Math.round(c * (q.big ? 1.25 : q.small ? 0.6 : 0.85) * pop)}px ui-monospace, Menlo, monospace`;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = q.big || q.gold ? 'rgba(255,224,61,0.3)' : 'rgba(61,242,255,0.3)'; ctx.lineWidth = c * 0.5; ctx.strokeText(q.text, cx, y);
            ctx.strokeStyle = 'rgba(5,8,24,0.9)'; ctx.lineWidth = c * 0.18; ctx.strokeText(q.text, cx, y);
            ctx.fillStyle = q.big ? '#fff3b0' : q.gold ? '#ffd23d' : '#ffffff';
            ctx.fillText(q.text, cx, y);
            if (q.sub) { ctx.font = `800 ${Math.round(c * 0.6)}px ui-monospace, Menlo, monospace`; ctx.fillStyle = '#9ef8ff'; ctx.fillText(q.sub, cx, y + c * 0.9); }
        }
        ctx.globalAlpha = 1;
        if (g.banner) {
            const bt = g.banner.t;
            ctx.globalAlpha = bt < 200 ? bt / 200 : bt > 1150 ? Math.max(0, 1 - (bt - 1150) / 350) : 1;
            const by = 20 * c * 0.33 - Math.min(1, bt / 300) * c * 0.3;
            ctx.font = `900 ${Math.round(c * 1.2)}px ui-monospace, Menlo, monospace`;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = 'rgba(194,92,255,0.35)'; ctx.lineWidth = c * 0.6; ctx.strokeText(g.banner.text, cx, by, cx * 2 - 10);
            ctx.strokeStyle = 'rgba(5,8,24,0.9)'; ctx.lineWidth = c * 0.2; ctx.strokeText(g.banner.text, cx, by, cx * 2 - 10);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(g.banner.text, cx, by, cx * 2 - 10);
            ctx.globalAlpha = 1;
        }
    }

    function frame(t) {
        raf = requestAnimationFrame(frame);
        const dt = last ? Math.min(50, t - last) : 16;
        last = t;
        if (g.phase === 'pause' && !g.dirty) return;
        g.dirty = false;
        update(dt);
        render();
    }

    const api = {
        resize(aw, ah) {
            if (Math.abs(aw - g.availW) < 1 && Math.abs(ah - g.availH) < 1 && g.bg) return;
            g.availW = aw; g.availH = ah;
            fit();
        },
        start() {
            newGame(false);
            g.phase = 'play';
            last = 0;
            playSound('join', { haptic: false });
            push();
        },
        pause() { if (g.phase === 'play') { g.phase = 'pause'; g.rep = { left: null, right: null, down: null }; g.dirty = true; push(); } },
        resume() { if (g.phase === 'pause') { g.phase = 'play'; last = 0; push(); } },
        togglePause() { if (g.phase === 'pause') api.resume(); else api.pause(); },
        press, release,
        key(e, down) {
            const k = e.key;
            const rep = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down' }[k];
            if (rep) { e.preventDefault(); if (down) { if (!e.repeat) press(rep); } else release(rep); return; }
            if (!down || e.repeat) return;
            if (k === 'ArrowUp' || k === 'x' || k === 'X') { e.preventDefault(); press('rotate'); }
            else if (k === 'z' || k === 'Z') press('rotateL');
            else if (k === ' ') { e.preventDefault(); if (g.phase === 'play') press('hard'); else if (g.phase === 'start' || g.phase === 'over') api.start(); }
            else if (k === 'c' || k === 'C' || k === 'Shift') press('hold');
            else if (k === 'p' || k === 'Escape') api.togglePause();
            else if (k === 'Enter' && (g.phase === 'start' || g.phase === 'over')) api.start();
        },
        // swipe / tap on the well
        pointerDown(e) {
            if (e.target.closest?.('button')) return;
            touch = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t: performance.now(), mode: null, applied: 0, soft: 0 };
        },
        pointerMove(e) {
            if (!touch || touch.id !== e.pointerId || g.phase !== 'play') return;
            const dx = e.clientX - touch.x0, dy = e.clientY - touch.y0;
            if (!touch.mode && Math.max(Math.abs(dx), Math.abs(dy)) > 12) touch.mode = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
            if (touch.mode === 'h') {
                const steps = Math.trunc(dx / Math.max(14, g.cell * 0.9));
                while (touch.applied !== steps && g.cur && !g.clearing) {
                    const d = Math.sign(steps - touch.applied);
                    if (!tryMove(d, 0)) { touch.applied = steps; break; }
                    touch.applied += d;
                    sfx('move', { haptic: false });
                }
            }
        },
        pointerUp(e) {
            if (!touch || (e && touch.id !== e.pointerId)) return;
            const tc = touch; touch = null;
            if (g.phase !== 'play' || !e) return;
            const dx = e.clientX - tc.x0, dy = e.clientY - tc.y0, dtm = performance.now() - tc.t;
            if (!tc.mode && dtm < 300 && Math.hypot(dx, dy) < 12) {
                const rect = canvas.getBoundingClientRect();
                const lx = (e.clientX - rect.left) * (g.W / rect.width), ly = (e.clientY - rect.top) * (g.H / rect.height);
                const hb = holdBox();
                if (lx >= hb.x && lx <= hb.x + hb.w && ly >= hb.y - g.cell && ly <= hb.y + hb.h) press('hold');
                else press('rotate');
            } else if (tc.mode === 'v') {
                if (dy > 40) press('hard');
                else if (dy < -40) press('hold');
            }
        },
        destroy() { cancelAnimationFrame(raf); },
    };

    fit();
    newGame(true);
    push();
    raf = requestAnimationFrame(frame);
    return api;
}

function HudTile({ label, value, gold }) {
    return (
        <div className="flex-1 min-w-0 rounded-xl px-2.5 py-1.5 bg-black/40 border border-cyan-300/20" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,.07)' }}>
            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/50 leading-none">{label}</div>
            <motion.div key={value} initial={{ scale: 1.22 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                className={`origin-left font-mono font-black text-[18px] leading-tight tabular-nums truncate ${gold ? 'text-amber-300' : 'text-cyan-200'}`}
                style={{ textShadow: gold ? '0 0 12px rgba(255,210,61,0.6)' : '0 0 12px rgba(61,242,255,0.55)' }}>{value}</motion.div>
        </div>
    );
}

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

const CTA = 'rounded-2xl font-display text-lg font-black text-[#061433] bg-gradient-to-b from-[#b9fbff] to-[#3df2ff] shadow-[0_4px_0_#1e6b8a] active:translate-y-[2px] active:shadow-[0_2px_0_#1e6b8a] flex items-center justify-center gap-1.5';

function EndCard({ open, score, best, newBest, stats, onHome, onAgain }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="end" className="fixed inset-0 z-[80] grid place-items-center px-6 bg-[#03040c]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.8, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                        className="w-full max-w-[320px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(180deg,#7af6ff,#4d84ff 50%,#c25cff)' }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-6 text-center" style={{ background: 'linear-gradient(180deg,#1b2a6b,#0a0d26)' }}>
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(61,242,255,0.22), transparent)' }} />
                            {newBest ? (
                                <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                    className="relative mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                    <Crown size={13} /> NEW BEST
                                </motion.div>
                            ) : <div className="relative text-[11px] font-black tracking-[0.35em] text-cyan-200/70">STACKED OUT</div>}
                            <div className="relative mt-2 font-display text-6xl font-black tabular-nums leading-none text-white" style={{ textShadow: '0 4px 0 rgba(0,0,0,.35), 0 0 24px rgba(61,242,255,.4)' }}><CountUp value={score} /></div>
                            <div className="relative mt-3 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {best.toLocaleString('en-IN')}</div>
                            <div className="relative mt-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0,1fr))` }}>
                                {stats.map(([k, v]) => (
                                    <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                        <div className="text-[10px] font-black tracking-[0.18em] text-white/50">{k}</div>
                                        <div className="font-mono text-base font-black text-cyan-200">{v}</div>
                                    </div>
                                ))}
                            </div>
                            <div className="relative mt-5 flex gap-2">
                                <button onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><HomeIcon size={17} /> Home</button>
                                <button onClick={onAgain} className={`flex-[1.5] min-h-[48px] ${CTA}`}><RotateCcw size={18} /> Play again</button>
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
        ['Tap the well to rotate', 'swipe ← → to move · swipe ↓ to drop · swipe ↑ to hold'],
        ['Fill a row to clear it', 'clear several at once and in a row for big combos'],
        ['Star blocks', 'clear a line with a star: double points and gravity calms down for 8s'],
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="howto" className="fixed inset-0 z-[85] grid place-items-center px-6 bg-[#03040c]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        className="w-full max-w-[320px] rounded-[24px] p-[2px]" style={{ background: 'linear-gradient(160deg,#7af6ff,#2a3a8a 50%,#c25cff)' }}>
                        <div className="rounded-[22px] px-5 py-5" style={{ background: 'linear-gradient(180deg,#1b2a6b,#0a0d26)' }}>
                            <div className="text-[11px] font-black tracking-[0.35em] text-cyan-300/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display text-2xl font-extrabold text-center">Block Drop</div>
                            <div className="mt-4 space-y-2.5">
                                {lines.map(([a, b], i) => (
                                    <div key={a} className="flex items-start gap-3">
                                        <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#061433]" style={{ background: i === 2 ? 'linear-gradient(180deg,#fff3a0,#ffb21d)' : 'linear-gradient(180deg,#b9fbff,#3df2ff)' }}>{i === 2 ? <Star size={14} fill="currentColor" /> : i + 1}</span>
                                        <div className="min-w-0">
                                            <div className="font-bold text-[14px] leading-tight">{a}</div>
                                            <div className="text-[12px] text-white/60 leading-snug">{b}</div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <button onClick={onPlay} className={`mt-5 w-full min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> Play</button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

const CONTROLS = [
    { id: 'hold', label: 'Hold', Icon: Archive, tone: 'violet' },
    { id: 'rotate', label: 'Rotate', Icon: RotateCw, tone: 'cyan' },
    { id: 'hard', label: 'Drop', Icon: ArrowDownToLine, tone: 'pink' },
    { id: 'left', label: 'Left', Icon: ChevronLeft, tone: 'cyan', hold: true },
    { id: 'down', label: 'Soft', Icon: ChevronDown, tone: 'violet', hold: true },
    { id: 'right', label: 'Right', Icon: ChevronRight, tone: 'cyan', hold: true },
];
const TONES = {
    cyan: { border: 'rgba(61,242,255,0.45)', glow: 'rgba(61,242,255,0.22)', text: '#bff9ff' },
    violet: { border: 'rgba(194,92,255,0.5)', glow: 'rgba(194,92,255,0.22)', text: '#ead2ff' },
    pink: { border: 'rgba(255,61,110,0.55)', glow: 'rgba(255,61,110,0.25)', text: '#ffd0dc' },
};

export default function BlockDrop() {
    const navigate = useNavigate();
    const canvasRef = useRef(null);
    const slotRef = useRef(null);
    const engRef = useRef(null);
    const [ui, setUi] = useState(() => ({ phase: 'start', score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, level: 1, lines: 0, newBest: false, canHold: true, stars: 0, calm: false }));
    const [howto, setHowto] = useState(() => store.get(SEEN_KEY, '0') !== '1');
    const howtoRef = useRef(howto);
    useEffect(() => { howtoRef.current = howto; }, [howto]);

    useEffect(() => {
        const eng = createDropEngine(canvasRef.current, setUi);
        engRef.current = eng;
        const onVis = () => { if (document.hidden) eng.pause(); };
        // the how-to card is open: keys must not play the game behind it
        const onDown = (e) => { if (!howtoRef.current) eng.key(e, true); };
        const onUp = (e) => eng.key(e, false);
        const ro = new ResizeObserver(() => { const s = slotRef.current; if (s) eng.resize(s.clientWidth, s.clientHeight); });
        if (slotRef.current) ro.observe(slotRef.current);
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('blur', onVis);
        window.addEventListener('keydown', onDown);
        window.addEventListener('keyup', onUp);
        return () => {
            ro.disconnect();
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('blur', onVis);
            window.removeEventListener('keydown', onDown);
            window.removeEventListener('keyup', onUp);
            eng.destroy();
            engRef.current = null;
        };
    }, []);

    const eng = () => engRef.current;
    const canPause = ui.phase === 'play' || ui.phase === 'pause';
    const btnSub = 'flex-1 min-h-[44px] py-2 rounded-xl bg-white/10 border border-white/15 font-bold text-xs flex items-center justify-center gap-1 active:scale-95';
    const openHelp = () => { eng()?.pause(); setHowto(true); };
    const playFromHelp = () => {
        store.set(SEEN_KEY, '1');
        setHowto(false);
        const e = eng();
        if (!e) return;
        if (ui.phase === 'pause') e.resume(); else if (ui.phase === 'start' || ui.phase === 'over') e.start();
    };

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden select-none text-white bg-[radial-gradient(ellipse_at_top,#1b2a6b_0%,#0d1238_50%,#05060f_100%)]" style={{ touchAction: 'none' }}>
            <style>{`
                .bd-scan { background: repeating-linear-gradient(0deg, rgba(0,0,0,0.18) 0px, rgba(0,0,0,0.18) 1px, transparent 1px, transparent 3px); }
                @keyframes bd-led { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
                .bd-led { animation: bd-led 2.4s ease-in-out infinite; }
                .bd-btn { background: linear-gradient(180deg, rgba(255,255,255,0.12), rgba(255,255,255,0.03)); }
                .bd-orb { position: absolute; border-radius: 9999px; will-change: transform; pointer-events: none; }
                @keyframes bd-drift1 { from { transform: translate3d(-6vw, -3vh, 0) scale(1); } to { transform: translate3d(8vw, 5vh, 0) scale(1.12); } }
                @keyframes bd-drift2 { from { transform: translate3d(6vw, 4vh, 0) scale(1.08); } to { transform: translate3d(-7vw, -5vh, 0) scale(0.95); } }
                .bd-orb1 { width: 90vmax; height: 90vmax; left: -45vmax; top: -42vmax; background: radial-gradient(closest-side, rgba(61,242,255,0.13), transparent); animation: bd-drift1 18s ease-in-out infinite alternate; }
                .bd-orb2 { width: 80vmax; height: 80vmax; right: -45vmax; bottom: -40vmax; background: radial-gradient(closest-side, rgba(194,92,255,0.13), transparent); animation: bd-drift2 22s ease-in-out infinite alternate; }
                @keyframes bd-calm { 0%,100% { opacity: .7; } 50% { opacity: 1; } }
                .bd-calm { animation: bd-calm 1.2s ease-in-out infinite; }
            `}</style>
            <div className="bd-orb bd-orb1" />
            <div className="bd-orb bd-orb2" />

            <header className="relative shrink-0 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight truncate">Block Drop</div>
                    <div className="text-[10px] font-mono uppercase tracking-[0.25em] text-cyan-300/70">{ui.calm ? <span className="bd-calm text-amber-300">★ Star calm</span> : 'Retro · Offline'}</div>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button onClick={() => eng()?.togglePause()} disabled={!canPause}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30" aria-label={ui.phase === 'pause' ? 'Resume' : 'Pause'}>
                    {ui.phase === 'pause' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            <div className="relative shrink-0 flex gap-1.5 px-3 pb-2">
                <HudTile label="Score" value={ui.score} />
                <HudTile label="Best" value={ui.best} />
                <HudTile label="Stars" value={`★ ${ui.stars}`} gold />
            </div>

            <div className="relative flex-1 min-h-0 w-full flex flex-col items-center gap-2 px-3 pb-[max(env(safe-area-inset-bottom),10px)]">
                <div className="flex-1 min-h-0 w-full max-w-[440px] rounded-[24px] p-[3px]"
                    style={{ background: ui.calm ? 'linear-gradient(160deg,#fff3a0 0%,#7a5a1a 30%,#0c1030 70%,#ffd23d 100%)' : 'linear-gradient(160deg,#7af6ff 0%,#2a3a8a 30%,#0c1030 70%,#c25cff 100%)', boxShadow: '0 18px 40px -14px rgba(0,0,0,.8), 0 0 30px rgba(61,242,255,.14)' }}>
                    <div className="h-full rounded-[21px] flex flex-col px-[6px] pt-[6px] pb-[7px]" style={{ background: 'linear-gradient(180deg,#151b3d,#0a0d22)' }}>
                        <div className="shrink-0 h-[16px] flex items-center justify-between px-2 mb-[4px]">
                            <div className="flex items-center gap-1.5">
                                <span className="bd-led w-2 h-2 rounded-full bg-cyan-300 shadow-[0_0_8px_#67e8f9]" />
                                <span className="text-[10px] font-mono font-bold tracking-[0.3em] text-white/40">SV·RETRO</span>
                            </div>
                            <div className="flex gap-[3px]">{[0, 1, 2, 3].map(i => <span key={i} className="w-[14px] h-[3px] rounded-full bg-white/10" />)}</div>
                        </div>
                        <div className="flex-1 min-h-0 rounded-[14px] bg-[#03040c] p-1" style={{ boxShadow: 'inset 0 0 18px rgba(0,0,0,.9), inset 0 0 0 1px rgba(255,255,255,.06)' }}>
                            <div ref={slotRef} className="relative h-full w-full"
                                onPointerDown={(e) => eng()?.pointerDown(e)} onPointerMove={(e) => eng()?.pointerMove(e)}
                                onPointerUp={(e) => eng()?.pointerUp(e)} onPointerCancel={() => eng()?.pointerUp()}>
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <div className="relative">
                                        <canvas ref={canvasRef} className="block touch-none select-none" />
                                        <div className="absolute inset-0 pointer-events-none bd-scan" />
                                        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 60%, rgba(0,0,0,0.45) 100%), linear-gradient(160deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 30%)' }} />
                                        <AnimatePresence>
                                            {(ui.phase === 'start' || ui.phase === 'pause') && (
                                                <motion.div key={ui.phase} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                                                    className="absolute inset-0 overflow-y-auto no-scrollbar flex p-2 bg-black/50">
                                                    <motion.div initial={{ scale: 0.9, y: 10 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                                                        className="m-auto w-full max-w-[240px] p-3.5 text-center rounded-2xl bg-[#0b1030]/92 border border-cyan-300/30 shadow-[0_0_30px_rgba(61,242,255,0.22)]">
                                                        {ui.phase === 'start' && (<>
                                                            <div className="font-mono font-black uppercase text-[26px] leading-none tracking-[0.08em] text-transparent bg-clip-text bg-gradient-to-b from-white via-cyan-200 to-violet-400">Block<br />Drop</div>
                                                            <div className="text-[10px] font-mono font-bold uppercase tracking-[0.3em] mt-1.5 text-white/50">Catch the stars</div>
                                                            <div className="mt-2 font-mono text-xs font-bold text-amber-200/90 flex items-center justify-center gap-1"><Crown size={13} /> BEST {ui.best}</div>
                                                            <button onClick={() => eng()?.start()} className={`mt-3 w-full min-h-[46px] ${CTA}`}><Play size={15} fill="currentColor" />Play</button>
                                                        </>)}
                                                        {ui.phase === 'pause' && (<>
                                                            <div className="font-mono font-black text-[22px] uppercase tracking-[0.15em] text-cyan-200">Paused</div>
                                                            <div className="font-mono text-[11px] font-bold mt-0.5 text-white/60">SCORE {ui.score} · LINES {ui.lines}</div>
                                                            <button onClick={() => eng()?.resume()} className={`mt-2.5 w-full min-h-[46px] ${CTA}`}><Play size={15} fill="currentColor" />Resume</button>
                                                            <div className="mt-2 flex gap-1.5">
                                                                <button onClick={() => eng()?.start()} className={btnSub}><RotateCcw size={13} />Restart</button>
                                                                <button onClick={() => navigate('/')} className={btnSub}><HomeIcon size={13} />Home</button>
                                                            </div>
                                                        </>)}
                                                    </motion.div>
                                                </motion.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="shrink-0 w-full max-w-[440px] grid grid-cols-3 gap-2">
                    {CONTROLS.map((ctl) => {
                        const { id, label, Icon, tone, hold } = ctl;
                        const T = TONES[tone];
                        const dim = id === 'hold' && !ui.canHold && ui.phase === 'play';
                        return (
                            <button key={id} data-fx="off" aria-label={label}
                                onPointerDown={(e) => { e.preventDefault(); eng()?.press(id); }}
                                onPointerUp={hold ? () => eng()?.release(id) : undefined}
                                onPointerLeave={hold ? () => eng()?.release(id) : undefined}
                                onPointerCancel={hold ? () => eng()?.release(id) : undefined}
                                onContextMenu={(e) => e.preventDefault()}
                                className={`bd-btn h-[52px] rounded-2xl border flex flex-col items-center justify-center gap-0.5 active:scale-[0.93] transition-transform ${dim ? 'opacity-40' : ''}`}
                                style={{ borderColor: T.border, color: T.text, boxShadow: `inset 0 1px 0 rgba(255,255,255,.14), 0 0 14px ${T.glow}` }}>
                                <Icon size={id === 'left' || id === 'right' ? 26 : 21} strokeWidth={2.6} />
                                <span className="text-[10px] font-mono font-bold uppercase tracking-wider opacity-75 leading-none">{label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <EndCard open={ui.phase === 'over' && !howto} score={ui.score} best={ui.best} newBest={ui.newBest}
                stats={[['LINES', ui.lines], ['LEVEL', ui.level], ['STARS', ui.stars]]}
                onHome={() => navigate('/')} onAgain={() => eng()?.start()} />
            <HowTo open={howto} onPlay={playFromHelp} />
        </div>
    );
}
