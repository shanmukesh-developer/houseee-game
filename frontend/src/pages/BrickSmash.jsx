import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home as HomeIcon, Heart, Crown, HelpCircle, Flame } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Brick Smash ─────────────────────────────────────────────────
// Plain engine object on a 320×480 world, scaled to the phone. React only
// renders the chrome, HUD and menus.

const BEST_KEY = 'sv_bricks_best';
const SEEN_KEY = 'sv_seen_bricksmash';
const COMET_AT = 6;      // bricks in one flight (no paddle touch) to ignite the comet
const COMET_MS = 4500;
const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* storage blocked */ } },
};

const WW = 320, WH = 480, WALL = 5;
const PADDLE_Y = 446, PADDLE_H = 10, PW = 58, PW_WIDE = 92, R = 4.5;
const BW = 30, BH = 14, BX0 = 10, BY0 = 60;
const ROW_COLORS = ['#ff3d7f', '#ff8a3d', '#ffd23d', '#3dff8a', '#3dd8ff', '#7a6cff', '#ff4df0', '#3dffd8'];
const CAPS = {
    wide: { color: '#3d9bff', letter: 'W', label: 'WIDE' },
    multi: { color: '#ff4df0', letter: 'M', label: 'MULTI' },
    slow: { color: '#3dff8a', letter: 'S', label: 'SLOW' },
    laser: { color: '#ff4d4d', letter: 'L', label: 'LASER' },
    life: { color: '#ffd23d', letter: '+', label: '+1 LIFE' },
};
// '.' empty · 1-3 hits · '#' steel (unbreakable)
const LEVELS = [
    { name: 'Warm-up', rows: ['..........', '1111111111', '1111111111', '1111111111', '1111111111', '1111111111'] },
    { name: 'Pyramid', rows: ['....22....', '...2112...', '..211112..', '.21111112.', '2111111112', '1111111111'] },
    { name: 'Fortress', rows: ['#........#', '#.222222.#', '#.211112.#', '#.211112.#', '#.222222.#', '#........#', '1111..1111'] },
    { name: 'Diamond', rows: ['....33....', '...3223...', '..321123..', '.32111123.', '..321123..', '...3223...', '....33....'] },
    { name: 'Stripes', rows: ['2222222222', '..........', '#1#1##1#1#', '..........', '3333333333', '1111111111'] },
    { name: 'Invader', rows: ['..2....2..', '...2..2...', '..222222..', '.22.22.22.', '2222222222', '2.222222.2', '2.2....2.2', '...22.22..'] },
    { name: 'Chevron', rows: ['1........1', '21......12', '321....123', '#321..123#', '.#321123#.', '..#3223#..', '...#33#...'] },
    { name: 'Vault', rows: ['3333333333', '3........3', '3.#2222#.3', '3.#2112#.3', '3.#2222#.3', '3........3', '2222..2222'] },
];

