import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home, ChevronLeft, ChevronRight, Crown, HelpCircle } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Drop Ball ─────────────────────────────────────────────────────
// A ball rolls on bars that scroll upward. Fall through the gaps,
// keep clear of the ceiling spikes and the red spiky bars.
// Twist: PLUNGE COMBO — fall through 2+ gaps in a single drop for a bonus.
const W = 180;
const H = 300;
const BEST_KEY = 'sv_dropball_best';
const SEEN_KEY = 'sv_seen_dropball';
const R = 7;            // ball radius
const BAR_H = 8;
const CEIL = 22;        // ceiling spikes end here
const GAP_W = 32;
const MAX_LIVES = 5;
const CAP = 5;          // rounded end width of a bar segment
const TRAIL = 7;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOutBack = (t) => { const c = 1.9; const u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; };
const loadBest = () => { try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { return 0; } };
const saveBest = (v) => { try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* storage blocked */ } };
const loadSeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };
const saveSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage blocked */ } };

// zone palettes (bars change colour every 150 points)
const ZONES = [
    { top: '#b8fbff', mid: '#2bc4f0', bot: '#1459b0', name: 'Aqua' },
    { top: '#e2ffb8', mid: '#5ee36a', bot: '#1d7d3a', name: 'Lime' },
    { top: '#fff1b8', mid: '#ffb53d', bot: '#b0560f', name: 'Amber' },
    { top: '#f1d6ff', mid: '#b36bff', bot: '#5a20a8', name: 'Violet' },
];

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
const blit = (ctx, s, cx, cy, scale = 1) => ctx.drawImage(s.c, cx - (s.w * scale) / 2, cy - (s.h * scale) / 2, s.w * scale, s.h * scale);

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
function glowDot(res, color) {
    return makeSprite(16, 16, res, (x) => {
        const g = x.createRadialGradient(8, 8, 0, 8, 8, 8);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, color); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(0, 0, 16, 16);
    });
}

