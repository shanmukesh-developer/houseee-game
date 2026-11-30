import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home, Crown, Rocket, HelpCircle } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Space Raid ────────────────────────────────────────────────────
// Side-scrolling shooter: waves, power-ups and a boss every third level.
// Auto-fire; steer with the joystick or by dragging on the screen.
// Twist: CHAIN NOVA — every 8 kills in a quick chain releases a nova ring
// that wipes enemy bullets and blasts nearby enemies.
const W = 240;
const H = 250;
const HUD = 18;
const BEST_KEY = 'sv_spaceraid_best';
const SEEN_KEY = 'sv_seen_spaceraid';
const MAX_LIVES = 5;
const CHAIN_WINDOW = 2.2;
const NOVA_EVERY = 8;
const NOVA_R = 95;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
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

// ── offscreen sprite helpers ──
function makeSprite(w, h, res, draw) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * res));
    c.height = Math.max(1, Math.ceil(h * res));
    const x = c.getContext('2d');
    x.setTransform(res, 0, 0, res, 0, 0);
    draw(x);
    return { c, w, h, res };
}
// sprite drawn around its centre
const centred = (w, h, res, draw) => makeSprite(w, h, res, (x) => { x.translate(w / 2, h / 2); draw(x); });
const blit = (ctx, s, cx, cy, k = 1) => ctx.drawImage(s.c, cx - (s.w * k) / 2, cy - (s.h * k) / 2, s.w * k, s.h * k);

function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
}
function heartPath(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.6);
    ctx.bezierCurveTo(x - s * 1.05, y - s * 0.05, x - s * 0.55, y - s * 0.95, x, y - s * 0.35);
    ctx.bezierCurveTo(x + s * 0.55, y - s * 0.95, x + s * 1.05, y - s * 0.05, x, y + s * 0.6);
    ctx.closePath();
}
function glow(res, size, stops) {
    return makeSprite(size, size, res, (x) => {
        const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        for (const [o, c] of stops) g.addColorStop(o, c);
        x.fillStyle = g; x.fillRect(0, 0, size, size);
    });
}

const ENEMY = {
    drone: { hp: 1, hw: 9, hh: 6, score: 10, color: '#ff5c8a' },
    wave: { hp: 1, hw: 9, hh: 7, score: 15, color: '#ffb84d' },
    diver: { hp: 2, hw: 10, hh: 6, score: 20, color: '#6dff9e' },
    shooter: { hp: 4, hw: 11, hh: 10, score: 40, color: '#b38bff' },
};
const POWER = {
    D: { color: '#5ef2ff', label: 'Double shot' },
    M: { color: '#ff9f43', label: '+3 missiles' },
    S: { color: '#5dfcd2', label: 'Shield' },
    L: { color: '#ff5c9a', label: '+1 life' },
};
const DOT_COLORS = ['#ffffff', '#5ef2ff', '#ffd166', '#ff6b6b', '#ff5c8a', '#ffb84d', '#6dff9e', '#b38bff', '#c58bff', '#ffb36b', '#5dfcd2', '#ff9f43', '#ff5c9a'];

