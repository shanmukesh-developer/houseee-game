import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home, ChevronLeft, ChevronRight, Crown, Zap, HelpCircle } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Lane Racer ────────────────────────────────────────────────────
// Switch lanes to dodge traffic. Speed rises with distance; hold turbo for risk.
// Twist: SLIPSTREAM — near misses charge a meter; full meter = 3 s GHOST RUSH
// (drive straight through traffic, knocking cars aside for bonus points).
const W = 180;
const H = 300;
const BEST_KEY = 'sv_laneracer_best';
const SEEN_KEY = 'sv_seen_laneracer';
const ROAD_X = 22;
const LANE_W = 34;
const LANES = 4;
const ROAD_W = LANE_W * LANES;
const CAR_W = 22;
const CAR_H = 38;
const TRUCK_W = 26;
const TRUCK_H = 60;
const PY = H - 50;        // player car centre y
const TILE = 616;         // track tile height: multiple of dash (44) and kerb (28) periods
const GHOST_TIME = 3.2;
const COLORS = ['#ff4d5e', '#ffc23d', '#3ddc84', '#b06bff', '#ff8a3d', '#f5f7ff', '#3d8bff'];

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const laneX = (i) => ROAD_X + LANE_W * i + LANE_W / 2;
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

// seeded random so the baked track tile looks the same every build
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
function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
}
function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round(r + (t - r) * p); g = Math.round(g + (t - g) * p); b = Math.round(b + (t - b) * p);
    return `rgb(${r},${g},${b})`;
}
function heartPath(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.6);
    ctx.bezierCurveTo(x - s * 1.05, y - s * 0.05, x - s * 0.55, y - s * 0.95, x, y - s * 0.35);
    ctx.bezierCurveTo(x + s * 0.55, y - s * 0.95, x + s * 1.05, y - s * 0.05, x, y + s * 0.6);
    ctx.closePath();
}
function glowDot(res, color) {
    return makeSprite(16, 16, res, (x) => {
        const g = x.createRadialGradient(8, 8, 0, 8, 8, 8);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, color); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(0, 0, 16, 16);
    });
}

