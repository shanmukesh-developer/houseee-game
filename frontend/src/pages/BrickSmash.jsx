import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home as HomeIcon, Heart } from 'lucide-react';
import { playSound, shake } from '../utils/audio';

// ── Brick Smash ─────────────────────────────────────────────────
// Plain engine object on a 320×480 world, scaled to the phone. React only
// renders the chrome, HUD and menus.

const BEST_KEY = 'sv_bricks_best';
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
        paddle: { x: WW / 2, w: PW, bump: 0 }, timers: { wide: 0, slow: 0, laser: 0 }, laserCd: 0, combo: 0,
        clearT: 0, stuckT: 0, s: 1, dpr: 1, cssW: WW, cssH: WH, keys: { l: false, r: false },
        bg: null, layer: null, layerDirty: true, dirty: true, sndT: 0, availW: 300, availH: 450,
    };
    let raf = 0, last = 0, lastKey = '', drag = null;

    function push() {
        const ui = { phase: g.phase, score: g.demo ? 0 : g.score, best: Math.max(g.best, g.demo ? 0 : g.score), level: g.demo ? 1 : g.level, lives: g.demo ? 3 : g.lives, newBest: g.newBest };
        const key = Object.values(ui).join('|');
        if (key !== lastKey) { lastKey = key; emit(ui); }
    }

    // ── sizing / cached layers ────────────────────────────────
    function fit() {
        const s = Math.max(0.4, Math.min(g.availW / WW, g.availH / WH));
        g.s = s; g.cssW = Math.floor(WW * s); g.cssH = Math.floor(WH * s);
        g.dpr = Math.min(window.devicePixelRatio || 1, 3);
        canvas.width = Math.round(g.cssW * g.dpr); canvas.height = Math.round(g.cssH * g.dpr);
        canvas.style.width = g.cssW + 'px'; canvas.style.height = g.cssH + 'px';
        g.bg = makeLayer(); drawBg(g.bg.getContext('2d'));
        g.layer = makeLayer(); g.layerDirty = true; g.dirty = true;
    }
    function makeLayer() {
        const c = document.createElement('canvas');
        c.width = canvas.width; c.height = canvas.height;
        return c;
    }
    const worldT = (x) => x.setTransform(g.dpr * g.s, 0, 0, g.dpr * g.s, 0, 0);

    function drawBg(x) {
        worldT(x);
        const lg = x.createLinearGradient(0, 0, 0, WH);
        lg.addColorStop(0, '#12052a'); lg.addColorStop(0.6, '#1d0838'); lg.addColorStop(1, '#2a0a3e');
        x.fillStyle = lg; x.fillRect(0, 0, WW, WH);
        // synth horizon grid
        x.save();
        x.strokeStyle = 'rgba(255,77,240,0.10)'; x.lineWidth = 1;
        const hy = 300;
        for (let i = 0; i < 9; i++) { const y = hy + Math.pow(i / 8, 1.8) * (WH - hy); x.beginPath(); x.moveTo(0, y); x.lineTo(WW, y); x.stroke(); }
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
            timers: { wide: 0, slow: 0, laser: 0 }, combo: 0, laserCd: 0, clearT: 0,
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
    function popup(x, y, text, color) { g.popups.push({ x, y, text, color, t: 0 }); }
    function sfx(type, opts) {
        if (g.demo) return;
        const now = performance.now();
        if (now - g.sndT < 35) return;
        g.sndT = now;
        playSound(type, { shakeScreen: false, ...opts });
    }

    function hitBrick(b) {
        b.flash = 1;
        if (b.steel) { sfx('tick', { haptic: false }); return; }
        b.hp--;
        g.layerDirty = true;
        if (b.hp <= 0) {
            b.dead = true;
            g.combo++;
            const mult = 1 + Math.min(g.combo - 1, 9) * 0.1;
            const pts = Math.round(10 * b.max * (1 + (g.level - 1) * 0.1) * mult);
            if (!g.demo) {
                g.score += pts;
                if (g.combo >= 3) popup(b.x + b.w / 2, b.y + b.h / 2, `x${g.combo}`, '#ffd23d');
            }
            burst(b.x + b.w / 2, b.y + b.h / 2, b.base, g.demo ? 5 : 10);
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
        g.timers = { wide: 0, slow: 0, laser: 0 };
        g.caps = []; g.bolts = [];
        if (g.demo) { resetBall(); return; }
        g.lives--;
        playSound('lose', { shakeScreen: false });
        shake('soft');
        if (g.lives <= 0) {
            g.phase = 'over';
            if (g.score > g.best) { g.best = g.score; g.newBest = true; store.set(BEST_KEY, g.best); }
            g.balls = [];
        } else {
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
        playSound('win');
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
                b.trail.push(b.x, b.y);
                if (b.trail.length > 16) b.trail.splice(0, 2);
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
                g.timers = { wide: 0, slow: 0, laser: 0 };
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
            const w = 24, h = 11, x = c.x - w / 2, y = c.y - h / 2;
            ctx.save();
            ctx.shadowColor = C.color; ctx.shadowBlur = 8;
            const cg = ctx.createLinearGradient(0, y, 0, y + h);
            cg.addColorStop(0, mix(C.color, '#ffffff', 0.5)); cg.addColorStop(0.5, C.color); cg.addColorStop(1, mix(C.color, '#000000', 0.35));
            ctx.fillStyle = cg; rr(ctx, x, y, w, h, 5.5); ctx.fill();
            ctx.restore();
            ctx.fillStyle = 'rgba(255,255,255,0.55)'; rr(ctx, x + 3, y + 1.5, w - 6, 2.5, 1.2); ctx.fill();
            const sw = Math.sin(c.t / 160) * 3;
            ctx.fillStyle = '#14051f'; ctx.font = '900 8.5px ui-monospace, Menlo, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(C.letter, c.x + sw * 0.3, c.y + 0.8);
        }
        // laser bolts
        if (g.bolts.length) {
            ctx.save(); ctx.shadowColor = '#ff4d4d'; ctx.shadowBlur = 6; ctx.fillStyle = '#ffd0d0';
            for (const bo of g.bolts) ctx.fillRect(bo.x - 1, bo.y - 7, 2, 7);
            ctx.restore();
        }
        // paddle
        if (g.phase !== 'over') {
            const py = PADDLE_Y + p.bump * 1.5, x0 = p.x - p.w / 2;
            ctx.save();
            ctx.shadowColor = '#3dd8ff'; ctx.shadowBlur = 12;
            const pg = ctx.createLinearGradient(0, py, 0, py + PADDLE_H);
            pg.addColorStop(0, '#c8fbff'); pg.addColorStop(0.45, '#3dd8ff'); pg.addColorStop(1, '#126b8f');
            ctx.fillStyle = pg; rr(ctx, x0, py, p.w, PADDLE_H, 5); ctx.fill();
            ctx.restore();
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
        for (const b of g.balls) {
            const tr = b.trail;
            for (let i = 0; i < tr.length; i += 2) {
                const k = (i + 2) / (tr.length + 2);
                ctx.fillStyle = `rgba(255,140,235,${(k * 0.35).toFixed(3)})`;
                ctx.beginPath(); ctx.arc(tr[i], tr[i + 1], R * (0.4 + k * 0.5), 0, Math.PI * 2); ctx.fill();
            }
            ctx.save();
            ctx.shadowColor = g.timers.slow > 0 ? '#3dff8a' : '#ff6ef0'; ctx.shadowBlur = 12;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(b.x, b.y, R, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
            ctx.fillStyle = g.timers.slow > 0 ? '#9dffc4' : '#ffc2f6';
            ctx.beginPath(); ctx.arc(b.x + 0.8, b.y + 0.9, R * 0.55, 0, Math.PI * 2); ctx.fill();
        }
        // particles
        for (const f of g.fx) {
            ctx.globalAlpha = 1 - f.life / f.max;
            ctx.fillStyle = f.color;
            ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
        }
        ctx.globalAlpha = 1;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const q of g.popups) {
            const k = q.t / 900;
            ctx.globalAlpha = 1 - k * k;
            ctx.font = '900 11px ui-monospace, Menlo, monospace';
            ctx.fillStyle = q.color;
            ctx.fillText(q.text, q.x, q.y - k * 22);
        }
        ctx.globalAlpha = 1;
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
            ctx.save();
            ctx.shadowColor = '#ff4df0'; ctx.shadowBlur = 14;
            ctx.font = '900 24px ui-monospace, Menlo, monospace'; ctx.fillStyle = '#ffffff';
            ctx.fillText(g.banner.text, WW / 2, 270 - Math.min(1, bt / 300) * 6);
            ctx.restore();
            if (g.banner.sub) { ctx.font = '800 11px ui-monospace, Menlo, monospace'; ctx.fillStyle = '#3dd8ff'; ctx.fillText(g.banner.sub, WW / 2, 294); }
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

function HudTile({ label, children }) {
    return (
        <div className="flex-1 min-w-0 rounded-xl px-2.5 py-1.5 bg-black/40 border border-fuchsia-300/20">
            <div className="text-[9px] font-bold uppercase tracking-[0.2em] text-white/45 leading-none">{label}</div>
            <div className="font-mono font-black text-[18px] leading-tight tabular-nums text-cyan-200 truncate" style={{ textShadow: '0 0 12px rgba(61,216,255,0.6)' }}>{children}</div>
        </div>
    );
}

export default function BrickSmash() {
    const navigate = useNavigate();
    const canvasRef = useRef(null);
    const slotRef = useRef(null);
    const engRef = useRef(null);
    const [ui, setUi] = useState(() => ({ phase: 'start', score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, level: 1, lives: 3, newBest: false }));

    useEffect(() => {
        const eng = createBrickEngine(canvasRef.current, setUi);
        engRef.current = eng;
        const onVis = () => { if (document.hidden) eng.pause(); };
        const onDown = (e) => eng.key(e, true);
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
    const btnSub = 'flex-1 py-2 rounded-xl bg-white/10 border border-white/15 font-bold text-xs flex items-center justify-center gap-1 active:scale-95';
    const btnMain = 'btn-primary w-full !py-2.5 text-sm';
    const mainStyle = { background: 'linear-gradient(135deg,#ff4df0,#7a3dff)', boxShadow: '0 10px 25px -8px rgba(255,77,240,0.8)' };

    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden select-none text-white bg-[radial-gradient(ellipse_at_top,#3a1260_0%,#1a0a33_50%,#07030f_100%)]"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => eng()?.pointerDown(e)} onPointerMove={(e) => eng()?.pointerMove(e)}
            onPointerUp={(e) => eng()?.pointerUp(e)} onPointerCancel={() => eng()?.pointerUp()}>
            <style>{`
                .bs-scan { background: repeating-linear-gradient(0deg, rgba(0,0,0,0.2) 0px, rgba(0,0,0,0.2) 1px, transparent 1px, transparent 3px); }
                @keyframes bs-led { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
                .bs-led { animation: bs-led 2.4s ease-in-out infinite; }
            `}</style>

            <header className="shrink-0 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight truncate">Brick Smash</div>
                    <div className="text-[10px] font-mono uppercase tracking-[0.25em] text-fuchsia-300/70">Retro · Offline</div>
                </div>
                <button onClick={() => eng()?.togglePause()} disabled={!canPause}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30" aria-label={ui.phase === 'pause' ? 'Resume' : 'Pause'}>
                    {ui.phase === 'pause' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            <div className="shrink-0 flex gap-1.5 px-3 pb-2">
                <HudTile label="Score">{ui.score}</HudTile>
                <HudTile label="Best">{ui.best}</HudTile>
                <HudTile label="Level">{ui.level}</HudTile>
                <HudTile label="Lives">
                    <span className="flex items-center gap-0.5 h-[27px]">
                        {Array.from({ length: Math.max(0, ui.lives) }).map((_, i) => <Heart key={i} size={13} className="text-pink-400 shrink-0" fill="currentColor" />)}
                    </span>
                </HudTile>
            </div>

            <div className="flex-1 min-h-0 w-full flex flex-col items-center gap-1.5 px-3 pb-[max(env(safe-area-inset-bottom),10px)]">
                <div className="flex-1 min-h-0 w-full max-w-[440px] rounded-[26px] p-[3px]"
                    style={{ background: 'linear-gradient(160deg,#ff7af5 0%,#5a1f7a 30%,#150a2a 70%,#3dd8ff 100%)', boxShadow: '0 18px 40px -14px rgba(0,0,0,.8), 0 0 30px rgba(255,77,240,.15)' }}>
                    <div className="h-full rounded-[23px] flex flex-col px-[10px] pt-[7px] pb-[10px]" style={{ background: 'linear-gradient(180deg,#221433,#100919)' }}>
                        <div className="shrink-0 h-[18px] flex items-center justify-between px-1 mb-[6px]">
                            <div className="flex items-center gap-1.5">
                                <span className="bs-led w-2 h-2 rounded-full bg-fuchsia-400 shadow-[0_0_8px_#e879f9]" />
                                <span className="text-[9px] font-mono font-bold tracking-[0.3em] text-white/40">SV·RETRO</span>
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
                                            {(ui.phase === 'start' || ui.phase === 'pause' || ui.phase === 'over') && (
                                                <motion.div key={ui.phase} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                                                    className="absolute inset-0 overflow-y-auto no-scrollbar flex p-2 bg-black/45">
                                                    <motion.div initial={{ scale: 0.92, y: 8 }} animate={{ scale: 1, y: 0 }}
                                                        className="m-auto w-full max-w-[250px] p-3.5 text-center rounded-2xl bg-[#140a24]/92 border border-fuchsia-300/30 shadow-[0_0_30px_rgba(255,77,240,0.25)]">
                                                        {ui.phase === 'start' && (<>
                                                            <div className="font-mono font-black uppercase text-[26px] leading-none tracking-[0.08em] text-transparent bg-clip-text bg-gradient-to-b from-white via-fuchsia-200 to-fuchsia-400"
                                                                style={{ filter: 'drop-shadow(0 0 10px rgba(255,77,240,0.6))' }}>Brick<br />Smash</div>
                                                            <div className="text-[9px] font-mono font-bold uppercase tracking-[0.3em] mt-1.5 text-white/50">Classic · Offline</div>
                                                            <div className="mt-2 font-mono text-xs font-bold text-amber-200/90">BEST {ui.best}</div>
                                                            <button onClick={() => eng()?.start()} className={`mt-3 ${btnMain}`} style={mainStyle}><Play size={15} fill="currentColor" />Play</button>
                                                            <div className="mt-2.5 grid grid-cols-5 gap-1">
                                                                {Object.entries(CAPS).map(([k, c]) => (
                                                                    <div key={k} className="flex flex-col items-center gap-0.5">
                                                                        <span className="w-6 h-3 rounded-full text-[8px] font-black leading-3 text-[#14051f]" style={{ background: c.color, boxShadow: `0 0 8px ${c.color}` }}>{c.letter}</span>
                                                                        <span className="text-[7.5px] font-mono text-white/55 leading-none">{c.label.replace('+1 ', '')}</span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                            <div className="mt-2 text-[9.5px] font-mono leading-snug text-white/45">Drag anywhere to move · tap to launch · steel never breaks</div>
                                                        </>)}
                                                        {ui.phase === 'pause' && (<>
                                                            <div className="font-mono font-black text-[22px] uppercase tracking-[0.15em] text-fuchsia-200">Paused</div>
                                                            <div className="font-mono text-[11px] font-bold mt-0.5 text-white/60">SCORE {ui.score} · LEVEL {ui.level}</div>
                                                            <button onClick={() => eng()?.resume()} className={`mt-2.5 ${btnMain}`} style={mainStyle}><Play size={15} fill="currentColor" />Resume</button>
                                                            <div className="mt-2 flex gap-1.5">
                                                                <button onClick={() => eng()?.start()} className={btnSub}><RotateCcw size={13} />Restart</button>
                                                                <button onClick={() => navigate('/')} className={btnSub}><HomeIcon size={13} />Home</button>
                                                            </div>
                                                        </>)}
                                                        {ui.phase === 'over' && (<>
                                                            <div className="font-mono font-black text-[22px] uppercase tracking-[0.12em] text-rose-300" style={{ textShadow: '0 0 14px rgba(255,77,109,0.6)' }}>Game over</div>
                                                            <div className="font-mono font-black text-[36px] leading-none mt-1 tabular-nums">{ui.score}</div>
                                                            <div className={`mt-1 font-mono text-[11px] font-bold ${ui.newBest ? 'text-amber-300' : 'text-white/55'}`}>{ui.newBest ? '★ NEW BEST ★' : `BEST ${ui.best}`}</div>
                                                            <div className="font-mono text-[10px] mt-0.5 text-white/45">REACHED LEVEL {ui.level}</div>
                                                            <button onClick={() => eng()?.start()} className={`mt-2.5 ${btnMain}`} style={mainStyle}><RotateCcw size={14} />Play again</button>
                                                            <div className="mt-2 flex gap-1.5">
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
                <div className="shrink-0 text-center text-[11px] font-mono text-fuchsia-200/55">Drag anywhere to move · tap to launch</div>
            </div>
        </div>
    );
}