function buildSprites(res) {
    const S = {};
    const rnd = seeded(11);
    S.bg = makeSprite(W, H, res, (x) => {
        const bg = x.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#0e1650'); bg.addColorStop(0.6, '#070b28'); bg.addColorStop(1, '#03040f');
        x.fillStyle = bg; x.fillRect(0, 0, W, H);
    });
    // nebula tile (2 screens wide) — slow parallax
    S.nebula = makeSprite(W * 2, H, res, (x) => {
        const blobs = [[60, 80, 90, '150,80,255', 0.2], [210, 170, 110, '60,140,255', 0.16], [330, 60, 80, '255,80,170', 0.13], [420, 190, 90, '120,90,255', 0.15], [470, 100, 60, '60,200,255', 0.1]];
        for (const [bx, by, r, c, a] of blobs) {
            for (const ox of [0, W * 2]) {
                const g = x.createRadialGradient(bx - ox, by, 2, bx - ox, by, r);
                g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(0.55, `rgba(${c},${a * 0.45})`); g.addColorStop(1, `rgba(${c},0)`);
                x.fillStyle = g; x.fillRect(0, 0, W * 2, H);
            }
        }
    });
    // three star layers, each a W-wide tile
    S.stars = [0, 1, 2].map((l) => makeSprite(W, H, res, (x) => {
        const n = [70, 40, 18][l];
        for (let i = 0; i < n; i++) {
            const sx = rnd() * W, sy = rnd() * H;
            const a = [0.35, 0.6, 0.95][l];
            const tint = rnd() < 0.2 ? '180,210,255' : rnd() < 0.1 ? '255,220,180' : '255,255,255';
            x.fillStyle = `rgba(${tint},${a})`;
            if (l === 2) {
                const g = x.createRadialGradient(sx, sy, 0, sx, sy, 2.4);
                g.addColorStop(0, `rgba(${tint},1)`); g.addColorStop(1, `rgba(${tint},0)`);
                x.fillStyle = g; x.fillRect(sx - 2.4, sy - 2.4, 4.8, 4.8);
                x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillRect(sx - 0.5, sy - 0.5, 1, 1);
            } else x.fillRect(sx, sy, [0.6, 0.9][l], [0.6, 0.9][l]);
        }
    }));
    S.planet = centred(70, 40, res, (x) => {
        const pg = x.createRadialGradient(-6, -6, 2, 0, 0, 18);
        pg.addColorStop(0, '#ffd8ad'); pg.addColorStop(0.55, '#d9673b'); pg.addColorStop(1, '#4a160f');
        x.fillStyle = pg; x.beginPath(); x.arc(0, 0, 18, 0, 6.29); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.08)';
        x.fillRect(-18, -5, 36, 2.5); x.fillRect(-17, 3, 34, 2);
        x.strokeStyle = 'rgba(255,220,180,0.4)'; x.lineWidth = 1.6;
        x.beginPath(); x.ellipse(0, 0, 31, 6.5, -0.3, 0, 6.29); x.stroke();
        x.strokeStyle = 'rgba(255,220,180,0.18)'; x.lineWidth = 3;
        x.beginPath(); x.ellipse(0, 0, 27, 5.2, -0.3, 0, 6.29); x.stroke();
    });
    S.ship = centred(30, 22, res, (x) => {
        const wg = x.createLinearGradient(0, -9, 0, 9);
        wg.addColorStop(0, '#c3ceff'); wg.addColorStop(0.5, '#5266e8'); wg.addColorStop(1, '#232d86');
        x.fillStyle = wg;
        x.beginPath(); x.moveTo(-11, -9); x.lineTo(3, -3); x.lineTo(3, 3); x.lineTo(-11, 9); x.lineTo(-7, 0); x.closePath(); x.fill();
        x.fillStyle = '#ff4d8d'; x.fillRect(-10, -8.2, 3, 1.4); x.fillRect(-10, 6.8, 3, 1.4);
        const hg = x.createLinearGradient(0, -5, 0, 5);
        hg.addColorStop(0, '#f6fcff'); hg.addColorStop(0.5, '#86dcff'); hg.addColorStop(1, '#1a63c8');
        x.fillStyle = hg;
        x.beginPath(); x.moveTo(14, 0); x.lineTo(4, -4.5); x.lineTo(-10, -4); x.lineTo(-12, 0); x.lineTo(-10, 4); x.lineTo(4, 4.5); x.closePath(); x.fill();
        x.fillStyle = 'rgba(0,20,70,0.3)';
        x.beginPath(); x.moveTo(14, 0); x.lineTo(4, 4.5); x.lineTo(-10, 4); x.lineTo(-12, 0); x.closePath(); x.fill();
        const cg = x.createRadialGradient(4, -1.5, 0.5, 3, -1, 5);
        cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.5, '#7af0ff'); cg.addColorStop(1, '#0b5f9e');
        x.fillStyle = cg; x.beginPath(); x.ellipse(3, -1, 4.5, 2.2, 0, 0, 6.29); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.8)'; x.beginPath(); x.ellipse(2.5, -2, 1.8, 0.7, 0, 0, 6.29); x.fill();
        x.fillStyle = '#ff4d8d'; x.fillRect(-8, -1, 6, 2);
    });
    S.flame = makeSprite(20, 10, res, (x) => {
        const g = x.createLinearGradient(20, 0, 0, 0);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#5ef2ff'); g.addColorStop(1, 'rgba(94,242,255,0)');
        x.fillStyle = g;
        x.beginPath(); x.moveTo(20, 2); x.quadraticCurveTo(6, 3, 0, 5); x.quadraticCurveTo(6, 7, 20, 8); x.closePath(); x.fill();
    });
    S.drone = centred(22, 16, res, (x) => {
        const c = ENEMY.drone.color;
        x.fillStyle = 'rgba(0,0,0,0.3)'; x.beginPath(); x.ellipse(1, 3, 9, 4, 0, 0, 6.29); x.fill();
        const g = x.createLinearGradient(0, -6, 0, 6);
        g.addColorStop(0, '#ffd1df'); g.addColorStop(0.5, c); g.addColorStop(1, '#7a1238');
        x.fillStyle = g; x.beginPath(); x.ellipse(0, 1, 9, 4.2, 0, 0, 6.29); x.fill();
        const dg = x.createLinearGradient(0, -5, 0, 0);
        dg.addColorStop(0, 'rgba(230,252,255,0.95)'); dg.addColorStop(1, 'rgba(90,190,240,0.9)');
        x.fillStyle = dg; x.beginPath(); x.ellipse(-1, -1.5, 4.5, 3.5, 0, Math.PI, 0); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.8)'; x.beginPath(); x.ellipse(-2.5, -3, 1.4, 0.7, 0, 0, 6.29); x.fill();
        x.fillStyle = '#fff7a8';
        for (const lx of [-5, 0, 5]) { x.beginPath(); x.arc(lx, 2, 0.9, 0, 6.29); x.fill(); }
    });
    S.waveBody = centred(14, 14, res, (x) => {
        const c = ENEMY.wave.color;
        const g = x.createRadialGradient(-2, -2, 0.5, 0, 0, 6);
        g.addColorStop(0, '#fff1c9'); g.addColorStop(0.6, c); g.addColorStop(1, '#a5520c');
        x.fillStyle = g; x.beginPath(); x.arc(-1, 0, 5.5, 0, 6.29); x.fill();
        x.fillStyle = '#2a0f00'; x.beginPath(); x.arc(-3.5, -1.5, 1.2, 0, 6.29); x.fill();
        x.fillStyle = '#ffffff'; x.beginPath(); x.arc(-3.8, -1.9, 0.4, 0, 6.29); x.fill();
    });
    S.waveWing = centred(14, 18, res, (x) => {
        const g = x.createLinearGradient(-3, 0, 7, 0);
        g.addColorStop(0, '#ffcf7a'); g.addColorStop(1, '#c76a10');
        x.fillStyle = g;
        x.beginPath(); x.moveTo(-3, 0); x.lineTo(7, -8); x.lineTo(5, 0); x.lineTo(7, 8); x.closePath(); x.fill();
    });
    S.diver = centred(24, 16, res, (x) => {
        const c = ENEMY.diver.color;
        const g = x.createLinearGradient(0, -7, 0, 7);
        g.addColorStop(0, '#d8ffe5'); g.addColorStop(0.5, c); g.addColorStop(1, '#14703a');
        x.fillStyle = g;
        x.beginPath(); x.moveTo(-11, 0); x.lineTo(7, -7); x.lineTo(3, 0); x.lineTo(7, 7); x.closePath(); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.45)';
        x.beginPath(); x.moveTo(-11, 0); x.lineTo(7, -7); x.lineTo(4, -3.5); x.closePath(); x.fill();
        const eg = x.createRadialGradient(4, 0, 0, 4, 0, 3);
        eg.addColorStop(0, '#ffffff'); eg.addColorStop(1, 'rgba(160,255,190,0)');
        x.fillStyle = eg; x.beginPath(); x.arc(4, 0, 3, 0, 6.29); x.fill();
    });
    S.shooter = centred(32, 24, res, (x) => {
        const c = ENEMY.shooter.color;
        x.fillStyle = 'rgba(0,0,0,0.3)'; rrect(x, -8, -7, 19, 18, 7); x.fill();
        x.fillStyle = '#5b4a85'; rrect(x, -15, -2, 8, 4, 1.5); x.fill();
        x.fillStyle = '#8d7bc0'; x.fillRect(-15, -2, 8, 1);
        const g = x.createLinearGradient(0, -10, 0, 10);
        g.addColorStop(0, '#ece3ff'); g.addColorStop(0.5, c); g.addColorStop(1, '#3f2380');
        x.fillStyle = g; rrect(x, -9, -9, 19, 18, 7); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.35)'; rrect(x, -7, -8, 8, 4, 2); x.fill();
        x.fillStyle = '#2a1650'; x.beginPath(); x.arc(0, 0, 4.4, 0, 6.29); x.fill();
    });
    S.redGlow = glow(res, 16, [[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,80,110,0.9)'], [1, 'rgba(255,80,110,0)']]);
    S.boss = centred(84, 66, res, (x) => {
        x.fillStyle = '#3d2f66';
        rrect(x, -38, -19, 16, 6, 2); x.fill();
        rrect(x, -38, 13, 16, 6, 2); x.fill();
        x.fillStyle = '#ffb36b'; x.fillRect(-39, -17.5, 2, 3); x.fillRect(-39, 14.5, 2, 3);
        const fg = x.createLinearGradient(10, -30, 30, -10);
        fg.addColorStop(0, '#a58bf0'); fg.addColorStop(1, '#4b318f');
        x.fillStyle = fg;
        x.beginPath(); x.moveTo(10, -18); x.lineTo(30, -30); x.lineTo(22, -10); x.closePath(); x.fill();
        x.beginPath(); x.moveTo(10, 18); x.lineTo(30, 30); x.lineTo(22, 10); x.closePath(); x.fill();
        x.fillStyle = 'rgba(0,0,0,0.35)'; x.beginPath(); x.ellipse(3, 4, 30, 24, 0, 0, 6.29); x.fill();
        const g = x.createRadialGradient(-8, -10, 3, 0, 0, 32);
        g.addColorStop(0, '#f4ebff'); g.addColorStop(0.35, '#b088ff'); g.addColorStop(0.8, '#5a35b8'); g.addColorStop(1, '#22114f');
        x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, 30, 24, 0, 0, 6.29); x.fill();
        x.strokeStyle = 'rgba(255,255,255,0.25)'; x.lineWidth = 1.2;
        x.beginPath(); x.ellipse(0, 0, 22, 17, 0, 0, 6.29); x.stroke();
        x.strokeStyle = 'rgba(30,10,70,0.5)'; x.lineWidth = 1;
        for (const a of [0.6, 1.4, 4.9, 5.7]) { x.beginPath(); x.moveTo(Math.cos(a) * 22, Math.sin(a) * 17); x.lineTo(Math.cos(a) * 29, Math.sin(a) * 23); x.stroke(); }
        x.fillStyle = 'rgba(255,255,255,0.35)'; x.beginPath(); x.ellipse(-12, -14, 9, 4, -0.4, 0, 6.29); x.fill();
        x.fillStyle = 'rgba(255,60,110,0.3)'; x.beginPath(); x.arc(-8, 0, 12, 0, 6.29); x.fill();
        const eg = x.createRadialGradient(-8, 0, 1, -8, 0, 9);
        eg.addColorStop(0, '#ffffff'); eg.addColorStop(0.35, '#ff8fa3'); eg.addColorStop(1, '#a1123a');
        x.fillStyle = eg; x.beginPath(); x.arc(-8, 0, 8, 0, 6.29); x.fill();
    });
    S.bossFlash = centred(64, 52, res, (x) => { x.fillStyle = 'rgba(255,255,255,0.5)'; x.beginPath(); x.ellipse(0, 0, 30, 24, 0, 0, 6.29); x.fill(); });
    S.bullet = makeSprite(14, 6, res, (x) => {
        x.fillStyle = 'rgba(94,242,255,0.4)'; rrect(x, 0, 0.5, 14, 5, 2.5); x.fill();
        x.fillStyle = '#e9fdff'; rrect(x, 3, 2, 9, 2, 1); x.fill();
    });
    S.ebullet = glow(res, 12, [[0, '#ffffff'], [0.3, '#ffd08a'], [0.55, 'rgba(255,120,40,0.85)'], [1, 'rgba(255,90,40,0)']]);
    S.missile = centred(14, 6, res, (x) => {
        x.fillStyle = '#e8ecf5'; rrect(x, -4, -1.6, 8, 3.2, 1.5); x.fill();
        x.fillStyle = '#9aa3b8'; x.fillRect(-4, 0.4, 8, 1.2);
        x.fillStyle = '#ff6b3d'; x.beginPath(); x.moveTo(4, -1.6); x.lineTo(7, 0); x.lineTo(4, 1.6); x.closePath(); x.fill();
        x.fillStyle = '#ff6b3d'; x.beginPath(); x.moveTo(-4, -1.6); x.lineTo(-6, -3); x.lineTo(-3, -1.6); x.closePath(); x.fill();
        x.beginPath(); x.moveTo(-4, 1.6); x.lineTo(-6, 3); x.lineTo(-3, 1.6); x.closePath(); x.fill();
    });
    S.powers = {};
    for (const [k, def] of Object.entries(POWER)) {
        S.powers[k] = centred(16, 16, res, (x) => {
            const g = x.createRadialGradient(-2, -2, 0.5, 0, 0, 7);
            g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, def.color); g.addColorStop(1, 'rgba(20,20,60,0.95)');
            x.fillStyle = g; x.beginPath(); x.arc(0, 0, 7, 0, 6.29); x.fill();
            x.strokeStyle = 'rgba(255,255,255,0.7)'; x.lineWidth = 0.8; x.beginPath(); x.arc(0, 0, 7, 0, 6.29); x.stroke();
            if (k === 'L') { x.fillStyle = '#ffffff'; heartPath(x, 0, 0.5, 4); x.fill(); }
            else {
                x.fillStyle = '#ffffff'; x.font = '900 8px Outfit, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
                x.fillText(k, 0, 0.6);
            }
        });
    }
    S.shield = glow(res, 36, [[0, 'rgba(93,252,210,0)'], [0.62, 'rgba(93,252,210,0.05)'], [0.9, 'rgba(93,252,210,0.4)'], [1, 'rgba(93,252,210,0)']]);
    S.dots = {};
    for (const c of DOT_COLORS) S.dots[c] = glow(res, 16, [[0, '#ffffff'], [0.25, c], [1, 'rgba(0,0,0,0)']]);
    S.hudBar = makeSprite(W, HUD, res, (x) => {
        const hg = x.createLinearGradient(0, 0, 0, HUD);
        hg.addColorStop(0, 'rgba(0,0,0,0.65)'); hg.addColorStop(1, 'rgba(0,0,0,0.15)');
        x.fillStyle = hg; x.fillRect(0, 0, W, HUD);
        x.fillStyle = 'rgba(120,160,255,0.35)'; x.fillRect(0, HUD - 0.6, W, 0.6);
    });
    S.life = centred(12, 10, res, (x) => {
        x.fillStyle = '#7fd8ff';
        x.beginPath(); x.moveTo(5, 0); x.lineTo(-4, -4.5); x.lineTo(-2, 0); x.lineTo(-4, 4.5); x.closePath(); x.fill();
    });
    return S;
}

