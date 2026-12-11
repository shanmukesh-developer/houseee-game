import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home as HomeIcon, Crown, HelpCircle, Zap } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Pinball Blitz ───────────────────────────────────────────────
// Portrait table on a 360×640 world. Fixed 1/480 s physics step: ball vs
// segment/capsule/circle colliders, flippers as rotating capsules whose surface
// velocity is transferred to the ball. Plunger with skill shot, pop bumpers,
// slingshots, top lanes (playfield multiplier), BLITZ drop targets that light the
// ramp for multiball, ball save, 3 balls, no tilt.
// Twist: CHAIN LIGHTNING — hit all three pop bumpers within 3 s and lightning
// arcs between them for a jackpot that grows every time you chain it.

const BEST_KEY = 'sv_pinball_best';
const SEEN_KEY = 'sv_seen_pinball';
const WW = 360, WH = 640, R = 9;
const STEP = 1 / 480;
const BALLS = 3;
const SAVE_TIME = 8;
const CHAIN_WINDOW = 3;
const LANE_X = [124, 164, 204];
const LETTERS = ['B', 'L', 'I', 'T', 'Z'];
const BUMPERS = [{ x: 120, y: 252, c: '#ff4fd8' }, { x: 208, y: 252, c: '#3dd8ff' }, { x: 164, y: 320, c: '#ffd23d' }];
const BR = 22;
const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); } catch { /* storage blocked */ } },
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mx = (x) => 328 - x; // mirror across the playfield centre (x = 164)

// ── static table geometry ───────────────────────────────────────
function buildTable() {
    const segs = [];
    const seg = (ax, ay, bx, by, o = {}) => segs.push({ ax, ay, bx, by, r: 0, e: 0.45, kind: 'wall', ...o });
    // top arc (ball rolls on the inside)
    const N = 30;
    for (let i = 0; i < N; i++) {
        const a0 = Math.PI + (i / N) * Math.PI, a1 = Math.PI + ((i + 1) / N) * Math.PI;
        seg(180 + 170 * Math.cos(a0), 180 + 170 * Math.sin(a0), 180 + 170 * Math.cos(a1), 180 + 170 * Math.sin(a1), { e: 0.3 });
    }
    seg(10, 180, 10, 486);
    seg(10, 486, 105.7, 558.4, { e: 0.3 });
    seg(318, 150, 318, 640, { e: 0.3 });
    seg(318, 486, 222.3, 558.4, { e: 0.3 });
    seg(350, 180, 350, 640, { e: 0.3 });
    seg(318, 150, 350, 150, { oneway: true, e: 0.3, kind: 'gate' });
    // ramp mouth guide
    seg(64, 192, 70, 262, { r: 3, e: 0.5 });
    // slingshots: A-B and B-C passive, A-C kicker
    for (const s of [1, -1]) {
        const X = (x) => (s > 0 ? x : mx(x));
        seg(X(44), 410, X(44), 474, { r: 2, e: 0.5 });
        seg(X(44), 474, X(84), 503, { r: 2, e: 0.5 });
        seg(X(44), 410, X(84), 503, { r: 3, e: 0.4, kind: 'sling', side: s });
    }
    // top lane guides
    for (const x of [104, 144, 184, 224]) seg(x, 92, x, 130, { r: 3, e: 0.5 });
    // BLITZ drop targets
    LETTERS.forEach((_, i) => { const cx = 124 + i * 20; seg(cx - 8, 396, cx + 8, 396, { r: 3.5, e: 0.35, kind: 'target', id: i }); });
    const circles = BUMPERS.map((b, i) => ({ x: b.x, y: b.y, r: BR, kind: 'bumper', id: i }));
    // posts at the slingshot tops and lane-guide tips
    for (const p of [[44, 410], [mx(44), 410], [64, 192]]) circles.push({ x: p[0], y: p[1], r: 4, kind: 'post' });
    return { segs, circles };
}
const TABLE = buildTable();
// ramp habitrail path (ball rides it above the playfield)
function rampPoint(t) {
    const cub = (p0, p1, p2, p3, u) => {
        const v = 1 - u;
        return [v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0], v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1]];
    };
    if (t < 0.55) return cub([37, 214], [22, 40], [190, 8], [288, 92], t / 0.55);
    return cub([288, 92], [312, 130], [301, 300], [301, 432], (t - 0.55) / 0.45);
}
const RAMP_PTS = Array.from({ length: 61 }, (_, i) => rampPoint(i / 60));