const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, k) => { const A = hexRgb(a), B = hexRgb(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function rr(x, X, Y, w, h, r) {
    const q = Math.min(r, w / 2, h / 2);
    x.beginPath();
    x.moveTo(X + q, Y); x.lineTo(X + w - q, Y); x.arcTo(X + w, Y, X + w, Y + q, q);
    x.lineTo(X + w, Y + h - q); x.arcTo(X + w, Y + h, X + w - q, Y + h, q);
    x.lineTo(X + q, Y + h); x.arcTo(X, Y + h, X, Y + h - q, q);
    x.lineTo(X, Y + q); x.arcTo(X, Y, X + q, Y, q); x.closePath();
}

function createBrickEngine(canvas, emit) {
    const ctx = canvas.getContext('2d');
    const g = {
        phase: 'start', demo: true, level: 1, lives: 3, score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, newBest: false,
        bricks: [], balls: [], caps: [], bolts: [], fx: [], popups: [], banner: null,
        paddle: { x: WW / 2, w: PW, bump: 0 }, timers: { wide: 0, slow: 0, laser: 0, comet: 0 }, laserCd: 0, combo: 0,
        clearT: 0, stuckT: 0, s: 1, dpr: 1, cssW: WW, cssH: WH, keys: { l: false, r: false },
        broken: 0, bestCombo: 0, comets: 0, spr: null, gridT: 0,
        bg: null, layer: null, layerDirty: true, dirty: true, sndT: 0, availW: 300, availH: 450,
    };
    let raf = 0, last = 0, lastKey = '', drag = null;

    function push() {
        const ui = {
            phase: g.phase, score: g.demo ? 0 : g.score, best: Math.max(g.best, g.demo ? 0 : g.score), level: g.demo ? 1 : g.level, lives: g.demo ? 3 : g.lives, newBest: g.newBest,
            broken: g.broken, bestCombo: g.bestCombo, comets: g.comets,
        };
        const key = Object.values(ui).join('|');
        if (key !== lastKey) { lastKey = key; emit(ui); }
    }

    // ── sizing / cached layers ────────────────────────────────
    function fit() {
        const s = Math.max(0.4, Math.min(g.availW / WW, g.availH / WH));
        g.s = s; g.cssW = Math.floor(WW * s); g.cssH = Math.floor(WH * s);
        g.dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(g.cssW * g.dpr); canvas.height = Math.round(g.cssH * g.dpr);
        canvas.style.width = g.cssW + 'px'; canvas.style.height = g.cssH + 'px';
        g.bg = makeLayer(); drawBg(g.bg.getContext('2d'));
        buildSprites();
        g.layer = makeLayer(); g.layerDirty = true; g.dirty = true;
    }
    function makeLayer() {
        const c = document.createElement('canvas');
        c.width = canvas.width; c.height = canvas.height;
        return c;
    }
    const worldT = (x) => x.setTransform(g.dpr * g.s, 0, 0, g.dpr * g.s, 0, 0);

    // glows, capsules and the ball are painted once per size, then blitted (no shadowBlur per frame)
    function sprite(w, h, paint) {
        const k = g.dpr * g.s;
        const cv = document.createElement('canvas');
        cv.width = Math.max(2, Math.ceil(w * k)); cv.height = Math.max(2, Math.ceil(h * k));
        const x = cv.getContext('2d');
        x.scale(k, k);
        paint(x, w, h);
        return { cv, w, h };
    }
    const glow = (rgb, a) => (x, w, h) => {
        const rg = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        rg.addColorStop(0, `rgba(${rgb},${a})`); rg.addColorStop(0.45, `rgba(${rgb},${a * 0.35})`); rg.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = rg; x.fillRect(0, 0, w, h);
    };
    function buildSprites() {
        const ball = (core) => (x, w) => {
            const m = w / 2;
            const rg = x.createRadialGradient(m - 1.2, m - 1.4, 0.2, m, m, R);
            rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.55, '#ffffff'); rg.addColorStop(1, core);
            x.fillStyle = rg; x.beginPath(); x.arc(m, m, R, 0, Math.PI * 2); x.fill();
        };
        const caps = {};
        for (const [k, C] of Object.entries(CAPS)) {
            caps[k] = sprite(34, 21, (x) => {
                const w = 24, h = 11, X = 5, Y = 5;
                x.shadowColor = C.color; x.shadowBlur = 8;
                const cg = x.createLinearGradient(0, Y, 0, Y + h);
                cg.addColorStop(0, mix(C.color, '#ffffff', 0.5)); cg.addColorStop(0.5, C.color); cg.addColorStop(1, mix(C.color, '#000000', 0.35));
                x.fillStyle = cg; rr(x, X, Y, w, h, 5.5); x.fill();
                x.shadowBlur = 0;
                x.fillStyle = 'rgba(255,255,255,0.55)'; rr(x, X + 3, Y + 1.5, w - 6, 2.5, 1.2); x.fill();
            });
        }
        g.spr = {
            glowPink: sprite(30, 30, glow('255,110,240', 0.75)),
            glowGreen: sprite(30, 30, glow('61,255,138', 0.75)),
            glowFire: sprite(40, 40, glow('255,150,40', 0.9)),
            glowCyan: sprite(120, 30, glow('61,216,255', 0.5)),
            ballPink: sprite(R * 2 + 2, R * 2 + 2, ball('#ffc2f6')),
            ballGreen: sprite(R * 2 + 2, R * 2 + 2, ball('#9dffc4')),
            ballFire: sprite(R * 2 + 2, R * 2 + 2, ball('#ffb347')),
            caps,
            paddle: sprite(120, PADDLE_H, (x, w, h) => {
                const pg = x.createLinearGradient(0, 0, 0, h);
                pg.addColorStop(0, '#c8fbff'); pg.addColorStop(0.45, '#3dd8ff'); pg.addColorStop(1, '#126b8f');
                x.fillStyle = pg; rr(x, 0, 0, w, h, 5); x.fill();
            }),
        };
    }
    const blitC = (sp, cx, cy, w = sp.w, h = sp.h) => ctx.drawImage(sp.cv, cx - w / 2, cy - h / 2, w, h);

    function drawBg(x) {
        worldT(x);
        const lg = x.createLinearGradient(0, 0, 0, WH);
        lg.addColorStop(0, '#12052a'); lg.addColorStop(0.6, '#1d0838'); lg.addColorStop(1, '#2a0a3e');
        x.fillStyle = lg; x.fillRect(0, 0, WW, WH);
        // synth horizon (the moving grid lines are drawn live in render)
        x.save();
        x.strokeStyle = 'rgba(255,77,240,0.10)'; x.lineWidth = 1;
        const hy = 300;
        for (let i = -8; i <= 8; i++) { x.beginPath(); x.moveTo(WW / 2 + i * 8, hy); x.lineTo(WW / 2 + i * 60, WH); x.stroke(); }
        const sun = x.createRadialGradient(WW / 2, hy, 0, WW / 2, hy, 140);
        sun.addColorStop(0, 'rgba(255,90,170,0.16)'); sun.addColorStop(1, 'rgba(255,90,170,0)');
        x.fillStyle = sun; x.fillRect(0, hy - 140, WW, 280);
        x.restore();
        // stars
        x.fillStyle = 'rgba(255,255,255,0.35)';
        let seed = 7;
        const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        for (let i = 0; i < 40; i++) x.fillRect(rnd() * WW, rnd() * 280, rnd() < 0.2 ? 1.5 : 1, rnd() < 0.2 ? 1.5 : 1);
        // neon walls
        x.save();
        x.shadowBlur = 10;
        x.shadowColor = '#3dd8ff'; x.fillStyle = '#3dd8ff';
        x.fillRect(0, 0, 2.5, WH); x.fillRect(WW - 2.5, 0, 2.5, WH);
        x.shadowColor = '#ff4df0'; x.fillStyle = '#ff4df0';
        x.fillRect(0, 0, WW, 2.5);
        x.restore();
    }

    function drawBricks() {
        const x = g.layer.getContext('2d');
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.clearRect(0, 0, g.layer.width, g.layer.height);
        worldT(x);
        for (const b of g.bricks) {
            if (b.dead) continue;
            x.fillStyle = b.steel ? 'rgba(180,190,220,0.10)' : b.glow;
            x.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
        }
        for (const b of g.bricks) {
            if (b.dead) continue;
            const { x: X, y: Y, w, h } = b;
            if (b.steel) {
                const sg = x.createLinearGradient(0, Y, 0, Y + h);
                sg.addColorStop(0, '#e5eaf5'); sg.addColorStop(0.5, '#9aa3b8'); sg.addColorStop(1, '#5d6478');
                x.fillStyle = sg; x.fillRect(X, Y, w, h);
                x.fillStyle = 'rgba(255,255,255,0.7)'; x.fillRect(X, Y, w, 1.5);
                x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(X, Y + h - 1.5, w, 1.5);
                x.fillStyle = '#3d4354';
                for (const [cx, cy] of [[X + 3.5, Y + 3.5], [X + w - 3.5, Y + 3.5], [X + 3.5, Y + h - 3.5], [X + w - 3.5, Y + h - 3.5]]) x.fillRect(cx - 1, cy - 1, 2, 2);
                x.strokeStyle = 'rgba(255,255,255,0.25)'; x.lineWidth = 1;
                x.beginPath(); x.moveTo(X + 8, Y + h - 3); x.lineTo(X + 13, Y + 3); x.moveTo(X + 13, Y + h - 3); x.lineTo(X + 18, Y + 3); x.stroke();
                continue;
            }
            x.fillStyle = b.base; x.fillRect(X, Y, w, h);
            x.fillStyle = b.light; x.fillRect(X, Y, w, 3); x.fillRect(X, Y, 1.5, h);
            x.fillStyle = b.dark; x.fillRect(X, Y + h - 3, w, 3); x.fillRect(X + w - 1.5, Y, 1.5, h);
            if (b.max === 2) { x.strokeStyle = b.dark; x.lineWidth = 1.2; x.strokeRect(X + 3.5, Y + 4, w - 7, h - 8); }
            if (b.max === 3) {
                x.fillStyle = 'rgba(255,255,255,0.45)';
                x.beginPath(); x.moveTo(X + 6, Y + h); x.lineTo(X + 11, Y); x.lineTo(X + 15, Y); x.lineTo(X + 10, Y + h); x.closePath(); x.fill();
            }
            x.fillStyle = 'rgba(255,255,255,0.8)'; x.fillRect(X + 2.5, Y + 2.5, 3, 1.5);
            const dmg = b.max - b.hp;
            if (dmg > 0) {
                x.strokeStyle = 'rgba(20,5,30,0.75)'; x.lineWidth = 1.1;
                x.beginPath(); x.moveTo(X + w * 0.55, Y); x.lineTo(X + w * 0.45, Y + h * 0.45); x.lineTo(X + w * 0.62, Y + h * 0.6); x.lineTo(X + w * 0.5, Y + h); x.stroke();
                if (dmg > 1) { x.beginPath(); x.moveTo(X + w * 0.15, Y + h * 0.3); x.lineTo(X + w * 0.32, Y + h * 0.55); x.lineTo(X + w * 0.25, Y + h); x.stroke(); }
            }
        }
        g.layerDirty = false;
    }

    // ── level / balls ─────────────────────────────────────────
    function loadLevel(n) {
        const L = LEVELS[(n - 1) % LEVELS.length];
        g.bricks = [];
        L.rows.forEach((row, r) => {
            for (let c = 0; c < 10; c++) {
                const ch = row[c];
                if (ch === '.' || !ch) continue;
                const steel = ch === '#';
                const hp = steel ? Infinity : Number(ch);
                const color = ROW_COLORS[r % ROW_COLORS.length];
                const base = hp === 3 ? '#dfe3ff' : color;
                g.bricks.push({
                    x: BX0 + c * BW + 1, y: BY0 + r * (BH + 2), w: BW - 2, h: BH, hp, max: hp, steel, color,
                    base, light: mix(base, '#ffffff', 0.5), dark: mix(base, '#000000', 0.4), glow: color + '30', flash: 0,
                });
            }
        });
        g.layerDirty = true;
    }
    const breakable = () => g.bricks.some(b => !b.dead && !b.steel);
    function baseSpeed() { const cyc = Math.floor((g.level - 1) / LEVELS.length); return Math.min(380, 232 + ((g.level - 1) % LEVELS.length) * 11 + cyc * 30); }

    function resetBall() {
        g.balls = [{ x: g.paddle.x, y: PADDLE_Y - R - 0.5, dx: 0, dy: -1, sp: baseSpeed(), stuck: true, off: 6, trail: [] }];
        g.stuckT = 0;
    }
    function launch() {
        let any = false;
        for (const b of g.balls) {
            if (!b.stuck) continue;
            const a = (Math.random() < 0.5 ? -1 : 1) * (0.2 + Math.random() * 0.25);
            b.dx = Math.sin(a); b.dy = -Math.cos(a); b.stuck = false; any = true;
        }
        if (any && !g.demo) playSound('move', { haptic: false });
    }

    function newGame(demo) {
        Object.assign(g, {
            demo, level: 1, lives: 3, score: 0, newBest: false, caps: [], bolts: [], fx: [], popups: [], banner: null,
            timers: { wide: 0, slow: 0, laser: 0, comet: 0 }, combo: 0, laserCd: 0, clearT: 0, broken: 0, bestCombo: 0, comets: 0,
        });
        g.paddle = { x: WW / 2, w: PW, bump: 0 };
        loadLevel(1);
        resetBall();
        if (!demo) g.banner = { text: 'LEVEL 1', sub: LEVELS[0].name.toUpperCase(), t: 0 };
    }

    // ── fx helpers ────────────────────────────────────────────
    function burst(x, y, color, n) {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 120;
            g.fx.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 0, max: 400 + Math.random() * 300, color, size: 1.5 + Math.random() * 2.5 });
        }
        if (g.fx.length > 160) g.fx.splice(0, g.fx.length - 160);
    }
    function popup(x, y, text, color, small) { g.popups.push({ x, y, text, color, t: 0, small }); }
    function sfx(type, opts) {
        if (g.demo) return;
        const now = performance.now();
        if (now - g.sndT < 35) return;
        g.sndT = now;
        playSound(type, { shakeScreen: false, ...opts });
    }

    function igniteComet() {
        g.timers.comet = COMET_MS;
        g.comets++;
        g.banner = { text: 'COMET!', sub: 'BALL BURNS THROUGH BRICKS', t: 0, fire: true };
        for (const b of g.balls) burst(b.x, b.y, '#ffb347', 14);
        playSound('boost', { shakeScreen: false });
        shake('soft');
    }
    function hitBrick(b, pierce) {
        b.flash = 1;
        if (b.steel) { sfx('tick', { haptic: false }); return; }
        b.hp = pierce ? 0 : b.hp - 1;
        g.layerDirty = true;
        if (b.hp <= 0) {
            b.dead = true;
            g.combo++;
            g.broken++;
            g.bestCombo = Math.max(g.bestCombo, g.combo);
            const mult = 1 + Math.min(g.combo - 1, 9) * 0.1;
            const pts = Math.round(10 * b.max * (1 + (g.level - 1) * 0.1) * mult);
            if (!g.demo) {
                g.score += pts;
                if (g.combo >= 3) popup(b.x + b.w / 2, b.y + b.h / 2, `+${pts} x${g.combo}`, g.combo >= COMET_AT ? '#ffb347' : '#ffd23d');
                else popup(b.x + b.w / 2, b.y + b.h / 2, `+${pts}`, '#e9f9ff', true);
                if (g.combo === COMET_AT && g.timers.comet <= 0) igniteComet();
            }
            burst(b.x + b.w / 2, b.y + b.h / 2, b.base, g.demo ? 5 : 12);
            sfx('pop');
            if (!g.demo && g.caps.length < 3 && Math.random() < 0.16) dropCap(b.x + b.w / 2, b.y + b.h / 2);
        } else {
            if (!g.demo) g.score += 5;
            sfx('tick');
        }
    }
    function dropCap(x, y) {
        const bag = [['wide', 26], ['multi', 22], ['slow', 20], ['laser', 22]];
        if (g.lives < 5) bag.push(['life', 6]);
        let r = Math.random() * bag.reduce((a, [, w]) => a + w, 0);
        let type = bag[0][0];
        for (const [t, w] of bag) { if ((r -= w) <= 0) { type = t; break; } }
        g.caps.push({ x, y, type, t: 0 });
    }
    function applyCap(type) {
        const p = g.paddle;
        g.score += 50;
        if (type === 'wide') g.timers.wide = 12000;
        else if (type === 'slow') g.timers.slow = 9000;
        else if (type === 'laser') { g.timers.laser = 10000; g.laserCd = 150; }
        else if (type === 'life') g.lives = Math.min(5, g.lives + 1);
        else if (type === 'multi') {
            const add = [];
            for (const b of g.balls) {
                if (b.stuck) continue;
                for (const da of [-0.45, 0.45]) {
                    if (g.balls.length + add.length >= 6) break;
                    const a = Math.atan2(b.dx, -b.dy) + da;
                    add.push({ x: b.x, y: b.y, dx: Math.sin(a), dy: -Math.abs(Math.cos(a)), sp: b.sp, stuck: false, trail: [] });
                }
            }
            if (!add.length) launch();
            g.balls.push(...add);
        }
        popup(p.x, PADDLE_Y - 14, CAPS[type].label, CAPS[type].color);
        burst(p.x, PADDLE_Y, CAPS[type].color, 12);
        playSound('boost', { shakeScreen: false });
    }
    function fixAngle(b) {
        if (Math.abs(b.dy) < 0.3) b.dy = (b.dy < 0 ? -1 : 1) * 0.3;
        if (Math.abs(b.dx) < 0.04) b.dx = (Math.random() < 0.5 ? -1 : 1) * 0.06;
        const m = Math.hypot(b.dx, b.dy); b.dx /= m; b.dy /= m;
    }

    function moveBall(b, dt) {
        const sp = b.sp * (g.timers.slow > 0 ? 0.62 : 1);
        const comet = g.timers.comet > 0;
        const dist = sp * dt / 1000;
        const n = Math.max(1, Math.ceil(dist / 3));
        const st = dist / n;
        const p = g.paddle;
        for (let i = 0; i < n; i++) {
            b.x += b.dx * st; b.y += b.dy * st;
            if (b.x < WALL + R) { b.x = WALL + R; b.dx = Math.abs(b.dx); fixAngle(b); }
            else if (b.x > WW - WALL - R) { b.x = WW - WALL - R; b.dx = -Math.abs(b.dx); fixAngle(b); }
            if (b.y < WALL + R) { b.y = WALL + R; b.dy = Math.abs(b.dy); fixAngle(b); }
            if (b.y > WH + 12) { b.lost = true; return; }
            if (b.dy > 0 && b.y + R >= PADDLE_Y && b.y - R <= PADDLE_Y + PADDLE_H && b.x >= p.x - p.w / 2 - R && b.x <= p.x + p.w / 2 + R) {
                const off = clamp((b.x - p.x) / (p.w / 2 + R), -1, 1);
                const a = off * 1.08; // up to ~62° from vertical
                b.dx = Math.sin(a); b.dy = -Math.cos(a);
                b.y = PADDLE_Y - R;
                b.sp = Math.min(baseSpeed() + 70, b.sp + 2);
                g.combo = 0; p.bump = 1;
                sfx('move', { haptic: false });
                continue;
            }
            for (const br of g.bricks) {
                if (br.dead) continue;
                if (b.x + R < br.x || b.x - R > br.x + br.w || b.y + R < br.y || b.y - R > br.y + br.h) continue;
                const cx = clamp(b.x, br.x, br.x + br.w), cy = clamp(b.y, br.y, br.y + br.h);
                const ex = b.x - cx, ey = b.y - cy;
                if (ex * ex + ey * ey > R * R) continue;
                if (comet && !br.steel) { hitBrick(br, true); continue; } // comet burns straight through
                if (ex === 0 && ey === 0) { b.dy = -b.dy; }
                else if (Math.abs(ex) > Math.abs(ey)) { const sx = Math.sign(ex); b.dx = sx * Math.abs(b.dx); b.x = cx + sx * R; }
                else { const sy = Math.sign(ey); b.dy = sy * Math.abs(b.dy); b.y = cy + sy * R; }
                fixAngle(b);
                hitBrick(br);
                break;
            }
        }
    }

    function loseLife() {
        g.timers = { wide: 0, slow: 0, laser: 0, comet: 0 };
        g.caps = []; g.bolts = [];
        if (g.demo) { resetBall(); return; }
        g.lives--;
        shake('soft');
        if (g.lives <= 0) {
            g.phase = 'over';
            if (g.score > g.best) { g.best = g.score; g.newBest = true; store.set(BEST_KEY, g.best); }
            g.balls = [];
            reportGame(g.newBest ? 'best' : 'lose', { bonus: Math.min(90, (g.level - 1) * 10 + Math.floor(g.score / 400)) });
            playSound('lose', { shakeScreen: false });
        } else {
            playSound('hit', { shakeScreen: false });
            resetBall();
            g.banner = { text: g.lives === 1 ? 'LAST LIFE' : `${g.lives} LIVES LEFT`, t: 0 };
        }
        push();
    }

    function levelClear() {
        if (g.demo) { loadLevel(1); resetBall(); return; }
        const bonus = 250 + g.level * 50 + g.lives * 50;
        g.score += bonus;
        g.phase = 'clear'; g.clearT = 0;
        for (const b of g.balls) burst(b.x, b.y, '#ffc2f6', 8);
        g.caps = []; g.bolts = []; g.balls = [];
        g.banner = { text: 'LEVEL CLEAR', sub: `+${bonus} BONUS`, t: 0 };
        playSound('clear', { shakeScreen: false });
        push();
    }

    // ── update ────────────────────────────────────────────────
    function update(dt) {
        const ph = g.phase;
        const p = g.paddle;
        if (ph === 'play' || ph === 'start') {
            for (const k of Object.keys(g.timers)) g.timers[k] = Math.max(0, g.timers[k] - dt);
            const tw = g.timers.wide > 0 ? PW_WIDE : PW;
            p.w += (tw - p.w) * Math.min(1, dt / 90);
            if (g.keys.l) p.x -= 0.42 * dt;
            if (g.keys.r) p.x += 0.42 * dt;
            if (g.demo) {
                const tgt = g.balls.filter(b => !b.stuck).sort((a, b) => b.y - a.y)[0];
                if (tgt) p.x += (tgt.x + Math.sin(performance.now() / 700) * p.w * 0.3 - p.x) * Math.min(1, dt / 70);
            }
            p.x = clamp(p.x, WALL + p.w / 2, WW - WALL - p.w / 2);
            p.bump = Math.max(0, p.bump - dt / 160);

            g.stuckT += dt;
            for (const b of g.balls) if (b.stuck) { b.x = clamp(p.x + b.off, WALL + R, WW - WALL - R); b.y = PADDLE_Y - R - 0.5; }
            if (g.demo && g.stuckT > 700) launch();
            for (const b of g.balls) {
                if (b.stuck) continue;
                moveBall(b, dt);
                // sample the trail at a fixed ~60 Hz cadence so its length is the same at any refresh rate
                b.trT = (b.trT || 0) + dt;
                if (b.trT >= 15.5) { b.trT = Math.max(0, b.trT - 1000 / 60); b.trail.push(b.x, b.y); }
                if (b.trail.length > (g.timers.comet > 0 ? 24 : 16)) b.trail.splice(0, b.trail.length - (g.timers.comet > 0 ? 24 : 16));
                if (g.timers.comet > 0 && Math.random() < dt / 30) g.fx.push({ x: b.x, y: b.y, vx: (Math.random() - 0.5) * 30, vy: 20 + Math.random() * 30, life: 0, max: 300, color: Math.random() < 0.5 ? '#ffb347' : '#ff6a3d', size: 1.5 + Math.random() * 1.5 });
            }
            if (g.balls.some(b => b.lost)) g.balls = g.balls.filter(b => !b.lost);
            if (!g.balls.length) { loseLife(); return; }

            for (const c of g.caps) {
                c.t += dt; c.y += 0.085 * dt;
                if (c.y + 5 >= PADDLE_Y && c.y - 5 <= PADDLE_Y + PADDLE_H && Math.abs(c.x - p.x) <= p.w / 2 + 12) { c.got = true; if (!g.demo) applyCap(c.type); }
            }
            g.caps = g.caps.filter(c => !c.got && c.y < WH + 10);

            if (g.timers.laser > 0) {
                g.laserCd -= dt;
                if (g.laserCd <= 0) {
                    g.laserCd = 380;
                    g.bolts.push({ x: p.x - p.w / 2 + 5, y: PADDLE_Y - 3 }, { x: p.x + p.w / 2 - 5, y: PADDLE_Y - 3 });
                    sfx('shoot', { haptic: false });
                }
            }
            for (const bo of g.bolts) {
                bo.y -= 0.46 * dt;
                if (bo.y < WALL) { bo.gone = true; continue; }
                for (const br of g.bricks) {
                    if (br.dead || bo.x < br.x || bo.x > br.x + br.w || bo.y - 6 > br.y + br.h || bo.y < br.y) continue;
                    hitBrick(br); bo.gone = true;
                    burst(bo.x, br.y + br.h, '#ff9a9a', 3);
                    break;
                }
            }
            g.bolts = g.bolts.filter(b => !b.gone);
            if (!breakable()) levelClear();
            push();
        } else if (ph === 'clear') {
            g.clearT += dt;
            if (g.clearT > 1900) {
                g.level++;
                loadLevel(g.level);
                g.timers = { wide: 0, slow: 0, laser: 0, comet: 0 };
                p.w = PW;
                resetBall();
                const L = LEVELS[(g.level - 1) % LEVELS.length];
                g.banner = { text: `LEVEL ${g.level}`, sub: L.name.toUpperCase(), t: 0 };
                g.phase = 'play';
                push();
            }
        }
        if (ph !== 'pause') {
            const s = dt / 1000;
            g.gridT = (g.gridT + dt / 2600) % 1;
            for (const f of g.fx) { f.life += dt; f.x += f.vx * s; f.y += f.vy * s; f.vy += 260 * s; }
            g.fx = g.fx.filter(f => f.life < f.max);
            for (const q of g.popups) q.t += dt;
            g.popups = g.popups.filter(q => q.t < 900);
            for (const b of g.bricks) if (b.flash > 0) b.flash = Math.max(0, b.flash - dt / 150);
            if (g.banner) { g.banner.t += dt; if (g.banner.t > 1700) g.banner = null; }
        }
    }

    // ── render ────────────────────────────────────────────────
    function render(t) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(g.bg, 0, 0);
        worldT(ctx);
        // synth floor lines glide toward the player
        ctx.strokeStyle = 'rgba(255,77,240,0.13)'; ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < 9; i++) { const y = 300 + Math.pow((i + g.gridT) / 9, 1.8) * (WH - 300); ctx.moveTo(0, y); ctx.lineTo(WW, y); }
        ctx.stroke();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (g.layerDirty) drawBricks();
        ctx.drawImage(g.layer, 0, 0);
        worldT(ctx);
        const p = g.paddle;

        for (const b of g.bricks) {
            if (b.flash > 0 && !b.dead) { ctx.fillStyle = `rgba(255,255,255,${(b.flash * 0.75).toFixed(3)})`; ctx.fillRect(b.x, b.y, b.w, b.h); }
        }
        // capsules
        for (const c of g.caps) {
            const C = CAPS[c.type];
            const sq = 1 + Math.sin(c.t / 130) * 0.06;
            blitC(g.spr.caps[c.type], c.x, c.y, 34 * sq, 21 / sq);
            const sw = Math.sin(c.t / 160) * 3;
            ctx.fillStyle = '#14051f'; ctx.font = '900 8.5px ui-monospace, Menlo, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(C.letter, c.x + sw * 0.3, c.y + 0.8);
        }
        // laser bolts
        if (g.bolts.length) {
            ctx.fillStyle = 'rgba(255,77,77,0.35)';
            for (const bo of g.bolts) ctx.fillRect(bo.x - 2.5, bo.y - 9, 5, 11);
            ctx.fillStyle = '#ffd0d0';
            for (const bo of g.bolts) ctx.fillRect(bo.x - 1, bo.y - 7, 2, 7);
        }
        // paddle
        if (g.phase !== 'over') {
            const py = PADDLE_Y + p.bump * 1.5, x0 = p.x - p.w / 2;
            const sqz = p.bump * 0.12; // squash on impact
            blitC(g.spr.glowCyan, p.x, py + PADDLE_H / 2, p.w * 1.9, 34);
            ctx.drawImage(g.spr.paddle.cv, x0 - p.w * sqz * 0.5, py + PADDLE_H * sqz, p.w * (1 + sqz), PADDLE_H * (1 - sqz));
            ctx.fillStyle = '#ff4df0'; ctx.fillRect(p.x - p.w * 0.18, py + 3.5, p.w * 0.36, 2.5);
            ctx.fillStyle = 'rgba(255,255,255,0.7)'; rr(ctx, x0 + 4, py + 1.2, p.w - 8, 2, 1); ctx.fill();
            ctx.fillStyle = '#0d4a63'; ctx.fillRect(x0 + 6, py + 2, 1.5, PADDLE_H - 4); ctx.fillRect(x0 + p.w - 7.5, py + 2, 1.5, PADDLE_H - 4);
            if (g.timers.laser > 0) {
                ctx.fillStyle = '#ff4d4d';
                ctx.fillRect(x0 + 3, py - 4, 4, 5); ctx.fillRect(x0 + p.w - 7, py - 4, 4, 5);
                ctx.fillStyle = '#ffd0d0'; ctx.fillRect(x0 + 4, py - 5, 2, 1.5); ctx.fillRect(x0 + p.w - 6, py - 5, 2, 1.5);
            }
        }
        // balls
        const comet = g.timers.comet > 0;
        const slow = g.timers.slow > 0;
        const trailGlow = comet ? g.spr.glowFire : slow ? g.spr.glowGreen : g.spr.glowPink;
        for (const b of g.balls) {
            const tr = b.trail;
            ctx.globalCompositeOperation = 'lighter';
            for (let i = 0; i < tr.length; i += 2) {
                const k = (i + 2) / (tr.length + 2);
                ctx.globalAlpha = k * (comet ? 0.55 : 0.3);
                const sz = (comet ? 22 : 14) * (0.45 + k * 0.55);
                blitC(trailGlow, tr[i], tr[i + 1], sz, sz);
            }
            ctx.globalAlpha = 1;
            blitC(trailGlow, b.x, b.y, comet ? 34 : 24, comet ? 34 : 24);
            ctx.globalCompositeOperation = 'source-over';
            blitC(comet ? g.spr.ballFire : slow ? g.spr.ballGreen : g.spr.ballPink, b.x, b.y);
        }
        // particles
        for (const f of g.fx) {
            ctx.globalAlpha = 1 - f.life / f.max;
            ctx.fillStyle = f.color;
            ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
        }
        ctx.globalAlpha = 1;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        for (const q of g.popups) {
            const k = q.t / 900;
            const pop = k < 0.12 ? 0.6 + (k / 0.12) * 0.55 : k < 0.25 ? 1.15 - ((k - 0.12) / 0.13) * 0.15 : 1;
            ctx.globalAlpha = 1 - k * k;
            ctx.font = `900 ${((q.small ? 8 : 11) * pop).toFixed(1)}px ui-monospace, Menlo, monospace`;
            ctx.strokeStyle = 'rgba(20,5,31,0.85)'; ctx.lineWidth = 3;
            ctx.strokeText(q.text, q.x, q.y - k * 22);
            ctx.fillStyle = q.color;
            ctx.fillText(q.text, q.x, q.y - k * 22);
        }
        ctx.globalAlpha = 1;
        // comet meter: 6 flame pips fill with bricks broken in one flight
        if (!g.demo && (g.phase === 'play' || g.phase === 'pause')) {
            const lit = comet ? COMET_AT : Math.min(COMET_AT, g.combo);
            for (let i = 0; i < COMET_AT; i++) {
                const X = WW - 14 - (COMET_AT - 1 - i) * 9, Y = 18;
                ctx.fillStyle = i < lit ? (comet ? `rgba(255,${150 + Math.round(60 * Math.sin(t / 90 + i))},60,1)` : '#ffb347') : 'rgba(255,255,255,0.14)';
                ctx.beginPath(); ctx.arc(X, Y, 3, 0, Math.PI * 2); ctx.fill();
            }
            if (comet) {
                ctx.fillStyle = 'rgba(0,0,0,0.45)'; rr(ctx, WW - 14 - (COMET_AT - 1) * 9 - 4, 25, (COMET_AT - 1) * 9 + 8, 3, 1.5); ctx.fill();
                ctx.fillStyle = '#ffb347'; rr(ctx, WW - 14 - (COMET_AT - 1) * 9 - 4, 25, ((COMET_AT - 1) * 9 + 8) * (g.timers.comet / COMET_MS), 3, 1.5); ctx.fill();
            }
        }
        // active power-up timers
        if (!g.demo) {
            let cx = 10;
            for (const [k, max] of [['wide', 12000], ['slow', 9000], ['laser', 10000]]) {
                const left = g.timers[k];
                if (left <= 0) continue;
                const C = CAPS[k];
                ctx.fillStyle = 'rgba(0,0,0,0.45)'; rr(ctx, cx, 12, 44, 12, 4); ctx.fill();
                ctx.fillStyle = C.color; rr(ctx, cx, 12, 44 * (left / max), 12, 4); ctx.globalAlpha = 0.35; ctx.fill(); ctx.globalAlpha = 1;
                ctx.font = '900 8px ui-monospace, Menlo, monospace'; ctx.fillStyle = C.color;
                ctx.fillText(C.label, cx + 22, 18.5);
                cx += 50;
            }
        }
        if (!g.demo && g.phase === 'play' && g.balls.some(b => b.stuck)) {
            ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t / 380);
            ctx.font = '900 11px ui-monospace, Menlo, monospace'; ctx.fillStyle = '#e9f9ff';
            ctx.fillText('TAP TO LAUNCH', WW / 2, PADDLE_Y - 46);
            ctx.globalAlpha = 1;
        }
        if (g.banner) {
            const bt = g.banner.t;
            ctx.globalAlpha = bt < 200 ? bt / 200 : bt > 1350 ? Math.max(0, 1 - (bt - 1350) / 350) : 1;
            const sc = bt < 260 ? 0.7 + (bt / 260) * 0.42 : bt < 420 ? 1.12 - ((bt - 260) / 160) * 0.12 : 1;
            const by = 270 - Math.min(1, bt / 300) * 6;
            ctx.save();
            ctx.translate(WW / 2, by); ctx.scale(sc, sc);
            ctx.font = '900 24px ui-monospace, Menlo, monospace';
            ctx.strokeStyle = g.banner.fire ? 'rgba(255,150,40,0.35)' : 'rgba(255,77,240,0.35)'; ctx.lineWidth = 10; ctx.strokeText(g.banner.text, 0, 0);
            ctx.strokeStyle = 'rgba(20,5,31,0.9)'; ctx.lineWidth = 4; ctx.strokeText(g.banner.text, 0, 0);
            ctx.fillStyle = g.banner.fire ? '#ffe2b0' : '#ffffff'; ctx.fillText(g.banner.text, 0, 0);
            ctx.restore();
            if (g.banner.sub) { ctx.font = '800 11px ui-monospace, Menlo, monospace'; ctx.fillStyle = g.banner.fire ? '#ffb347' : '#3dd8ff'; ctx.fillText(g.banner.sub, WW / 2, 294); }
            ctx.globalAlpha = 1;
        }
    }

    function frame(t) {
        raf = requestAnimationFrame(frame);
        const dt = last ? Math.min(33, t - last) : 16;
        last = t;
        if (g.phase === 'pause' && !g.dirty) return;
        g.dirty = false;
        update(dt);
        render(t);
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
        pause() { if (g.phase === 'play' || g.phase === 'clear') { g.resumeTo = g.phase; g.phase = 'pause'; g.keys = { l: false, r: false }; g.dirty = true; push(); } },
        resume() { if (g.phase === 'pause') { g.phase = g.resumeTo || 'play'; last = 0; push(); } },
        togglePause() { if (g.phase === 'pause') api.resume(); else api.pause(); },
        key(e, down) {
            const k = e.key;
            if (k === 'ArrowLeft' || k === 'a') { g.keys.l = down; e.preventDefault(); }
            else if (k === 'ArrowRight' || k === 'd') { g.keys.r = down; e.preventDefault(); }
            else if (down && (k === ' ' || k === 'ArrowUp')) { e.preventDefault(); if (g.phase === 'play') launch(); else if (g.phase === 'start' || g.phase === 'over') api.start(); }
            else if (down && (k === 'p' || k === 'Escape')) api.togglePause();
            else if (down && k === 'Enter' && (g.phase === 'start' || g.phase === 'over')) api.start();
        },
        pointerDown(e) {
            if (e.target.closest?.('button')) return;
            drag = { id: e.pointerId, x: e.clientX, moved: 0, t: performance.now() };
        },
        pointerMove(e) {
            if (!drag || drag.id !== e.pointerId) return;
            const dx = e.clientX - drag.x;
            drag.x = e.clientX; drag.moved += Math.abs(dx);
            if (g.phase !== 'play' && g.phase !== 'clear') return;
            const p = g.paddle;
            p.x = clamp(p.x + (dx / g.s) * 1.25, WALL + p.w / 2, WW - WALL - p.w / 2);
        },
        pointerUp(e) {
            if (!drag || (e && drag.id !== e.pointerId)) return;
            if (g.phase === 'play' && drag.moved < 10 && performance.now() - drag.t < 400) launch();
            drag = null;
        },
        destroy() { cancelAnimationFrame(raf); },
    };

    fit();
    newGame(true);
    push();
    raf = requestAnimationFrame(frame);
    return api;
}