// car art drawn once into a sprite centred at (w/2+pad, h/2+pad)
function paintCar(ctx, w, h, color, { player = false, truck = false } = {}) {
    // soft shadow
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    rrect(ctx, -w / 2 + 2.5, -h / 2 + 4, w, h, 7); ctx.fill();
    ctx.fillStyle = '#0d0f14';
    for (const sy of [-h / 2 + 6, h / 2 - 15]) {
        rrect(ctx, -w / 2 - 2, sy, 4, 9, 1.5); ctx.fill();
        rrect(ctx, w / 2 - 2, sy, 4, 9, 1.5); ctx.fill();
    }
    if (truck) {
        const cg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
        cg.addColorStop(0, shade(color, -0.45)); cg.addColorStop(0.5, shade(color, 0.3)); cg.addColorStop(1, shade(color, -0.45));
        ctx.fillStyle = cg; rrect(ctx, -w / 2, -h / 2, w, 18, 6); ctx.fill();
        ctx.fillStyle = '#16324f'; rrect(ctx, -w / 2 + 3, -h / 2 + 4, w - 6, 6, 2); ctx.fill();
        ctx.fillStyle = 'rgba(170,230,255,0.5)'; rrect(ctx, -w / 2 + 4, -h / 2 + 4.5, 5, 2, 1); ctx.fill();
        ctx.fillStyle = '#fff7c2'; rrect(ctx, -w / 2 + 2, -h / 2 + 1, 4, 2.5, 1); ctx.fill(); rrect(ctx, w / 2 - 6, -h / 2 + 1, 4, 2.5, 1); ctx.fill();
        const bg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
        bg.addColorStop(0, '#8d93a6'); bg.addColorStop(0.5, '#f3f5fb'); bg.addColorStop(1, '#8d93a6');
        ctx.fillStyle = bg; rrect(ctx, -w / 2, -h / 2 + 20, w, h - 20, 3); ctx.fill();
        ctx.fillStyle = 'rgba(40,50,70,0.18)';
        for (let y = -h / 2 + 25; y < h / 2 - 3; y += 6) ctx.fillRect(-w / 2 + 2, y, w - 4, 1);
        ctx.fillStyle = color; ctx.fillRect(-w / 2 + 2, -h / 2 + 22, w - 4, 3);
        ctx.fillStyle = '#ff3b3b'; rrect(ctx, -w / 2 + 2, h / 2 - 3, 5, 2.5, 1); ctx.fill(); rrect(ctx, w / 2 - 7, h / 2 - 3, 5, 2.5, 1); ctx.fill();
    } else {
        const bg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
        bg.addColorStop(0, shade(color, -0.5)); bg.addColorStop(0.22, color); bg.addColorStop(0.5, shade(color, 0.4));
        bg.addColorStop(0.78, color); bg.addColorStop(1, shade(color, -0.5));
        ctx.fillStyle = bg; rrect(ctx, -w / 2, -h / 2, w, h, w * 0.32); ctx.fill();
        // bonnet crease shading
        const lg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
        lg.addColorStop(0, 'rgba(255,255,255,0.18)'); lg.addColorStop(0.3, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(0,0,0,0.25)');
        ctx.fillStyle = lg; rrect(ctx, -w / 2, -h / 2, w, h, w * 0.32); ctx.fill();
        const wg = ctx.createLinearGradient(0, -h / 2 + h * 0.27, 0, -h / 2 + h * 0.47);
        wg.addColorStop(0, '#c4f0ff'); wg.addColorStop(1, '#1b3a5c');
        ctx.fillStyle = wg; rrect(ctx, -w / 2 + 3.5, -h / 2 + h * 0.27, w - 7, h * 0.2, 3); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(-w / 2 + 5, -h / 2 + h * 0.29, 3, h * 0.14);
        ctx.fillStyle = shade(color, 0.12); rrect(ctx, -w / 2 + 4, -h / 2 + h * 0.48, w - 8, h * 0.19, 3); ctx.fill();
        ctx.fillStyle = '#1b3a5c'; rrect(ctx, -w / 2 + 4.5, -h / 2 + h * 0.69, w - 9, h * 0.1, 2); ctx.fill();
        if (player) {
            ctx.fillStyle = 'rgba(255,255,255,0.92)';
            ctx.fillRect(-3, -h / 2 + 1, 2, h * 0.25); ctx.fillRect(1, -h / 2 + 1, 2, h * 0.25);
            ctx.fillRect(-3, -h / 2 + h * 0.8, 2, h * 0.18); ctx.fillRect(1, -h / 2 + h * 0.8, 2, h * 0.18);
            // spoiler
            ctx.fillStyle = shade(color, -0.55); rrect(ctx, -w / 2 - 1, h / 2 - 4, w + 2, 3, 1.5); ctx.fill();
        }
        ctx.fillStyle = '#fff7c2'; rrect(ctx, -w / 2 + 2.5, -h / 2 + 1.5, 5, 3, 1.5); ctx.fill(); rrect(ctx, w / 2 - 7.5, -h / 2 + 1.5, 5, 3, 1.5); ctx.fill();
        ctx.fillStyle = '#ff3b3b'; rrect(ctx, -w / 2 + 2.5, h / 2 - 3.5, 5, 2.5, 1); ctx.fill(); rrect(ctx, w / 2 - 7.5, h / 2 - 3.5, 5, 2.5, 1); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    rrect(ctx, -w / 2 + 2, -h / 2 + 3, w * 0.28, h - 6, 4); ctx.fill();
}
function carSprite(res, w, h, color, opts) {
    const pad = 6;
    return makeSprite(w + pad * 2, h + pad * 2, res, (x) => { x.translate(w / 2 + pad, h / 2 + pad); paintCar(x, w, h, color, opts); });
}

function buildSprites(res) {
    const S = {};
    const rnd = seeded(7);
    // the whole scrolling track baked into one tall tile
    S.track = makeSprite(W, TILE, res, (x) => {
        const gg = x.createLinearGradient(0, 0, W, 0);
        gg.addColorStop(0, '#0f4724'); gg.addColorStop(0.12, '#1d7537'); gg.addColorStop(0.88, '#1d7537'); gg.addColorStop(1, '#0f4724');
        x.fillStyle = gg; x.fillRect(0, 0, W, TILE);
        x.fillStyle = 'rgba(255,255,255,0.045)';
        for (let y = 0; y < TILE; y += 88) x.fillRect(0, y, W, 44);
        // grass speckles
        for (let i = 0; i < 260; i++) {
            const side = rnd() < 0.5;
            const gx = side ? rnd() * (ROAD_X - 6) : ROAD_X + ROAD_W + 6 + rnd() * (W - ROAD_X - ROAD_W - 6);
            x.fillStyle = rnd() < 0.5 ? 'rgba(160,255,150,0.12)' : 'rgba(0,40,10,0.18)';
            x.fillRect(gx, rnd() * TILE, 1, 1.6);
        }
        // flowers
        for (let i = 0; i < 26; i++) {
            const side = rnd() < 0.5;
            const fx = side ? 2 + rnd() * (ROAD_X - 10) : ROAD_X + ROAD_W + 8 + rnd() * (W - ROAD_X - ROAD_W - 10);
            x.fillStyle = ['#ffd6e8', '#fff3a8', '#ffffff'][i % 3];
            x.beginPath(); x.arc(fx, rnd() * TILE, 0.9, 0, 6.29); x.fill();
        }
        // kerbs
        for (let y = 0; y < TILE; y += 28) {
            for (const kx of [ROAD_X - 6, ROAD_X + ROAD_W]) {
                x.fillStyle = '#e63946'; x.fillRect(kx, y, 6, 14);
                x.fillStyle = '#f8f9fb'; x.fillRect(kx, y + 14, 6, 14);
            }
        }
        x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(ROAD_X - 6, 0, 6, TILE); x.fillRect(ROAD_X + ROAD_W, 0, 6, TILE);
        x.fillStyle = 'rgba(255,255,255,0.22)'; x.fillRect(ROAD_X - 6, 0, 1, TILE); x.fillRect(ROAD_X + ROAD_W + 5, 0, 1, TILE);
        // asphalt
        const ag = x.createLinearGradient(ROAD_X, 0, ROAD_X + ROAD_W, 0);
        ag.addColorStop(0, '#22262f'); ag.addColorStop(0.5, '#383d4c'); ag.addColorStop(1, '#22262f');
        x.fillStyle = ag; x.fillRect(ROAD_X, 0, ROAD_W, TILE);
        for (let i = 0; i < 700; i++) {
            x.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)';
            x.fillRect(ROAD_X + rnd() * ROAD_W, rnd() * TILE, 1, 1);
        }
        // tyre tracks
        x.fillStyle = 'rgba(0,0,0,0.12)';
        for (let k = 0; k < LANES; k++) { const cx = laneX(k); x.fillRect(cx - 8, 0, 3, TILE); x.fillRect(cx + 5, 0, 3, TILE); }
        x.fillStyle = 'rgba(255,214,102,0.9)';
        x.fillRect(ROAD_X + 3, 0, 1.5, TILE); x.fillRect(ROAD_X + ROAD_W - 4.5, 0, 1.5, TILE);
        x.fillStyle = 'rgba(255,255,255,0.85)';
        for (let k = 1; k < LANES; k++) {
            const lx = ROAD_X + LANE_W * k - 1.5;
            for (let y = 0; y < TILE; y += 44) { rrect(x, lx, y, 3, 22, 1.5); x.fill(); }
        }
    });
    // roadside trees (parallax layer above the track)
    S.tree = makeSprite(30, 30, res, (x) => {
        x.fillStyle = 'rgba(0,0,0,0.28)'; x.beginPath(); x.arc(17, 18, 11, 0, 6.29); x.fill();
        const bg = x.createRadialGradient(12, 11, 1, 15, 15, 12);
        bg.addColorStop(0, '#9af0a8'); bg.addColorStop(0.55, '#2f9e4f'); bg.addColorStop(1, '#0f4a26');
        x.fillStyle = bg; x.beginPath(); x.arc(15, 15, 11, 0, 6.29); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.18)'; x.beginPath(); x.arc(11, 10, 4, 0, 6.29); x.fill();
    });
    S.lamp = makeSprite(16, 16, res, (x) => {
        const g = x.createRadialGradient(8, 8, 0, 8, 8, 8);
        g.addColorStop(0, 'rgba(255,240,190,0.9)'); g.addColorStop(0.3, 'rgba(255,210,120,0.35)'); g.addColorStop(1, 'rgba(255,210,120,0)');
        x.fillStyle = g; x.fillRect(0, 0, 16, 16);
    });
    S.vignette = makeSprite(W, H, res, (x) => {
        const vg = x.createRadialGradient(W / 2, H * 0.6, H * 0.3, W / 2, H * 0.6, H * 0.8);
        vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,10,20,0.45)');
        x.fillStyle = vg; x.fillRect(0, 0, W, H);
        const hg = x.createLinearGradient(0, 0, 0, 42);
        hg.addColorStop(0, 'rgba(5,10,20,0.78)'); hg.addColorStop(1, 'rgba(5,10,20,0)');
        x.fillStyle = hg; x.fillRect(0, 0, W, 42);
    });
    S.cars = COLORS.map((c) => carSprite(res, CAR_W, CAR_H, c));
    S.trucks = COLORS.map((c) => carSprite(res, TRUCK_W, TRUCK_H, c, { truck: true }));
    S.player = carSprite(res, CAR_W, CAR_H, '#18c8ff', { player: true });
    S.ghost = makeSprite(CAR_W + 22, CAR_H + 22, res, (x) => {
        const g = x.createRadialGradient((CAR_W + 22) / 2, (CAR_H + 22) / 2, 4, (CAR_W + 22) / 2, (CAR_H + 22) / 2, (CAR_H + 22) / 2);
        g.addColorStop(0, 'rgba(160,120,255,0.55)'); g.addColorStop(0.6, 'rgba(120,200,255,0.25)'); g.addColorStop(1, 'rgba(120,200,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, CAR_W + 22, CAR_H + 22);
    });
    S.coin = makeSprite(16, 16, res, (x) => {
        const g = x.createLinearGradient(1, 1, 15, 15);
        g.addColorStop(0, '#fff3b0'); g.addColorStop(0.5, '#ffc61a'); g.addColorStop(1, '#c77d00');
        x.fillStyle = g; x.beginPath(); x.arc(8, 8, 7, 0, 6.29); x.fill();
        x.strokeStyle = 'rgba(255,255,255,0.65)'; x.lineWidth = 1; x.beginPath(); x.arc(8, 8, 4.5, 0, 6.29); x.stroke();
        x.fillStyle = 'rgba(150,90,0,0.8)'; x.font = '900 7px Outfit, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('★', 8, 8.4);
    });
    S.shadowDot = makeSprite(16, 16, res, (x) => {
        const g = x.createRadialGradient(8, 8, 0, 8, 8, 8);
        g.addColorStop(0, 'rgba(50,54,66,0.9)'); g.addColorStop(1, 'rgba(50,54,66,0)');
        x.fillStyle = g; x.fillRect(0, 0, 16, 16);
    });
    S.heart = makeSprite(14, 14, res, (x) => {
        const g = x.createLinearGradient(0, 1, 0, 12);
        g.addColorStop(0, '#ffb3cf'); g.addColorStop(1, '#e0245e');
        x.fillStyle = g; heartPath(x, 7, 7.5, 6); x.fill();
    });
    S.heartDim = makeSprite(14, 14, res, (x) => { x.fillStyle = 'rgba(255,255,255,0.2)'; heartPath(x, 7, 7.5, 6); x.fill(); });
    S.dots = {};
    for (const c of ['#fff3b0', '#ffb347', '#ff5e3a', '#ff2d55', '#ffd166', '#5ef2ff', '#ffe066', '#c9a6ff', '#ffffff']) S.dots[c] = glowDot(res, c);
    return S;
}

