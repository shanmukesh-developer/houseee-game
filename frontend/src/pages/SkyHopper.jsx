import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home, Crown, HelpCircle } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Sky Hopper ────────────────────────────────────────────────────
// Tap to whirl Pip's leaf propeller and hop upward; glide through the
// gaps between the cloud spires. The sky drifts day → sunset → night → dawn.
// Twist: DANDELION BUBBLE — catch a drifting dandelion puff to wrap Pip in
// a bubble that saves you from one bump (you bounce through unharmed).
const W = 180;
const H = 320;
const GROUND = H - 34;          // ground top
const BEST_KEY = 'sv_skyhopper_best';
const SEEN_KEY = 'sv_seen_skyhopper';
const PX = 54;                  // Pip's x
const PR = 8.5;                 // Pip radius (visual)
const HIT_R = 6.6;              // forgiving hit radius
const TW = 30;                  // tower width
const SPACING = 104;            // horizontal distance between towers
const GRAV = 880;
const FLAP_V = -252;
const MAX_FALL = 390;
const MEDALS = [
    { min: 100, id: 'aurora', name: 'Aurora', a: '#c8f7ff', b: '#9a7bff', c: '#ff8ad8' },
    { min: 50, id: 'gold', name: 'Gold', a: '#fff4b0', b: '#ffc62e', c: '#c27a00' },
    { min: 25, id: 'silver', name: 'Silver', a: '#ffffff', b: '#c9d3e6', c: '#7c8aa6' },
    { min: 10, id: 'bronze', name: 'Bronze', a: '#ffe0c0', b: '#e0915a', c: '#9a5226' },
];
const medalFor = (s) => MEDALS.find((m) => s >= m.min) || null;

// sky keyframes: day, sunset, night, dawn
const SKIES = [
    { stops: ['#3aa6f0', '#7cc8f7', '#d4f1ff'], hillFar: '#8ccfe0', hillNear: '#5fbf8a', cloud: 1, tint: 'rgba(0,0,0,0)' },
    { stops: ['#5b4bbd', '#e2708a', '#ffc98a'], hillFar: '#b9779a', hillNear: '#7b6a8e', cloud: 0.95, tint: 'rgba(255,120,60,0.10)' },
    { stops: ['#070a2a', '#18205a', '#3a3480'], hillFar: '#262a62', hillNear: '#1a2148', cloud: 0.35, tint: 'rgba(10,14,60,0.30)' },
    { stops: ['#6c74d4', '#e7a3c9', '#ffe3c4'], hillFar: '#a49ccf', hillNear: '#7e9fb1', cloud: 0.85, tint: 'rgba(255,170,200,0.06)' },
];

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const easeOutBack = (t) => { const c = 1.9; const u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; };
const loadBest = () => { try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { return 0; } };
const saveBest = (v) => { try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* storage blocked */ } };
const loadSeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };
const saveSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage blocked */ } };

function compact(arr, keep) {
    let j = 0;
    for (let i = 0; i < arr.length; i++) { const p = arr[i]; if (keep(p)) arr[j++] = p; }
    arr.length = j;
}
function seeded(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function makeSprite(w, h, res, draw) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * res));
    c.height = Math.max(1, Math.ceil(h * res));
    const x = c.getContext('2d');
    x.setTransform(res, 0, 0, res, 0, 0);
    draw(x);
    return { c, w, h };
}
function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
}
function glowDot(res, color) {
    return makeSprite(16, 16, res, (x) => {
        const g = x.createRadialGradient(8, 8, 0, 8, 8, 8);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, color); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(0, 0, 16, 16);
    });
}
function cloudShape(x, cx, cy, s, col) {
    x.fillStyle = col;
    const puffs = [[-14, 3, 8], [-5, -3, 11], [7, -1, 10], [16, 4, 7], [0, 5, 9]];
    x.beginPath();
    for (const [dx, dy, r] of puffs) { x.moveTo(cx + dx * s + r * s, cy + dy * s); x.arc(cx + dx * s, cy + dy * s, r * s, 0, 6.29); }
    x.fill();
}

// Pip: a round mint sky-sprite with a leaf propeller (propeller drawn live)
function paintPip(x, mode) {
    // body
    const g = x.createRadialGradient(-3, -4, 1, 0, 0, PR + 1);
    g.addColorStop(0, '#d9fff2'); g.addColorStop(0.45, '#5fe0c0'); g.addColorStop(1, '#1f8f87');
    x.fillStyle = 'rgba(0,0,0,0.22)'; x.beginPath(); x.ellipse(1, 2.2, PR, PR * 0.95, 0, 0, 6.29); x.fill();
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, PR, 0, 6.29); x.fill();
    // belly
    x.fillStyle = 'rgba(255,255,240,0.85)'; x.beginPath(); x.ellipse(1.5, 3.6, 5.2, 3.8, 0, 0, 6.29); x.fill();
    // little tail tuft
    x.fillStyle = '#1f8f87'; x.beginPath(); x.moveTo(-PR + 1, 1); x.lineTo(-PR - 3.5, -1.5); x.lineTo(-PR - 2.4, 2.6); x.closePath(); x.fill();
    // eyes
    if (mode === 'hurt') {
        x.strokeStyle = '#102a3a'; x.lineWidth = 1.2; x.lineCap = 'round';
        for (const ex of [1.6, 5.6]) { x.beginPath(); x.moveTo(ex - 1.3, -3.6); x.lineTo(ex + 1.3, -1.2); x.moveTo(ex + 1.3, -3.6); x.lineTo(ex - 1.3, -1.2); x.stroke(); }
    } else if (mode === 'blink') {
        x.strokeStyle = '#102a3a'; x.lineWidth = 1.1; x.lineCap = 'round';
        for (const ex of [1.8, 5.8]) { x.beginPath(); x.moveTo(ex - 1.4, -2.2); x.quadraticCurveTo(ex, -1.2, ex + 1.4, -2.2); x.stroke(); }
    } else {
        for (const ex of [1.8, 5.8]) {
            x.fillStyle = '#ffffff'; x.beginPath(); x.ellipse(ex, -2.4, 2.1, 2.5, 0, 0, 6.29); x.fill();
            x.fillStyle = '#102a3a'; x.beginPath(); x.arc(ex + 0.6, -2.1, 1.3, 0, 6.29); x.fill();
            x.fillStyle = '#ffffff'; x.beginPath(); x.arc(ex + 1.0, -2.8, 0.5, 0, 6.29); x.fill();
        }
    }
    // cheeks + smile
    x.fillStyle = 'rgba(255,120,150,0.65)';
    x.beginPath(); x.ellipse(-0.8, 1.2, 1.5, 1, 0, 0, 6.29); x.fill();
    x.beginPath(); x.ellipse(7.6, 1.0, 1.3, 0.9, 0, 0, 6.29); x.fill();
    x.strokeStyle = '#102a3a'; x.lineWidth = 0.8; x.lineCap = 'round';
    x.beginPath();
    if (mode === 'hurt') { x.arc(4, 2.6, 1.1, 0, 6.29); } else { x.arc(4, 0.6, 1.3, 0.3, 2.8); }
    x.stroke();
    // gloss
    x.fillStyle = 'rgba(255,255,255,0.55)'; x.beginPath(); x.ellipse(-3.6, -4.6, 2.6, 1.6, -0.6, 0, 6.29); x.fill();
    // stem for the propeller
    x.fillStyle = '#7a4a22'; x.fillRect(-0.6, -PR - 2.5, 1.2, 3);
}