class SpaceRaidGame {
    constructor() {
        this.best = loadBest();
        this.state = 'title';
        this.onUi = null;
        this.keys = { up: false, down: false, left: false, right: false };
        this.stick = { x: 0, y: 0 };
        this.t = 0;
        this.overAt = 0;
        this.scroll = 0;
        this.S = null;
        this.reset();
    }

    build(res) { this.S = buildSprites(res); }

    reset() {
        this.score = 0; this.lives = 3; this.level = 1; this.bossNo = 0; this.bossesBeaten = 0;
        this.ship = { x: 40, y: (H + HUD) / 2, bank: 0 };
        this.bullets = []; this.ebullets = []; this.missiles = []; this.enemies = []; this.powers = [];
        this.parts = []; this.rings = []; this.pops = [];
        this.boss = null; this.bossDone = false;
        this.fireT = 0; this.shotN = 0; this.double = 0; this.shield = 0; this.missilesLeft = 2;
        this.invuln = 0; this.deadT = 0; this.freeze = 0; this.resumeT = 0;
        this.chain = 0; this.chainT = 0; this.bestChain = 0; this.nova = null; this.novaId = 0;
        this.waveId = 0; this.wave = null; this.wavesLeft = this.wavesFor(1); this.waveTimer = 0;
        this.banner = { text: 'LEVEL 1', sub: 'Get ready', t: 1.8, max: 1.8 };
    }

    wavesFor(level) { return Math.min(4 + level, 10); }
    ui(p) { this.onUi?.(p); }
    start() { this.reset(); this.state = 'play'; this.ui({ phase: 'play', missiles: this.missilesLeft, newBest: false }); }
    pause() { if (this.state === 'play') { this.state = 'paused'; this.releaseAll(); this.ui({ phase: 'paused', score: this.score }); } }
    resume() { if (this.state === 'paused') { this.state = 'play'; this.resumeT = 0.75; this.ui({ phase: 'play' }); } }
    releaseAll() { for (const k of Object.keys(this.keys)) this.keys[k] = false; this.stick = { x: 0, y: 0 }; }
    setStick(x, y) { this.stick = { x, y }; }
    setBanner(text, sub, t = 1.8) { this.banner = { text, sub, t, max: t }; }

    // relative drag steering on the play field
    drag(dx, dy) {
        if (this.state !== 'play' || this.deadT > 0 || this.resumeT > 0) return;
        const s = this.ship;
        s.x = clamp(s.x + dx, 14, W - 16);
        s.y = clamp(s.y + dy, HUD + 10, H - 10);
        s.bank = clamp(s.bank + dy * 0.08, -1, 1);
    }

    key(name, down) {
        if (name in this.keys) { this.keys[name] = down; return; }
        if (!down) return;
        if (name === 'missile') this.fireMissile();
        else if (name === 'start') {
            if (this.state === 'title' || (this.state === 'over' && this.t - this.overAt > 0.6)) this.start();
            else if (this.state === 'paused') this.resume();
        } else if (name === 'pause') {
            if (this.state === 'play') this.pause(); else if (this.state === 'paused') this.resume();
        }
    }

    // ── spawning ──
    mk(kind, x, y) {
        const d = ENEMY[kind];
        const hp = d.hp + (this.level >= 5 && kind !== 'drone' ? 1 : 0);
        return { kind, x, y, baseY: y, hp, hw: d.hw, hh: d.hh, score: d.score, color: d.color, t: 0, phase: 0, amp: 0, flash: 0, fireT: rand(1.4, 2.8), speed: 50 + Math.min(8, this.level) * 4.5, wave: this.waveId, stay: 0, nova: 0 };
    }

    spawnWave() {
        const L = this.level;
        const opts = ['line', 'sine', 'v', 'column'];
        if (L >= 2) opts.push('divers', 'shooters');
        if (L >= 3) opts.push('sine', 'divers');
        const p = pick(opts);
        this.waveId += 1;
        const list = [];
        const top = HUD + 16, bot = H - 14;
        if (p === 'line') { const y = rand(top + 10, bot - 10); for (let i = 0; i < 5; i++) list.push(this.mk('drone', W + 15 + i * 26, y)); }
        else if (p === 'sine') {
            const y = rand(top + 45, bot - 45);
            for (let i = 0; i < 6; i++) { const e = this.mk('wave', W + 15 + i * 22, y); e.phase = i * 0.7; e.amp = rand(24, 42); list.push(e); }
        } else if (p === 'v') { const y = rand(top + 40, bot - 40); for (let i = 0; i < 5; i++) list.push(this.mk('drone', W + 15 + Math.abs(i - 2) * 18, y + (i - 2) * 19)); }
        else if (p === 'column') { const y0 = rand(top, bot - 70); for (let i = 0; i < 4; i++) { const e = this.mk('drone', W + 15, y0 + i * 22); e.phase = i; list.push(e); } }
        else if (p === 'divers') { for (let i = 0; i < 3; i++) list.push(this.mk('diver', W + 15 + i * 32, rand(top, bot))); }
        else { const n = L >= 5 ? 3 : 2; for (let i = 0; i < n; i++) { const e = this.mk('shooter', W + 20 + i * 26, top + 20 + (i * (bot - top - 40)) / Math.max(1, n - 1)); e.stopX = W - 30 - i * 26; list.push(e); } }
        this.enemies.push(...list);
        this.wave = { id: this.waveId, total: list.length, killed: 0 };
    }

    spawnBoss() {
        this.bossNo += 1;
        const hp = 45 + this.bossNo * 22;
        this.boss = { x: W + 50, y: (H + HUD) / 2, hw: 30, hh: 24, hp, maxHp: hp, t: 0, fireT: 2.2, pat: 0, flash: 0, no: this.bossNo, nova: 0 };
        this.setBanner('WARNING', 'Boss approaching', 1.6);
        playSound('boost', { shakeScreen: false });
        this.ui({ boss: true });
    }

    levelUp() {
        this.level += 1;
        this.score += 100 * (this.level - 1);
        this.wavesLeft = this.wavesFor(this.level);
        this.bossDone = false;
        this.waveTimer = 0;
        this.setBanner(`LEVEL ${this.level}`, this.level % 3 === 0 ? 'Boss ahead' : `+${100 * (this.level - 1)} bonus`);
        playSound('turn', { shakeScreen: false });
    }