class LaneRacerGame {
    constructor() {
        this.best = loadBest();
        this.state = 'title';
        this.onUi = null;
        this.turbo = false;
        this.t = 0;
        this.overAt = 0;
        this.roadOff = 0;
        this.S = null;
        const rnd = seeded(3);
        this.trees = Array.from({ length: 10 }, (_, i) => ({ side: i % 2, y: i * 34 + rnd() * 20, dx: rnd() * 6, s: 0.75 + rnd() * 0.45 }));
        this.reset();
    }

    build(res) { this.S = buildSprites(res); }

    reset() {
        this.score = 0; this.bonus = 0; this.dist = 0; this.lives = 3; this.v = 0;
        this.lane = 1; this.x = laneX(1); this.tilt = 0; this.spin = 0;
        this.enemies = []; this.coins = []; this.parts = []; this.pops = [];
        this.next = 110; this.crashT = 0; this.invuln = 0; this.freeze = 0; this.resumeT = 0;
        this.slip = 0; this.ghost = 0; this.nearCount = 0; this.ghostHits = 0; this.squashT = 0;
    }

    ui(p) { this.onUi?.(p); }
    start() { this.reset(); this.v = 110; this.state = 'play'; this.ui({ phase: 'play', newBest: false }); }
    pause() { if (this.state === 'play') { this.state = 'paused'; this.turbo = false; this.ui({ phase: 'paused', turbo: false, score: this.score }); } }
    resume() { if (this.state === 'paused') { this.state = 'play'; this.resumeT = 0.75; this.ui({ phase: 'play' }); } }
    releaseAll() { this.setTurbo(false); }