function buildSprites(res) {
    const S = {};
    const rnd = seeded(11);
    S.sky = SKIES.map((k) => makeSprite(W, H, res, (x) => {
        const g = x.createLinearGradient(0, 0, 0, GROUND);
        g.addColorStop(0, k.stops[0]); g.addColorStop(0.55, k.stops[1]); g.addColorStop(1, k.stops[2]);
        x.fillStyle = g; x.fillRect(0, 0, W, H);
    }));
    const hillTile = (col, base, amp, seed, bumps) => makeSprite(W * 2, 90, res, (x) => {
        const r = seeded(seed);
        x.fillStyle = col;
        x.beginPath(); x.moveTo(0, 90);
        const n = bumps;
        const hs = Array.from({ length: n }, () => base - r() * amp);
        for (let i = 0; i <= W * 2; i += 3) {
            const t = (i / (W * 2)) * n;
            const a = hs[Math.floor(t) % n], b = hs[(Math.floor(t) + 1) % n];
            const f = t - Math.floor(t); const e = (1 - Math.cos(f * Math.PI)) / 2;
            x.lineTo(i, a + (b - a) * e);
        }
        x.lineTo(W * 2, 90); x.closePath(); x.fill();
        // soft top highlight
        x.globalCompositeOperation = 'source-atop';
        const lg = x.createLinearGradient(0, base - amp, 0, 90);
        lg.addColorStop(0, 'rgba(255,255,255,0.18)'); lg.addColorStop(0.4, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(0,0,0,0.18)');
        x.fillStyle = lg; x.fillRect(0, 0, W * 2, 90);
        x.globalCompositeOperation = 'source-over';
    });
    S.hillFar = SKIES.map((k) => hillTile(k.hillFar, 52, 34, 5, 6));
    S.hillNear = SKIES.map((k) => hillTile(k.hillNear, 66, 22, 9, 9));
    S.clouds = [0.8, 1, 1.25].map((s) => makeSprite(70 * s, 34 * s, res, (x) => {
        cloudShape(x, 35 * s, 19 * s, s, 'rgba(120,150,200,0.25)');
        cloudShape(x, 35 * s, 17 * s, s, '#ffffff');
        x.globalCompositeOperation = 'source-atop';
        const g = x.createLinearGradient(0, 0, 0, 34 * s);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(160,180,230,0.45)');
        x.fillStyle = g; x.fillRect(0, 0, 70 * s, 34 * s);
    }));
    S.stars = makeSprite(W, GROUND, res, (x) => {
        for (let i = 0; i < 70; i++) {
            const sx = rnd() * W, sy = rnd() * GROUND * 0.75, r = rnd() * 0.8 + 0.25;
            x.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.6})`;
            x.beginPath(); x.arc(sx, sy, r, 0, 6.29); x.fill();
        }
    });
    S.sun = makeSprite(60, 60, res, (x) => {
        const g = x.createRadialGradient(30, 30, 0, 30, 30, 30);
        g.addColorStop(0, '#fffbe0'); g.addColorStop(0.28, '#ffe27a'); g.addColorStop(0.36, 'rgba(255,210,110,0.45)'); g.addColorStop(1, 'rgba(255,190,90,0)');
        x.fillStyle = g; x.fillRect(0, 0, 60, 60);
    });
    S.moon = makeSprite(50, 50, res, (x) => {
        const g = x.createRadialGradient(25, 25, 0, 25, 25, 25);
        g.addColorStop(0, 'rgba(220,230,255,0.5)'); g.addColorStop(1, 'rgba(200,210,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, 50, 50);
        x.fillStyle = '#f2f4ff'; x.beginPath(); x.arc(25, 25, 8, 0, 6.29); x.fill();
        x.fillStyle = 'rgba(160,170,210,0.45)';
        x.beginPath(); x.arc(22, 23, 1.8, 0, 6.29); x.fill(); x.beginPath(); x.arc(28, 28, 1.2, 0, 6.29); x.fill();
    });
    // ground strip (tile repeats every 24px)
    S.ground = makeSprite(W + 24, H - GROUND, res, (x) => {
        const gh = H - GROUND;
        const g = x.createLinearGradient(0, 0, 0, gh);
        g.addColorStop(0, '#d9a463'); g.addColorStop(1, '#8a5a2b');
        x.fillStyle = g; x.fillRect(0, 0, W + 24, gh);
        x.fillStyle = 'rgba(0,0,0,0.08)';
        for (let i = 0; i < W + 24; i += 12) { x.beginPath(); x.moveTo(i, 9); x.lineTo(i + 8, gh); x.lineTo(i + 12, gh); x.lineTo(i + 4, 9); x.fill(); }
        const gg = x.createLinearGradient(0, 0, 0, 9);
        gg.addColorStop(0, '#9cf06a'); gg.addColorStop(1, '#3fa64a');
        x.fillStyle = gg; x.fillRect(0, 0, W + 24, 8);
        x.fillStyle = '#3fa64a';
        for (let i = 0; i < W + 24; i += 6) { x.beginPath(); x.arc(i + 3, 8, 3, 0, Math.PI); x.fill(); }
        x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(0, 0, W + 24, 1.2);
    });
    // tower body: pastel stone spire with bands (vertical, drawn from y=0 down)
    const towerBody = (lit) => makeSprite(TW, H, res, (x) => {
        if (!lit) {
            const g = x.createLinearGradient(0, 0, TW, 0);
            g.addColorStop(0, '#b98fd6'); g.addColorStop(0.3, '#f3e6ff'); g.addColorStop(0.55, '#dcc6f2'); g.addColorStop(1, '#8a64b0');
            x.fillStyle = g; x.fillRect(0, 0, TW, H);
            x.fillStyle = 'rgba(80,40,120,0.18)';
            for (let y = 0; y < H; y += 12) x.fillRect(0, y, TW, 1);
            for (let y = 0; y < H; y += 24) { x.fillRect(TW * 0.5, y, 1, 12); x.fillRect(TW * 0.25, y + 12, 1, 12); x.fillRect(TW * 0.75, y + 12, 1, 12); }
            x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(5, 0, 2, H);
        }
        for (let y = 30; y < H; y += 46) {
            if (lit) {
                const gl = x.createRadialGradient(TW / 2, y + 6, 0, TW / 2, y + 6, 12);
                gl.addColorStop(0, 'rgba(255,220,120,0.55)'); gl.addColorStop(1, 'rgba(255,200,90,0)');
                x.fillStyle = gl; x.fillRect(0, y - 6, TW, 24);
                x.fillStyle = '#ffdf7a';
            } else x.fillStyle = '#5b3d86';
            rrect(x, TW / 2 - 3.5, y, 7, 11, [3.5, 3.5, 0.5, 0.5]); x.fill();
        }
    });
    S.tower = towerBody(false);
    S.towerLit = towerBody(true);
    S.cap = makeSprite(TW + 8, 16, res, (x) => {
        const g = x.createLinearGradient(0, 0, TW + 8, 0);
        g.addColorStop(0, '#d9608f'); g.addColorStop(0.35, '#ffc2d8'); g.addColorStop(0.6, '#ff8fb5'); g.addColorStop(1, '#a93c6b');
        x.fillStyle = 'rgba(0,0,0,0.2)'; rrect(x, 1, 3, TW + 6, 13, 5); x.fill();
        x.fillStyle = g; rrect(x, 0, 1, TW + 8, 13, 5); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.55)'; rrect(x, 3, 2.5, TW + 2, 2.2, 1.1); x.fill();
        x.fillStyle = 'rgba(120,20,60,0.3)'; x.fillRect(0, 11, TW + 8, 2);
        x.fillStyle = '#fff4b0';
        for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(7 + i * 8, 8, 1.2, 0, 6.29); x.fill(); }
    });
    S.pip = { normal: null, blink: null, hurt: null };
    for (const m of ['normal', 'blink', 'hurt']) S.pip[m] = makeSprite(30, 30, res, (x) => { x.translate(15, 16); paintPip(x, m); });
    S.leaf = makeSprite(14, 6, res, (x) => {
        const g = x.createLinearGradient(0, 0, 14, 0);
        g.addColorStop(0, '#2f9e4f'); g.addColorStop(1, '#a8f07a');
        x.fillStyle = g; x.beginPath(); x.moveTo(0, 3); x.quadraticCurveTo(7, -2, 14, 3); x.quadraticCurveTo(7, 8, 0, 3); x.fill();
        x.strokeStyle = 'rgba(20,80,30,0.6)'; x.lineWidth = 0.6; x.beginPath(); x.moveTo(1, 3); x.lineTo(13, 3); x.stroke();
    });
    S.bubble = makeSprite(34, 34, res, (x) => {
        const g = x.createRadialGradient(17, 17, 9, 17, 17, 16);
        g.addColorStop(0, 'rgba(180,240,255,0.05)'); g.addColorStop(0.8, 'rgba(160,220,255,0.25)'); g.addColorStop(1, 'rgba(220,250,255,0.75)');
        x.fillStyle = g; x.beginPath(); x.arc(17, 17, 16, 0, 6.29); x.fill();
        x.strokeStyle = 'rgba(255,190,240,0.55)'; x.lineWidth = 0.8; x.beginPath(); x.arc(17, 17, 14.5, 2.2, 3.6); x.stroke();
        x.fillStyle = 'rgba(255,255,255,0.8)'; x.beginPath(); x.ellipse(11, 10, 4, 2, -0.7, 0, 6.29); x.fill();
    });
    S.puff = makeSprite(26, 26, res, (x) => {
        const g = x.createRadialGradient(13, 13, 0, 13, 13, 13);
        g.addColorStop(0, 'rgba(255,255,220,0.8)'); g.addColorStop(1, 'rgba(255,255,200,0)');
        x.fillStyle = g; x.fillRect(0, 0, 26, 26);
        x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineWidth = 0.6;
        for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            x.beginPath(); x.moveTo(13, 13); x.lineTo(13 + Math.cos(a) * 7, 13 + Math.sin(a) * 7); x.stroke();
            x.fillStyle = '#ffffff'; x.beginPath(); x.arc(13 + Math.cos(a) * 7.5, 13 + Math.sin(a) * 7.5, 1.1, 0, 6.29); x.fill();
        }
        x.fillStyle = '#c9a06a'; x.beginPath(); x.arc(13, 13, 1.8, 0, 6.29); x.fill();
    });
    S.shadow = makeSprite(16, 16, res, (x) => {
        const g = x.createRadialGradient(8, 8, 0, 8, 8, 8);
        g.addColorStop(0, 'rgba(30,20,40,0.45)'); g.addColorStop(1, 'rgba(30,20,40,0)');
        x.fillStyle = g; x.fillRect(0, 0, 16, 16);
    });
    S.dots = {};
    for (const c of ['#ffffff', '#ffe066', '#7ff7d8', '#ff9ec7', '#b7e9ff', '#c9a6ff']) S.dots[c] = glowDot(res, c);
    S.vignette = makeSprite(W, H, res, (x) => {
        const vg = x.createRadialGradient(W / 2, H * 0.45, H * 0.3, W / 2, H * 0.45, H * 0.78);
        vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(10,10,40,0.35)');
        x.fillStyle = vg; x.fillRect(0, 0, W, H);
    });
    return S;
}

class SkyHopperGame {
    constructor() {
        this.best = loadBest();
        this.state = 'title';
        this.onUi = null;
        this.t = 0;
        this.S = null;
        this.phase = 0;
        this.scroll = 0;
        const r = seeded(4);
        this.cloudList = Array.from({ length: 6 }, (_, i) => ({ x: i * 46 + r() * 20, y: 18 + r() * 120, k: i % 3, sp: 0.18 + (i % 3) * 0.12 }));
        this.reset();
    }

    build(res) { this.S = buildSprites(res); }

    reset() {
        this.y = H * 0.42; this.vy = 0; this.rot = 0; this.prop = 0; this.propV = 6;
        this.score = 0; this.towers = []; this.parts = []; this.pops = [];
        this.nextX = W + 40; this.lastGap = H * 0.42; this.dead = false; this.deadT = 0;
        this.bubble = false; this.ghost = 0; this.puffs = []; this.puffIn = 6; this.saves = 0;
        this.squash = 0; this.flash = 0; this.resumeT = 0; this.overAt = 0; this.scorePop = 0; this.blinkT = 2;
        this.freeze = 0; this.grazes = 0;
    }

    ui(p) { this.onUi?.(p); }
    get speed() { return Math.min(96, 70 + this.score * 0.45); }
    get gapH() { return Math.max(70, 96 - this.score * 0.4); }

    ready() { this.reset(); this.state = 'ready'; this.ui({ phase: 'ready', score: 0, newBest: false, medal: null, saves: 0, grazes: 0 }); }
    pause() { if (this.state === 'play' || this.state === 'ready') { this.prevState = this.state; this.state = 'paused'; this.ui({ phase: 'paused', score: this.score }); } }
    resume() { if (this.state === 'paused') { this.state = this.prevState || 'play'; if (this.state === 'play') this.resumeT = 0.6; this.ui({ phase: this.state }); } }

    tap() {
        if (this.state === 'ready') { this.state = 'play'; this.ui({ phase: 'play' }); this.flap(); return; }
        if (this.state === 'play' && !this.dead && this.resumeT <= 0) this.flap();
    }

    flap() {
        this.vy = FLAP_V;
        this.squash = 1;
        this.propV = 38;
        playSound('step', { haptic: false, shakeScreen: false });
        for (let i = 0; i < 4; i++) this.part(PX - 6 + rand(-2, 2), this.y + 6, rand(-30, -10), rand(20, 60), rand(0.25, 0.45), rand(1, 1.8), '#ffffff');
    }

    part(x, y, vx, vy, life, r, c, grav = 0) { this.parts.push({ x, y, vx, vy, life, max: life, r, c, grav }); }
    pop(x, y, text, c = '#ffe066', big = false) { this.pops.push({ x: clamp(x, 24, W - 24), y, text, t: big ? 1.1 : 0.8, max: big ? 1.1 : 0.8, c, big }); }

    spawnTower() {
        const gap = this.gapH;
        const minC = 34 + gap / 2, maxC = GROUND - 26 - gap / 2;
        const maxShift = 62 + Math.min(30, this.score * 0.6);
        const c = clamp(this.lastGap + rand(-maxShift, maxShift), minC, maxC);
        this.lastGap = c;
        const tw = { x: this.nextX, gy: c, gap, passed: false, near: false, grazed: false, nearY: c, sway: this.score > 30 && Math.random() < 0.22 ? rand(0, 6.28) : null };
        this.towers.push(tw);
        this.puffIn -= 1;
        if (this.puffIn <= 0 && !this.bubble && this.puffs.length === 0) {
            this.puffs.push({ x: tw.x + TW / 2, y: c + rand(-gap * 0.2, gap * 0.2), t: 0, taken: false });
            this.puffIn = 8 + Math.floor(Math.random() * 5);
        }
        this.nextX += SPACING;
    }

    towerGap(tw) { return tw.sway == null ? tw.gy : tw.gy + Math.sin(this.t * 1.4 + tw.sway) * 10; }

    addScore(pts) {
        const prev = this.score;
        this.score += pts;
        this.scorePop = 1;
        const m = MEDALS.find((md) => prev < md.min && this.score >= md.min);
        if (m) { this.pop(W / 2, H * 0.3, `${m.name} medal!`, m.b, true); playSound('clear', { shakeScreen: false }); }
        if (this.best > 0 && prev <= this.best && this.score > this.best) {
            this.pop(W / 2, H * 0.36, 'New best!', '#ffe066', true);
        }
    }

    crash(ground) {
        this.freeze = 0.05;
        if (this.bubble) {
            this.bubble = false; this.ghost = 0.9; this.saves += 1;
            this.vy = ground ? -280 : -170;
            for (let i = 0; i < 18; i++) { const a = rand(0, 6.28); this.part(PX, this.y, Math.cos(a) * 90, Math.sin(a) * 90, 0.5, 1.6, i % 2 ? '#b7e9ff' : '#ffffff'); }
            this.pop(PX, this.y - 16, 'SAVED!', '#b7e9ff', true);
            playSound('pop', { shakeScreen: false });
            shake('soft');
            return;
        }
        this.dead = true;
        this.deadT = 0;
        this.flash = 1;
        this.vy = ground ? 0 : -120;
        for (let i = 0; i < 16; i++) { const a = rand(0, 6.28); this.part(PX, this.y, Math.cos(a) * 80, Math.sin(a) * 80, 0.55, 1.8, i % 2 ? '#7ff7d8' : '#ffffff'); }
        playSound('hit', { shakeScreen: false });
        shake('medium');
    }

    gameOver() {
        this.state = 'over';
        this.overAt = this.t;
        const newBest = this.score > this.best;
        if (newBest) { this.best = this.score; saveBest(this.best); }
        const medal = medalFor(this.score);
        reportGame(newBest ? 'best' : medal ? 'win' : 'lose', { bonus: Math.min(70, this.score) });
        playSound(newBest || medal ? 'win' : 'lose', { shakeScreen: false });
        this.ui({ phase: 'over', score: this.score, best: this.best, newBest, medal: medal ? medal.id : null, saves: this.saves, grazes: this.grazes });
    }

    update(rawDt) {
        let dt = rawDt;
        this.t += dt;
        if (this.freeze > 0) { this.freeze = Math.max(0, this.freeze - rawDt); dt *= 0.05; }
        // sky phase eases toward the score (day → sunset → night → dawn …)
        const target = this.score / 14;
        this.phase += (target - this.phase) * Math.min(1, dt * 0.7);
        for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.grav * dt; const d = Math.pow(0.15, dt); p.vx *= d; p.vy *= d; p.life -= dt; }
        compact(this.parts, (p) => p.life > 0);
        for (const p of this.pops) { p.y -= 22 * dt; p.t -= dt; }
        compact(this.pops, (p) => p.t > 0);
        this.squash = Math.max(0, this.squash - dt * 6);
        this.scorePop = Math.max(0, this.scorePop - dt * 4);
        this.flash = Math.max(0, this.flash - dt * 3);
        this.propV += (6 - this.propV) * Math.min(1, dt * 3);
        this.prop += this.propV * dt;
        this.blinkT -= dt; if (this.blinkT < -0.12) this.blinkT = rand(1.8, 4);

        const moving = this.state === 'title' || this.state === 'ready' || (this.state === 'play' && !this.dead && this.resumeT <= 0);
        const sp = this.state === 'play' ? this.speed : 60;
        if (moving) {
            this.scroll += sp * dt;
            for (const c of this.cloudList) { c.x -= sp * c.sp * dt; if (c.x < -80) { c.x = W + rand(0, 40); c.y = 18 + Math.random() * 120; } }
        }
        if (this.state === 'title' || this.state === 'ready') {
            this.y = H * 0.42 + Math.sin(this.t * 3.2) * 5;
            this.rot = Math.sin(this.t * 3.2 + 1) * 0.08;
            return;
        }
        if (this.state !== 'play') return;
        if (this.resumeT > 0) { this.resumeT -= dt; return; }

        if (this.dead) {
            this.deadT += dt;
            this.vy = Math.min(MAX_FALL, this.vy + GRAV * dt);
            this.y = Math.min(GROUND - PR + 1, this.y + this.vy * dt);
            this.rot += (1.5 - this.rot) * Math.min(1, dt * 6);
            if (this.deadT > 0.85) this.gameOver();
            return;
        }

        // flight
        this.vy = Math.min(MAX_FALL, this.vy + GRAV * dt);
        this.y += this.vy * dt;
        if (this.y < PR) { this.y = PR; this.vy = Math.max(0, this.vy); }
        const targetRot = this.vy < 0 ? -0.42 : clamp(this.vy / 330, -0.42, 1.25);
        this.rot += (targetRot - this.rot) * Math.min(1, dt * (this.vy < 0 ? 18 : 5));
        this.ghost = Math.max(0, this.ghost - dt);

        // towers
        while (this.nextX < W + 60) this.spawnTower();
        const dx = this.speed * dt;
        this.nextX -= dx;
        for (const tw of this.towers) tw.x -= dx;
        compact(this.towers, (tw) => tw.x > -TW - 10);
        for (const p of this.puffs) { p.x -= dx; p.t += dt; }
        compact(this.puffs, (p) => p.x > -20 && !p.taken);

        for (const tw of this.towers) {
            const gy = this.towerGap(tw);
            if (!tw.passed && tw.x + TW / 2 < PX) {
                tw.passed = true;
                this.addScore(1);
                playSound('coin', { haptic: false, shakeScreen: false });
                for (let i = 0; i < 6; i++) this.part(tw.x + TW / 2, gy + rand(-tw.gap / 3, tw.gap / 3), rand(10, 50), rand(-30, 30), 0.4, 1.3, '#ffe066');
            }
            if (this.ghost <= 0) {
                // circle vs two rects (+ spire graze check within 5px outside hitbox)
                const grazeR = HIT_R + 5;
                if (PX + grazeR > tw.x && PX - grazeR < tw.x + TW) {
                    const top = gy - tw.gap / 2, bot = gy + tw.gap / 2;
                    const cx = clamp(PX, tw.x, tw.x + TW);
                    let minDistSq = Infinity;
                    let nearY = gy;
                    for (const [y0, y1] of [[-50, top], [bot, GROUND]]) {
                        const cy = clamp(this.y, y0, y1);
                        const d2 = (PX - cx) ** 2 + (this.y - cy) ** 2;
                        if (d2 < minDistSq) { minDistSq = d2; nearY = cy; }
                    }
                    if (minDistSq < HIT_R * HIT_R) { this.crash(false); return; }
                    if (!tw.grazed && minDistSq < grazeR * grazeR) {
                        if (!tw.near) {
                            for (let i = 0; i < 4; i++) this.part(cx, nearY, rand(-30, 20), rand(-35, 35), 0.25, 1.1, '#7ff7d8');
                        }
                        tw.near = true;
                        tw.nearY = nearY;
                    }
                }
                if (tw.near && !tw.grazed && tw.x + TW <= PX) {
                    tw.grazed = true;
                    this.grazes += 1;
                    this.addScore(2);
                    this.pop(PX, this.y - 16, 'GRAZE! +2', '#7ff7d8', false);
                    playSound('tick', { haptic: true, shakeScreen: false });
                    for (let i = 0; i < 10; i++) this.part(PX, tw.nearY, rand(-50, 30), rand(-50, 50), rand(0.25, 0.5), rand(1.2, 2.0), i % 2 ? '#7ff7d8' : '#ffe066');
                }
            }
        }
        for (const p of this.puffs) {
            const py = p.y + Math.sin(p.t * 3) * 4;
            if (!p.taken && Math.hypot(p.x - PX, py - this.y) < 13) {
                p.taken = true; this.bubble = true;
                this.pop(PX, this.y - 16, 'BUBBLE!', '#b7e9ff', true);
                playSound('combo', { shakeScreen: false });
                for (let i = 0; i < 14; i++) { const a = rand(0, 6.28); this.part(p.x, py, Math.cos(a) * 60, Math.sin(a) * 60, 0.6, 1.4, '#ffffff'); }
            }
        }
        if (this.y + PR * 0.8 >= GROUND) {
            this.y = GROUND - PR * 0.8;
            if (this.ghost > 0) {
                if (this.vy >= 0) {
                    this.vy = -190;
                    this.squash = 0.8;
                    playSound('step', { haptic: false, shakeScreen: false });
                    for (let i = 0; i < 6; i++) this.part(PX + rand(-4, 4), GROUND - 1, rand(-40, 40), rand(-50, -15), 0.35, 1.3, '#b7e9ff');
                }
            } else {
                this.crash(true);
            }
        }
    }

    draw(ctx) {
        const S = this.S;
        if (!S) return;
        // sky crossfade
        const ph = this.phase;
        const k0 = mod(Math.floor(ph), 4), k1 = (k0 + 1) % 4, f = ph - Math.floor(ph);
        const e = f * f * (3 - 2 * f);
        ctx.drawImage(S.sky[k0].c, 0, 0, W, H);
        if (e > 0.003) { ctx.globalAlpha = e; ctx.drawImage(S.sky[k1].c, 0, 0, W, H); ctx.globalAlpha = 1; }
        const night = [0, 0.25, 1, 0.2];
        const nightness = night[k0] * (1 - e) + night[k1] * e;
        if (nightness > 0.02) {
            ctx.globalAlpha = nightness * (0.8 + Math.sin(this.t * 1.3) * 0.2);
            ctx.drawImage(S.stars.c, 0, 0, W, GROUND);
            ctx.globalAlpha = 1;
        }
        // sun/moon travel along an arc across each phase
        const arcT = mod(ph, 2) / 2; // sun for day+sunset, moon for night+dawn
        const isSun = mod(Math.floor(ph), 4) < 2;
        const ax = 30 + arcT * (W - 60), ay = 150 - Math.sin(arcT * Math.PI) * 110;
        const body = isSun ? S.sun : S.moon;
        ctx.drawImage(body.c, ax - body.w / 2, ay - body.h / 2, body.w, body.h);
        const cl = SKIES[k0].cloud * (1 - e) + SKIES[k1].cloud * e;
        ctx.globalAlpha = cl;
        for (const c of this.cloudList) { const s = S.clouds[c.k]; ctx.drawImage(s.c, c.x, c.y, s.w, s.h); }
        ctx.globalAlpha = 1;
        // hills (parallax), crossfaded
        const drawHill = (arr, par, yTop) => {
            const off = -mod(this.scroll * par, W * 2);
            for (const [kk, a] of [[k0, 1], [k1, e]]) {
                if (a < 0.003) continue;
                ctx.globalAlpha = a;
                ctx.drawImage(arr[kk].c, off, yTop, W * 2, 90);
                ctx.drawImage(arr[kk].c, off + W * 2, yTop, W * 2, 90);
            }
            ctx.globalAlpha = 1;
        };
        drawHill(S.hillFar, 0.12, GROUND - 84);
        drawHill(S.hillNear, 0.3, GROUND - 70);

        // towers
        for (const tw of this.towers) {
            const gy = this.towerGap(tw);
            const top = gy - tw.gap / 2, bot = gy + tw.gap / 2;
            if (top > 0) ctx.drawImage(S.tower.c, 0, S.tower.c.height * (1 - top / H), S.tower.c.width, S.tower.c.height * (top / H), tw.x, 0, TW, top);
            ctx.drawImage(S.tower.c, tw.x, bot, TW, H);
            if (nightness > 0.05) {
                ctx.globalAlpha = nightness;
                if (top > 0) ctx.drawImage(S.towerLit.c, 0, S.towerLit.c.height * (1 - top / H), S.towerLit.c.width, S.towerLit.c.height * (top / H), tw.x, 0, TW, top);
                ctx.drawImage(S.towerLit.c, tw.x, bot, TW, H);
                ctx.globalAlpha = 1;
            }
            ctx.save(); ctx.translate(tw.x + TW / 2, top); ctx.scale(1, -1);
            ctx.drawImage(S.cap.c, -S.cap.w / 2, -2, S.cap.w, S.cap.h); ctx.restore();
            ctx.drawImage(S.cap.c, tw.x + TW / 2 - S.cap.w / 2, bot - 2, S.cap.w, S.cap.h);
        }
        // ground
        const goff = -mod(this.scroll, 24);
        ctx.drawImage(S.ground.c, goff, GROUND, S.ground.w, S.ground.h);
        // tint for sunset / night
        const t0 = SKIES[k0].tint, t1 = SKIES[k1].tint;
        ctx.fillStyle = t0; ctx.globalAlpha = 1 - e; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = t1; ctx.globalAlpha = e; ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;

        // dandelion puffs
        for (const p of this.puffs) {
            const py = p.y + Math.sin(p.t * 3) * 4;
            ctx.save(); ctx.translate(p.x, py); ctx.rotate(Math.sin(p.t * 2) * 0.3);
            ctx.drawImage(S.puff.c, -13, -13, 26, 26); ctx.restore();
        }

        // Pip
        {
            const sh = clamp(1 - (GROUND - this.y) / 200, 0.2, 1);
            ctx.globalAlpha = sh * 0.6;
            ctx.drawImage(S.shadow.c, PX - 9 * sh, GROUND - 3, 18 * sh, 6);
            ctx.globalAlpha = this.ghost > 0 && Math.floor(this.t * 14) % 2 === 0 ? 0.45 : 1;
            ctx.save();
            ctx.translate(PX, this.y);
            ctx.rotate(this.rot);
            const sq = this.squash * 0.16;
            ctx.scale(1 + sq * 0.6, 1 - sq);
            const spr = this.dead ? S.pip.hurt : this.blinkT < 0 ? S.pip.blink : S.pip.normal;
            ctx.drawImage(spr.c, -15, -16, 30, 30);
            // propeller: two leaf blades spinning (foreshortened)
            const ang = this.prop;
            for (const off of [0, Math.PI]) {
                const c = Math.cos(ang + off);
                ctx.save(); ctx.translate(0, -PR - 3); ctx.scale(c, 1 - Math.abs(c) * 0.15);
                ctx.drawImage(S.leaf.c, 0, -3, 12, 5); ctx.restore();
            }
            ctx.fillStyle = '#5a3418'; ctx.beginPath(); ctx.arc(0, -PR - 3, 1.4, 0, 6.29); ctx.fill();
            ctx.restore();
            if (this.bubble) {
                const b = 1 + Math.sin(this.t * 5) * 0.04;
                ctx.drawImage(S.bubble.c, PX - 17 * b, this.y - 17 * b, 34 * b, 34 * b);
            }
            ctx.globalAlpha = 1;
        }

        ctx.globalCompositeOperation = 'lighter';
        for (const p of this.parts) {
            ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
            const s = p.r * 4;
            ctx.drawImage((S.dots[p.c] || S.dots['#ffffff']).c, p.x - s / 2, p.y - s / 2, s, s);
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.drawImage(S.vignette.c, 0, 0, W, H);
        if (this.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${this.flash * 0.35})`; ctx.fillRect(0, 0, W, H); }

        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        for (const p of this.pops) {
            const sc = easeOutBack(clamp((p.max - p.t) / 0.2, 0, 1));
            ctx.globalAlpha = clamp(p.t * 2.5, 0, 1);
            ctx.save(); ctx.translate(p.x, p.y); ctx.scale(sc, sc);
            ctx.font = p.big ? '900 14px Outfit, system-ui, sans-serif' : '800 10px Outfit, system-ui, sans-serif';
            ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,10,40,0.7)';
            ctx.strokeText(p.text, 0, 0); ctx.fillStyle = p.c; ctx.fillText(p.text, 0, 0);
            ctx.restore();
        }
        ctx.globalAlpha = 1;

        if (this.state === 'play' || this.state === 'paused') {
            const s = 1 + this.scorePop * 0.25;
            ctx.save(); ctx.translate(W / 2, 40); ctx.scale(s, s);
            ctx.font = '900 30px Outfit, system-ui, sans-serif';
            ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(20,20,60,0.55)'; ctx.strokeText(String(this.score), 0, 0);
            ctx.fillStyle = '#ffffff'; ctx.fillText(String(this.score), 0, 0);
            ctx.restore();
            if (this.bubble) {
                ctx.font = '800 9px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#d6f4ff';
                ctx.fillText('BUBBLE READY', W / 2, 56);
            }
        }
        if (this.state === 'ready') {
            ctx.font = '900 18px Outfit, system-ui, sans-serif';
            ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(20,20,60,0.5)';
            ctx.strokeText('Get ready!', W / 2, H * 0.25); ctx.fillStyle = '#fff6c2'; ctx.fillText('Get ready!', W / 2, H * 0.25);
            const a = 0.55 + Math.sin(this.t * 5) * 0.35;
            ctx.globalAlpha = a;
            ctx.font = '800 11px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
            ctx.strokeText('Tap anywhere to hop', W / 2, H * 0.58); ctx.fillText('Tap anywhere to hop', W / 2, H * 0.58);
            ctx.globalAlpha = 1;
        }
        if (this.resumeT > 0) {
            ctx.fillStyle = 'rgba(0,8,30,0.3)'; ctx.fillRect(0, 0, W, H);
            ctx.font = '900 20px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
            ctx.fillText('Ready…', W / 2, H / 2);
        }
    }
}