    // ── combat ──
    shoot() {
        const s = this.ship;
        if (this.double > 0) this.bullets.push({ x: s.x + 10, y: s.y - 4, dead: false }, { x: s.x + 10, y: s.y + 4, dead: false });
        else this.bullets.push({ x: s.x + 12, y: s.y, dead: false });
        this.shotN += 1;
        if (this.shotN % 2 === 0) playSound('shoot', { haptic: false, shakeScreen: false });
    }

    fireMissile() {
        if (this.state !== 'play' || this.deadT > 0 || this.resumeT > 0 || this.missilesLeft <= 0) return;
        this.missilesLeft -= 1;
        this.missiles.push({ x: this.ship.x + 4, y: this.ship.y + 5, a: 0, life: 3, dead: false });
        playSound('boost', { shakeScreen: false });
        this.ui({ missiles: this.missilesLeft });
    }

    aimed(x, y, speed, spread = 0) {
        const a = Math.atan2(this.ship.y - y, this.ship.x - x) + spread;
        this.ebullets.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, dead: false });
    }

    burst(x, y, n, colors, spd = 90, r = 2.2) {
        for (let i = 0; i < n; i++) {
            const a = rand(0, Math.PI * 2), s = rand(spd * 0.25, spd);
            const life = rand(0.3, 0.8);
            this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, r: rand(r * 0.5, r), c: colors[i % colors.length] });
        }
    }

    pop(x, y, text, c = '#fff3b0', big = false) {
        const m = big ? 40 : 14;
        this.pops.push({ x: clamp(x, m, W - m), y: clamp(y, HUD + 10, H - 6), text, t: big ? 1 : 0.7, max: big ? 1 : 0.7, c, big });
    }

    dropPower(x, y) {
        const r = Math.random();
        let type = r < 0.34 ? 'D' : r < 0.64 ? 'M' : r < 0.88 ? 'S' : 'L';
        if (type === 'L' && this.lives >= MAX_LIVES) type = 'D';
        this.powers.push({ x, y, baseY: y, type, t: 0, taken: false });
    }

    killEnemy(e) {
        e.dead = true;
        // chain
        this.chain = this.chainT > 0 ? this.chain + 1 : 1;
        this.chainT = CHAIN_WINDOW;
        this.bestChain = Math.max(this.bestChain, this.chain);
        const bonus = this.chain >= 3 ? Math.min(30, this.chain * 2) : 0;
        this.score += e.score + bonus;
        this.burst(e.x, e.y, 14, [e.color, '#ffffff', '#ffd166']);
        this.rings.push({ x: e.x, y: e.y, r: 2, max: 16, t: 0.3, c: e.color, w: 1.5 });
        this.pop(e.x, e.y - 6, bonus ? `+${e.score + bonus}` : `+${e.score}`, bonus ? '#ffd166' : '#fff3b0');
        playSound('explode', { haptic: false, shakeScreen: false });
        if (this.chain % NOVA_EVERY === 0) this.triggerNova();
        if (this.wave && e.wave === this.wave.id) {
            this.wave.killed += 1;
            if (this.wave.killed === this.wave.total) { this.dropPower(e.x, e.y); return; }
        }
        if (Math.random() < 0.07) this.dropPower(e.x, e.y);
    }

    triggerNova() {
        if (this.deadT > 0) return;
        this.novaId += 1;
        this.nova = { x: this.ship.x, y: this.ship.y, r: 4, t: 0, id: this.novaId };
        this.pop(this.ship.x + 20, this.ship.y - 16, `NOVA ×${this.chain}`, '#c58bff', true);
        playSound('combo', { shakeScreen: false });
        shake('soft');
    }

    hitEnemy(e, dmg) {
        e.hp -= dmg; e.flash = 0.08;
        if (e.hp <= 0 && !e.dead) this.killEnemy(e);
    }

    hitBoss(dmg) {
        const b = this.boss;
        if (!b) return;
        b.hp -= dmg; b.flash = 0.06;
        if (b.hp <= 0) {
            this.boss = null; this.bossDone = true; this.ebullets.length = 0;
            this.bossesBeaten += 1;
            const bonus = 500 * b.no;
            this.score += bonus;
            for (let i = 0; i < 6; i++) this.rings.push({ x: b.x + rand(-20, 20), y: b.y + rand(-16, 16), r: 2, max: rand(18, 40), t: 0.5 + i * 0.08, c: i % 2 ? '#ffd166' : '#c58bff', w: 2 });
            this.burst(b.x, b.y, 70, ['#ffffff', '#ffd166', '#ff6b6b', '#c58bff'], 160, 3.5);
            playSound('explode', { shakeScreen: false });
            playSound('clear', { haptic: false, shakeScreen: false });
            shake('hard');
            this.freeze = 0.15;
            this.setBanner('BOSS DOWN', `+${bonus}`, 2.2);
            this.ui({ boss: false });
        }
    }

    die() {
        const s = this.ship;
        this.lives -= 1;
        this.deadT = 1.3;
        this.double = 0; this.shield = 0; this.chain = 0; this.chainT = 0;
        this.burst(s.x, s.y, 36, ['#5ef2ff', '#ffffff', '#ffd166', '#ff6b6b'], 130, 3);
        this.rings.push({ x: s.x, y: s.y, r: 2, max: 28, t: 0.5, c: '#5ef2ff', w: 2 });
        playSound('hit', { shakeScreen: false });
        playSound('explode', { haptic: false, shakeScreen: false });
        shake('medium');
        this.freeze = 0.1;
    }

    respawn() {
        this.ship = { x: 40, y: (H + HUD) / 2, bank: 0 };
        this.invuln = 2.2;
        this.ebullets.length = 0;
    }

    gameOver() {
        this.state = 'over';
        this.overAt = this.t;
        const newBest = this.score > this.best;
        if (newBest) { this.best = this.score; saveBest(this.best); }
        reportGame(newBest ? 'best' : 'lose', { bonus: Math.min(90, (this.level - 1) * 8 + this.bossesBeaten * 20) });
        playSound(newBest ? 'win' : 'lose', { shakeScreen: false });
        this.ui({ phase: 'over', score: this.score, best: this.best, newBest, boss: false, level: this.level, chain: this.bestChain, bosses: this.bossesBeaten });
    }

    // ── update ──
    updateEnemy(e, dt) {
        e.t += dt; e.flash -= dt;
        const s = this.ship;
        if (e.kind === 'drone') { e.x -= e.speed * dt; e.y = e.baseY + Math.sin(e.t * 2 + e.phase) * 4; }
        else if (e.kind === 'wave') { e.x -= e.speed * 0.9 * dt; e.y = e.baseY + Math.sin(e.t * 2.4 + e.phase) * e.amp; }
        else if (e.kind === 'diver') {
            e.x -= e.speed * 1.35 * dt;
            if (e.x < W * 0.78 && this.deadT <= 0) e.y += clamp(s.y - e.y, -1, 1) * 50 * dt;
        } else if (e.kind === 'shooter') {
            if (e.stay < 5) {
                if (e.x > e.stopX) e.x -= e.speed * dt; else e.stay += dt;
                e.y = e.baseY + Math.sin(e.t * 1.3) * 10;
                e.fireT -= dt;
                if (e.fireT <= 0 && e.x < W - 8 && this.deadT <= 0) { this.aimed(e.x - 10, e.y, 82 + Math.min(8, this.level) * 3); e.fireT = Math.max(0.85, 1.8 - this.level * 0.08); }
            } else e.x -= e.speed * 1.7 * dt;
        }
        if (e.kind !== 'shooter' && this.level >= 2 && e.x < W - 10 && e.x > s.x + 30 && this.deadT <= 0
            && Math.random() < dt * 0.2 * Math.min(1, (this.level - 1) / 3)) this.aimed(e.x - 6, e.y, 78);
        e.y = clamp(e.y, HUD + 8, H - 8);
    }

    updateBoss(dt) {
        const b = this.boss;
        b.t += dt; b.flash -= dt;
        const entered = b.x <= W - 44;
        if (!entered) b.x -= 32 * dt;
        const mid = (H + HUD) / 2, span = (H - HUD - 70) / 2;
        b.y = mid + Math.sin(b.t * 0.8) * span;
        if (!entered || this.banner.t > 0 || this.deadT > 0) return;
        b.fireT -= dt;
        if (b.fireT > 0) return;
        const pat = b.pat % 3;
        if (pat === 0) {
            const n = 5 + Math.min(4, b.no);
            for (let i = 0; i < n; i++) {
                const a = Math.PI + (i / (n - 1) - 0.5) * 1.3;
                this.ebullets.push({ x: b.x - 26, y: b.y, vx: Math.cos(a) * 78, vy: Math.sin(a) * 78, dead: false });
            }
        } else if (pat === 1) {
            for (const dy of [-16, 16]) for (const sp of [-0.12, 0, 0.12]) this.aimed(b.x - 24, b.y + dy, 92, sp);
        } else {
            for (const dy of [-20, 20]) { const e = this.mk('drone', b.x - 22, b.y + dy); e.wave = -1; e.speed = 70; this.enemies.push(e); }
        }
        b.pat += 1;
        b.fireT = Math.max(0.8, 1.55 - b.no * 0.15);
    }

    update(rawDt) {
        let dt = rawDt;
        this.t += dt;
        if (this.freeze > 0) { this.freeze -= dt; dt *= 0.08; }
        const moving = this.state !== 'play' || this.resumeT <= 0;
        if (moving) this.scroll += dt;
        for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; const d = Math.pow(0.16, dt); p.vx *= d; p.vy *= d; p.life -= dt; }
        compact(this.parts, p => p.life > 0);
        for (const r of this.rings) { r.t -= dt; r.r += (r.max - r.r) * Math.min(1, dt * 9); }
        compact(this.rings, r => r.t > 0);
        for (const p of this.pops) { p.y -= 20 * dt; p.t -= dt; }
        compact(this.pops, p => p.t > 0);
        if (this.state === 'title') { this.ship.y = (H + HUD) / 2 + Math.sin(this.t * 1.6) * 14; this.ship.x = 60; this.ship.bank = Math.cos(this.t * 1.6) * 0.4; return; }
        if (this.state !== 'play') return;
        if (this.resumeT > 0) { this.resumeT -= rawDt; return; }

        this.banner.t -= dt;
        this.invuln = Math.max(0, this.invuln - dt);
        this.shield = Math.max(0, this.shield - dt);
        this.double = Math.max(0, this.double - dt);
        if (this.chainT > 0) { this.chainT -= dt; if (this.chainT <= 0) this.chain = 0; }

        const s = this.ship;
        if (this.deadT > 0) {
            this.deadT -= dt;
            if (this.deadT <= 0) { if (this.lives > 0) this.respawn(); else { this.gameOver(); return; } }
        } else {
            let mx = this.stick.x + (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
            let my = this.stick.y + (this.keys.down ? 1 : 0) - (this.keys.up ? 1 : 0);
            const len = Math.hypot(mx, my);
            if (len > 1) { mx /= len; my /= len; }
            s.x = clamp(s.x + mx * 122 * dt, 14, W - 16);
            s.y = clamp(s.y + my * 122 * dt, HUD + 10, H - 10);
            s.bank += (my - s.bank) * Math.min(1, dt * 10);
            // auto-fire
            this.fireT -= dt;
            if (this.fireT <= 0) { this.shoot(); this.fireT = 0.15; }
            if (Math.random() < 0.5 * rawDt * 60) {
                const life = 0.25;
                this.parts.push({ x: s.x - 12, y: s.y + rand(-1.5, 1.5), vx: rand(-60, -30), vy: rand(-5, 5), life, max: life, r: rand(0.8, 1.5), c: Math.random() < 0.5 ? '#5ef2ff' : '#ffffff' });
            }
        }

        for (const b of this.bullets) b.x += 330 * dt;
        compact(this.bullets, b => b.x < W + 10 && !b.dead);
        for (const e of this.ebullets) { e.x += e.vx * dt; e.y += e.vy * dt; }
        compact(this.ebullets, e => !e.dead && e.x > -6 && e.x < W + 6 && e.y > HUD - 4 && e.y < H + 6);

        for (const m of this.missiles) {
            let target = this.boss;
            let bestD = target ? Math.hypot(target.x - m.x, target.y - m.y) : Infinity;
            for (const e of this.enemies) {
                if (e.dead || e.x < m.x - 10) continue;
                const d = Math.hypot(e.x - m.x, e.y - m.y);
                if (d < bestD) { bestD = d; target = e; }
            }
            if (target) {
                const want = Math.atan2(target.y - m.y, target.x - m.x);
                let da = want - m.a;
                while (da > Math.PI) da -= Math.PI * 2;
                while (da < -Math.PI) da += Math.PI * 2;
                m.a += clamp(da, -5 * dt, 5 * dt);
            }
            m.x += Math.cos(m.a) * 175 * dt; m.y += Math.sin(m.a) * 175 * dt; m.life -= dt;
            this.parts.push({ x: m.x - Math.cos(m.a) * 4, y: m.y - Math.sin(m.a) * 4, vx: rand(-8, 8), vy: rand(-8, 8), life: 0.35, max: 0.35, r: rand(1, 2), c: '#ffb36b' });
        }
        compact(this.missiles, m => !m.dead && m.life > 0 && m.x > -10 && m.x < W + 10 && m.y > HUD && m.y < H + 10);

        for (const e of this.enemies) this.updateEnemy(e, dt);
        compact(this.enemies, e => !e.dead && e.x > -30);

        if (this.boss) this.updateBoss(dt);
        else if (this.banner.t <= 0) {
            this.waveTimer += dt;
            const waveLive = this.enemies.length > 0;
            if (this.wavesLeft > 0 && (!waveLive || this.waveTimer > 7.5)) { this.spawnWave(); this.wavesLeft -= 1; this.waveTimer = 0; }
            else if (this.wavesLeft === 0 && !waveLive) {
                if (this.level % 3 === 0 && !this.bossDone) this.spawnBoss(); else this.levelUp();
            }
        }

        for (const p of this.powers) { p.t += dt; p.x -= 24 * dt; p.y = p.baseY + Math.sin(p.t * 3) * 4; }
        compact(this.powers, p => !p.taken && p.x > -10);

        // nova ring: expands, wipes bullets, blasts enemies once
        if (this.nova) {
            const n = this.nova;
            n.t += dt;
            n.r = NOVA_R * (1 - Math.pow(1 - Math.min(1, n.t / 0.45), 3));
            for (const b of this.ebullets) if (Math.hypot(b.x - n.x, b.y - n.y) < n.r) { b.dead = true; }
            for (const e of this.enemies) {
                if (e.dead || e.nova === n.id) continue;
                if (Math.hypot(e.x - n.x, e.y - n.y) < n.r + e.hw) { e.nova = n.id; this.hitEnemy(e, 3); }
            }
            if (this.boss && this.boss.nova !== n.id && Math.hypot(this.boss.x - n.x, this.boss.y - n.y) < n.r + this.boss.hw) { this.boss.nova = n.id; this.hitBoss(6); }
            if (n.t > 0.6) this.nova = null;
        }

        // ── collisions ──
        for (const b of this.bullets) {
            for (const e of this.enemies) {
                if (e.dead) continue;
                if (Math.abs(b.x - e.x) < e.hw + 4 && Math.abs(b.y - e.y) < e.hh + 1.5) { b.dead = true; this.hitEnemy(e, 1); break; }
            }
            if (!b.dead && this.boss && Math.abs(b.x - this.boss.x) < this.boss.hw && Math.abs(b.y - this.boss.y) < this.boss.hh) {
                b.dead = true;
                this.parts.push({ x: b.x, y: b.y, vx: rand(-40, 0), vy: rand(-30, 30), life: 0.2, max: 0.2, r: 1.5, c: '#ffffff' });
                this.hitBoss(1);
            }
        }
        for (const m of this.missiles) {
            let hit = false;
            for (const e of this.enemies) {
                if (e.dead) continue;
                if (Math.abs(m.x - e.x) < e.hw + 3 && Math.abs(m.y - e.y) < e.hh + 3) { this.hitEnemy(e, 4); hit = true; break; }
            }
            if (!hit && this.boss && Math.abs(m.x - this.boss.x) < this.boss.hw && Math.abs(m.y - this.boss.y) < this.boss.hh) { hit = true; this.hitBoss(4); }
            if (hit) { m.dead = true; this.burst(m.x, m.y, 10, ['#ffb36b', '#ffffff']); this.rings.push({ x: m.x, y: m.y, r: 2, max: 14, t: 0.25, c: '#ffb36b', w: 1.5 }); }
        }

        if (this.deadT <= 0 && this.state === 'play') {
            for (const p of this.powers) {
                if (Math.hypot(p.x - s.x, p.y - s.y) < 14) {
                    p.taken = true;
                    playSound('coin', { shakeScreen: false });
                    if (p.type === 'D') this.double = 15;
                    else if (p.type === 'M') { this.missilesLeft = Math.min(9, this.missilesLeft + 3); this.ui({ missiles: this.missilesLeft }); }
                    else if (p.type === 'S') this.shield = 8;
                    else if (p.type === 'L') this.lives = Math.min(MAX_LIVES, this.lives + 1);
                    this.pop(p.x, p.y - 8, POWER[p.type].label.toUpperCase(), POWER[p.type].color);
                    this.burst(p.x, p.y, 12, [POWER[p.type].color, '#ffffff']);
                }
            }
            const safe = this.invuln > 0;
            const shielded = this.shield > 0;
            let died = false;
            for (const b of this.ebullets) {
                if (b.dead) continue;
                if (Math.abs(b.x - s.x) < 8 && Math.abs(b.y - s.y) < 4.5) {
                    if (shielded) { b.dead = true; this.burst(b.x, b.y, 5, ['#5dfcd2']); }
                    else if (!safe) { b.dead = true; died = true; break; }
                } else if (shielded && Math.hypot(b.x - s.x, b.y - s.y) < 16) { b.dead = true; this.burst(b.x, b.y, 5, ['#5dfcd2']); }
            }
            if (!died) {
                for (const e of this.enemies) {
                    if (e.dead) continue;
                    if (Math.abs(e.x - s.x) < e.hw + 8 && Math.abs(e.y - s.y) < e.hh + 3) {
                        if (shielded) this.killEnemy(e);
                        else if (!safe) { this.killEnemy(e); died = true; break; }
                    }
                }
            }
            if (!died && this.boss && !safe && Math.abs(this.boss.x - s.x) < this.boss.hw + 6 && Math.abs(this.boss.y - s.y) < this.boss.hh) {
                if (shielded) { this.shield = 0; s.x = Math.max(14, s.x - 30); } else died = true;
            }
            if (died) this.die();
        }
    }

    // ── drawing ──
    drawShip(ctx, x, y, alpha) {
        const S = this.S;
        ctx.globalAlpha = alpha;
        ctx.globalCompositeOperation = 'lighter';
        const fl = 1 + Math.sin(this.t * 40) * 0.2;
        ctx.drawImage(S.flame.c, x - 10 - 20 * fl, y - 5, 20 * fl, 10);
        ctx.globalCompositeOperation = 'source-over';
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1, 1 - Math.abs(this.ship.bank) * 0.18);
        ctx.drawImage(S.ship.c, -S.ship.w / 2, -S.ship.h / 2, S.ship.w, S.ship.h);
        ctx.restore();
        ctx.globalAlpha = 1;
    }

    drawEnemy(ctx, e) {
        const S = this.S;
        if (e.kind === 'drone') blit(ctx, S.drone, e.x, e.y);
        else if (e.kind === 'wave') {
            const flap = 0.55 + Math.abs(Math.sin(e.t * 10)) * 0.45;
            ctx.drawImage(S.waveWing.c, e.x - S.waveWing.w / 2, e.y - (S.waveWing.h * flap) / 2, S.waveWing.w, S.waveWing.h * flap);
            blit(ctx, S.waveBody, e.x, e.y);
        } else if (e.kind === 'diver') blit(ctx, S.diver, e.x, e.y);
        else {
            blit(ctx, S.shooter, e.x, e.y);
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.6 + Math.sin(e.t * 6) * 0.3;
            blit(ctx, S.redGlow, e.x, e.y, 0.75);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
        }
        if (e.flash > 0) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.8;
            blit(ctx, S.dots['#ffffff'], e.x, e.y, 1.6);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
        }
    }

    drawBoss(ctx) {
        const S = this.S;
        const b = this.boss;
        blit(ctx, S.boss, b.x, b.y);
        const look = clamp((this.ship.y - b.y) / 30, -1, 1) * 3;
        ctx.fillStyle = '#1a0010'; ctx.beginPath(); ctx.arc(b.x - 11, b.y + look, 2.4, 0, 6.29); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(b.x - 12, b.y + look - 1, 0.8, 0, 6.29); ctx.fill();
        if (b.flash > 0) blit(ctx, S.bossFlash, b.x, b.y);
    }

    draw(ctx) {
        const S = this.S;
        if (!S) return;
        const sc = this.scroll;
        ctx.drawImage(S.bg.c, 0, 0, W, H);
        const nx = mod(sc * 4, W * 2);
        ctx.drawImage(S.nebula.c, -nx, 0, W * 2, H);
        ctx.drawImage(S.nebula.c, W * 2 - nx, 0, W * 2, H);
        const sp = [10, 26, 55];
        for (let l = 0; l < 2; l++) {
            const ox = mod(sc * sp[l], W);
            ctx.drawImage(S.stars[l].c, -ox, 0, W, H);
            ctx.drawImage(S.stars[l].c, W - ox, 0, W, H);
        }
        const px = W + 40 - mod(sc * 6, W + 120);
        blit(ctx, S.planet, px, 196);
        const ox2 = mod(sc * sp[2], W);
        ctx.drawImage(S.stars[2].c, -ox2, 0, W, H);
        ctx.drawImage(S.stars[2].c, W - ox2, 0, W, H);

        for (const p of this.powers) {
            const pulse = 1 + Math.sin(p.t * 6) * 0.12;
            ctx.strokeStyle = POWER[p.type].color; ctx.globalAlpha = 0.5; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(p.x, p.y, 9.5 * pulse, 0, 6.29); ctx.stroke();
            ctx.globalAlpha = 1;
            blit(ctx, S.powers[p.type], p.x, p.y);
        }
        for (const e of this.enemies) this.drawEnemy(ctx, e);
        if (this.boss) this.drawBoss(ctx);

        ctx.globalCompositeOperation = 'lighter';
        for (const b of this.bullets) ctx.drawImage(S.bullet.c, b.x - 7, b.y - 3, 14, 6);
        for (const e of this.ebullets) ctx.drawImage(S.ebullet.c, e.x - 6, e.y - 6, 12, 12);
        ctx.globalCompositeOperation = 'source-over';
        for (const m of this.missiles) {
            ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.a);
            ctx.drawImage(S.missile.c, -7, -3, 14, 6);
            ctx.restore();
        }

        if (this.state === 'title' || (this.state !== 'over' && this.deadT <= 0)) {
            const s = this.ship;
            const blink = this.invuln > 0 && Math.floor(this.t * 8) % 2 === 0;
            this.drawShip(ctx, s.x, s.y, blink ? 0.35 : 1);
            if (this.shield > 0) {
                const a = this.shield < 2 ? 0.5 + 0.4 * Math.sin(this.t * 10) : 1;
                ctx.globalAlpha = a;
                blit(ctx, S.shield, s.x, s.y);
                ctx.strokeStyle = 'rgba(160,255,230,0.7)'; ctx.lineWidth = 1.2;
                ctx.beginPath(); ctx.arc(s.x, s.y, 16, this.t * 3, this.t * 3 + 5); ctx.stroke();
                ctx.globalAlpha = 1;
            }
        }

        ctx.globalCompositeOperation = 'lighter';
        for (const p of this.parts) {
            ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
            const s = p.r * 4;
            ctx.drawImage((S.dots[p.c] || S.dots['#ffffff']).c, p.x - s / 2, p.y - s / 2, s, s);
        }
        for (const r of this.rings) {
            ctx.globalAlpha = clamp(r.t * 2.5, 0, 1);
            ctx.strokeStyle = r.c; ctx.lineWidth = r.w;
            ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 6.29); ctx.stroke();
        }
        if (this.nova) {
            const n = this.nova;
            const a = clamp(1 - n.t / 0.6, 0, 1);
            ctx.globalAlpha = a * 0.9;
            ctx.strokeStyle = '#c58bff'; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 6.29); ctx.stroke();
            ctx.globalAlpha = a * 0.6;
            ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, 6.29); ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;

        ctx.textAlign = 'center'; ctx.lineJoin = 'round';
        for (const p of this.pops) {
            const k = easeOutBack(clamp((p.max - p.t) / 0.18, 0, 1));
            ctx.globalAlpha = clamp(p.t * 2.5, 0, 1);
            ctx.save(); ctx.translate(p.x, p.y); ctx.scale(k, k);
            ctx.font = p.big ? '900 13px Outfit, system-ui, sans-serif' : '800 8.5px Outfit, system-ui, sans-serif';
            ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(5,6,25,0.8)';
            ctx.strokeText(p.text, 0, 0);
            ctx.fillStyle = p.c; ctx.fillText(p.text, 0, 0);
            ctx.restore();
        }
        ctx.globalAlpha = 1;

        if (this.state === 'title') return;

        // HUD
        ctx.drawImage(S.hudBar.c, 0, 0, W, HUD);
        ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = '800 11px Outfit, system-ui, sans-serif';
        ctx.fillText(String(this.score).padStart(6, '0'), 6, 13);
        ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(190,210,255,0.9)'; ctx.font = '800 9px Outfit, system-ui, sans-serif';
        ctx.fillText(`LV ${this.level}`, W / 2 - 18, 12.5);
        ctx.fillStyle = '#ffb36b'; ctx.textAlign = 'left';
        ctx.fillText(`M×${this.missilesLeft}`, W / 2 + 4, 12.5);
        for (let i = 0; i < this.lives; i++) blit(ctx, S.life, W - 10 - i * 12, 9);
        // power timers
        let ty = HUD + 4;
        for (const [k, v, max] of [['D', this.double, 15], ['S', this.shield, 8]]) {
            if (v <= 0) continue;
            ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(6, ty, 30, 2.5);
            ctx.fillStyle = POWER[k].color; ctx.fillRect(6, ty, 30 * (v / max), 2.5);
            ty += 5;
        }
        // chain meter
        if (this.chain >= 2 && this.chainT > 0) {
            const cx = W - 8;
            ctx.textAlign = 'right';
            ctx.font = '900 10px Outfit, system-ui, sans-serif';
            ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(5,6,25,0.8)';
            const label = `×${this.chain} CHAIN`;
            ctx.strokeText(label, cx, HUD + 12);
            ctx.fillStyle = this.chain >= NOVA_EVERY - 2 ? '#c58bff' : '#ffd166';
            ctx.fillText(label, cx, HUD + 12);
            const into = this.chain % NOVA_EVERY;
            const bw = 40;
            ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(cx - bw, HUD + 15, bw, 2.5);
            ctx.fillStyle = '#c58bff'; ctx.fillRect(cx - bw, HUD + 15, bw * (into / NOVA_EVERY), 2.5);
            ctx.fillStyle = 'rgba(255,209,102,0.8)'; ctx.fillRect(cx - bw, HUD + 18.5, bw * (this.chainT / CHAIN_WINDOW), 1);
        }
        if (this.boss) {
            const b = this.boss;
            ctx.fillStyle = 'rgba(255,255,255,0.15)'; rrect(ctx, 50, HUD + 3, W - 100, 4, 2); ctx.fill();
            ctx.fillStyle = b.hp / b.maxHp > 0.3 ? '#e06bff' : '#ff4d6d';
            rrect(ctx, 50, HUD + 3, Math.max(0, (W - 100) * (b.hp / b.maxHp)), 4, 2); ctx.fill();
        }
        if (this.banner.t > 0 && this.state === 'play') {
            const age = this.banner.max - this.banner.t;
            const k = easeOutBack(clamp(age / 0.3, 0, 1));
            ctx.globalAlpha = clamp(Math.min(this.banner.t * 3, 1), 0, 1);
            ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(k, k);
            ctx.textAlign = 'center';
            ctx.font = '900 24px Outfit, system-ui, sans-serif';
            ctx.lineWidth = 5; ctx.strokeStyle = this.banner.text === 'WARNING' ? 'rgba(255,60,100,0.55)' : 'rgba(60,200,255,0.45)';
            ctx.strokeText(this.banner.text, 0, 0);
            ctx.fillStyle = '#ffffff'; ctx.fillText(this.banner.text, 0, 0);
            ctx.fillStyle = 'rgba(220,230,255,0.9)'; ctx.font = '700 10px Outfit, system-ui, sans-serif';
            ctx.fillText(this.banner.sub, 0, 16);
            ctx.restore();
            ctx.globalAlpha = 1;
        }
        if (this.resumeT > 0) {
            ctx.fillStyle = 'rgba(2,4,15,0.35)'; ctx.fillRect(0, 0, W, H);
            ctx.textAlign = 'center'; ctx.font = '900 22px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
            ctx.fillText('Ready…', W / 2, H / 2);
        }
    }
}