    setTurbo(on) {
        if (on === this.turbo) return;
        this.turbo = on;
        if (on && this.state === 'play' && this.crashT <= 0) playSound('boost', { shakeScreen: false });
        this.ui({ turbo: on });
    }

    steer(d) {
        if (this.state !== 'play' || this.crashT > 0 || this.resumeT > 0) return;
        const nl = clamp(this.lane + d, 0, LANES - 1);
        if (nl !== this.lane) { this.lane = nl; this.squashT = 1; playSound('move', { haptic: true, shakeScreen: false }); }
    }

    key(name, down) {
        if (name === 'turbo') { this.setTurbo(down); return; }
        if (!down) return;
        if (name === 'left') this.steer(-1);
        else if (name === 'right') this.steer(1);
        else if (name === 'start') {
            if (this.state === 'title' || (this.state === 'over' && this.t - this.overAt > 0.6)) this.start();
            else if (this.state === 'paused') this.resume();
        } else if (name === 'pause') {
            if (this.state === 'play') this.pause(); else if (this.state === 'paused') this.resume();
        }
    }

    // tap a side to steer instantly; keep dragging to slide more lanes
    pointer(type, x, id) {
        if (type === 'down') {
            const d = x < W / 2 ? -1 : 1;
            this.ptr = { id, sx: x };
            this.steer(d);
            return;
        }
        const p = this.ptr;
        if (!p || p.id !== id) return;
        if (type === 'move') {
            const dx = x - p.sx;
            if (Math.abs(dx) >= 24) { this.steer(dx > 0 ? 1 : -1); p.sx = x; }
        } else this.ptr = null;
    }

    get dscore() { return Math.floor(this.dist / 20); }
    get baseSpeed() { return Math.min(330, 125 + this.dscore * 0.3); }

    spawnRow() {
        const free = [0, 1, 2, 3].filter(l => !this.enemies.some(e => e.lane === l && e.y - e.h / 2 < 46));
        for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
        // never block every lane: at most free-1 cars
        const want = Math.random() < (this.dscore > 120 ? 0.42 : 0.22) ? 2 : 1;
        const n = Math.min(Math.max(0, free.length - 1), want);
        for (let i = 0; i < n; i++) {
            const lane = free[i];
            const truck = Math.random() < 0.18;
            const h = truck ? TRUCK_H : CAR_H;
            const ci = Math.floor(Math.random() * COLORS.length);
            this.enemies.push({
                lane, x: laneX(lane), y: -h / 2 - 4, w: truck ? TRUCK_W : CAR_W, h, truck,
                rel: truck ? rand(0.42, 0.52) : rand(0.5, 0.72), ci, rot: 0, wreck: false, near: false, vx: 0, vr: 0,
            });
        }
        if (free.length > n && Math.random() < 0.3) {
            const lane = free[n];
            this.coins.push({ lane, x: laneX(lane), y: -12, spin: rand(0, 6) });
        }
    }

    part(x, y, vx, vy, life, r, c, glow = true, grow = 0) {
        this.parts.push({ x, y, vx, vy, life, max: life, r, c, glow, grow });
    }

    explode(x, y) {
        const cols = ['#fff3b0', '#ffb347', '#ff5e3a', '#ff2d55'];
        for (let i = 0; i < 34; i++) {
            const a = rand(0, Math.PI * 2), s = rand(20, 120);
            this.part(x, y, Math.cos(a) * s, Math.sin(a) * s, rand(0.4, 1), rand(1.5, 4), cols[i % cols.length]);
        }
        for (let i = 0; i < 10; i++) this.part(x + rand(-8, 8), y + rand(-8, 8), rand(-15, 15), rand(-30, -8), rand(0.8, 1.5), rand(4, 8), 'smoke', false, 6);
    }

    pop(x, y, text, c = '#ffe066', big = false) {
        const m = big ? 50 : 16;
        this.pops.push({ x: clamp(x, m, W - m), y, text, t: big ? 1.1 : 0.8, max: big ? 1.1 : 0.8, c, big });
    }

    crash(e) {
        this.lives -= 1;
        this.crashT = 1.35;
        e.wreck = true; e.vr = rand(-5, 5); e.vx = (e.x < this.x ? -1 : 1) * 20;
        this.slip = 0;
        this.explode(this.x, PY - 12);
        playSound('explode', { shakeScreen: false });
        playSound('hit', { shakeScreen: false, haptic: false });
        shake('medium');
        this.freeze = 0.1;
    }

    respawn() {
        this.enemies = []; this.coins = [];
        this.invuln = 1.6; this.spin = 0;
        this.v = this.baseSpeed * 0.6;
        this.next = 140;
    }