// ── UI ────────────────────────────────────────────────────────────
function fitSize(avW, avH) {
    const w = Math.max(160, Math.min(avW, avH * W / H, 480));
    return { w: Math.floor(w), h: Math.floor(w * H / W), dpr: Math.min(2, window.devicePixelRatio || 1) };
}

const ACCENT_BG = 'linear-gradient(135deg,#38bdf8,#6366f1)';
const SPRING = { type: 'spring', stiffness: 300, damping: 20 };

function MedalArt({ id, size = 84 }) {
    const m = MEDALS.find((x) => x.id === id);
    if (!m) return null;
    const gid = `skyhopper-m-${id}`;
    return (
        <svg width={size} height={size} viewBox="0 0 100 100" aria-label={`${m.name} medal`}>
            <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor={m.a} /><stop offset="0.55" stopColor={m.b} /><stop offset="1" stopColor={m.c} />
                </linearGradient>
            </defs>
            {/* ribbon tails */}
            <path d="M34 60 L24 96 L36 88 L44 98 L50 64 Z" fill="#38bdf8" />
            <path d="M66 60 L76 96 L64 88 L56 98 L50 64 Z" fill="#6366f1" />
            {/* scalloped cloud rim */}
            {Array.from({ length: 12 }, (_, i) => {
                const a = (i / 12) * Math.PI * 2;
                return <circle key={i} cx={50 + Math.cos(a) * 30} cy={44 + Math.sin(a) * 30} r="9" fill={`url(#${gid})`} />;
            })}
            <circle cx="50" cy="44" r="30" fill={`url(#${gid})`} />
            <circle cx="50" cy="44" r="23" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="2" />
            {/* leaf propeller emblem */}
            <ellipse cx="40" cy="36" rx="10" ry="4" fill="rgba(255,255,255,0.85)" transform="rotate(-18 40 36)" />
            <ellipse cx="60" cy="36" rx="10" ry="4" fill="rgba(255,255,255,0.85)" transform="rotate(18 60 36)" />
            <circle cx="50" cy="50" r="10" fill="rgba(255,255,255,0.9)" />
            <circle cx="53" cy="48" r="1.8" fill={m.c} /><circle cx="47" cy="48" r="1.8" fill={m.c} />
            <path d="M46 25 a8 4 0 0 1 10 -3" stroke="rgba(255,255,255,0.8)" strokeWidth="3" fill="none" strokeLinecap="round" />
        </svg>
    );
}