// ── UI pieces ─────────────────────────────────────────────────────
function fitSize(avW, avH) {
    const w = Math.max(200, Math.min(avW, avH * W / H, 560));
    return { w: Math.floor(w), h: Math.floor(w * H / W), dpr: Math.min(2, window.devicePixelRatio || 1) };
}

function HoldButton({ gameRef, action, className, children, label }) {
    const down = (e) => {
        e.preventDefault();
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
        gameRef.current?.key(action, true);
    };
    const up = () => gameRef.current?.key(action, false);
    return (
        <button type="button" data-fx="off" aria-label={label} className={className} style={{ touchAction: 'none' }}
            onPointerDown={down} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
            onContextMenu={(e) => e.preventDefault()}>
            {children}
        </button>
    );
}

function Joystick({ gameRef, size = 128 }) {
    const knobRef = useRef(null);
    const idRef = useRef(null);
    const travel = size / 2 - 28;
    const move = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        let dx = (e.clientX - (r.left + r.width / 2)) / travel;
        let dy = (e.clientY - (r.top + r.height / 2)) / travel;
        const len = Math.hypot(dx, dy);
        if (len > 1) { dx /= len; dy /= len; }
        if (knobRef.current) knobRef.current.style.transform = `translate3d(${dx * travel}px, ${dy * travel}px, 0)`;
        const dead = Math.hypot(dx, dy) < 0.12;
        gameRef.current?.setStick(dead ? 0 : dx, dead ? 0 : dy);
    };
    const down = (e) => {
        if (idRef.current !== null) return;
        e.preventDefault();
        idRef.current = e.pointerId;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        move(e);
    };
    const onMove = (e) => { if (e.pointerId === idRef.current) move(e); };
    const up = (e) => {
        if (e.pointerId !== idRef.current) return;
        idRef.current = null;
        if (knobRef.current) knobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
        gameRef.current?.setStick(0, 0);
    };
    return (
        <div role="presentation" onPointerDown={down} onPointerMove={onMove} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
            onContextMenu={(e) => e.preventDefault()}
            className="relative shrink-0 rounded-full border border-white/20 bg-[radial-gradient(circle_at_50%_40%,rgba(255,255,255,0.14),rgba(255,255,255,0.03)_70%)] shadow-[inset_0_2px_10px_rgba(0,0,0,0.5),0_8px_20px_rgba(0,0,0,0.35)]"
            style={{ width: size, height: size, touchAction: 'none' }}>
            <div className="absolute inset-3 rounded-full border border-dashed border-white/10 pointer-events-none" />
            <div ref={knobRef} className="absolute rounded-full pointer-events-none bg-[radial-gradient(circle_at_35%_30%,#e6fbff,#5ec8ff_45%,#2350c8)] shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_-3px_6px_rgba(0,0,0,0.25)]"
                style={{ width: 56, height: 56, left: size / 2 - 28, top: size / 2 - 28, willChange: 'transform' }} />
        </div>
    );
}