function buildSprites(res) {
    const S = {};
    S.bg = makeSprite(W, H, res, (x) => {
        const bg = x.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#34196e'); bg.addColorStop(0.5, '#180d3d'); bg.addColorStop(1, '#07051a');
        x.fillStyle = bg; x.fillRect(0, 0, W, H);
        // soft light beams
        x.globalAlpha = 0.07;
        for (let i = 0; i < 4; i++) {
            const bx = 20 + i * 48;
            const lg = x.createLinearGradient(bx, 0, bx + 40, H);
            lg.addColorStop(0, '#c9b8ff'); lg.addColorStop(1, 'rgba(201,184,255,0)');
            x.fillStyle = lg;
            x.beginPath(); x.moveTo(bx, 0); x.lineTo(bx + 18, 0); x.lineTo(bx + 60, H); x.lineTo(bx + 30, H); x.closePath(); x.fill();
        }
        x.globalAlpha = 1;
        // dotted grid
        x.fillStyle = 'rgba(190,170,255,0.08)';
        for (let gy = 8; gy < H; gy += 14) for (let gx = 8; gx < W; gx += 14) x.fillRect(gx, gy, 1, 1);
        // neon side rails
        for (const rx of [0, W - 3]) {
            const rg = x.createLinearGradient(rx, 0, rx + 3, 0);
            rg.addColorStop(0, 'rgba(160,130,255,0.15)'); rg.addColorStop(0.5, 'rgba(200,180,255,0.45)'); rg.addColorStop(1, 'rgba(160,130,255,0.15)');
            x.fillStyle = rg; x.fillRect(rx, 0, 3, H);
        }
        // vignette
        const vg = x.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.75);
        vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)');
        x.fillStyle = vg; x.fillRect(0, 0, W, H);
    });
    S.bokeh = ['255,92,170', '90,200,255', '180,120,255'].map((rgb) => makeSprite(48, 48, res, (x) => {
        const g = x.createRadialGradient(24, 24, 0, 24, 24, 24);
        g.addColorStop(0, `rgba(${rgb},0.16)`); g.addColorStop(0.6, `rgba(${rgb},0.07)`); g.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = g; x.fillRect(0, 0, 48, 48);
    }));
    const barSprite = (top, mid, bot) => makeSprite(W, BAR_H + 4, res, (x) => {
        x.fillStyle = 'rgba(0,0,0,0.35)'; rrect(x, 0, 3, W, BAR_H, 4); x.fill();
        const gr = x.createLinearGradient(0, 0, 0, BAR_H);
        gr.addColorStop(0, top); gr.addColorStop(0.45, mid); gr.addColorStop(1, bot);
        x.fillStyle = gr; rrect(x, 0, 0, W, BAR_H, 4); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.6)'; rrect(x, 3, 1.1, W - 6, 1.7, 1); x.fill();
        x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(3, BAR_H - 1.6, W - 6, 0.8);
    });
    S.bars = ZONES.map((z) => barSprite(z.top, z.mid, z.bot));
    S.spikyBar = barSprite('#ffb3ba', '#ff3d5a', '#8f1035');
    S.spikes = makeSprite(W, 9, res, (x) => {
        const sg = x.createLinearGradient(0, 0, 0, 9);
        sg.addColorStop(0, '#ffffff'); sg.addColorStop(1, '#8e95c0');
        x.fillStyle = sg;
        x.beginPath();
        for (let sx = 0; sx + 7 <= W; sx += 7) { x.moveTo(sx, 9); x.lineTo(sx + 3.5, 1); x.lineTo(sx + 7, 9); }
        x.fill();
        x.fillStyle = 'rgba(255,255,255,0.7)';
        for (let sx = 0; sx + 7 <= W; sx += 7) x.fillRect(sx + 3, 2.5, 0.8, 4);
    });
    S.ball = makeSprite(R * 2, R * 2, res, (x) => {
        const g = x.createRadialGradient(R - 2.5, R - 3, 1, R, R, R);
        g.addColorStop(0, '#fff4c2'); g.addColorStop(0.28, '#ffb347'); g.addColorStop(0.72, '#ff4d6d'); g.addColorStop(1, '#7a0c30');
        x.fillStyle = g; x.beginPath(); x.arc(R, R, R, 0, Math.PI * 2); x.fill();
        x.save(); x.beginPath(); x.arc(R, R, R, 0, Math.PI * 2); x.clip();
        x.fillStyle = 'rgba(255,255,255,0.28)'; x.fillRect(0, R - 1.2, R * 2, 2.4);
        x.fillStyle = 'rgba(120,0,40,0.25)'; x.fillRect(R - 1.2, 0, 2.4, R * 2);
        x.restore();
    });
    S.ballShine = makeSprite(R * 2, R * 2, res, (x) => {
        x.fillStyle = 'rgba(255,255,255,0.85)';
        x.beginPath(); x.ellipse(R - 2.6, R - 3.2, 2.3, 1.4, -0.5, 0, Math.PI * 2); x.fill();
        const rim = x.createRadialGradient(R, R, R - 2, R, R, R);
        rim.addColorStop(0, 'rgba(255,255,255,0)'); rim.addColorStop(1, 'rgba(255,200,220,0.25)');
        x.fillStyle = rim; x.beginPath(); x.arc(R, R, R, 0, Math.PI * 2); x.fill();
    });
    S.heart = makeSprite(18, 18, res, (x) => {
        const g = x.createLinearGradient(0, 2, 0, 15);
        g.addColorStop(0, '#ffb3cf'); g.addColorStop(0.5, '#ff4f8b'); g.addColorStop(1, '#c2185b');
        x.fillStyle = g; heartPath(x, 9, 9.5, 7); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.75)';
        x.beginPath(); x.ellipse(6, 6.6, 1.5, 0.9, -0.6, 0, Math.PI * 2); x.fill();
    });
    S.heartDim = makeSprite(18, 18, res, (x) => { x.fillStyle = 'rgba(255,255,255,0.16)'; heartPath(x, 9, 9.5, 7); x.fill(); });
    S.gem = makeSprite(14, 16, res, (x) => {
        const gg = x.createLinearGradient(1, 1, 13, 15);
        gg.addColorStop(0, '#ffffff'); gg.addColorStop(0.4, '#7ff3ff'); gg.addColorStop(1, '#2a6bff');
        x.fillStyle = gg;
        x.beginPath(); x.moveTo(7, 1); x.lineTo(13, 8); x.lineTo(7, 15); x.lineTo(1, 8); x.closePath(); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.85)';
        x.beginPath(); x.moveTo(7, 1); x.lineTo(9, 7); x.lineTo(4, 7); x.closePath(); x.fill();
        x.fillStyle = 'rgba(10,40,120,0.3)';
        x.beginPath(); x.moveTo(7, 15); x.lineTo(13, 8); x.lineTo(9, 9); x.closePath(); x.fill();
    });
    S.itemGlow = makeSprite(28, 28, res, (x) => {
        const g = x.createRadialGradient(14, 14, 0, 14, 14, 14);
        g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, 28, 28);
    });
    S.ceiling = makeSprite(W, CEIL + 22, res, (x) => {
        const dg = x.createLinearGradient(0, CEIL - 8, 0, CEIL + 22);
        dg.addColorStop(0, 'rgba(255,60,100,0.3)'); dg.addColorStop(1, 'rgba(255,60,100,0)');
        x.fillStyle = dg; x.fillRect(0, CEIL - 8, W, 30);
        const mg = x.createLinearGradient(0, 0, 0, CEIL - 7);
        mg.addColorStop(0, '#120e26'); mg.addColorStop(1, '#3f3566');
        x.fillStyle = mg; x.fillRect(0, 0, W, CEIL - 7);
        x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(0, CEIL - 8.5, W, 1);
        const sg = x.createLinearGradient(0, CEIL - 8, 0, CEIL);
        sg.addColorStop(0, '#f4f5ff'); sg.addColorStop(1, '#7c82ad');
        x.fillStyle = sg;
        x.beginPath();
        for (let sx = 0; sx < W; sx += 10) { x.moveTo(sx, CEIL - 8); x.lineTo(sx + 5, CEIL); x.lineTo(sx + 10, CEIL - 8); }
        x.fill();
    });
    S.dots = {};
    for (const c of ['#ff4d6d', '#ffb347', '#fff4c2', '#7ff3ff', '#ff7aa8', '#ffd166', '#b36bff', '#5ee36a']) S.dots[c] = glowDot(res, c);
    return S;
}