    gameOver() {
        this.state = 'over';
        this.overAt = this.t;
        this.turbo = false;
        const newBest = this.score > this.best;
        if (newBest) { this.best = this.score; saveBest(this.best); }
        reportGame(newBest ? 'best' : 'lose', { bonus: Math.min(80, Math.floor(this.score / 40)) });
        playSound(newBest ? 'win' : 'lose', { shakeScreen: false });
        this.ui({ phase: 'over', score: this.score, best: this.best, newBest, turbo: false, near: this.nearCount });
    }

    startGhost() {
        this.ghost = GHOST_TIME; this.slip = 0; this.ghostHits = 0;
        this.pop(W / 2, H * 0.42, 'GHOST RUSH!', '#c9a6ff', true);
        playSound('combo', { shakeScreen: false });
    }

    update(rawDt) {
        let dt = rawDt;
        this.t += dt;
        if (this.freeze > 0) { this.freeze -= dt; dt *= 0.08; }
        const scroll = this.state === 'play' && this.resumeT <= 0 ? this.v : 0;
        for (const p of this.parts) {
            p.x += p.vx * dt; p.y += p.vy * dt + scroll * 0.6 * dt;
            const damp = Math.pow(0.1, dt); p.vx *= damp; p.vy *= damp; p.life -= dt; if (p.grow) p.r += p.grow * dt;
        }
        compact(this.parts, p => p.life > 0);
        for (const p of this.pops) { p.y -= 24 * dt; p.t -= dt; }
        compact(this.pops, p => p.t > 0);

        if (this.state === 'title') { this.roadOff += 90 * dt; return; }
        if (this.state !== 'play') return;
        if (this.resumeT > 0) { this.resumeT -= rawDt; return; }

        const crashing = this.crashT > 0;
        const turbo = this.turbo && !crashing;
        const ghost = this.ghost > 0;
        const target = crashing ? 0 : this.baseSpeed * (ghost ? 1.7 : turbo ? 1.55 : 1);
        this.v += clamp(target - this.v, -420 * dt, 260 * dt);
        this.roadOff += this.v * dt;
        this.dist += this.v * dt;
        this.score = this.dscore + this.bonus;
        this.invuln = Math.max(0, this.invuln - dt);
        this.squashT = Math.max(0, this.squashT - dt * 5);
        if (ghost) { this.ghost -= dt; if (this.ghost <= 0) { this.ghost = 0; this.invuln = Math.max(this.invuln, 0.6); } }

        const dx = laneX(this.lane) - this.x;
        // critically damped-ish lane glide: fast, no overshoot
        this.x += clamp(dx * Math.min(1, dt * 18), -460 * dt, 460 * dt);
        this.tilt += (clamp(dx / 22, -1, 1) - this.tilt) * Math.min(1, dt * 14);
        if (crashing) this.spin += dt * 9 * Math.max(0.2, this.crashT);

        for (const e of this.enemies) {
            if (e.wreck) { e.y += this.v * 0.25 * dt; e.x += e.vx * dt; e.rot += e.vr * dt; e.vx *= Math.pow(0.3, dt); }
            else e.y += this.v * e.rel * dt;
        }
        for (let l = 0; l < LANES; l++) {
            const inLane = this.enemies.filter(e => e.lane === l && !e.wreck).sort((a, b) => b.y - a.y);
            for (let i = 1; i < inLane.length; i++) {
                const a = inLane[i - 1], b = inLane[i];
                const minGap = a.h / 2 + b.h / 2 + 6;
                if (a.y - b.y < minGap) b.y = a.y - minGap;
            }
        }
        compact(this.enemies, e => e.y - e.h / 2 < H + 30 && e.x > -40 && e.x < W + 40);
        for (const c of this.coins) { c.y += this.v * dt; c.spin += dt; }
        compact(this.coins, c => c.y < H + 20 && !c.taken);

        if (!crashing) {
            this.next -= this.v * dt;
            if (this.next <= 0) { this.spawnRow(); this.next = Math.max(100, 185 - this.dscore * 0.07); }
        }
        if (turbo || ghost) {
            // exhaust: 70% chance per 1/60 s, scaled by frame time so the density is refresh-rate independent
            for (let n = 0.7 * rawDt * 60; n > 0; n -= 1) {
                if (Math.random() >= Math.min(1, n)) continue;
                for (const sx of [-5, 5]) {
                    this.part(this.x + sx, PY + CAR_H / 2 + 1, rand(-6, 6), rand(30, 70), rand(0.15, 0.3), rand(1.2, 2.4), ghost ? '#c9a6ff' : Math.random() < 0.5 ? '#ffd166' : '#5ef2ff');
                }
            }
        }

        if (!crashing) {
            for (const e of this.enemies) {
                if (e.wreck) continue;
                const ox = Math.abs(e.x - this.x), oy = Math.abs(e.y - PY);
                const hit = ox < (e.w + CAR_W) / 2 - 3 && oy < (e.h + CAR_H) / 2 - 4;
                if (hit && ghost) {
                    // knock the car aside
                    e.wreck = true; e.vx = (e.x < this.x ? -1 : 1) * rand(90, 130); e.vr = rand(-8, 8);
                    this.ghostHits += 1;
                    const pts = 20 + this.ghostHits * 5;
                    this.bonus += pts;
                    this.pop(e.x, e.y - 10, `+${pts}`, '#c9a6ff');
                    for (let i = 0; i < 14; i++) { const a = rand(0, 6.28); this.part(e.x, e.y, Math.cos(a) * 70, Math.sin(a) * 70, 0.45, 2, i % 2 ? '#c9a6ff' : '#ffffff'); }
                    playSound('hit', { shakeScreen: false, haptic: true });
                    continue;
                }
                if (hit && this.invuln <= 0) { this.crash(e); break; }
                // near miss: neighbouring lane, overlapping length, passed cleanly
                if (!e.near && !ghost && this.invuln <= 0 && Math.abs(e.lane - this.lane) === 1 && ox < LANE_W + 6 && oy < (e.h + CAR_H) / 2 - 2) {
                    e.near = true;
                    this.nearCount += 1;
                    this.bonus += 10;
                    this.slip = Math.min(1, this.slip + 0.2);
                    this.pop((e.x + this.x) / 2, PY - CAR_H / 2 - 6, this.slip >= 1 ? 'SLIPSTREAM!' : 'CLOSE +10', '#5ef2ff');
                    for (let i = 0; i < 6; i++) this.part((e.x + this.x) / 2, PY + rand(-12, 12), (e.x < this.x ? 1 : -1) * rand(10, 40), rand(30, 80), 0.3, 1.5, '#5ef2ff');
                    playSound('tick', { haptic: true, shakeScreen: false });
                    if (this.slip >= 1) this.startGhost();
                }
            }
        }
        if (!crashing) {
            for (const c of this.coins) {
                if (c.taken) continue;
                if (Math.abs(c.x - this.x) < 18 && Math.abs(c.y - PY) < 24) {
                    c.taken = true; this.bonus += 25;
                    playSound('coin', { shakeScreen: false });
                    this.pop(c.x, c.y - 6, '+25');
                    for (let i = 0; i < 10; i++) { const a = rand(0, 6.28); this.part(c.x, c.y, Math.cos(a) * 50, Math.sin(a) * 50, 0.4, 1.6, '#ffe066'); }
                }
            }
        }

        if (this.crashT > 0) {
            this.crashT -= dt;
            if (this.crashT <= 0) { if (this.lives > 0) this.respawn(); else this.gameOver(); }
        }
    }