const ACCENT_BG = 'linear-gradient(135deg,#3dd9ff,#3a63ff)';
const SPRING = { type: 'spring', stiffness: 300, damping: 20 };

function Card({ children }) {
    return (
        <motion.div initial={{ scale: 0.82, y: 18, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} transition={SPRING}
            className="w-full max-w-[300px] rounded-[26px] p-[2px] bg-gradient-to-b from-cyan-300 via-indigo-400/70 to-fuchsia-500/60 shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
            <div className="rounded-[24px] bg-gradient-to-b from-[#1d2a6e] to-[#0b1033] px-5 py-4 text-center">{children}</div>
        </motion.div>
    );
}

function HowTo({ onGo, label }) {
    const rows = [
        ['🕹️', 'Fly with the joystick or drag anywhere on the screen. Guns fire on their own.'],
        ['🚀', 'Missiles home in on enemies. Grab power-ups from cleared waves.'],
        ['💥', 'Kill fast to build a Chain. Every 8 makes a Nova that wipes enemy bullets.'],
    ];
    return (
        <Card>
            <div className="text-[11px] font-black tracking-[0.3em] text-cyan-200/80">HOW TO PLAY</div>
            <div className="font-display font-extrabold text-2xl text-white mt-0.5">Space Raid</div>
            <div className="mt-2.5 space-y-1.5 text-left">
                {rows.map(([i, t]) => (
                    <div key={t} className="flex gap-2.5 items-start rounded-xl bg-white/[0.07] px-3 py-1.5">
                        <span className="text-base leading-5">{i}</span><span className="text-[12.5px] leading-[18px] text-white/85">{t}</span>
                    </div>
                ))}
            </div>
            <button type="button" className="btn-primary w-full mt-3 min-h-[46px]" style={{ background: ACCENT_BG }} onClick={onGo}><Play size={18} /> {label}</button>
        </Card>
    );
}

function Overlay({ ui, help, onStart, onResume, onHome, onHelpDone }) {
    const show = help || ui.phase !== 'play';
    const key = help ? 'help' : ui.phase;
    return (
        <AnimatePresence>
            {show && (
                <motion.div key={key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}
                    className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#02040f]/70">
                    {help && <HowTo onGo={onHelpDone} label={ui.phase === 'title' || ui.phase === 'over' ? 'Launch' : 'Got it'} />}
                    {!help && ui.phase === 'title' && (
                        <Card>
                            <div className="font-display font-extrabold text-3xl text-white">Space Raid</div>
                            <div className="text-white/70 text-sm mt-1">Blast the waves. Chain the Nova. Beat the bosses.</div>
                            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-200"><Crown size={13} className="fill-amber-300 text-amber-400" /> Best {ui.best}</div>
                            <button type="button" className="btn-primary w-full mt-3 min-h-[46px]" style={{ background: ACCENT_BG }} onClick={onStart}><Play size={18} /> Launch</button>
                        </Card>
                    )}
                    {!help && ui.phase === 'paused' && (
                        <Card>
                            <div className="font-display font-extrabold text-2xl text-white">Paused</div>
                            <div className="mt-1 text-sm text-white/60">Score {ui.score ?? 0}</div>
                            <button type="button" className="btn-primary w-full mt-3 min-h-[46px]" style={{ background: ACCENT_BG }} onClick={onResume}><Play size={18} /> Resume</button>
                            <button type="button" className="w-full mt-2 min-h-[44px] rounded-2xl bg-white/10 border border-white/15 font-bold text-white/85 inline-flex items-center justify-center gap-2" onClick={onHome}><Home size={16} /> Home</button>
                        </Card>
                    )}
                    {!help && ui.phase === 'over' && (
                        <Card>
                            <div className="text-[11px] font-black tracking-[0.35em] text-cyan-200/80">{ui.newBest ? 'NEW BEST' : 'MISSION OVER'}</div>
                            <motion.div initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ ...SPRING, delay: 0.08 }}
                                className="mt-0.5 font-display font-black text-5xl text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.25)]">{ui.score}</motion.div>
                            <div className="mt-1.5 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200">
                                <Crown size={16} className="fill-amber-300 text-amber-400" /> Best {ui.best}
                            </div>
                            {ui.newBest && <div className="mt-1.5 inline-flex rounded-full bg-amber-400/20 border border-amber-300/40 px-3 py-0.5 text-[11px] font-extrabold text-amber-200">New personal best!</div>}
                            <div className="mt-1.5 text-[12px] text-white/60">Level {ui.level ?? 1} · best chain ×{ui.chain ?? 0}{ui.bosses ? ` · ${ui.bosses} boss${ui.bosses > 1 ? 'es' : ''}` : ''}</div>
                            <div className="mt-3 flex gap-2">
                                <button type="button" onClick={onHome} className="flex-1 min-h-[46px] rounded-2xl font-bold bg-white/10 border border-white/15 inline-flex items-center justify-center gap-1.5"><Home size={16} /> Home</button>
                                <button type="button" onClick={onStart} className="flex-[1.5] min-h-[46px] rounded-2xl font-display text-lg font-black text-[#1a1033] bg-gradient-to-b from-yellow-200 to-amber-400 shadow-[0_4px_0_#b45309] inline-flex items-center justify-center gap-1.5"><RotateCcw size={18} /> Play again</button>
                            </div>
                        </Card>
                    )}
                </motion.div>
            )}
        </AnimatePresence>
    );
}