const solidAt = (bar, x) => x >= 0 && x <= W && !bar.gaps.some(([a, b]) => x > a && x < b);
const solidRange = (bar, a, b) => a >= 0 && b <= W && !bar.gaps.some(([g0, g1]) => g0 < b && g1 > a);

function makeBar(y, dscore, prevSpiky) {
    const gaps = [];
    const g1 = rand(6, W - GAP_W - 6);
    gaps.push([g1, g1 + GAP_W]);
    if (Math.random() < 0.35) {
        for (let i = 0; i < 8; i++) {
            const g2 = rand(6, W - GAP_W - 6);
            if (Math.abs(g2 - g1) > GAP_W + 34) { gaps.push([g2, g2 + GAP_W]); break; }
        }
    }
    gaps.sort((a, b) => a[0] - b[0]);
    const spikyChance = dscore < 20 ? 0 : Math.min(0.3, 0.08 + dscore / 1000);
    const spiky = !prevSpiky && Math.random() < spikyChance;
    const segs = [];
    let x0 = 0;
    for (const [a, b] of gaps) { if (a - x0 >= 2) segs.push([x0, a]); x0 = b; }
    if (W - x0 >= 2) segs.push([x0, W]);
    const bar = { y, gaps, segs, spiky, item: null, zone: Math.floor(dscore / 150) % ZONES.length, above: false };
    if (!spiky) {
        const r = Math.random();
        const type = r < 0.07 ? 'heart' : r < 0.32 ? 'gem' : null;
        if (type) {
            for (let i = 0; i < 10; i++) {
                const x = rand(12, W - 12);
                if (solidRange(bar, x - 7, x + 7)) { bar.item = { type, x, taken: false }; break; }
            }
        }
    }
    return bar;
}
function setGaps(bar, gaps) {
    bar.gaps = gaps;
    bar.segs = [];
    let x0 = 0;
    for (const [a, b] of gaps) { if (a - x0 >= 2) bar.segs.push([x0, a]); x0 = b; }
    if (W - x0 >= 2) bar.segs.push([x0, W]);
}

function compact(arr, keep) {
    let j = 0;
    for (let i = 0; i < arr.length; i++) { const p = arr[i]; if (keep(p)) arr[j++] = p; }
    arr.length = j;
}

class DropBallGame {
    constructor() {
        this.best = loadBest();
        this.state = 'title';
        this.onUi = null;
        this.keys = { left: false, right: false };
        this.touches = new Map();
        this.t = 0;
        this.overAt = 0;
        this.S = null;
        this.bokeh = Array.from({ length: 16 }, (_, i) => ({
            x: rand(0, W), y: rand(0, H), r: rand(14, 44), s: i < 8 ? rand(4, 8) : rand(10, 18), k: i % 3,
        }));
        this.reset();
    }

    build(res) { this.S = buildSprites(res); }

    reset() {
        this.score = 0; this.bonus = 0; this.dist = 0; this.lives = 3; this.zone = 0;
        this.parts = []; this.pops = []; this.invuln = 0; this.deadT = 0; this.freeze = 0; this.resumeT = 0;
        this.bestPlunge = 0;
        this.bars = [];
        let prev = false;
        for (let y = 120; y < H + 30; y += 46) {
            const b = makeBar(y, 0, prev); prev = b.spiky; this.bars.push(b);
        }
        const first = this.bars[0];
        setGaps(first, [[W - 46, W - 46 + GAP_W]]); first.item = null; first.spiky = false;
        this.newBall(W / 2 - 20, first);
        this.trail = Array.from({ length: TRAIL }, () => ({ x: this.ball.x, y: this.ball.y }));
        this.trailI = 0;
    }