function Card({ children }) {
    return (
        <motion.div initial={{ scale: 0.82, y: 18, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} transition={SPRING}
            className="w-full max-w-[290px] rounded-[26px] p-[2px] bg-gradient-to-b from-sky-300 via-indigo-400/60 to-pink-300/60 shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
            <div className="rounded-[24px] bg-gradient-to-b from-[#1c2a6b] to-[#0b1233] px-5 py-5 text-center">{children}</div>
        </motion.div>
    );
}

function HowTo({ onGo, label }) {
    const rows = [
        ['👆', 'Tap anywhere to hop up. Let go to glide down.'],
        ['🗼', 'Slip through the gaps between the spires. Each gap = 1 point.'],
        ['🫧', 'Catch a dandelion puff: its bubble saves you from one bump.'],
    ];
    return (
        <Card>
            <div className="text-[11px] font-black tracking-[0.3em] text-sky-200/80">HOW TO PLAY</div>
            <div className="font-display font-extrabold text-2xl text-white mt-1">Sky Hopper</div>
            <div className="mt-3 space-y-2 text-left">
                {rows.map(([i, t]) => (
                    <div key={t} className="flex gap-2.5 items-start rounded-xl bg-white/[0.07] px-3 py-2">
                        <span className="text-base leading-5">{i}</span><span className="text-[13px] leading-5 text-white/85">{t}</span>
                    </div>
                ))}
            </div>
            <div className="mt-3 text-[11px] text-white/55">Medals at 10 · 25 · 50 · 100</div>
            <button type="button" className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT_BG }} onClick={onGo}><Play size={18} /> {label}</button>
        </Card>
    );
}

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