function createPinballEngine(canvas, emit) {
    const ctx = canvas.getContext('2d');
    const g = {
        phase: 'start', score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, newBest: false, ball: 1,
        balls: [], flip: [mkFlipper(1), mkFlipper(-1)], keys: { l: false, r: false },
        mult: 1, lanes: [false, false, false], targets: [true, true, true, true, true], targetResetT: 0,
        mbLit: false, multiball: false, saveT: 0, saveUsed: false, skillLane: -1, skillT: 0,
        chainSet: new Set(), chainT0: -99, chainLevel: 0, bolts: [], plungeHold: false, pull: 0, autoLaunch: [],
        bumpFlash: [0, 0, 0], slingFlash: [0, 0], laneFlash: [0, 0, 0], rampFlash: 0, rampT: 0, combo: 0,
        stats: { ramps: 0, chains: 0, jackpots: 0, maxMult: 1, bumps: 0, targets: 0 }, ballStats: null,
        fx: [], popups: [], banner: null, drainT: 0, t: 0, acc: 0, sndT: {},
        s: 1, dpr: 1, cssW: WW, cssH: WH, availW: 360, availH: 640, table: null, ramp: null, spr: null, dirty: true,
    };
    let raf = 0, last = 0, lastKey = '';
    const pointers = new Map();

    function mkFlipper(side) {
        return { side, px: side > 0 ? 100 : 228, py: 566, L: 50, r0: 9.5, r1: 5, th: 0.52, w: 0, rest: 0.52, up: -0.45 };
    }
    function push() {
        const ui = {
            phase: g.phase, score: g.score, best: Math.max(g.best, g.score), ball: g.ball, mult: g.mult, newBest: g.newBest,
            multiball: g.multiball, mbLit: g.mbLit, ramps: g.stats.ramps, chains: g.stats.chains, maxMult: g.stats.maxMult, jackpots: g.stats.jackpots,
        };
        const key = Object.values(ui).join('|');
        if (key !== lastKey) { lastKey = key; emit(ui); }
    }

    // ── sizing / cached art ───────────────────────────────────
    function fit() {
        const s = Math.max(0.3, Math.min(g.availW / WW, g.availH / WH));
        g.s = s; g.cssW = Math.floor(WW * s); g.cssH = Math.floor(WH * s);
        g.dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(g.cssW * g.dpr); canvas.height = Math.round(g.cssH * g.dpr);
        canvas.style.width = g.cssW + 'px'; canvas.style.height = g.cssH + 'px';
        g.table = makeLayer(); drawTable(g.table.getContext('2d'));
        g.ramp = makeLayer(); drawRamp(g.ramp.getContext('2d'));
        buildSprites();
        g.dirty = true;
    }
    function makeLayer() { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; return c; }
    const worldT = (x) => x.setTransform(g.dpr * g.s, 0, 0, g.dpr * g.s, 0, 0);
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
        rg.addColorStop(0, `rgba(${rgb},${a})`); rg.addColorStop(0.4, `rgba(${rgb},${a * 0.35})`); rg.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = rg; x.fillRect(0, 0, w, h);
    };
    const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const shade = (h, k) => { const c = hexRgb(h); const t = k > 0 ? 255 : 0; const a = Math.abs(k); return `rgb(${c.map((v) => Math.round(v + (t - v) * a)).join(',')})`; };

    function buildSprites() {
        const bump = (col, lit) => sprite(BR * 3.2, BR * 3.2, (x, w) => {
            const c = w / 2;
            if (lit) glow(hexRgb(col).join(','), 0.85)(x, w, w);
            const rg = x.createRadialGradient(c - BR * 0.35, c - BR * 0.45, BR * 0.1, c, c, BR * 0.82);
            rg.addColorStop(0, lit ? '#ffffff' : shade(col, 0.55)); rg.addColorStop(0.5, lit ? shade(col, 0.4) : col); rg.addColorStop(1, shade(col, -0.45));
            x.fillStyle = rg; x.beginPath(); x.arc(c, c, BR * 0.82, 0, Math.PI * 2); x.fill();
            x.strokeStyle = 'rgba(255,255,255,0.75)'; x.lineWidth = 1.4; x.beginPath(); x.arc(c, c, BR * 0.55, 0, Math.PI * 2); x.stroke();
            x.fillStyle = 'rgba(255,255,255,0.7)'; x.beginPath(); x.ellipse(c - BR * 0.3, c - BR * 0.4, BR * 0.28, BR * 0.13, -0.5, 0, Math.PI * 2); x.fill();
            x.font = '900 9px Outfit, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
            x.fillStyle = lit ? '#2a0a3e' : 'rgba(255,255,255,0.85)'; x.fillText('100', c, c + 1);
        });
        const flipper = (side) => sprite(66, 26, (x) => {
            // local frame: pivot at (13,13), pointing +x
            const L = 50, r0 = 9.5, r1 = 5, ox = 13, oy = 13;
            const path = () => {
                x.beginPath();
                x.arc(ox, oy, r0, Math.PI / 2, Math.PI * 1.5);
                x.lineTo(ox + L, oy - r1);
                x.arc(ox + L, oy, r1, -Math.PI / 2, Math.PI / 2);
                x.closePath();
            };
            x.shadowColor = side > 0 ? '#ff4fd8' : '#3dd8ff'; x.shadowBlur = 8;
            path();
            const fg = x.createLinearGradient(0, oy - r0, 0, oy + r0);
            fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.35, side > 0 ? '#ffb3f0' : '#b3f2ff'); fg.addColorStop(1, side > 0 ? '#c0249c' : '#1b8fb8');
            x.fillStyle = fg; x.fill();
            x.shadowBlur = 0;
            x.strokeStyle = side > 0 ? '#ff4fd8' : '#3dd8ff'; x.lineWidth = 2.2; path(); x.stroke();
            x.fillStyle = '#2a0a3e'; x.beginPath(); x.arc(ox, oy, 3, 0, Math.PI * 2); x.fill();
            x.fillStyle = 'rgba(255,255,255,0.8)'; x.beginPath(); x.ellipse(ox + L * 0.45, oy - r0 * 0.45, L * 0.32, 1.4, 0, 0, Math.PI * 2); x.fill();
        });
        g.spr = {
            bump: BUMPERS.map((b) => bump(b.c, false)),
            bumpLit: BUMPERS.map((b) => bump(b.c, true)),
            flipL: flipper(1), flipR: flipper(-1),
            ball: sprite(R * 2 + 2, R * 2 + 2, (x, w) => {
                const c = w / 2;
                const rg = x.createRadialGradient(c - R * 0.35, c - R * 0.4, R * 0.1, c, c, R);
                rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.35, '#e7e9f5'); rg.addColorStop(0.75, '#8e93b0'); rg.addColorStop(1, '#41435c');
                x.fillStyle = rg; x.beginPath(); x.arc(c, c, R, 0, Math.PI * 2); x.fill();
                x.fillStyle = 'rgba(255,120,230,0.35)'; x.beginPath(); x.ellipse(c + R * 0.3, c + R * 0.45, R * 0.45, R * 0.2, -0.4, 0, Math.PI * 2); x.fill();
            }),
            glowBall: sprite(46, 46, glow('200,170,255', 0.55)),
            glowY: sprite(30, 30, glow('255,210,61', 0.9)),
            glowP: sprite(30, 30, glow('255,79,216', 0.9)),
            glowC: sprite(30, 30, glow('61,216,255', 0.9)),
            glowG: sprite(30, 30, glow('61,255,138', 0.9)),
            plunger: sprite(24, 6, (x) => {
                const pg = x.createLinearGradient(0, 0, 24, 0);
                pg.addColorStop(0, '#9aa3c8'); pg.addColorStop(0.5, '#ffffff'); pg.addColorStop(1, '#6a7090');
                x.fillStyle = pg; x.fillRect(0, 0, 24, 6);
            }),
        };
    }

    function drawTable(x) {
        worldT(x);
        const bg = x.createLinearGradient(0, 0, 0, WH);
        bg.addColorStop(0, '#1d0636'); bg.addColorStop(0.55, '#290a46'); bg.addColorStop(1, '#12031f');
        x.fillStyle = bg; x.fillRect(0, 0, WW, WH);
        // perspective grid inlay
        x.save();
        x.strokeStyle = 'rgba(160,90,255,0.08)'; x.lineWidth = 1;
        for (let i = -10; i <= 10; i++) { x.beginPath(); x.moveTo(164 + i * 10, 330); x.lineTo(164 + i * 44, WH); x.stroke(); }
        for (let i = 0; i < 9; i++) { const y = 330 + Math.pow(i / 8, 1.7) * (WH - 330); x.beginPath(); x.moveTo(0, y); x.lineTo(WW, y); x.stroke(); }
        x.restore();
        // soft pools of light
        for (const [cx, cy, rgb, rad] of [[164, 285, '255,79,216', 120], [164, 470, '61,216,255', 90], [40, 260, '61,255,138', 70]]) {
            const rg = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
            rg.addColorStop(0, `rgba(${rgb},0.12)`); rg.addColorStop(1, `rgba(${rgb},0)`);
            x.fillStyle = rg; x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
        }
        // plunger lane floor
        x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(318, 150, 32, WH - 150);
        // logo inlay
        x.save();
        x.translate(164, 455); x.rotate(-0.08);
        x.font = '900 30px Outfit, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.strokeStyle = 'rgba(255,79,216,0.18)'; x.lineWidth = 6; x.strokeText('BLITZ', 0, 0);
        x.fillStyle = 'rgba(255,255,255,0.07)'; x.fillText('BLITZ', 0, 0);
        x.restore();
        // ramp entrance chevrons (lit live), lane/mult insert sockets
        x.fillStyle = 'rgba(255,255,255,0.07)';
        for (const lx of LANE_X) { x.beginPath(); x.arc(lx, 152, 6.5, 0, Math.PI * 2); x.fill(); }
        for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(134 + i * 20, 528, 7.5, 0, Math.PI * 2); x.fill(); }
        // neon walls
        const neon = (col, lw, fn) => {
            x.save(); x.lineCap = 'round'; x.lineJoin = 'round';
            x.strokeStyle = col; x.lineWidth = lw; x.shadowColor = col; x.shadowBlur = 10;
            x.beginPath(); fn(); x.stroke();
            x.shadowBlur = 0; x.strokeStyle = 'rgba(255,255,255,0.7)'; x.lineWidth = lw * 0.35; x.beginPath(); fn(); x.stroke();
            x.restore();
        };
        neon('#ff4fd8', 4, () => {
            x.moveTo(10, 486); x.lineTo(10, 180); x.arc(180, 180, 170, Math.PI, 0); x.lineTo(350, 640);
        });
        neon('#3dd8ff', 3.5, () => { x.moveTo(10, 486); x.lineTo(103, 556); x.moveTo(318, 486); x.lineTo(225, 556); x.moveTo(318, 640); x.lineTo(318, 150); });
        neon('#ffd23d', 2.5, () => { x.moveTo(318, 150); x.lineTo(350, 150); });
        neon('#3dff8a', 3, () => { x.moveTo(64, 192); x.lineTo(70, 262); });
        neon('#b48cff', 3, () => { for (const lx of [104, 144, 184, 224]) { x.moveTo(lx, 92); x.lineTo(lx, 130); } });
        // slingshots
        for (const s of [1, -1]) {
            const X = (v) => (s > 0 ? v : mx(v));
            x.save();
            x.beginPath(); x.moveTo(X(44), 410); x.lineTo(X(44), 474); x.lineTo(X(84), 503); x.closePath();
            const sg = x.createLinearGradient(X(44), 410, X(84), 503);
            sg.addColorStop(0, '#5a1f8a'); sg.addColorStop(1, '#2a0a46');
            x.fillStyle = sg; x.fill();
            x.strokeStyle = '#b48cff'; x.lineWidth = 2; x.stroke();
            x.restore();
            neon('#ffffff', 3, () => { x.moveTo(X(44), 410); x.lineTo(X(84), 503); });
        }
        // bumper skirts
        for (const b of BUMPERS) {
            x.fillStyle = 'rgba(0,0,0,0.45)'; x.beginPath(); x.arc(b.x + 2, b.y + 4, BR + 1, 0, Math.PI * 2); x.fill();
            x.fillStyle = '#1a0830'; x.beginPath(); x.arc(b.x, b.y, BR, 0, Math.PI * 2); x.fill();
            x.strokeStyle = b.c; x.lineWidth = 2; x.stroke();
        }
        // flipper area labels
        x.font = '800 8px Outfit, system-ui, sans-serif'; x.textAlign = 'center';
        x.fillStyle = 'rgba(255,255,255,0.18)';
        x.fillText('LANES = MULTIPLIER', 164, 80);
        x.fillText('RAMP', 37, 330);
    }
    function drawRamp(x) {
        worldT(x);
        x.lineCap = 'round'; x.lineJoin = 'round';
        const pathIt = () => { x.beginPath(); RAMP_PTS.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); };
        x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = 28; x.save(); x.translate(3, 5); pathIt(); x.stroke(); x.restore();
        x.strokeStyle = 'rgba(61,255,138,0.55)'; x.lineWidth = 26; x.shadowColor = '#3dff8a'; x.shadowBlur = 8; pathIt(); x.stroke(); x.shadowBlur = 0;
        x.globalCompositeOperation = 'destination-out';
        x.strokeStyle = 'rgba(0,0,0,0.8)'; x.lineWidth = 21; pathIt(); x.stroke();
        x.globalCompositeOperation = 'source-over';
        x.strokeStyle = 'rgba(61,255,138,0.10)'; x.lineWidth = 21; pathIt(); x.stroke();
        x.strokeStyle = 'rgba(255,255,255,0.25)'; x.lineWidth = 1.2; x.setLineDash([2, 7]); pathIt(); x.stroke(); x.setLineDash([]);
    }

    // ── fx ─────────────────────────────────────────────────────
    function burst(px, py, color, n, spd = 120) {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, s = spd * (0.3 + Math.random());
            g.fx.push({ x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.3 + Math.random() * 0.4, color, size: 1.4 + Math.random() * 2 });
        }
        if (g.fx.length > 240) g.fx.splice(0, g.fx.length - 240);
    }
    function popup(px, py, text, color, big) { g.popups.push({ x: px, y: py, text, color, t: 0, big }); }
    function banner(text, sub, color = '#ffffff', dur = 1.6) { g.banner = { text, sub, color, t: 0, dur }; }
    function sfx(type, gap = 45, opts) {
        const now = performance.now();
        if (now - (g.sndT[type] || 0) < gap) return;
        g.sndT[type] = now;
        playSound(type, { shakeScreen: false, ...opts });
    }
    function add(pts, px, py, color = '#ffe9a8', big = false) {
        const v = Math.round(pts * g.mult * (g.multiball ? 2 : 1));
        g.score += v;
        if (px !== undefined) popup(px, py, `+${v.toLocaleString('en-IN')}`, color, big);
        return v;
    }

    // ── collisions ─────────────────────────────────────────────
    function collideSeg(b, s) {
        const abx = s.bx - s.ax, aby = s.by - s.ay;
        const t = clamp(((b.x - s.ax) * abx + (b.y - s.ay) * aby) / (abx * abx + aby * aby), 0, 1);
        const px = s.ax + abx * t, py = s.ay + aby * t;
        const dx = b.x - px, dy = b.y - py;
        const rr = R + s.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) return 0;
        const d = Math.sqrt(d2) || 1e-6;
        const nx = dx / d, ny = dy / d;
        if (s.oneway && (ny > 0 || b.vy < 0)) return 0;
        b.x += nx * (rr - d); b.y += ny * (rr - d);
        const vn = b.vx * nx + b.vy * ny;
        if (vn >= 0) return 0.001;
        b.vx -= (1 + s.e) * vn * nx; b.vy -= (1 + s.e) * vn * ny;
        const tx = -ny, ty = nx, vt = b.vx * tx + b.vy * ty;
        b.vx -= vt * 0.015 * tx; b.vy -= vt * 0.015 * ty;
        b.nx = nx; b.ny = ny;
        return -vn;
    }
    function collideCircle(b, c, e) {
        const dx = b.x - c.x, dy = b.y - c.y;
        const rr = R + c.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) return 0;
        const d = Math.sqrt(d2) || 1e-6;
        const nx = dx / d, ny = dy / d;
        b.x = c.x + nx * rr; b.y = c.y + ny * rr;
        const vn = b.vx * nx + b.vy * ny;
        b.nx = nx; b.ny = ny;
        if (vn >= 0) return 0.001;
        b.vx -= (1 + e) * vn * nx; b.vy -= (1 + e) * vn * ny;
        return -vn;
    }
    function flipTip(f) { const a = f.side > 0 ? f.th : Math.PI - f.th; return [f.px + Math.cos(a) * f.L, f.py + Math.sin(a) * f.L]; }
    function collideFlipper(b, f) {
        const [tx, ty] = flipTip(f);
        const abx = tx - f.px, aby = ty - f.py;
        const t = clamp(((b.x - f.px) * abx + (b.y - f.py) * aby) / (f.L * f.L), 0, 1);
        const px = f.px + abx * t, py = f.py + aby * t;
        const rad = f.r0 + (f.r1 - f.r0) * t;
        const dx = b.x - px, dy = b.y - py;
        const rr = R + rad;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) return false;
        const d = Math.sqrt(d2) || 1e-6;
        const nx = dx / d, ny = dy / d;
        b.x += nx * (rr - d); b.y += ny * (rr - d);
        // surface velocity of the flipper at the contact point (ω × r)
        const om = f.side > 0 ? f.w : -f.w;
        const cx = px - nx * rad, cy = py - ny * rad;
        const vsx = -om * (cy - f.py), vsy = om * (cx - f.px);
        let rx = b.vx - vsx, ry = b.vy - vsy;
        const vn = rx * nx + ry * ny;
        if (vn < 0) {
            const e = Math.abs(f.w) > 1 ? 0.35 : 0.2;
            rx -= (1 + e) * vn * nx; ry -= (1 + e) * vn * ny;
            const tnx = -ny, tny = nx, vt = rx * tnx + ry * tny;
            rx -= vt * 0.04 * tnx; ry -= vt * 0.04 * tny;
            b.vx = rx + vsx; b.vy = ry + vsy;
            if (Math.abs(f.w) > 1 && -vn > 200) g.combo = 0;
        }
        return true;
    }

    // ── events ─────────────────────────────────────────────────
    function hitBumper(i, b) {
        const B = BUMPERS[i];
        const sp = Math.hypot(b.vx, b.vy);
        const out = Math.max(560, sp * 0.6);
        b.vx = b.nx * out; b.vy = b.ny * out;
        g.bumpFlash[i] = 1;
        g.stats.bumps++; g.ballStats.bumps++;
        add(100, B.x, B.y - BR - 6, '#ffe9a8');
        burst(B.x + b.nx * BR, B.y + b.ny * BR, B.c, 7, 140);
        sfx('pop', 40, { haptic: true });
        // chain lightning
        if (g.t - g.chainT0 > CHAIN_WINDOW) { g.chainSet.clear(); g.chainT0 = g.t; }
        g.chainSet.add(i);
        if (g.chainSet.size === 3) {
            g.chainSet.clear(); g.chainT0 = -99;
            g.chainLevel++; g.stats.chains++;
            const v = add(5000 * g.chainLevel, 164, 285, '#c8f6ff', true);
            g.bolts = [{ t: 0, seed: Math.random() }];
            banner('CHAIN LIGHTNING', `+${v.toLocaleString('en-IN')} · next ×${g.chainLevel + 1}`, '#c8f6ff', 1.7);
            for (const BB of BUMPERS) burst(BB.x, BB.y, '#c8f6ff', 10, 160);
            playSound('cut', { shakeScreen: false });
            shake('soft');
        }
    }
    function hitSling(sd, b, imp) {
        if (imp < 110) return;
        const nx = b.nx, ny = b.ny;
        b.vx += nx * 470; b.vy += ny * 470;
        g.slingFlash[sd > 0 ? 0 : 1] = 1;
        add(20);
        burst(b.x - nx * R, b.y - ny * R, '#ffffff', 5, 90);
        sfx('mark', 50, { haptic: true });
    }
    function hitTarget(i, b) {
        g.targets[i] = false;
        g.stats.targets++; g.ballStats.targets++;
        add(250, 124 + i * 20, 384, '#ffd23d');
        burst(124 + i * 20, 396, '#ffd23d', 8, 100);
        sfx('place', 40, { haptic: true });
        if (b.vy < 0) b.vy *= 0.7;
        if (g.targets.every((v) => !v)) {
            const v = add(2500);
            if (!g.mbLit && !g.multiball) { g.mbLit = true; banner('MULTIBALL LIT', 'Shoot the RAMP', '#3dff8a'); }
            else banner('BLITZ COMPLETE', `+${v.toLocaleString('en-IN')}`, '#ffd23d', 1.3);
            playSound('clear', { shakeScreen: false });
            g.targetResetT = 1.2;
        }
    }
    function laneRoll(i) {
        if (g.skillLane >= 0 && g.skillT > 0) {
            if (i === g.skillLane) { const v = add(2000, LANE_X[i], 170, '#ffd23d', true); banner('SKILL SHOT', `+${v.toLocaleString('en-IN')}`, '#ffd23d', 1.3); playSound('coin', { shakeScreen: false }); }
            g.skillLane = -1;
        }
        g.laneFlash[i] = 1;
        if (g.lanes[i]) { add(100); return; }
        g.lanes[i] = true;
        add(300, LANE_X[i], 170);
        sfx('tick', 30, { haptic: false });
        if (g.lanes.every(Boolean)) {
            g.lanes = [false, false, false];
            if (g.mult < 5) {
                g.mult++; g.stats.maxMult = Math.max(g.stats.maxMult, g.mult);
                banner(`${g.mult}X PLAYFIELD`, 'Every point multiplied', '#b48cff', 1.4);
                playSound('ladder', { shakeScreen: false });
            } else { add(3000, 164, 140, '#b48cff', true); playSound('coin', { shakeScreen: false }); }
            for (const lx of LANE_X) burst(lx, 152, '#ffd23d', 8, 90);
        }
    }
    function startRamp(b) {
        b.ramp = 0;
        g.stats.ramps++; g.ballStats.ramps++;
        g.rampFlash = 1;
        g.combo++;
        const combo = Math.min(g.combo, 4);
        sfx('boost', 60);
        if (g.multiball) {
            g.stats.jackpots++;
            const v = add(5000 * combo, 164, 200, '#3dff8a', true);
            banner('JACKPOT', `+${v.toLocaleString('en-IN')}`, '#3dff8a', 1.5);
            playSound('combo', { shakeScreen: false });
            shake('soft');
        } else if (g.mbLit) {
            g.mbLit = false;
            add(1000, 37, 200, '#3dff8a', true);
            startMultiball();
        } else {
            add(1000 * combo, 37, 200, '#3dff8a', true);
            if (combo > 1) banner(`RAMP COMBO ×${combo}`, null, '#3dff8a', 1.1);
        }
    }
    function startMultiball() {
        g.multiball = true;
        g.saveT = Math.max(g.saveT, 10);
        g.autoLaunch.push(0.5, 1.4);
        g.targets = [true, true, true, true, true];
        banner('MULTIBALL!', 'All scores ×2 · ramp = JACKPOT', '#3dff8a', 2);
        playSound('combo', { shakeScreen: false });
        shake('medium');
    }
    function newBall(inLane = true) {
        const b = { x: 334, y: 600, vx: 0, vy: 0, lane: inLane, ramp: -1, trail: [], still: 0 };
        g.balls.push(b);
        return b;
    }
    function launch(b, power) {
        b.lane = false;
        b.vx = 0; b.vy = -(1080 + power * 720);
        b.launched = true;
        sfx('shoot', 0);
    }

    // ── simulation step ────────────────────────────────────────
    function stepFlippers(h) {
        g.flip.forEach((f, i) => {
            const pressed = i === 0 ? g.keys.l : g.keys.r;
            const target = pressed ? f.up : f.rest;
            const sp = pressed ? 30 : 17;
            const d = target - f.th;
            if (Math.abs(d) < 1e-4) { f.w = 0; return; }
            f.w = Math.sign(d) * sp;
            const nth = f.th + f.w * h;
            if ((d > 0 && nth >= target) || (d < 0 && nth <= target)) { f.th = target; } else f.th = nth;
        });
    }
    function step(h) {
        stepFlippers(h);
        const grav = 1300 * (1 + Math.min(0.14, g.score / 500000));
        for (const b of g.balls) {
            if (b.dead) continue;
            if (b.ramp >= 0) {
                b.ramp += h / 0.85;
                const [px, py] = rampPoint(Math.min(1, b.ramp));
                b.x = px; b.y = py;
                if (b.ramp >= 1) { b.ramp = -1; b.vx = 0; b.vy = 260; }
                continue;
            }
            if (b.lane && b.held) continue;
            b.vy += grav * h;
            const sp = Math.hypot(b.vx, b.vy);
            if (sp > 2300) { b.vx *= 2300 / sp; b.vy *= 2300 / sp; }
            const oy = b.y;
            b.x += b.vx * h; b.y += b.vy * h;
            // plunger lane floor
            if (b.x > 318 && b.y > 600) {
                b.y = 600; if (b.vy > 0) b.vy = -b.vy * 0.25; b.vx = 0;
                if (Math.abs(b.vy) < 40) { b.vy = 0; b.lane = true; }
            }
            for (const s of TABLE.segs) {
                if (s.kind === 'target' && !g.targets[s.id]) continue;
                const imp = collideSeg(b, s);
                if (!imp) continue;
                if (s.kind === 'sling') hitSling(s.side, b, imp);
                else if (s.kind === 'target' && imp > 60) hitTarget(s.id, b);
                else if (imp > 260) sfx('tick', 70, { haptic: false });
            }
            for (const c of TABLE.circles) {
                const imp = collideCircle(b, c, c.kind === 'bumper' ? 0.5 : 0.5);
                if (imp > 1 && c.kind === 'bumper') hitBumper(c.id, b);
            }
            for (const f of g.flip) collideFlipper(b, f);
            // sensors
            if (b.vy < -300 && b.x > 12 && b.x < 62 && oy >= 214 && b.y < 214) startRamp(b);
            if (b.vy > 0 && oy < 118 && b.y >= 118) {
                for (let i = 0; i < 3; i++) if (Math.abs(b.x - LANE_X[i]) < 16) laneRoll(i);
            }
            if (b.y > WH + 30) b.dead = true;
        }
        // ball vs ball
        for (let i = 0; i < g.balls.length; i++) for (let j = i + 1; j < g.balls.length; j++) {
            const a = g.balls[i], c = g.balls[j];
            if (a.dead || c.dead || a.ramp >= 0 || c.ramp >= 0) continue;
            const dx = c.x - a.x, dy = c.y - a.y, d2 = dx * dx + dy * dy;
            if (d2 >= 4 * R * R || d2 < 1e-6) continue;
            const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, pen = 2 * R - d;
            a.x -= nx * pen / 2; a.y -= ny * pen / 2; c.x += nx * pen / 2; c.y += ny * pen / 2;
            const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
            if (rv < 0) { const j2 = -(1 + 0.9) * rv / 2; a.vx -= j2 * nx; a.vy -= j2 * ny; c.vx += j2 * nx; c.vy += j2 * ny; }
        }
    }

    function drained() {
        const dead = g.balls.filter((b) => b.dead);
        if (!dead.length) return;
        g.balls = g.balls.filter((b) => !b.dead);
        for (let k = 0; k < dead.length; k++) {
            if (g.saveT > 0) {
                g.autoLaunch.push(0.6);
                banner('BALL SAVED', null, '#3dd8ff', 1.2);
                playSound('turn', { shakeScreen: false });
                continue;
            }
            if (g.balls.length + g.autoLaunch.length > 0) continue;
            endBall();
            return;
        }
        if (g.multiball && g.balls.length + g.autoLaunch.length <= 1) {
            g.multiball = false;
            banner('MULTIBALL OVER', null, '#b48cff', 1.2);
        }
    }
    function endBall() {
        const st = g.ballStats;
        const bonus = (st.bumps * 20 + st.targets * 150 + st.ramps * 500) * g.mult;
        g.score += bonus;
        g.phase = 'drain'; g.drainT = 0;
        g.multiball = false; g.combo = 0;
        banner(g.ball >= BALLS ? 'LAST BALL LOST' : 'BALL LOST', bonus ? `BONUS +${bonus.toLocaleString('en-IN')}` : null, '#ff9db0', 2);
        playSound('hit', { shakeScreen: false });
        shake('soft');
        push();
    }
    function serveBall() {
        g.mult = 1; g.lanes = [false, false, false]; g.saveT = 0; g.saveUsed = false;
        g.ballStats = { bumps: 0, targets: 0, ramps: 0 };
        g.balls = []; g.autoLaunch = [];
        newBall(true);
        g.phase = 'plunge'; g.pull = 0; g.plungeHold = false;
        g.skillLane = Math.floor(Math.random() * 3); g.skillT = 0;
        push();
    }
    function newGame() {
        Object.assign(g, {
            score: 0, newBest: false, ball: 1, mult: 1, targets: [true, true, true, true, true], mbLit: false, multiball: false,
            chainSet: new Set(), chainT0: -99, chainLevel: 0, bolts: [], fx: [], popups: [], combo: 0,
            stats: { ramps: 0, chains: 0, jackpots: 0, maxMult: 1, bumps: 0, targets: 0 },
        });
        g.flip = [mkFlipper(1), mkFlipper(-1)];
        serveBall();
        banner('BALL 1', 'Hold to pull · release to launch', '#ffffff', 1.8);
        playSound('join', { haptic: false });
    }
    function gameOver() {
        g.phase = 'over';
        if (g.score > g.best) { g.best = g.score; g.newBest = true; store.set(BEST_KEY, g.best); }
        reportGame(g.newBest ? 'best' : 'lose', { bonus: Math.min(90, Math.floor(g.score / 4000) + g.stats.chains * 4 + g.stats.jackpots * 5) });
        playSound('lose', { shakeScreen: false });
        push();
    }

    function update(dt) {
        g.t += dt;
        const ph = g.phase;
        if (ph === 'plunge' || ph === 'play') {
            if (ph === 'plunge') {
                const b = g.balls[0];
                if (g.plungeHold) g.pull = Math.min(1, g.pull + dt / 0.85);
                if (b) { b.held = true; b.x = 334; b.y = 600 + g.pull * 20; }
            }
            g.acc = Math.min(g.acc + dt, 0.05);
            while (g.acc >= STEP) { step(STEP); g.acc -= STEP; }
            // lane re-entry: a weak launch rolls back onto the plunger
            if (ph === 'play' && g.balls.length === 1 && g.autoLaunch.length === 0) {
                const b = g.balls[0];
                if (b.lane && b.x > 318) { g.phase = 'plunge'; g.pull = 0; g.plungeHold = false; b.held = true; }
            }
            for (const b of g.balls) {
                if (b.lane && !b.held && b.x > 318 && g.phase === 'play' && g.autoLaunch.length === 0 && g.balls.length > 1) launch(b, 0.55 + Math.random() * 0.3);
            }
            // auto launches (ball save / multiball)
            if (g.autoLaunch.length) {
                g.autoLaunch[0] -= dt;
                if (g.autoLaunch[0] <= 0) {
                    g.autoLaunch.shift();
                    const b = newBall(false);
                    launch(b, 0.5 + Math.random() * 0.35);
                    if (g.phase === 'plunge') g.phase = 'play';
                }
            }
            drained();
            if (g.phase === 'play' || g.phase === 'plunge') {
                if (g.saveT > 0 && g.phase === 'play') g.saveT -= dt;
                if (g.skillT > 0) g.skillT -= dt;
                if (g.targetResetT > 0) { g.targetResetT -= dt; if (g.targetResetT <= 0) g.targets = [true, true, true, true, true]; }
                // stuck-ball nudge (never on a cradled flipper)
                for (const b of g.balls) {
                    if (b.lane || b.ramp >= 0) { b.still = 0; continue; }
                    if (Math.hypot(b.vx, b.vy) < 20 && (b.y < 520 || !(g.keys.l || g.keys.r))) b.still += dt; else b.still = 0;
                    if (b.still > 2.5) { b.vy = -380; b.vx = (Math.random() - 0.5) * 300; b.still = 0; }
                }
            }
            // trail samples at a fixed ~60 Hz cadence so its length is the same at any refresh rate
            g.trAcc = (g.trAcc || 0) + dt;
            if (g.trAcc >= 0.0155) {
                g.trAcc = Math.max(0, g.trAcc - 1 / 60);
                for (const b of g.balls) {
                    b.trail.push(b.x, b.y);
                    if (b.trail.length > 16) b.trail.splice(0, 2);
                }
            }
            push();
        } else if (ph === 'drain') {
            g.drainT += dt;
            if (g.drainT > 2.1) {
                if (g.ball >= BALLS) gameOver();
                else { g.ball++; serveBall(); banner(`BALL ${g.ball}`, g.ball === BALLS ? 'Last ball — make it count' : null, '#ffffff', 1.5); }
            }
        }
        if (ph !== 'pause') {
            for (let i = 0; i < 3; i++) { g.bumpFlash[i] = Math.max(0, g.bumpFlash[i] - dt * 5); g.laneFlash[i] = Math.max(0, g.laneFlash[i] - dt * 3); }
            g.slingFlash[0] = Math.max(0, g.slingFlash[0] - dt * 6); g.slingFlash[1] = Math.max(0, g.slingFlash[1] - dt * 6);
            g.rampFlash = Math.max(0, g.rampFlash - dt * 2);
            for (const f of g.fx) { f.life += dt; f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 300 * dt; }
            if (g.fx.length) g.fx = g.fx.filter((f) => f.life < f.max);
            for (const q of g.popups) q.t += dt;
            if (g.popups.length) g.popups = g.popups.filter((q) => q.t < 0.9);
            for (const bo of g.bolts) bo.t += dt;
            if (g.bolts.length) g.bolts = g.bolts.filter((bo) => bo.t < 0.7);
            if (g.banner) { g.banner.t += dt; if (g.banner.t > g.banner.dur) g.banner = null; }
        }
    }

    // ── render ─────────────────────────────────────────────────
    const blitC = (sp, cx, cy, w = sp.w, h = sp.h) => ctx.drawImage(sp.cv, cx - w / 2, cy - h / 2, w, h);
    function light(x0, y0, r, on, sp, label) {
        if (on > 0) { ctx.globalAlpha = on; blitC(sp, x0, y0, r * 5, r * 5); ctx.globalAlpha = 1; }
        ctx.fillStyle = on > 0 ? '#ffffff' : 'rgba(255,255,255,0.12)';
        ctx.globalAlpha = on > 0 ? 0.5 + on * 0.5 : 1;
        ctx.beginPath(); ctx.arc(x0, y0, r, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        if (label) { ctx.fillStyle = on > 0 ? '#2a0a3e' : 'rgba(255,255,255,0.45)'; ctx.font = '900 7.5px Outfit, system-ui, sans-serif'; ctx.fillText(label, x0, y0 + 0.5); }
    }
    function bolt(ax, ay, bx, by, seed) {
        let s = Math.floor(seed * 1e6) + Math.floor(g.t * 16);
        const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
        ctx.beginPath(); ctx.moveTo(ax, ay);
        const n = 7;
        for (let i = 1; i < n; i++) {
            const k = i / n, nx = -(by - ay), ny = bx - ax, l = Math.hypot(nx, ny);
            const off = (rnd() - 0.5) * 22;
            ctx.lineTo(ax + (bx - ax) * k + (nx / l) * off, ay + (by - ay) * k + (ny / l) * off);
        }
        ctx.lineTo(bx, by); ctx.stroke();
    }
    function render() {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(g.table, 0, 0);
        worldT(ctx);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const blink = 0.55 + 0.45 * Math.sin(g.t * 6);
        // top lanes
        LANE_X.forEach((lx, i) => {
            const skill = g.skillLane === i && (g.phase === 'plunge' || g.skillT > 0);
            light(lx, 152, 6.5, g.lanes[i] ? 1 : skill ? blink * 0.8 : g.laneFlash[i] * 0.6, skill ? g.spr.glowG : g.spr.glowY);
        });
        // playfield multiplier inserts
        for (let i = 0; i < 4; i++) light(134 + i * 20, 528, 7.5, g.mult >= i + 2 ? 1 : 0, g.spr.glowP, `${i + 2}X`);
        // ramp lights
        const rampOn = g.mbLit || g.multiball;
        for (let i = 0; i < 3; i++) {
            const k = (Math.sin(g.t * 7 - i * 1.2) + 1) / 2;
            const on = rampOn ? 0.3 + k * 0.7 : g.rampFlash > 0 ? g.rampFlash : 0.12 + k * 0.15;
            ctx.globalAlpha = on; ctx.fillStyle = '#3dff8a';
            const y0 = 300 - i * 16;
            ctx.beginPath(); ctx.moveTo(27, y0 + 6); ctx.lineTo(37, y0 - 3); ctx.lineTo(47, y0 + 6); ctx.lineTo(43, y0 + 9); ctx.lineTo(37, y0 + 3); ctx.lineTo(31, y0 + 9); ctx.closePath(); ctx.fill();
        }
        ctx.globalAlpha = 1;
        if (rampOn) light(37, 248, 9, blink, g.spr.glowG, g.multiball ? 'JP' : 'MB');
        // ball save
        light(164, 606, 7, g.saveT > 0 ? (g.saveT < 2 ? blink : 1) : 0, g.spr.glowC, 'SV');
        // drop targets
        for (let i = 0; i < 5; i++) {
            const cx = 124 + i * 20;
            if (g.targets[i]) {
                ctx.fillStyle = '#ffd23d'; ctx.fillRect(cx - 8, 393, 16, 6);
                ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(cx - 7, 393.5, 14, 1.5);
                ctx.fillStyle = '#ffd23d'; ctx.font = '900 7px Outfit, system-ui, sans-serif'; ctx.fillText(LETTERS[i], cx, 383);
            } else {
                ctx.fillStyle = 'rgba(255,210,61,0.18)'; ctx.fillRect(cx - 8, 395, 16, 2);
                ctx.fillStyle = 'rgba(255,210,61,0.35)'; ctx.font = '900 7px Outfit, system-ui, sans-serif'; ctx.fillText(LETTERS[i], cx, 383);
            }
        }
        // sling flash
        for (let s = 0; s < 2; s++) {
            if (g.slingFlash[s] <= 0) continue;
            const X = (v) => (s === 0 ? v : mx(v));
            ctx.globalAlpha = g.slingFlash[s]; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(X(44), 410); ctx.lineTo(X(84), 503); ctx.stroke();
            ctx.globalAlpha = 1;
        }
        // bumpers
        BUMPERS.forEach((B, i) => {
            const f = g.bumpFlash[i];
            const sc = 1 - f * 0.12;
            blitC(g.spr.bump[i], B.x, B.y, g.spr.bump[i].w * sc, g.spr.bump[i].h * sc);
            if (f > 0) { ctx.globalAlpha = f; blitC(g.spr.bumpLit[i], B.x, B.y, g.spr.bump[i].w * sc, g.spr.bump[i].h * sc); ctx.globalAlpha = 1; }
            if (g.chainSet.has(i) && g.t - g.chainT0 < CHAIN_WINDOW) {
                ctx.strokeStyle = '#c8f6ff'; ctx.lineWidth = 2; ctx.globalAlpha = 0.5 + 0.4 * Math.sin(g.t * 10);
                ctx.beginPath(); ctx.arc(B.x, B.y, BR + 4, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
            }
        });
        // chain lightning arcs
        for (const bo of g.bolts) {
            const a = 1 - bo.t / 0.7;
            ctx.save();
            ctx.lineJoin = 'round';
            ctx.strokeStyle = `rgba(140,220,255,${(a * 0.45).toFixed(3)})`; ctx.lineWidth = 7;
            for (let i = 0; i < 3; i++) { const A = BUMPERS[i], B = BUMPERS[(i + 1) % 3]; bolt(A.x, A.y, B.x, B.y, bo.seed + i); }
            ctx.strokeStyle = `rgba(255,255,255,${a.toFixed(3)})`; ctx.lineWidth = 2;
            for (let i = 0; i < 3; i++) { const A = BUMPERS[i], B = BUMPERS[(i + 1) % 3]; bolt(A.x, A.y, B.x, B.y, bo.seed + i); }
            ctx.restore();
        }
        // plunger
        const py = 610 + (g.phase === 'plunge' ? g.pull * 20 : 0);
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        for (let y = py + 6; y < 640; y += 5) ctx.fillRect(325, y, 18, 2);
        ctx.drawImage(g.spr.plunger.cv, 322, py, 24, 6);
        if (g.phase === 'plunge') {
            ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(352, 470, 5, 120);
            const pc = g.pull > 0.85 ? '#3dff8a' : '#ffd23d';
            ctx.fillStyle = pc; ctx.fillRect(352, 590 - 120 * g.pull, 5, 120 * g.pull);
        }
        // balls + trails
        for (const b of g.balls) {
            if (b.ramp >= 0) continue;
            drawBall(b);
        }
        // flippers
        g.flip.forEach((f) => {
            const sp = f.side > 0 ? g.spr.flipL : g.spr.flipR;
            ctx.save(); ctx.translate(f.px, f.py);
            if (f.side < 0) ctx.scale(-1, 1);
            ctx.rotate(f.th);
            ctx.drawImage(sp.cv, -13, -13, sp.w, sp.h);
            ctx.restore();
        });
        // ramp (above playfield) + balls riding it
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 0.9; ctx.drawImage(g.ramp, 0, 0); ctx.globalAlpha = 1;
        worldT(ctx);
        for (const b of g.balls) if (b.ramp >= 0) drawBall(b, 1.12);
        // particles + popups
        for (const f of g.fx) {
            ctx.globalAlpha = 1 - f.life / f.max; ctx.fillStyle = f.color;
            ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
        }
        ctx.globalAlpha = 1;
        ctx.lineJoin = 'round';
        for (const q of g.popups) {
            const k = q.t / 0.9;
            const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.55 : k < 0.3 ? 1.15 - ((k - 0.15) / 0.15) * 0.15 : 1;
            ctx.globalAlpha = 1 - k * k;
            ctx.font = `900 ${((q.big ? 14 : 10) * pop).toFixed(1)}px Outfit, system-ui, sans-serif`;
            ctx.strokeStyle = 'rgba(20,5,31,0.9)'; ctx.lineWidth = 3;
            ctx.strokeText(q.text, q.x, q.y - k * 20);
            ctx.fillStyle = q.color; ctx.fillText(q.text, q.x, q.y - k * 20);
        }
        ctx.globalAlpha = 1;
        if (g.phase === 'plunge') {
            ctx.globalAlpha = 0.6 + 0.35 * Math.sin(g.t * 4);
            ctx.font = '900 12px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
            ctx.fillText(g.plungeHold ? 'RELEASE TO LAUNCH' : 'HOLD TO PULL', 164, 470);
            ctx.font = '700 9px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#3dff8a';
            ctx.fillText('hit the green lane = skill shot', 164, 486);
            ctx.globalAlpha = 1;
        }
        if (g.banner) {
            const b = g.banner, bt = b.t;
            ctx.globalAlpha = bt < 0.15 ? bt / 0.15 : bt > b.dur - 0.3 ? Math.max(0, (b.dur - bt) / 0.3) : 1;
            const sc = bt < 0.25 ? 0.7 + (bt / 0.25) * 0.42 : bt < 0.4 ? 1.12 - ((bt - 0.25) / 0.15) * 0.12 : 1;
            ctx.save(); ctx.translate(164, 200); ctx.scale(sc, sc);
            ctx.font = '900 25px Outfit, system-ui, sans-serif';
            ctx.strokeStyle = 'rgba(20,5,31,0.92)'; ctx.lineWidth = 6; ctx.strokeText(b.text, 0, 0);
            ctx.fillStyle = b.color; ctx.fillText(b.text, 0, 0);
            ctx.restore();
            if (b.sub) {
                ctx.font = '800 11px Outfit, system-ui, sans-serif';
                ctx.strokeStyle = 'rgba(20,5,31,0.92)'; ctx.lineWidth = 4; ctx.strokeText(b.sub, 164, 222);
                ctx.fillStyle = '#ffffff'; ctx.fillText(b.sub, 164, 222);
            }
            ctx.globalAlpha = 1;
        }
    }
    function drawBall(b, scale = 1) {
        const tr = b.trail;
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < tr.length; i += 2) {
            const k = (i + 2) / (tr.length + 2);
            ctx.globalAlpha = k * 0.22;
            const sz = 26 * (0.4 + k * 0.6);
            blitC(g.spr.glowBall, tr[i], tr[i + 1], sz, sz);
        }
        ctx.globalAlpha = g.multiball ? 0.9 : 0.6;
        blitC(g.spr.glowBall, b.x, b.y, 40 * scale, 40 * scale);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        if (scale > 1) { ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(b.x + 4, b.y + 6, R, 0, Math.PI * 2); ctx.fill(); }
        blitC(g.spr.ball, b.x, b.y, (R * 2 + 2) * scale, (R * 2 + 2) * scale);
    }

    function frame(t) {
        raf = requestAnimationFrame(frame);
        const dt = last ? Math.min(0.05, (t - last) / 1000) : 1 / 60;
        last = t;
        if ((g.phase === 'pause' || g.phase === 'start' || g.phase === 'over') && !g.dirty) {
            if (g.phase !== 'start') return;
        }
        g.dirty = false;
        if (g.phase === 'start' || g.phase === 'over') { g.t += dt; for (let i = 0; i < 3; i++) g.bumpFlash[i] = Math.max(0, Math.sin(g.t * 2 + i * 2.1)) * 0.6; }
        else if (g.phase !== 'pause') update(dt);
        render();
    }

    function flipperPress(side, down) {
        const k = side === 0 ? 'l' : 'r';
        if (g.keys[k] === down) return;
        g.keys[k] = down;
        if (down && g.phase === 'play') {
            sfx('tap', 30, { haptic: true });
            // lane change: lit lanes slide with the flipper
            if (side === 0) g.lanes = [g.lanes[1], g.lanes[2], g.lanes[0]];
            else g.lanes = [g.lanes[2], g.lanes[0], g.lanes[1]];
        }
    }
    function plungeDown() { if (g.phase === 'plunge') { g.plungeHold = true; sfx('tick', 0, { haptic: true }); } }
    function plungeUp() {
        if (g.phase !== 'plunge' || !g.plungeHold) return;
        g.plungeHold = false;
        const b = g.balls[0];
        if (!b) return;
        b.held = false;
        b.y = 600;
        const first = !b.launched;
        launch(b, g.pull);
        g.pull = 0;
        g.phase = 'play';
        if (first) { g.saveT = SAVE_TIME; g.skillT = 4; }
        push();
    }

    const api = {
        resize(aw, ah) {
            if (Math.abs(aw - g.availW) < 1 && Math.abs(ah - g.availH) < 1 && g.table) return;
            g.availW = aw; g.availH = ah;
            fit();
        },
        start() { last = 0; g.acc = 0; newGame(); },
        pause() { if (['play', 'plunge', 'drain'].includes(g.phase)) { g.resumeTo = g.phase; g.phase = 'pause'; g.keys = { l: false, r: false }; g.plungeHold = false; pointers.clear(); g.dirty = true; push(); } },
        resume() { if (g.phase === 'pause') { g.phase = g.resumeTo || 'play'; last = 0; push(); } },
        togglePause() { if (g.phase === 'pause') api.resume(); else api.pause(); },
        key(e, down) {
            const k = e.key;
            if (k === 'ArrowLeft' || k === 'z' || k === 'Z' || k === 'Shift') { e.preventDefault(); flipperPress(0, down); }
            else if (k === 'ArrowRight' || k === '/' || k === 'm' || k === 'M') { e.preventDefault(); flipperPress(1, down); }
            else if (k === ' ' || k === 'ArrowDown' || k === 'Enter') {
                e.preventDefault();
                if (down && !e.repeat) { if (g.phase === 'start' || g.phase === 'over') api.start(); else plungeDown(); }
                else if (!down) plungeUp();
            } else if (down && (k === 'p' || k === 'Escape')) api.togglePause();
        },
        pointerDown(e) {
            if (e.target.closest?.('button')) return;
            if (g.phase === 'plunge') { pointers.set(e.pointerId, 'plunge'); plungeDown(); return; }
            if (g.phase !== 'play' && g.phase !== 'drain') return;
            const side = e.clientX < window.innerWidth / 2 ? 0 : 1;
            pointers.set(e.pointerId, side);
            flipperPress(side, true);
        },
        pointerUp(e) {
            const side = pointers.get(e.pointerId);
            if (side === undefined) return;
            pointers.delete(e.pointerId);
            if (side === 'plunge') { plungeUp(); return; }
            if (![...pointers.values()].includes(side)) flipperPress(side, false);
        },
        destroy() { cancelAnimationFrame(raf); },
    };

    fit();
    push();
    raf = requestAnimationFrame(frame);
    return api;
}