    draw(ctx) {
        const S = this.S;
        if (!S) return;
        const off = mod(this.roadOff, TILE);
        ctx.drawImage(S.track.c, 0, off - TILE, W, TILE);
        ctx.drawImage(S.track.c, 0, off, W, TILE);
        // trees + lamps (slightly faster: parallax depth)
        const toff = this.roadOff * 1.08;
        for (const tr of this.trees) {
            const y = mod(tr.y + toff, 340) - 20;
            const x = tr.side ? W - 8 + tr.dx * 0.5 : 8 - tr.dx * 0.5;
            const s = 26 * tr.s;
            ctx.drawImage(S.tree.c, x - s / 2, y - s / 2, s, s);
        }
        // speed lines
        if (this.state === 'play' && (this.turbo || this.ghost > 0 || this.v > 230)) {
            ctx.fillStyle = this.ghost > 0 ? 'rgba(200,170,255,0.18)' : 'rgba(255,255,255,0.13)';
            for (let i = 0; i < 8; i++) {
                const x = ROAD_X + mod(i * 53 + 17, ROAD_W);
                const y = mod(i * 97 + this.roadOff * 2.2, H + 60) - 60;
                ctx.fillRect(x, y, 1, 40);
            }
        }
        for (const c of this.coins) {
            const sx = Math.max(0.15, Math.abs(Math.cos(c.spin * 4)));
            ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(c.x + 2, c.y + 3, 7 * sx, 7, 0, 0, 6.29); ctx.fill();
            ctx.drawImage(S.coin.c, c.x - 8 * sx, c.y - 8, 16 * sx, 16);
        }
        for (const e of this.enemies) {
            const spr = e.truck ? S.trucks[e.ci] : S.cars[e.ci];
            ctx.save();
            ctx.translate(e.x, e.y);
            if (e.rot) ctx.rotate(e.rot);
            ctx.drawImage(spr.c, -spr.w / 2, -spr.h / 2, spr.w, spr.h);
            ctx.restore();
        }

        if (this.state !== 'title') {
            const blink = this.invuln > 0 && this.ghost <= 0 && Math.floor(this.t * 8) % 2 === 0;
            const alpha = this.crashT > 0 ? clamp(this.crashT, 0.25, 1) : blink ? 0.35 : 1;
            const rot = this.crashT > 0 ? this.spin : this.tilt * 0.14;
            const ghost = this.ghost > 0;
            if (ghost) {
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = 0.7 + Math.sin(this.t * 12) * 0.2;
                ctx.drawImage(S.ghost.c, this.x - S.ghost.w / 2, PY - S.ghost.h / 2, S.ghost.w, S.ghost.h);
                ctx.globalCompositeOperation = 'source-over';
            }
            ctx.globalAlpha = ghost ? 0.7 : alpha;
            ctx.save();
            ctx.translate(this.x, PY);
            ctx.rotate(rot);
            const sq = this.squashT * 0.06;
            ctx.scale(1 - sq, 1 + sq);
            ctx.drawImage(S.player.c, -S.player.w / 2, -S.player.h / 2, S.player.w, S.player.h);
            ctx.restore();
            ctx.globalAlpha = 1;
        } else {
            const lx = laneX(1) + (Math.sin(this.t * 0.9) + 1) * 0.5 * LANE_W;
            ctx.drawImage(S.player.c, lx - S.player.w / 2, PY - S.player.h / 2, S.player.w, S.player.h);
        }

        for (const p of this.parts) {
            const a = clamp(p.life / p.max, 0, 1);
            const s = p.r * 4;
            if (p.c === 'smoke') {
                ctx.globalAlpha = a * 0.55;
                ctx.drawImage(S.shadowDot.c, p.x - s / 2, p.y - s / 2, s, s);
            }
        }
        ctx.globalCompositeOperation = 'lighter';
        for (const p of this.parts) {
            if (p.c === 'smoke') continue;
            ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
            const s = p.r * 4;
            ctx.drawImage((S.dots[p.c] || S.dots['#ffffff']).c, p.x - s / 2, p.y - s / 2, s, s);
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;

        ctx.drawImage(S.vignette.c, 0, 0, W, H);

        ctx.textAlign = 'center';
        for (const p of this.pops) {
            const sc = easeOutBack(clamp((p.max - p.t) / 0.2, 0, 1));
            ctx.globalAlpha = clamp(p.t * 2.5, 0, 1);
            ctx.save(); ctx.translate(p.x, p.y); ctx.scale(sc, sc);
            ctx.font = p.big ? '900 15px Outfit, system-ui, sans-serif' : '800 10px Outfit, system-ui, sans-serif';
            ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(5,10,25,0.75)';
            ctx.strokeText(p.text, 0, 0);
            ctx.fillStyle = p.c; ctx.fillText(p.text, 0, 0);
            ctx.restore();
        }
        ctx.globalAlpha = 1;

        if (this.state === 'title') return;
        // HUD
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '700 8px Outfit, system-ui, sans-serif';
        ctx.fillText('SCORE', 8, 11);
        ctx.fillStyle = '#ffffff'; ctx.font = '800 17px Outfit, system-ui, sans-serif';
        ctx.fillText(String(this.score), 8, 27);
        ctx.textAlign = 'center';
        ctx.fillStyle = this.ghost > 0 ? '#c9a6ff' : this.turbo ? '#ffd166' : 'rgba(255,255,255,0.8)';
        ctx.font = '800 11px Outfit, system-ui, sans-serif';
        ctx.fillText(`${Math.round(this.v * 0.55)} km/h`, W / 2, 14);
        // slipstream meter
        const mw = 44, mx = W / 2 - mw / 2, my = 19;
        ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(mx, my, mw, 4, 2); else ctx.rect(mx, my, mw, 4); ctx.fill();
        const fill = this.ghost > 0 ? this.ghost / GHOST_TIME : this.slip;
        if (fill > 0) {
            ctx.fillStyle = this.ghost > 0 ? '#c9a6ff' : '#5ef2ff';
            ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(mx, my, mw * fill, 4, 2); else ctx.rect(mx, my, mw * fill, 4); ctx.fill();
        }
        ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '700 6.5px Outfit, system-ui, sans-serif';
        ctx.fillText(this.ghost > 0 ? 'GHOST' : 'SLIPSTREAM', W / 2, my + 11);
        for (let i = 0; i < 3; i++) ctx.drawImage((i < this.lives ? S.heart : S.heartDim).c, W - 18 - i * 15, 7, 13, 13);

        if (this.resumeT > 0) {
            ctx.fillStyle = 'rgba(0,8,10,0.35)'; ctx.fillRect(0, 0, W, H);
            ctx.font = '900 22px Outfit, system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
            ctx.fillText('Ready…', W / 2, H / 2);
        }
    }
}

// ── UI pieces ─────────────────────────────────────────────────────
function fitSize(avW, avH) {
    const w = Math.max(160, Math.min(avW, avH * W / H, 520));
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

const ACCENT_BG = 'linear-gradient(135deg,#ffb020,#f3722c)';
const SPRING = { type: 'spring', stiffness: 300, damping: 20 };

function Card({ children }) {
    return (
        <motion.div initial={{ scale: 0.82, y: 18, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} transition={SPRING}
            className="w-full max-w-[290px] rounded-[26px] p-[2px] bg-gradient-to-b from-amber-300 via-emerald-400/60 to-cyan-400/60 shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
            <div className="rounded-[24px] bg-gradient-to-b from-[#16463f] to-[#0a1f1d] px-5 py-5 text-center">{children}</div>
        </motion.div>
    );
}

function HowTo({ onGo, label }) {
    const rows = [
        ['👆', 'Tap a side (or the arrows) to change lane. Drag to slide across.'],
        ['⚡', 'Hold Turbo to go faster and score quicker.'],
        ['👻', 'Pass cars closely to fill Slipstream. Full = Ghost Rush: smash through traffic!'],
    ];
    return (
        <Card>
            <div className="text-[11px] font-black tracking-[0.3em] text-amber-200/80">HOW TO PLAY</div>
            <div className="font-display font-extrabold text-2xl text-white mt-1">Lane Racer</div>
            <div className="mt-3 space-y-2 text-left">
                {rows.map(([i, t]) => (
                    <div key={t} className="flex gap-2.5 items-start rounded-xl bg-white/[0.07] px-3 py-2">
                        <span className="text-base leading-5">{i}</span><span className="text-[13px] leading-5 text-white/85">{t}</span>
                    </div>
                ))}
            </div>
            <button type="button" className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT_BG }} onClick={onGo}><Play size={18} /> {label}</button>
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
                    className="absolute inset-0 z-10 flex items-center justify-center p-3 bg-[#03100d]/60">
                    {help && <HowTo onGo={onHelpDone} label={ui.phase === 'title' || ui.phase === 'over' ? 'Race' : 'Got it'} />}
                    {!help && ui.phase === 'title' && (
                        <Card>
                            <div className="font-display font-extrabold text-3xl text-white">Lane Racer</div>
                            <div className="text-white/70 text-sm mt-1">Weave through traffic. Ride the slipstream.</div>
                            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-200"><Crown size={13} className="fill-amber-300 text-amber-400" /> Best {ui.best}</div>
                            <button type="button" className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT_BG }} onClick={onStart}><Play size={18} /> Race</button>
                        </Card>
                    )}
                    {!help && ui.phase === 'paused' && (
                        <Card>
                            <div className="font-display font-extrabold text-2xl text-white">Paused</div>
                            <div className="mt-1 text-sm text-white/60">Score {ui.score ?? 0}</div>
                            <button type="button" className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT_BG }} onClick={onResume}><Play size={18} /> Resume</button>
                            <button type="button" className="w-full mt-2 min-h-[46px] rounded-2xl bg-white/10 border border-white/15 font-bold text-white/85 inline-flex items-center justify-center gap-2" onClick={onHome}><Home size={16} /> Home</button>
                        </Card>
                    )}
                    {!help && ui.phase === 'over' && (
                        <Card>
                            <div className="text-[11px] font-black tracking-[0.35em] text-amber-200/80">{ui.newBest ? 'NEW BEST' : 'RACE OVER'}</div>
                            <motion.div initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ ...SPRING, delay: 0.08 }}
                                className="mt-1 font-display font-black text-6xl text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.25)]">{ui.score}</motion.div>
                            <div className="mt-2 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200">
                                <Crown size={16} className="fill-amber-300 text-amber-400" /> Best {ui.best}
                            </div>
                            {ui.newBest && <div className="mt-2 inline-flex rounded-full bg-amber-400/20 border border-amber-300/40 px-3 py-0.5 text-[11px] font-extrabold text-amber-200">New personal best!</div>}
                            {ui.near > 0 && <div className="mt-2 text-[12px] text-white/60">{ui.near} close passes</div>}
                            <div className="mt-5 flex gap-2">
                                <button type="button" onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-bold bg-white/10 border border-white/15 inline-flex items-center justify-center gap-1.5"><Home size={16} /> Home</button>
                                <button type="button" onClick={onStart} className="flex-[1.5] min-h-[48px] rounded-2xl font-display text-lg font-black text-[#3a1600] bg-gradient-to-b from-yellow-200 to-amber-400 shadow-[0_4px_0_#b45309] inline-flex items-center justify-center gap-1.5"><RotateCcw size={18} /> Play again</button>
                            </div>
                        </Card>
                    )}
                </motion.div>
            )}
        </AnimatePresence>
    );
}