function HudTile({ label, children, value }) {
    return (
        <div className="flex-1 min-w-0 rounded-xl px-2.5 py-1.5 bg-black/40 border border-fuchsia-300/20" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,.07)' }}>
            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/50 leading-none">{label}</div>
            <motion.div key={value} initial={{ scale: value === undefined ? 1 : 1.22 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                className="origin-left font-mono font-black text-[18px] leading-tight tabular-nums text-cyan-200 truncate" style={{ textShadow: '0 0 12px rgba(61,216,255,0.6)' }}>{children ?? value}</motion.div>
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

const CTA = 'rounded-2xl font-display text-lg font-black text-white bg-gradient-to-b from-[#ff8af6] to-[#b03dff] shadow-[0_4px_0_#5a1a8a] active:translate-y-[2px] active:shadow-[0_2px_0_#5a1a8a] flex items-center justify-center gap-1.5';

function EndCard({ open, score, best, newBest, stats, onHome, onAgain }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="end" className="fixed inset-0 z-[80] grid place-items-center px-6 bg-[#07030f]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.8, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                        className="w-full max-w-[320px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(180deg,#ff8af6,#7a3dff 50%,#3dd8ff)' }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-6 text-center" style={{ background: 'linear-gradient(180deg,#36124f,#120720)' }}>
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(255,110,240,0.25), transparent)' }} />
                            {newBest ? (
                                <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                    className="relative mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                    <Crown size={13} /> NEW BEST
                                </motion.div>
                            ) : <div className="relative text-[11px] font-black tracking-[0.35em] text-fuchsia-200/70">GAME OVER</div>}
                            <div className="relative mt-2 font-display text-6xl font-black tabular-nums leading-none text-white" style={{ textShadow: '0 4px 0 rgba(0,0,0,.35), 0 0 24px rgba(255,77,240,.45)' }}><CountUp value={score} /></div>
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
        ['Drag anywhere to move', 'tap to launch the ball'],
        ['Break every brick', 'steel never breaks · catch capsules for power-ups'],
        ['Comet', `break ${COMET_AT} bricks in one flight and the ball burns straight through`],
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="howto" className="fixed inset-0 z-[85] grid place-items-center px-6 bg-[#07030f]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        className="w-full max-w-[320px] rounded-[24px] p-[2px]" style={{ background: 'linear-gradient(160deg,#ff8af6,#5a1f7a 50%,#3dd8ff)' }}>
                        <div className="rounded-[22px] px-5 py-5" style={{ background: 'linear-gradient(180deg,#36124f,#120720)' }}>
                            <div className="text-[11px] font-black tracking-[0.35em] text-fuchsia-300/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display text-2xl font-extrabold text-center">Brick Smash</div>
                            <div className="mt-4 space-y-2.5">
                                {lines.map(([a, b], i) => (
                                    <div key={a} className="flex items-start gap-3">
                                        <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#14051f]" style={{ background: i === 2 ? 'linear-gradient(180deg,#ffd9a0,#ff8a3d)' : 'linear-gradient(180deg,#ffc2f6,#ff4df0)' }}>{i === 2 ? <Flame size={15} /> : i + 1}</span>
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

export default function BrickSmash() {
    const navigate = useNavigate();
    const canvasRef = useRef(null);
    const slotRef = useRef(null);
    const engRef = useRef(null);
    const [ui, setUi] = useState(() => ({ phase: 'start', score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, level: 1, lives: 3, newBest: false, broken: 0, bestCombo: 0, comets: 0 }));
    const [howto, setHowto] = useState(() => store.get(SEEN_KEY, '0') !== '1');
    const howtoRef = useRef(howto);
    useEffect(() => { howtoRef.current = howto; }, [howto]);

    useEffect(() => {
        const eng = createBrickEngine(canvasRef.current, setUi);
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
    const canPause = ui.phase === 'play' || ui.phase === 'clear' || ui.phase === 'pause';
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
        <div className="fixed inset-0 flex flex-col overflow-hidden select-none text-white bg-[radial-gradient(ellipse_at_top,#3a1260_0%,#1a0a33_50%,#07030f_100%)]"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => eng()?.pointerDown(e)} onPointerMove={(e) => eng()?.pointerMove(e)}
            onPointerUp={(e) => eng()?.pointerUp(e)} onPointerCancel={() => eng()?.pointerUp()}>
            <style>{`
                .bs-scan { background: repeating-linear-gradient(0deg, rgba(0,0,0,0.2) 0px, rgba(0,0,0,0.2) 1px, transparent 1px, transparent 3px); }
                @keyframes bs-led { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
                .bs-led { animation: bs-led 2.4s ease-in-out infinite; }
                .bs-orb { position: absolute; border-radius: 9999px; will-change: transform; pointer-events: none; }
                @keyframes bs-drift1 { from { transform: translate3d(-6vw, -3vh, 0) scale(1); } to { transform: translate3d(8vw, 5vh, 0) scale(1.12); } }
                @keyframes bs-drift2 { from { transform: translate3d(6vw, 4vh, 0) scale(1.08); } to { transform: translate3d(-7vw, -5vh, 0) scale(0.95); } }
                .bs-orb1 { width: 90vmax; height: 90vmax; left: -45vmax; top: -42vmax; background: radial-gradient(closest-side, rgba(255,77,240,0.16), transparent); animation: bs-drift1 17s ease-in-out infinite alternate; }
                .bs-orb2 { width: 80vmax; height: 80vmax; right: -45vmax; bottom: -40vmax; background: radial-gradient(closest-side, rgba(61,216,255,0.12), transparent); animation: bs-drift2 21s ease-in-out infinite alternate; }
            `}</style>
            <div className="bs-orb bs-orb1" />
            <div className="bs-orb bs-orb2" />

            <header className="relative shrink-0 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight truncate">Brick Smash</div>
                    <div className="text-[10px] font-mono uppercase tracking-[0.25em] text-fuchsia-300/70">Retro · Offline</div>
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
                <HudTile label="Level" value={ui.level} />
                <HudTile label="Lives">
                    <span className="flex items-center gap-0.5 h-[27px]">
                        {Array.from({ length: Math.max(0, ui.lives) }).map((_, i) => <Heart key={i} size={13} className="text-pink-400 shrink-0" fill="currentColor" />)}
                    </span>
                </HudTile>
            </div>

            <div className="relative flex-1 min-h-0 w-full flex flex-col items-center gap-1.5 px-3 pb-[max(env(safe-area-inset-bottom),10px)]">
                <div className="flex-1 min-h-0 w-full max-w-[440px] rounded-[26px] p-[3px]"
                    style={{ background: 'linear-gradient(160deg,#ff7af5 0%,#5a1f7a 30%,#150a2a 70%,#3dd8ff 100%)', boxShadow: '0 18px 40px -14px rgba(0,0,0,.8), 0 0 30px rgba(255,77,240,.15)' }}>
                    <div className="h-full rounded-[23px] flex flex-col px-[10px] pt-[7px] pb-[10px]" style={{ background: 'linear-gradient(180deg,#221433,#100919)' }}>
                        <div className="shrink-0 h-[18px] flex items-center justify-between px-1 mb-[6px]">
                            <div className="flex items-center gap-1.5">
                                <span className="bs-led w-2 h-2 rounded-full bg-fuchsia-400 shadow-[0_0_8px_#e879f9]" />
                                <span className="text-[10px] font-mono font-bold tracking-[0.3em] text-white/40">SV·RETRO</span>
                            </div>
                            <div className="flex gap-[3px]">{[0, 1, 2, 3].map(i => <span key={i} className="w-[14px] h-[3px] rounded-full bg-white/10" />)}</div>
                        </div>
                        <div className="flex-1 min-h-0 rounded-[14px] bg-black p-1" style={{ boxShadow: 'inset 0 0 18px rgba(0,0,0,.9), inset 0 0 0 1px rgba(255,255,255,.06)' }}>
                            <div ref={slotRef} className="relative h-full w-full">
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <div className="relative" style={{ boxShadow: '0 0 24px rgba(255,77,240,0.18)' }}>
                                        <canvas ref={canvasRef} className="block" />
                                        <div className="absolute inset-0 pointer-events-none bs-scan" />
                                        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.5) 100%), linear-gradient(160deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0) 30%)' }} />
                                        <AnimatePresence>
                                            {(ui.phase === 'start' || ui.phase === 'pause') && (
                                                <motion.div key={ui.phase} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                                                    className="absolute inset-0 overflow-y-auto no-scrollbar flex p-2 bg-black/45">
                                                    <motion.div initial={{ scale: 0.9, y: 10 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                                                        className="m-auto w-full max-w-[260px] p-3.5 text-center rounded-2xl bg-[#140a24]/92 border border-fuchsia-300/30 shadow-[0_0_30px_rgba(255,77,240,0.25)]">
                                                        {ui.phase === 'start' && (<>
                                                            <div className="font-mono font-black uppercase text-[26px] leading-none tracking-[0.08em] text-transparent bg-clip-text bg-gradient-to-b from-white via-fuchsia-200 to-fuchsia-400">Brick<br />Smash</div>
                                                            <div className="text-[10px] font-mono font-bold uppercase tracking-[0.3em] mt-1.5 text-white/50">Ignite the comet</div>
                                                            <div className="mt-2 font-mono text-xs font-bold text-amber-200/90 flex items-center justify-center gap-1"><Crown size={13} /> BEST {ui.best}</div>
                                                            <button onClick={() => eng()?.start()} className={`mt-3 w-full min-h-[46px] ${CTA}`}><Play size={15} fill="currentColor" />Play</button>
                                                            <div className="mt-2.5 grid grid-cols-5 gap-1">
                                                                {Object.entries(CAPS).map(([k, c]) => (
                                                                    <div key={k} className="flex flex-col items-center gap-0.5">
                                                                        <span className="w-7 h-3.5 rounded-full text-[9px] font-black leading-[14px] text-[#14051f]" style={{ background: `linear-gradient(180deg, #ffffffaa, ${c.color} 45%)`, boxShadow: `0 0 8px ${c.color}` }}>{c.letter}</span>
                                                                        <span className="text-[9px] font-mono text-white/60 leading-none">{c.label.replace('+1 ', '')}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </>)}
                                                        {ui.phase === 'pause' && (<>
                                                            <div className="font-mono font-black text-[22px] uppercase tracking-[0.15em] text-fuchsia-200">Paused</div>
                                                            <div className="font-mono text-[11px] font-bold mt-0.5 text-white/60">SCORE {ui.score} · LEVEL {ui.level}</div>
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
                <div className="shrink-0 text-center text-[11px] font-mono text-fuchsia-200/55">Drag to move · tap to launch · {COMET_AT} in a row = comet</div>
            </div>

            <EndCard open={ui.phase === 'over' && !howto} score={ui.score} best={ui.best} newBest={ui.newBest}
                stats={[['LEVEL', ui.level], ['BRICKS', ui.broken], ['COMBO', `x${Math.max(1, ui.bestCombo)}`]]}
                onHome={() => navigate('/')} onAgain={() => eng()?.start()} />
            <HowTo open={howto} onPlay={playFromHelp} />
        </div>
    );
}