    newBall(x, bar) {
        this.ball = { x, y: bar ? bar.y - R : 120, vx: 0, vy: 0, on: bar || null, rot: 0, alive: true, squash: 0, passed: 0 };
    }

    ui(p) { this.onUi?.(p); }
    start() { this.reset(); this.state = 'play'; this.resumeT = 0; this.ui({ phase: 'play', newBest: false }); }
    pause() { if (this.state === 'play') { this.state = 'paused'; this.releaseAll(); this.ui({ phase: 'paused', score: this.score }); } }
    resume() { if (this.state === 'paused') { this.state = 'play'; this.resumeT = 0.75; this.ui({ phase: 'play' }); } }
    releaseAll() { this.keys.left = false; this.keys.right = false; this.touches.clear(); }

    key(name, down) {
        if (name === 'left' || name === 'right') { this.keys[name] = down; return; }
        if (!down) return;
        if (name === 'start') {
            if (this.state === 'title' || (this.state === 'over' && this.t - this.overAt > 0.6)) this.start();
            else if (this.state === 'paused') this.resume();
        } else if (name === 'pause') {
            if (this.state === 'play') this.pause(); else if (this.state === 'paused') this.resume();
        }
    }

    pointer(type, x, id) {
        if (type === 'up') this.touches.delete(id);
        else if (type === 'down' || this.touches.has(id)) this.touches.set(id, x < W / 2 ? -1 : 1);
    }

    get dscore() { return Math.floor(this.dist / 12); }
    get speed() { return Math.min(96, 32 + this.dscore * 0.1); }
    get spacing() { return Math.max(38, 48 - this.dscore / 40); }

    fillBars() {
        let last = this.bars[this.bars.length - 1];
        while (!last || last.y < H + 30 - this.spacing) {
            const b = makeBar((last ? last.y : H) + this.spacing, this.dscore, last?.spiky);
            this.bars.push(b); last = b;
        }
    }