function Overlay({ ui, help, onStart, onResume, onHome, onHelpDone }) {
    const show = help || ui.phase === 'title' || ui.phase === 'paused' || ui.phase === 'over';
    const key = help ? 'help' : ui.phase;
    const medal = ui.medal ? MEDALS.find((m) => m.id === ui.medal) : null;
    const nextMedal = [...MEDALS].reverse().find((m) => m.min > (ui.score || 0));
    return (
        <AnimatePresence>
            {show && (
                <motion.div key={key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}
                    className="absolute inset-0 z-10 flex items-center justify-center p-3 bg-[#050a24]/55" onPointerDown={(e) => e.stopPropagation()}>
                    {help && <HowTo onGo={onHelpDone} label={ui.phase === 'title' || ui.phase === 'over' ? 'Fly' : 'Got it'} />}
                    {!help && ui.phase === 'title' && (
                        <Card>
                            <div className="font-display font-extrabold text-3xl text-white">Sky Hopper</div>
                            <div className="text-white/70 text-sm mt-1">Whirl, hop and glide through the spires.</div>
                            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-200"><Crown size={13} className="fill-amber-300 text-amber-400" /> Best {ui.best}</div>
                            <button type="button" className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT_BG }} onClick={onStart}><Play size={18} /> Fly</button>
                        </Card>
                    )}
                    {!help && ui.phase === 'paused' && (
                        <Card>
                            <div className="font-display font-extrabold text-2xl text-white">Paused</div>
                            <div className="mt-1 text-sm text-white/60">Score {ui.score ?? 0}</div>
                            <button type="button" className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT_BG }} onClick={onResume}><Play size={18} /> Resume</button>
                            <div className="mt-2 flex gap-2">
                                <button type="button" className="flex-1 min-h-[46px] rounded-2xl bg-white/10 border border-white/15 font-bold text-white/85 inline-flex items-center justify-center gap-1.5" onClick={onStart}><RotateCcw size={16} /> Restart</button>
                                <button type="button" className="flex-1 min-h-[46px] rounded-2xl bg-white/10 border border-white/15 font-bold text-white/85 inline-flex items-center justify-center gap-1.5" onClick={onHome}><Home size={16} /> Home</button>
                            </div>
                        </Card>
                    )}
                    {!help && ui.phase === 'over' && (
                        <Card>
                            <div className="text-[11px] font-black tracking-[0.35em] text-sky-200/80">{ui.newBest ? 'NEW BEST' : 'FLIGHT OVER'}</div>
                            <div className="mt-1 flex items-center justify-center gap-3">
                                {medal && (
                                    <motion.div initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...SPRING, delay: 0.2 }}>
                                        <MedalArt id={medal.id} size={76} />
                                    </motion.div>
                                )}
                                <motion.div initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ ...SPRING, delay: 0.08 }}
                                    className="font-display font-black text-6xl tabular-nums text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.25)]"><CountUp value={ui.score} /></motion.div>
                            </div>
                            {medal && <div className="text-[12px] font-bold" style={{ color: medal.b }}>{medal.name} medal</div>}
                            <div className="mt-2 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200">
                                <Crown size={16} className="fill-amber-300 text-amber-400" /> Best {ui.best}
                            </div>
                            {ui.newBest && <div className="mt-2 inline-flex rounded-full bg-amber-400/20 border border-amber-300/40 px-3 py-0.5 text-[11px] font-extrabold text-amber-200">New personal best!</div>}
                            {nextMedal && <div className="mt-2 text-[12px] text-white/60">{nextMedal.min - (ui.score || 0)} more for {nextMedal.name}</div>}
                            {ui.saves > 0 && <div className="mt-1 text-[12px] text-sky-200/80">Bubble saved you {ui.saves}×</div>}
                            {ui.grazes > 0 && <div className="mt-1 text-[12px] text-emerald-200/80">{ui.grazes} spire graze{ui.grazes > 1 ? 's' : ''}</div>}
                            <div className="mt-5 flex gap-2">
                                <button type="button" onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-bold bg-white/10 border border-white/15 inline-flex items-center justify-center gap-1.5"><Home size={16} /> Home</button>
                                <button type="button" onClick={onStart} className="flex-[1.5] min-h-[48px] rounded-2xl font-display text-lg font-black text-[#0b1a3a] bg-gradient-to-b from-sky-200 to-sky-400 shadow-[0_4px_0_#1e6aa8] inline-flex items-center justify-center gap-1.5"><RotateCcw size={18} /> Play again</button>
                            </div>
                        </Card>
                    )}
                </motion.div>
            )}
        </AnimatePresence>
    );
}