function CountUp({ value }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        let raf = 0;
        const t0 = performance.now();
        const tick = (t) => {
            const k = Math.min(1, (t - t0) / 800);
            el.textContent = Math.round(value * (1 - Math.pow(1 - k, 3))).toLocaleString('en-IN');
            if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [value]);
    return <span ref={ref}>0</span>;
}

const CTA = 'rounded-2xl font-display text-lg font-black text-white bg-gradient-to-b from-[#ff8af6] to-[#c0249c] shadow-[0_4px_0_#6a0f55] active:translate-y-[2px] active:shadow-[0_2px_0_#6a0f55] flex items-center justify-center gap-1.5';

function EndCard({ open, ui, onHome, onAgain }) {
    const stats = [['RAMPS', ui.ramps], ['CHAINS', ui.chains], ['MAX', `${ui.maxMult}X`]];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="end" className="fixed inset-0 z-[80] grid place-items-center px-6 bg-[#0a0314]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.8, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                        className="w-full max-w-[320px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(180deg,#ff8af6,#7a3dff 50%,#3dd8ff)' }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-6 text-center" style={{ background: 'linear-gradient(180deg,#3a1052,#12061f)' }}>
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(255,110,240,0.25), transparent)' }} />
                            {ui.newBest ? (
                                <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                    className="relative mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                    <Crown size={13} /> NEW BEST
                                </motion.div>
                            ) : <div className="relative text-[11px] font-black tracking-[0.35em] text-fuchsia-200/70">GAME OVER</div>}
                            <div className="relative mt-2 font-display text-[52px] font-black tabular-nums leading-none text-white" style={{ textShadow: '0 4px 0 rgba(0,0,0,.35), 0 0 24px rgba(255,77,240,.45)' }}><CountUp value={ui.score} /></div>
                            <div className="relative mt-3 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {ui.best.toLocaleString('en-IN')}</div>
                            <div className="relative mt-4 grid grid-cols-3 gap-2">
                                {stats.map(([k, v]) => (
                                    <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                        <div className="text-[10px] font-black tracking-[0.18em] text-white/50">{k}</div>
                                        <div className="font-display text-base font-black text-cyan-200">{v}</div>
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
        ['Tap left or right half to flip', 'hold to keep the flipper up · hold & release to launch'],
        ['Light all 3 top lanes', 'playfield multiplier up to 5X · drop BLITZ, then shoot the ramp for multiball'],
        ['Chain Lightning', `hit all three pop bumpers within ${CHAIN_WINDOW}s for a growing jackpot`],
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="howto" className="fixed inset-0 z-[85] grid place-items-center px-6 bg-[#0a0314]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        className="w-full max-w-[320px] rounded-[24px] p-[2px]" style={{ background: 'linear-gradient(160deg,#ff8af6,#5a1f7a 50%,#3dd8ff)' }}>
                        <div className="rounded-[22px] px-5 py-5" style={{ background: 'linear-gradient(180deg,#3a1052,#12061f)' }}>
                            <div className="text-[11px] font-black tracking-[0.35em] text-fuchsia-300/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display text-2xl font-extrabold text-center">Pinball Blitz</div>
                            <div className="mt-4 space-y-2.5">
                                {lines.map(([a, b], i) => (
                                    <div key={a} className="flex items-start gap-3">
                                        <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#14051f]" style={{ background: i === 2 ? 'linear-gradient(180deg,#e0f8ff,#5cc8ff)' : 'linear-gradient(180deg,#ffc2f6,#ff4df0)' }}>{i === 2 ? <Zap size={15} /> : i + 1}</span>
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

export default function PinballBlitz() {
    const navigate = useNavigate();
    const canvasRef = useRef(null);
    const slotRef = useRef(null);
    const engRef = useRef(null);
    const [ui, setUi] = useState(() => ({ phase: 'start', score: 0, best: Number(store.get(BEST_KEY, 0)) || 0, ball: 1, mult: 1, newBest: false, multiball: false, mbLit: false, ramps: 0, chains: 0, maxMult: 1, jackpots: 0 }));
    const [howto, setHowto] = useState(() => store.get(SEEN_KEY, '0') !== '1');
    const howtoRef = useRef(howto);
    useEffect(() => { howtoRef.current = howto; }, [howto]);

    useEffect(() => {
        const eng = createPinballEngine(canvasRef.current, setUi);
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
    const canPause = ['play', 'plunge', 'drain', 'pause'].includes(ui.phase);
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
        <div className="fixed inset-0 flex flex-col overflow-hidden select-none text-white bg-[radial-gradient(ellipse_at_top,#4a1470_0%,#1d0838_50%,#08020f_100%)]"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => eng()?.pointerDown(e)}
            onPointerUp={(e) => eng()?.pointerUp(e)} onPointerCancel={(e) => eng()?.pointerUp(e)}>
            <style>{`
                .pb-orb { position: absolute; border-radius: 9999px; will-change: transform; pointer-events: none; }
                @keyframes pb-drift1 { from { transform: translate3d(-6vw, -3vh, 0) scale(1); } to { transform: translate3d(8vw, 5vh, 0) scale(1.12); } }
                @keyframes pb-drift2 { from { transform: translate3d(6vw, 4vh, 0) scale(1.08); } to { transform: translate3d(-7vw, -5vh, 0) scale(0.95); } }
                .pb-orb1 { width: 90vmax; height: 90vmax; left: -45vmax; top: -45vmax; background: radial-gradient(closest-side, rgba(255,77,240,0.16), transparent); animation: pb-drift1 17s ease-in-out infinite alternate; }
                .pb-orb2 { width: 80vmax; height: 80vmax; right: -45vmax; bottom: -40vmax; background: radial-gradient(closest-side, rgba(61,216,255,0.12), transparent); animation: pb-drift2 21s ease-in-out infinite alternate; }
            `}</style>
            <div className="pb-orb pb-orb1" />
            <div className="pb-orb pb-orb2" />

            <header className="relative shrink-0 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-1.5">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight truncate">Pinball Blitz</div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-fuchsia-300/70 truncate">{ui.multiball ? 'Multiball · ×2' : ui.mbLit ? 'Ramp lit for multiball' : 'Arcade · Offline'}</div>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button onClick={() => eng()?.togglePause()} disabled={!canPause}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30" aria-label={ui.phase === 'pause' ? 'Resume' : 'Pause'}>
                    {ui.phase === 'pause' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            <div className="relative shrink-0 flex gap-1.5 px-3 pb-2">
                <div className="flex-[1.6] min-w-0 rounded-xl px-2.5 py-1.5 bg-black/40 border border-fuchsia-300/20" style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,.07)' }}>
                    <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/50 leading-none">Score</div>
                    <motion.div key={ui.score} initial={{ scale: 1.08 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                        className="origin-left font-display font-black text-[20px] leading-tight tabular-nums text-white truncate" style={{ textShadow: '0 0 12px rgba(255,77,240,0.6)' }}>{ui.score.toLocaleString('en-IN')}</motion.div>
                </div>
                <div className="flex-1 min-w-0 rounded-xl px-2.5 py-1.5 bg-black/40 border border-fuchsia-300/20">
                    <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/50 leading-none">Best</div>
                    <div className="font-display font-black text-[15px] leading-[27px] tabular-nums text-amber-200 truncate">{ui.best.toLocaleString('en-IN')}</div>
                </div>
                <div className="shrink-0 rounded-xl px-2.5 py-1.5 bg-black/40 border border-fuchsia-300/20">
                    <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/50 leading-none">Ball</div>
                    <div className="flex items-center gap-1 h-[27px]">
                        {Array.from({ length: BALLS }).map((_, i) => (
                            <span key={i} className="w-3 h-3 rounded-full" style={{ background: i >= ui.ball - 1 ? 'radial-gradient(circle at 35% 30%, #fff, #b9bdd6 50%, #5a5d7a)' : 'rgba(255,255,255,0.12)' }} />
                        ))}
                    </div>
                </div>
                <div className="shrink-0 rounded-xl px-2.5 py-1.5 bg-black/40 border border-fuchsia-300/20 text-center">
                    <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/50 leading-none">Mult</div>
                    <motion.div key={ui.mult} initial={{ scale: 1.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 14 }}
                        className="font-display font-black text-[18px] leading-tight text-fuchsia-300">{ui.mult}X</motion.div>
                </div>
            </div>

            <div className="relative flex-1 min-h-0 w-full flex flex-col items-center px-2 pb-[max(env(safe-area-inset-bottom),8px)]">
                <div ref={slotRef} className="relative flex-1 min-h-0 w-full max-w-[480px]">
                    <div className="absolute inset-0 flex items-center justify-center">
                        <div className="relative rounded-[18px] overflow-hidden" style={{ boxShadow: '0 0 0 2px rgba(255,120,240,.35), 0 0 34px rgba(255,77,240,.22), 0 20px 44px -16px rgba(0,0,0,.9)' }}>
                            <canvas ref={canvasRef} className="block" />
                            <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(160deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0) 26%), radial-gradient(ellipse at center, rgba(0,0,0,0) 62%, rgba(0,0,0,0.35) 100%)' }} />
                            <AnimatePresence>
                                {(ui.phase === 'start' || ui.phase === 'pause') && (
                                    <motion.div key={ui.phase} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                                        className="absolute inset-0 overflow-y-auto no-scrollbar flex p-2 bg-black/45">
                                        <motion.div initial={{ scale: 0.9, y: 10 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                                            className="m-auto w-full max-w-[260px] p-3.5 text-center rounded-2xl bg-[#1a0a2c]/92 border border-fuchsia-300/30 shadow-[0_0_30px_rgba(255,77,240,0.25)]">
                                            {ui.phase === 'start' && (<>
                                                <div className="font-display font-black uppercase text-[28px] leading-none tracking-[0.05em] text-transparent bg-clip-text bg-gradient-to-b from-white via-fuchsia-200 to-fuchsia-400">Pinball<br />Blitz</div>
                                                <div className="text-[10px] font-bold uppercase tracking-[0.3em] mt-1.5 text-white/50">Chain the lightning</div>
                                                <div className="mt-2 text-xs font-bold text-amber-200/90 flex items-center justify-center gap-1"><Crown size={13} /> BEST {ui.best.toLocaleString('en-IN')}</div>
                                                <button onClick={() => eng()?.start()} className={`mt-3 w-full min-h-[48px] ${CTA}`}><Play size={16} fill="currentColor" />Play</button>
                                                <div className="mt-2.5 text-[11px] text-white/60 leading-snug">Tap left / right half to flip</div>
                                            </>)}
                                            {ui.phase === 'pause' && (<>
                                                <div className="font-display font-black text-[22px] uppercase tracking-[0.15em] text-fuchsia-200">Paused</div>
                                                <div className="text-[11px] font-bold mt-0.5 text-white/60">SCORE {ui.score.toLocaleString('en-IN')} · BALL {ui.ball}</div>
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
                <div className="shrink-0 h-6 w-full max-w-[480px] flex items-center justify-between px-3 text-[11px] font-bold text-fuchsia-200/55">
                    <span>◀ Left flipper</span>
                    <span>Right flipper ▶</span>
                </div>
            </div>

            <EndCard open={ui.phase === 'over' && !howto} ui={ui} onHome={() => navigate('/')} onAgain={() => eng()?.start()} />
            <HowTo open={howto} onPlay={playFromHelp} />
        </div>
    );
}