    burst(x, y, n, colors, spd = 70, size = 2.4) {
        for (let i = 0; i < n; i++) {
            const a = rand(0, Math.PI * 2), s = rand(spd * 0.3, spd);
            const life = rand(0.4, 0.9);
            this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 20, life, max: life, r: rand(size * 0.5, size), c: colors[i % colors.length], g: 160 });
        }
    }

    pop(x, y, text, c, big = false) {
        const m = big ? 52 : 16;
        this.pops.push({ x: clamp(x, m, W - m), y, text, t: big ? 1.1 : 0.85, max: big ? 1.1 : 0.85, c, big });
    }

    loseLife() {
        const b = this.ball;
        this.lives -= 1;
        b.alive = false;
        this.burst(b.x, b.y, 26, ['#ff4d6d', '#ffb347', '#fff4c2'], 90, 3);
        playSound('hit', { shakeScreen: false });
        shake('medium');
        this.freeze = 0.09;
        this.deadT = 0.95;
    }

    respawn() {
        const cands = this.bars.filter(b => !b.spiky && b.y > 95 && b.y < H - 30);
        cands.sort((a, b) => Math.abs(a.y - 150) - Math.abs(b.y - 150));
        const bar = cands[0];
        let x = W / 2;
        if (bar) {
            for (let d = 0; d < W / 2; d += 4) {
                if (solidRange(bar, W / 2 + d - 10, W / 2 + d + 10)) { x = W / 2 + d; break; }
                if (solidRange(bar, W / 2 - d - 10, W / 2 - d + 10)) { x = W / 2 - d; break; }
            }
        }
        this.newBall(x, bar);
        for (const p of this.trail) { p.x = this.ball.x; p.y = this.ball.y; }
        this.invuln = 1.5;
    }

    gameOver() {
        this.state = 'over';
        this.overAt = this.t;
        const newBest = this.score > this.best;
        if (newBest) { this.best = this.score; saveBest(this.best); }
        reportGame(newBest ? 'best' : 'lose', { bonus: Math.min(80, Math.floor(this.score / 25)) });
        playSound(newBest ? 'win' : 'lose', { shakeScreen: false });
        this.ui({ phase: 'over', score: this.score, best: this.best, newBest, plunge: this.bestPlunge });
    }

    landed(bar) {
        const b = this.ball;
        if (b.vy > 140) { b.squash = 1; playSound('step', { haptic: false, shakeScreen: false }); }
        // plunge combo payout
        if (b.passed >= 2) {
            const n = b.passed;
            const pts = n * n * 3;
            this.bonus += pts;
            this.bestPlunge = Math.max(this.bestPlunge, n);
            const label = n >= 4 ? `MEGA PLUNGE ×${n}` : n === 3 ? 'TRIPLE PLUNGE' : 'DOUBLE PLUNGE';
            this.pop(b.x, bar.y - 20, label, n >= 3 ? '#ffd166' : '#7ff3ff', true);
            this.pop(b.x, bar.y - 9, `+${pts}`, '#ffffff');
            this.burst(b.x, bar.y - 2, 10 + n * 4, n >= 3 ? ['#ffd166', '#ffb347', '#fff4c2'] : ['#7ff3ff', '#ffffff'], 80 + n * 10);
            playSound(n >= 3 ? 'combo' : 'clear', { shakeScreen: false });
        }
        b.passed = 0;
        b.on = bar; b.y = bar.y - R; b.vy = 0;
    }

    update(rawDt) {
        let dt = rawDt;
        this.t += dt;
        if (this.freeze > 0) { this.freeze -= dt; dt *= 0.08; }
        for (const k of this.bokeh) { k.y -= k.s * dt; if (k.y < -k.r) { k.y = H + k.r; k.x = rand(0, W); } }
        for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.life -= dt; }
        compact(this.parts, p => p.life > 0);
        for (const p of this.pops) { p.y -= 20 * dt; p.t -= dt; }
        compact(this.pops, p => p.t > 0);

        if (this.state === 'title') {
            for (const b of this.bars) b.y -= 18 * dt;
            compact(this.bars, b => b.y > CEIL - 14);
            this.fillBars();
            return;
        }
        if (this.state !== 'play') return;
        if (this.resumeT > 0) { this.resumeT -= rawDt; return; }

        const v = this.speed;
        const dy = v * dt;
        for (const b of this.bars) b.y -= dy;
        compact(this.bars, b => b.y > CEIL - 14);
        this.fillBars();
        this.dist += dy;
        this.score = this.dscore + this.bonus;
        this.invuln = Math.max(0, this.invuln - dt);
        const z = Math.floor(this.dscore / 150);
        if (z !== this.zone) { this.zone = z; this.pop(W / 2, H * 0.45, `ZONE ${z + 1} · ${ZONES[z % ZONES.length].name.toUpperCase()}`, ZONES[z % ZONES.length].top, true); playSound('turn', { haptic: false, shakeScreen: false }); }

        if (this.deadT > 0) {
            this.deadT -= dt;
            if (this.deadT <= 0) { if (this.lives > 0) this.respawn(); else this.gameOver(); }
            return;
        }

        const b = this.ball;
        b.squash = Math.max(0, b.squash - dt * 6);
        let dir = (this.keys.left ? -1 : 0) + (this.keys.right ? 1 : 0);
        for (const s of this.touches.values()) dir += s;
        dir = clamp(dir, -1, 1);
        // snappy acceleration: full speed in ~0.08 s, quick stop
        b.vx += (dir * 124 - b.vx) * Math.min(1, dt * (dir ? 26 : 30));
        const nx = clamp(b.x + b.vx * dt, R, W - R);
        if (nx === R || nx === W - R) b.vx = 0;
        b.rot += (nx - b.x) / R;
        b.x = nx;

        if (b.on && (!this.bars.includes(b.on) || !solidAt(b.on, b.x))) b.on = null;
        if (b.on) {
            b.y = b.on.y - R; b.vy = 0;
        } else {
            b.vy = Math.min(b.vy + 640 * dt, 235);
            const ny = b.y + b.vy * dt;
            let landedOn = null;
            for (const bar of this.bars) {
                const s1 = bar.y - R, s0 = s1 + dy;
                if (b.y <= s0 + 0.5 && ny >= s1 && solidAt(bar, b.x)) { landedOn = bar; break; }
            }
            if (landedOn) {
                if (landedOn.spiky && this.invuln <= 0) { b.y = landedOn.y - R; b.passed = 0; this.loseLife(); return; }
                this.landed(landedOn);
            } else b.y = ny;
        }
        // count bars the ball falls through while airborne
        for (const bar of this.bars) {
            const above = bar.y < b.y - R;
            if (above && !bar.above && !b.on && bar.y > CEIL + 4) b.passed += 1;
            bar.above = above;
        }

        // trail: advance one slot per ~1/60 s so its length is the same at any refresh rate
        this.trailAcc = (this.trailAcc || 0) + rawDt;
        if (this.trailAcc >= 0.0155) { this.trailAcc = Math.max(0, this.trailAcc - 1 / 60); this.trailI = (this.trailI + 1) % TRAIL; }
        this.trail[this.trailI].x = b.x; this.trail[this.trailI].y = b.y;

        if (b.y - R < CEIL && this.invuln <= 0) { this.loseLife(); return; }
        if (b.y - R > H) { this.loseLife(); return; }

        for (const bar of this.bars) {
            const it = bar.item;
            if (!it || it.taken) continue;
            const iy = bar.y - 9;
            if (Math.abs(it.x - b.x) < R + 7 && Math.abs(iy - b.y) < R + 7) {
                it.taken = true;
                playSound('coin', { shakeScreen: false });
                if (it.type === 'heart' && this.lives < MAX_LIVES) {
                    this.lives += 1;
                    this.pop(it.x, iy, '+1 LIFE', '#ff7aa8');
                    this.burst(it.x, iy, 12, ['#ff7aa8', '#fff4c2']);
                } else {
                    const pts = it.type === 'heart' ? 25 : 10;
                    this.bonus += pts;
                    this.pop(it.x, iy, `+${pts}`, '#7ff3ff');
                    this.burst(it.x, iy, 10, ['#7ff3ff', '#fff4c2']);
                }
            }
        }
    }

    drawBar(ctx, bar) {
        const S = this.S;
        const y = bar.y;
        const spr = bar.spiky ? S.spikyBar : S.bars[bar.zone];
        const res = spr.res, sh = spr.c.height;
        for (const [a, b] of bar.segs) {
            const w = b - a;
            if (bar.spiky) {
                const sw = Math.floor((w - 2) / 7) * 7;
                if (sw > 0) ctx.drawImage(S.spikes.c, 0, 0, sw * res, S.spikes.c.height, a + (w - sw) / 2, y - 8, sw, 9);
            }
            if (w <= CAP * 2) {
                ctx.drawImage(spr.c, 0, 0, w * res, sh, a, y, w, spr.h);
                continue;
            }
            ctx.drawImage(spr.c, 0, 0, CAP * res, sh, a, y, CAP, spr.h);
            ctx.drawImage(spr.c, CAP * res, 0, (W - CAP * 2) * res, sh, a + CAP, y, w - CAP * 2, spr.h);
            ctx.drawImage(spr.c, (W - CAP) * res, 0, CAP * res, sh, b - CAP, y, CAP, spr.h);
        }
        const it = bar.item;
        if (it && !it.taken) {
            const iy = y - 9 + Math.sin(this.t * 4 + it.x) * 1.5;
            ctx.globalAlpha = 0.6 + Math.sin(this.t * 5 + it.x) * 0.25;
            blit(ctx, S.itemGlow, it.x, iy);
            ctx.globalAlpha = 1;
            blit(ctx, it.type === 'heart' ? S.heart : S.gem, it.x, iy);
        }
    }

    drawBall(ctx) {
        const b = this.ball;
        const S = this.S;
        if (!b.alive) return;
        const blink = this.invuln > 0 && Math.floor(this.t * 8) % 2 === 0;
        // trail (stronger while plunging)
        const hot = b.passed >= 2 && !b.on;
        ctx.globalCompositeOperation = 'lighter';
        const dot = S.dots[b.passed >= 2 ? '#ffd166' : '#ff4d6d'];
        for (let i = 1; i < TRAIL; i++) {
            const p = this.trail[(this.trailI - i + TRAIL) % TRAIL];
            const k = 1 - i / TRAIL;
            ctx.globalAlpha = k * (hot ? 0.55 : 0.18);
            const s = R * 2.2 * (0.5 + k * 0.5);
            ctx.drawImage(dot.c, p.x - s / 2, p.y - s / 2, s, s);
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = blink ? 0.35 : 1;
        if (b.on) {
            ctx.fillStyle = 'rgba(0,0,0,0.3)';
            ctx.beginPath(); ctx.ellipse(b.x + 1.5, b.on.y + 0.6, R * (0.9 + b.squash * 0.2), 1.8, 0, 0, Math.PI * 2); ctx.fill();
        }
        const sq = b.squash * 0.28;
        const stretch = !b.on ? Math.min(0.14, b.vy / 1600) : 0;
        const sx = 1 + sq - stretch, sy = 1 - sq + stretch;
        ctx.save();
        ctx.translate(b.x, b.y + R * (1 - sy));
        ctx.scale(sx, sy);
        ctx.save();
        ctx.rotate(b.rot);
        ctx.drawImage(S.ball.c, -R, -R, R * 2, R * 2);
        ctx.restore();
        ctx.drawImage(S.ballShine.c, -R, -R, R * 2, R * 2);
        ctx.restore();
        ctx.globalAlpha = 1;
        if (b.passed >= 2 && !b.on) {
            ctx.font = '900 10px Outfit, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(40,10,0,0.7)'; ctx.lineJoin = 'round';
            ctx.strokeText(`×${b.passed}`, b.x, b.y - R - 5);
            ctx.fillStyle = '#ffd166';
            ctx.fillText(`×${b.passed}`, b.x, b.y - R - 5);
        }
    }

    draw(ctx) {
        const S = this.S;
        if (!S) return;
        ctx.drawImage(S.bg.c, 0, 0, W, H);
        for (const k of this.bokeh) { const s = k.r * 2; ctx.drawImage(S.bokeh[k.k].c, k.x - k.r, k.y - k.r, s, s); }

        for (const bar of this.bars) this.drawBar(ctx, bar);
        if (this.state !== 'title') this.drawBall(ctx);

        ctx.globalCompositeOperation = 'lighter';
        for (const p of this.parts) {
            ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
            const s = p.r * 4;
            ctx.drawImage((S.dots[p.c] || S.dots['#fff4c2']).c, p.x - s / 2, p.y - s / 2, s, s);
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;

        ctx.drawImage(S.ceiling.c, 0, 0, W, S.ceiling.h);

        // HUD
        if (this.state !== 'title') {
            ctx.font = '800 20px Outfit, system-ui, sans-serif';
            ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
            ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillText(String(this.score), 9, CEIL + 25);
            ctx.fillStyle = '#ffffff'; ctx.fillText(String(this.score), 8, CEIL + 24);
            for (let i = 0; i < Math.max(3, this.lives); i++) {
                ctx.drawImage((i < this.lives ? S.heart : S.heartDim).c, W - 20 - i * 15, CEIL + 6, 14, 14);
            }
        }
        ctx.textAlign = 'center';
        for (const p of this.pops) {
            const age = p.max - p.t;
            const sc = easeOutBack(clamp(age / 0.2, 0, 1));
            ctx.globalAlpha = clamp(p.t * 2.5, 0, 1);
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.scale(sc, sc);
            ctx.font = p.big ? '900 12px Outfit, system-ui, sans-serif' : '800 10px Outfit, system-ui, sans-serif';
            ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20,8,40,0.75)'; ctx.lineJoin = 'round';
            ctx.strokeText(p.text, 0, 0);
            ctx.fillStyle = p.c; ctx.fillText(p.text, 0, 0);
            ctx.restore();
        }
        ctx.globalAlpha = 1;
        if (this.state === 'play' && this.resumeT > 0) {
            ctx.fillStyle = 'rgba(8,4,24,0.35)'; ctx.fillRect(0, 0, W, H);
            ctx.font = '900 22px Outfit, system-ui, sans-serif';
            ctx.fillStyle = '#ffffff'; ctx.fillText('Ready…', W / 2, H / 2);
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

const ACCENT_BG = 'linear-gradient(135deg,#ff7a95,#d6336c)';
const SPRING = { type: 'spring', stiffness: 300, damping: 20 };

function Card({ children }) {
    return (
        <motion.div initial={{ scale: 0.82, y: 18, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} transition={SPRING}
            className="w-full max-w-[290px] rounded-[26px] p-[2px] bg-gradient-to-b from-pink-300 via-fuchsia-400/70 to-violet-500/60 shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
            <div className="rounded-[24px] bg-gradient-to-b from-[#3a1d6e] to-[#170c38] px-5 py-5 text-center">{children}</div>
        </motion.div>
    );
}

function HowTo({ onGo, label }) {
    const rows = [
        ['👆', 'Hold the left or right side (or the arrows) to roll.'],
        ['⚠️', 'Drop through gaps. Avoid the top spikes and red spiky bars.'],
        ['⚡', 'Plunge Combo: fall through 2+ gaps in one drop for big bonus points.'],
    ];
    return (
        <Card>
            <div className="text-[11px] font-black tracking-[0.3em] text-pink-200/80">HOW TO PLAY</div>
            <div className="font-display font-extrabold text-2xl text-white mt-1">Drop Ball</div>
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
                    className="absolute inset-0 z-10 flex items-center justify-center p-3 bg-[#07041a]/65">
                    {help && <HowTo onGo={onHelpDone} label={ui.phase === 'title' || ui.phase === 'over' ? 'Play' : 'Got it'} />}
                    {!help && ui.phase === 'title' && (
                        <Card>
                            <motion.div animate={{ y: [0, -8, 0] }} transition={{ repeat: Infinity, duration: 1.4, ease: 'easeInOut' }}
                                className="mx-auto mb-2 h-14 w-14 rounded-full shadow-[0_10px_24px_rgba(255,77,109,0.55)]"
                                style={{ background: 'radial-gradient(circle at 35% 30%, #fff4c2 0%, #ffb347 25%, #ff4d6d 70%, #8a1036 100%)' }} />
                            <div className="font-display font-extrabold text-3xl text-white">Drop Ball</div>
                            <div className="text-white/65 text-sm mt-1">Roll, plunge through gaps, dodge spikes.</div>
                            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-200"><Crown size={13} className="fill-amber-300 text-amber-400" /> Best {ui.best}</div>
                            <button type="button" className="btn-primary w-full mt-4 min-h-[48px]" style={{ background: ACCENT_BG }} onClick={onStart}><Play size={18} /> Play</button>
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
                            <div className="text-[11px] font-black tracking-[0.35em] text-pink-200/80">{ui.newBest ? 'NEW BEST' : 'GAME OVER'}</div>
                            <motion.div initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ ...SPRING, delay: 0.08 }}
                                className="mt-1 font-display font-black text-6xl text-white drop-shadow-[0_4px_0_rgba(0,0,0,0.25)]">{ui.score}</motion.div>
                            <div className="mt-2 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200">
                                <Crown size={16} className="fill-amber-300 text-amber-400" /> Best {ui.best}
                            </div>
                            {ui.newBest && <div className="mt-2 inline-flex rounded-full bg-amber-400/20 border border-amber-300/40 px-3 py-0.5 text-[11px] font-extrabold text-amber-200">New personal best!</div>}
                            {ui.plunge >= 2 && <div className="mt-2 text-[12px] text-white/60">Best plunge ×{ui.plunge}</div>}
                            <div className="mt-5 flex gap-2">
                                <button type="button" onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-bold bg-white/10 border border-white/15 inline-flex items-center justify-center gap-1.5"><Home size={16} /> Home</button>
                                <button type="button" onClick={onStart} className="flex-[1.5] min-h-[48px] rounded-2xl font-display text-lg font-black text-[#3a0a1c] bg-gradient-to-b from-yellow-200 to-amber-400 shadow-[0_4px_0_#b45309] inline-flex items-center justify-center gap-1.5"><RotateCcw size={18} /> Play again</button>
                            </div>
                        </Card>
                    )}
                </motion.div>
            )}
        </AnimatePresence>
    );
}