export default function SkyHopper() {
    const navigate = useNavigate();
    const areaRef = useRef(null);
    const canvasRef = useRef(null);
    const gameRef = useRef(null);
    const [size, setSize] = useState(() => fitSize(window.innerWidth - 24, window.innerHeight - 110));
    const [ui, setUi] = useState(() => ({ phase: 'title', score: 0, best: loadBest(), newBest: false, medal: null, saves: 0, grazes: 0 }));
    const [help, setHelp] = useState(() => !loadSeen());
    const helpRef = useRef(help);
    useEffect(() => { helpRef.current = help; }, [help]);

    useEffect(() => {
        const el = areaRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(([entry]) => {
            const r = entry.contentRect;
            const next = fitSize(r.width - 4, r.height - 4);
            setSize((s) => (s.w === next.w && s.h === next.h && s.dpr === next.dpr ? s : next));
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        const cv = canvasRef.current;
        if (!cv) return undefined;
        if (!gameRef.current) gameRef.current = new SkyHopperGame();
        const g = gameRef.current;
        g.onUi = (patch) => setUi((u) => ({ ...u, ...patch }));
        cv.width = Math.round(size.w * size.dpr);
        cv.height = Math.round(size.h * size.dpr);
        const ctx = cv.getContext('2d');
        const scale = cv.width / W;
        g.build(scale);
        let raf = 0;
        let last = performance.now();
        const frame = (now) => {
            const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
            last = now;
            g.update(dt);
            ctx.setTransform(scale, 0, 0, scale, 0, 0);
            g.draw(ctx);
            raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        const onVis = () => { if (document.hidden) g.pause(); else last = performance.now(); };
        const onBlur = () => g.pause();
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('blur', onBlur);
        return () => {
            cancelAnimationFrame(raf);
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('blur', onBlur);
        };
    }, [size]);

    const start = () => gameRef.current?.ready();

    useEffect(() => {
        const kd = (e) => {
            const g = gameRef.current;
            if (!g || helpRef.current) return;
            if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Enter') {
                e.preventDefault();
                if (e.repeat) return;
                if (g.state === 'title' || (g.state === 'over' && g.t - g.overAt > 0.5)) g.ready();
                else if (g.state === 'paused') g.resume();
                else g.tap();
            } else if (e.code === 'KeyP' || e.code === 'Escape') {
                if (g.state === 'paused') g.resume(); else g.pause();
            }
        };
        window.addEventListener('keydown', kd);
        return () => window.removeEventListener('keydown', kd);
    }, []);

    const onDown = (e) => {
        if (helpRef.current) return;
        if (e.button != null && e.button > 0) return;
        gameRef.current?.tap();
    };

    const goHome = () => navigate('/');
    const pause = () => gameRef.current?.pause();
    const openHelp = () => { pause(); setHelp(true); };
    const helpDone = () => {
        saveSeen();
        setHelp(false);
        const g = gameRef.current;
        if (g && (g.state === 'title' || g.state === 'over')) g.ready();
    };
    const playing = ui.phase === 'play' || ui.phase === 'ready';

    return (
        <div className="h-[100dvh] w-full overflow-hidden flex flex-col select-none text-white bg-[radial-gradient(ellipse_at_top,#1d4f8f_0%,#14205a_50%,#070b22_100%)]">
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button type="button" onClick={goHome} aria-label="Back" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <ArrowLeft size={20} />
                </button>
                <div className="flex-1 min-w-0 pl-1">
                    <div className="font-display font-extrabold text-lg leading-tight">Sky Hopper</div>
                    <div className="text-[11px] font-semibold text-white/55 flex items-center gap-1"><Crown size={11} className="fill-amber-300 text-amber-400" /> Best {ui.best}</div>
                </div>
                <button type="button" onClick={openHelp} aria-label="How to play" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <HelpCircle size={20} />
                </button>
                {playing && !help && (
                    <button type="button" onClick={pause} aria-label="Pause" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                        <Pause size={20} />
                    </button>
                )}
            </header>

            <div ref={areaRef} className="flex-1 min-h-0 flex items-center justify-center px-3 pb-[max(env(safe-area-inset-bottom),10px)]"
                style={{ touchAction: 'none' }} onPointerDown={onDown}>
                <div className="relative rounded-[22px] p-[2px] bg-gradient-to-b from-sky-300/70 via-indigo-300/25 to-pink-300/40 shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
                    <div className="relative overflow-hidden rounded-[20px]" style={{ width: size.w, height: size.h }}>
                        <canvas ref={canvasRef} className="block" style={{ width: size.w, height: size.h, touchAction: 'none' }} />
                        <Overlay ui={ui} help={help} onStart={start} onResume={() => gameRef.current?.resume()} onHome={goHome} onHelpDone={helpDone} />
                    </div>
                </div>
            </div>
        </div>
    );
}