const PAD_BTN = 'h-[76px] rounded-2xl flex items-center justify-center bg-gradient-to-b from-white/20 to-white/5 border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_rgba(0,0,0,0.35)] active:translate-y-[2px] transition-transform';

export default function LaneRacer() {
    const navigate = useNavigate();
    const areaRef = useRef(null);
    const canvasRef = useRef(null);
    const gameRef = useRef(null);
    const [size, setSize] = useState(() => fitSize(window.innerWidth - 28, window.innerHeight - 240));
    const [ui, setUi] = useState(() => ({ phase: 'title', score: 0, best: loadBest(), newBest: false, turbo: false, near: 0 }));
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
        if (!gameRef.current) gameRef.current = new LaneRacerGame();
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
            ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'turbo', KeyW: 'turbo',
            Space: 'turbo', Enter: 'start', KeyP: 'pause', Escape: 'pause',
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

    const onCanvasPointer = (e) => {
        const g = gameRef.current;
        if (!g) return;
        const type = e.type === 'pointerdown' ? 'down' : e.type === 'pointermove' ? 'move' : 'up';
        if (type === 'down') { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
        const r = e.currentTarget.getBoundingClientRect();
        g.pointer(type, ((e.clientX - r.left) / r.width) * W, e.pointerId);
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
        <div className="h-[100dvh] w-full overflow-hidden flex flex-col select-none text-white bg-[radial-gradient(ellipse_at_top,#145c4f_0%,#0b2f2c_50%,#05110f_100%)]">
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button type="button" onClick={goHome} aria-label="Back" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <ArrowLeft size={20} />
                </button>
                <div className="flex-1 min-w-0 pl-1">
                    <div className="font-display font-extrabold text-lg leading-tight">Lane Racer</div>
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
                <div className="relative rounded-[22px] p-[2px] bg-gradient-to-b from-amber-300/60 via-emerald-300/20 to-cyan-300/35 shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
                    <div className="relative overflow-hidden rounded-[20px]" style={{ width: size.w, height: size.h }}>
                        <canvas ref={canvasRef} className="block" style={{ width: size.w, height: size.h, touchAction: 'none' }}
                            onPointerDown={onCanvasPointer} onPointerMove={onCanvasPointer} onPointerUp={onCanvasPointer} onPointerCancel={onCanvasPointer} />
                        <Overlay ui={ui} help={help} onStart={() => gameRef.current?.start()} onResume={() => gameRef.current?.resume()} onHome={goHome} onHelpDone={helpDone} />
                    </div>
                </div>
            </div>

            <div className="shrink-0 grid grid-cols-[1fr_1.15fr_1fr] gap-3 px-3 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
                <HoldButton gameRef={gameRef} action="left" label="Steer left" className={PAD_BTN}>
                    <ChevronLeft size={42} strokeWidth={2.6} />
                </HoldButton>
                <HoldButton gameRef={gameRef} action="turbo" label="Turbo"
                    className={`h-[76px] rounded-2xl flex flex-col items-center justify-center font-display font-extrabold text-sm border transition-transform active:translate-y-[2px] ${ui.turbo
                        ? 'bg-gradient-to-b from-amber-300 to-orange-500 border-amber-200 text-[#3a1600] shadow-[0_0_24px_rgba(255,170,40,0.55)]'
                        : 'bg-gradient-to-b from-amber-400/35 to-orange-600/25 border-amber-300/40 text-amber-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_rgba(0,0,0,0.35)]'}`}>
                    <Zap size={24} fill="currentColor" />
                    TURBO
                </HoldButton>
                <HoldButton gameRef={gameRef} action="right" label="Steer right" className={PAD_BTN}>
                    <ChevronRight size={42} strokeWidth={2.6} />
                </HoldButton>
            </div>
        </div>
    );
}