const PAD_BTN = 'h-[76px] rounded-2xl flex items-center justify-center bg-gradient-to-b from-white/20 to-white/5 border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_rgba(0,0,0,0.35)] active:translate-y-[2px] active:from-white/10 transition-transform';

export default function DropBall() {
    const navigate = useNavigate();
    const areaRef = useRef(null);
    const canvasRef = useRef(null);
    const gameRef = useRef(null);
    const [size, setSize] = useState(() => fitSize(window.innerWidth - 28, window.innerHeight - 240));
    const [ui, setUi] = useState(() => ({ phase: 'title', score: 0, best: loadBest(), newBest: false, plunge: 0 }));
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
        if (!gameRef.current) gameRef.current = new DropBallGame();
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
        const map = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Enter: 'start', Space: 'start', KeyP: 'pause', Escape: 'pause' };
        const kd = (e) => {
            const k = map[e.code];
            if (!k) return;
            e.preventDefault();
            if (helpRef.current && (k === 'start' || k === 'pause')) return;
            if (!e.repeat) gameRef.current?.key(k, true);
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
        <div className="h-[100dvh] w-full overflow-hidden flex flex-col select-none text-white bg-[radial-gradient(ellipse_at_top,#4a2585_0%,#1d1048_50%,#0a0620_100%)]">
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button type="button" onClick={goHome} aria-label="Back" className="h-11 w-11 grid place-items-center rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <ArrowLeft size={20} />
                </button>
                <div className="flex-1 min-w-0 pl-1">
                    <div className="font-display font-extrabold text-lg leading-tight">Drop Ball</div>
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
                <div className="relative rounded-[22px] p-[2px] bg-gradient-to-b from-pink-300/60 via-violet-400/25 to-cyan-300/35 shadow-[0_20px_50px_rgba(0,0,0,0.55),0_0_40px_rgba(200,90,255,0.15)]">
                    <div className="relative overflow-hidden rounded-[20px]" style={{ width: size.w, height: size.h }}>
                        <canvas ref={canvasRef} className="block" style={{ width: size.w, height: size.h, touchAction: 'none' }}
                            onPointerDown={onCanvasPointer} onPointerMove={onCanvasPointer} onPointerUp={onCanvasPointer} onPointerCancel={onCanvasPointer} />
                        <Overlay ui={ui} help={help} onStart={() => gameRef.current?.start()} onResume={() => gameRef.current?.resume()} onHome={goHome} onHelpDone={helpDone} />
                    </div>
                </div>
            </div>

            <div className="shrink-0 grid grid-cols-2 gap-3 px-3 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
                <HoldButton gameRef={gameRef} action="left" label="Roll left" className={PAD_BTN}>
                    <ChevronLeft size={42} strokeWidth={2.6} />
                </HoldButton>
                <HoldButton gameRef={gameRef} action="right" label="Roll right" className={PAD_BTN}>
                    <ChevronRight size={42} strokeWidth={2.6} />
                </HoldButton>
            </div>
        </div>
    );
}