export default function SpaceRaid() {
    const navigate = useNavigate();
    const areaRef = useRef(null);
    const canvasRef = useRef(null);
    const gameRef = useRef(null);
    const dragRef = useRef(null);
    const [size, setSize] = useState(() => fitSize(window.innerWidth - 28, window.innerHeight - 260));
    const [ui, setUi] = useState(() => ({ phase: 'title', score: 0, best: loadBest(), newBest: false, missiles: 2 }));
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
        if (!gameRef.current) gameRef.current = new SpaceRaidGame();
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
        document.addEventListener('visibilitychange', onVis);
        return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis); };
    }, [size]);

    useEffect(() => {
        const map = {
            ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
            Space: 'missile', KeyX: 'missile', KeyM: 'missile', KeyK: 'missile', Enter: 'start', KeyP: 'pause', Escape: 'pause',
        };
        const kd = (e) => {
            const k = map[e.code];
            if (!k) return;
            e.preventDefault();
            if (e.repeat || helpRef.current) return;
            const g = gameRef.current;
            if (!g) return;
            if (e.code === 'Space' && g.state !== 'play') g.key('start', true);
            else g.key(k, true);
        };
        const ku = (e) => { const k = map[e.code]; if (k) gameRef.current?.key(k, false); };
        const blur = () => gameRef.current?.releaseAll();
        window.addEventListener('keydown', kd);
        window.addEventListener('keyup', ku);
        window.addEventListener('blur', blur);
        return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur); };
    }, []);

    // drag anywhere on the play field to steer (relative, 1:1 with the finger)
    const onCanvasPointer = (e) => {
        const g = gameRef.current;
        if (!g) return;
        const r = e.currentTarget.getBoundingClientRect();
        const k = W / r.width;
        if (e.type === 'pointerdown') {
            if (dragRef.current) return;
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        } else if (e.type === 'pointermove') {
            const d = dragRef.current;
            if (!d || d.id !== e.pointerId) return;
            g.drag((e.clientX - d.x) * k * 1.15, (e.clientY - d.y) * k * 1.15);
            d.x = e.clientX; d.y = e.clientY;
        } else if (dragRef.current?.id === e.pointerId) dragRef.current = null;
    };

    const goHome = () => navigate('/');
    const pause = () => gameRef.current?.pause();
    const openHelp = () => { pause(); setHelp(true); };
    const helpDone = () => {
        saveSeen();
        setHelp(false);
        const g = gameRef.current;
        if (g && (g.state === 'title' || g.state === 'over')) g.start();
    };

    return (
        <div className="h-[100dvh] w-full overflow-hidden flex flex-col select-none text-white bg-[radial-gradient(ellipse_at_top,#23307a_0%,#0c1236_50%,#04060f_100%)]">
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button type="button" onClick={goHome} aria-label="Back" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <ArrowLeft size={20} />
                </button>
                <div className="flex-1 min-w-0 pl-1">
                    <div className="font-display font-extrabold text-lg leading-tight">Space Raid</div>
                    <div className="text-[11px] font-semibold text-white/55 flex items-center gap-1"><Crown size={11} className="fill-amber-300 text-amber-400" /> Best {ui.best}</div>
                </div>
                <button type="button" onClick={openHelp} aria-label="How to play" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <HelpCircle size={20} />
                </button>
                {ui.phase === 'play' && !help && (
                    <button type="button" onClick={pause} aria-label="Pause" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                        <Pause size={20} />
                    </button>
                )}
            </header>

            <div ref={areaRef} className="flex-1 min-h-0 flex items-center justify-center px-3">
                <div className="relative rounded-[22px] p-[2px] bg-gradient-to-b from-cyan-300/60 via-indigo-400/25 to-fuchsia-400/35 shadow-[0_20px_50px_rgba(0,0,0,0.55),0_0_40px_rgba(80,120,255,0.15)]">
                    <div className="relative overflow-hidden rounded-[20px]" style={{ width: size.w, height: size.h }}>
                        <canvas ref={canvasRef} className="block" style={{ width: size.w, height: size.h, touchAction: 'none' }}
                            onPointerDown={onCanvasPointer} onPointerMove={onCanvasPointer} onPointerUp={onCanvasPointer} onPointerCancel={onCanvasPointer} />
                        <Overlay ui={ui} help={help} onStart={() => gameRef.current?.start()} onResume={() => gameRef.current?.resume()} onHome={goHome} onHelpDone={helpDone} />
                    </div>
                </div>
            </div>

            <div className="shrink-0 flex items-center justify-between gap-3 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
                <Joystick gameRef={gameRef} />
                <div className="flex flex-col items-center gap-1">
                    <HoldButton gameRef={gameRef} action="missile" label="Fire missile"
                        className={`relative h-[96px] w-[96px] rounded-full flex flex-col items-center justify-center font-display font-extrabold text-[12px] border shadow-[0_10px_24px_rgba(0,0,0,0.45),inset_0_-4px_8px_rgba(0,0,0,0.25)] active:scale-95 transition-transform ${ui.missiles > 0
                            ? 'bg-[radial-gradient(circle_at_35%_30%,#ffe1c2,#ff8a3d_50%,#b2400f)] border-orange-200/60 shadow-[0_0_22px_rgba(255,140,60,0.35)]'
                            : 'bg-[radial-gradient(circle_at_35%_30%,#8a8fa3,#4b5064_60%,#2a2d3a)] border-white/20 text-white/60'}`}>
                        <Rocket size={30} />
                        MISSILE
                        <span className="absolute -top-1 -right-1 min-w-[26px] h-[26px] rounded-full bg-[#140a2e] border border-orange-300/70 text-[12px] font-extrabold flex items-center justify-center">{ui.missiles}</span>
                    </HoldButton>
                    <div className="text-[11px] text-white/45 font-semibold">Auto-fire on</div>
                </div>
            </div>
        </div>
    );
}
