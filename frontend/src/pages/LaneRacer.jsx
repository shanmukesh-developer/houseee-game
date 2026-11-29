import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home, ChevronLeft, ChevronRight, Trophy, Zap } from 'lucide-react';
import { playSound, shake } from '../utils/audio';

// ── Lane Racer ────────────────────────────────────────────────────
// Switch lanes to dodge traffic. Speed rises with distance; hold turbo for risk.
const W = 180;
const H = 300;
const BEST_KEY = 'sv_laneracer_best';
const ROAD_X = 22;
const LANE_W = 34;
const LANES = 4;
const ROAD_W = LANE_W * LANES;
const CAR_W = 22;
const CAR_H = 38;
const PY = H - 48;        // player car centre y
const COLORS = ['#ff4d5e', '#ffc23d', '#3ddc84', '#b06bff', '#ff8a3d', '#f5f7ff', '#3d8bff'];

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (a, n) => ((a % n) + n) % n;
const laneX = (i) => ROAD_X + LANE_W * i + LANE_W / 2;
const loadBest = () => { try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { return 0; } };
const saveBest = (v) => { try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* storage blocked */ } };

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

function drawCar(ctx, cx, cy, w, h, color, { player = false, truck = false, rot = 0, alpha = 1 } = {}) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    if (rot) ctx.rotate(rot);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    rrect(ctx, -w / 2 + 2, -h / 2 + 4, w, h, 7); ctx.fill();
    ctx.fillStyle = '#0d0f14';
    for (const sy of [-h / 2 + 6, h / 2 - 15]) {
        rrect(ctx, -w / 2 - 2, sy, 4, 9, 1.5); ctx.fill();
        rrect(ctx, w / 2 - 2, sy, 4, 9, 1.5); ctx.fill();
    }
    if (truck) {
        // cabin
        const cg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
        cg.addColorStop(0, shade(color, -0.45)); cg.addColorStop(0.5, shade(color, 0.3)); cg.addColorStop(1, shade(color, -0.45));
        ctx.fillStyle = cg; rrect(ctx, -w / 2, -h / 2, w, 18, 6); ctx.fill();
        ctx.fillStyle = '#16324f'; rrect(ctx, -w / 2 + 3, -h / 2 + 4, w - 6, 6, 2); ctx.fill();
        ctx.fillStyle = '#fff7c2'; rrect(ctx, -w / 2 + 2, -h / 2 + 1, 4, 2.5, 1); ctx.fill(); rrect(ctx, w / 2 - 6, -h / 2 + 1, 4, 2.5, 1); ctx.fill();
        // container
        const bg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
        bg.addColorStop(0, '#8d93a6'); bg.addColorStop(0.5, '#f3f5fb'); bg.addColorStop(1, '#8d93a6');
        ctx.fillStyle = bg; rrect(ctx, -w / 2, -h / 2 + 20, w, h - 20, 3); ctx.fill();
        ctx.fillStyle = 'rgba(40,50,70,0.18)';
        for (let y = -h / 2 + 25; y < h / 2 - 3; y += 6) ctx.fillRect(-w / 2 + 2, y, w - 4, 1);
        ctx.fillStyle = color; ctx.fillRect(-w / 2 + 2, -h / 2 + 22, w - 4, 3);
        ctx.fillStyle = '#ff3b3b'; rrect(ctx, -w / 2 + 2, h / 2 - 3, 5, 2.5, 1); ctx.fill(); rrect(ctx, w / 2 - 7, h / 2 - 3, 5, 2.5, 1); ctx.fill();
    } else {
        const bg = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
        bg.addColorStop(0, shade(color, -0.5)); bg.addColorStop(0.25, color); bg.addColorStop(0.5, shade(color, 0.35));
        bg.addColorStop(0.75, color); bg.addColorStop(1, shade(color, -0.5));
        ctx.fillStyle = bg; rrect(ctx, -w / 2, -h / 2, w, h, w * 0.32); ctx.fill();
        const wg = ctx.createLinearGradient(0, -h / 2 + h * 0.27, 0, -h / 2 + h * 0.47);
        wg.addColorStop(0, '#a8e6ff'); wg.addColorStop(1, '#1b3a5c');
        ctx.fillStyle = wg; rrect(ctx, -w / 2 + 3.5, -h / 2 + h * 0.27, w - 7, h * 0.2, 3); ctx.fill();
        ctx.fillStyle = shade(color, 0.12); rrect(ctx, -w / 2 + 4, -h / 2 + h * 0.48, w - 8, h * 0.19, 3); ctx.fill();
        ctx.fillStyle = '#1b3a5c'; rrect(ctx, -w / 2 + 4.5, -h / 2 + h * 0.69, w - 9, h * 0.1, 2); ctx.fill();
        if (player) {
            ctx.fillStyle = 'rgba(255,255,255,0.9)';
            ctx.fillRect(-3, -h / 2 + 1, 2, h * 0.25); ctx.fillRect(1, -h / 2 + 1, 2, h * 0.25);
            ctx.fillRect(-3, -h / 2 + h * 0.8, 2, h * 0.18); ctx.fillRect(1, -h / 2 + h * 0.8, 2, h * 0.18);
        }
        ctx.fillStyle = '#fff7c2'; rrect(ctx, -w / 2 + 2.5, -h / 2 + 1.5, 5, 3, 1.5); ctx.fill(); rrect(ctx, w / 2 - 7.5, -h / 2 + 1.5, 5, 3, 1.5); ctx.fill();
        ctx.fillStyle = '#ff3b3b'; rrect(ctx, -w / 2 + 2.5, h / 2 - 3.5, 5, 2.5, 1); ctx.fill(); rrect(ctx, w / 2 - 7.5, h / 2 - 3.5, 5, 2.5, 1); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    rrect(ctx, -w / 2 + 2, -h / 2 + 3, w * 0.3, h - 6, 4); ctx.fill();
    ctx.restore();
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
        this.reset();
    }

    reset() {
        this.score = 0; this.bonus = 0; this.dist = 0; this.lives = 3; this.v = 0;
        this.lane = 1; this.x = laneX(1); this.tilt = 0; this.spin = 0;
        this.enemies = []; this.coins = []; this.parts = []; this.pops = [];
        this.next = 110; this.crashT = 0; this.invuln = 0;
    }

    ui(p) { this.onUi?.(p); }
    start() { this.reset(); this.v = 110; this.state = 'play'; this.ui({ phase: 'play' }); }
    pause() { if (this.state === 'play') { this.state = 'paused'; this.turbo = false; this.ui({ phase: 'paused', turbo: false }); } }
    resume() { if (this.state === 'paused') { this.state = 'play'; this.ui({ phase: 'play' }); } }
    releaseAll() { this.setTurbo(false); }

    setTurbo(on) {
        if (on === this.turbo) return;
        this.turbo = on;
        if (on && this.state === 'play' && this.crashT <= 0) playSound('boost');
        this.ui({ turbo: on });
    }

    steer(d) {
        if (this.state !== 'play' || this.crashT > 0) return;
        const nl = clamp(this.lane + d, 0, LANES - 1);
        if (nl !== this.lane) { this.lane = nl; playSound('move', { haptic: true, shakeScreen: false }); }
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

    // swipe or tap on the road
    pointer(type, x, id) {
        if (type === 'down') { this.ptr = { id, sx: x, moved: false, at: this.t }; return; }
        const p = this.ptr;
        if (!p || p.id !== id) return;
        if (type === 'move') {
            const dx = x - p.sx;
            if (Math.abs(dx) >= 14) { this.steer(dx > 0 ? 1 : -1); p.sx = x; p.moved = true; }
        } else {
            if (!p.moved && this.t - p.at < 0.35) this.steer(x < W / 2 ? -1 : 1);
            this.ptr = null;
        }
    }

    get baseSpeed() { return Math.min(340, 125 + this.score * 0.32); }

    spawnRow() {
        const free = [0, 1, 2, 3].filter(l => !this.enemies.some(e => e.lane === l && e.y - e.h / 2 < 46));
        for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
        const n = Math.min(free.length, Math.random() < (this.score > 120 ? 0.42 : 0.22) ? 2 : 1);
        for (let i = 0; i < n; i++) {
            const lane = free[i];
            const truck = Math.random() < 0.18;
            const h = truck ? 60 : CAR_H;
            this.enemies.push({
                lane, x: laneX(lane), y: -h / 2 - 4, w: truck ? 26 : CAR_W, h, truck,
                rel: truck ? rand(0.42, 0.52) : rand(0.5, 0.72), color: COLORS[Math.floor(Math.random() * COLORS.length)], rot: 0, wreck: false,
            });
        }
        if (free.length > n && Math.random() < 0.3) {
            const lane = free[n];
            this.coins.push({ lane, x: laneX(lane), y: -12, spin: rand(0, 6) });
        }
    }

    explode(x, y) {
        const cols = ['#fff3b0', '#ffb347', '#ff5e3a', '#ff2d55'];
        for (let i = 0; i < 34; i++) {
            const a = rand(0, Math.PI * 2), s = rand(20, 120);
            this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 1), max: 1, r: rand(1.5, 4), c: cols[i % cols.length], glow: true });
        }
        for (let i = 0; i < 10; i++) {
            this.parts.push({ x: x + rand(-8, 8), y: y + rand(-8, 8), vx: rand(-15, 15), vy: rand(-30, -8), life: rand(0.8, 1.5), max: 1.5, r: rand(4, 8), c: '#3b3f4d', glow: false, grow: 6 });
        }
    }

    crash(e) {
        this.lives -= 1;
        this.crashT = 1.35;
        e.wreck = true;
        this.explode(this.x, PY - 12);
        playSound('explode', { shakeScreen: false });
        playSound('hit', { shakeScreen: false });
        shake('soft');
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
        playSound('lose');
        this.ui({ phase: 'over', score: this.score, best: this.best, newBest, turbo: false });
    }

    update(dt) {
        this.t += dt;
        for (const p of this.parts) {
            p.x += p.vx * dt; p.y += p.vy * dt + (this.state === 'play' ? this.v * 0.6 * dt : 0);
            p.vx *= 0.96; p.vy *= 0.96; p.life -= dt; if (p.grow) p.r += p.grow * dt;
        }
        this.parts = this.parts.filter(p => p.life > 0);
        for (const p of this.pops) { p.y -= 24 * dt; p.t -= dt; }
        this.pops = this.pops.filter(p => p.t > 0);

        if (this.state === 'title') { this.roadOff += 90 * dt; return; }
        if (this.state !== 'play') return;

        const crashing = this.crashT > 0;
        const turbo = this.turbo && !crashing;
        const target = crashing ? 0 : this.baseSpeed * (turbo ? 1.55 : 1);
        this.v += clamp(target - this.v, -420 * dt, 260 * dt);
        this.roadOff += this.v * dt;
        this.dist += this.v * dt;
        this.score = Math.floor(this.dist / 20) + this.bonus;
        this.invuln = Math.max(0, this.invuln - dt);

        const dx = laneX(this.lane) - this.x;
        this.x += clamp(dx, -430 * dt, 430 * dt);
        this.tilt = clamp(dx / 22, -1, 1);
        if (crashing) this.spin += dt * 9 * Math.max(0.2, this.crashT);

        for (const e of this.enemies) {
            e.y += this.v * e.rel * dt;
            if (e.wreck) e.rot += dt * 5;
        }
        for (let l = 0; l < LANES; l++) {
            const inLane = this.enemies.filter(e => e.lane === l).sort((a, b) => b.y - a.y);
            for (let i = 1; i < inLane.length; i++) {
                const a = inLane[i - 1], b = inLane[i];
                const minGap = a.h / 2 + b.h / 2 + 6;
                if (a.y - b.y < minGap) b.y = a.y - minGap;
            }
        }
        this.enemies = this.enemies.filter(e => e.y - e.h / 2 < H + 20);
        for (const c of this.coins) { c.y += this.v * dt; c.spin += dt; }
        this.coins = this.coins.filter(c => c.y < H + 20);

        if (!crashing) {
            this.next -= this.v * dt;
            if (this.next <= 0) { this.spawnRow(); this.next = Math.max(100, 185 - this.score * 0.07); }
        }
        if (turbo && Math.random() < 0.7) {
            for (const sx of [-5, 5]) {
                this.parts.push({ x: this.x + sx, y: PY + CAR_H / 2 + 1, vx: rand(-6, 6), vy: rand(30, 70), life: rand(0.15, 0.3), max: 0.3, r: rand(1.2, 2.4), c: Math.random() < 0.5 ? '#ffd166' : '#5ef2ff', glow: true });
            }
        }

        if (!crashing && this.invuln <= 0) {
            for (const e of this.enemies) {
                if (e.wreck) continue;
                if (Math.abs(e.x - this.x) < (e.w + CAR_W) / 2 - 3 && Math.abs(e.y - PY) < (e.h + CAR_H) / 2 - 4) { this.crash(e); break; }
            }
        }
        if (!crashing) {
            for (const c of this.coins) {
                if (c.taken) continue;
                if (Math.abs(c.x - this.x) < 18 && Math.abs(c.y - PY) < 24) {
                    c.taken = true; this.bonus += 25;
                    playSound('coin');
                    this.pops.push({ x: c.x, y: c.y - 6, text: '+25', t: 0.8 });
                    for (let i = 0; i < 10; i++) { const a = rand(0, 6.28); this.parts.push({ x: c.x, y: c.y, vx: Math.cos(a) * 50, vy: Math.sin(a) * 50, life: 0.4, max: 0.4, r: 1.6, c: '#ffe066', glow: true }); }
                }
            }
            this.coins = this.coins.filter(c => !c.taken);
        }

        if (this.crashT > 0) {
            this.crashT -= dt;
            if (this.crashT <= 0) { if (this.lives > 0) this.respawn(); else this.gameOver(); }
        }
    }

    drawRoad(ctx) {
        const off = this.roadOff;
        const gg = ctx.createLinearGradient(0, 0, W, 0);
        gg.addColorStop(0, '#13542b'); gg.addColorStop(0.12, '#1f7a3a'); gg.addColorStop(0.88, '#1f7a3a'); gg.addColorStop(1, '#13542b');
        ctx.fillStyle = gg; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        for (let y = mod(off, 80) - 80; y < H; y += 80) ctx.fillRect(0, y, W, 40);
        // bushes
        for (let i = 0; i < 6; i++) {
            for (const side of [0, 1]) {
                const y = mod(i * 70 + side * 35 + off, 420) - 60;
                const x = side ? W - 7 : 7;
                const bg = ctx.createRadialGradient(x - 2, y - 3, 1, x, y, 10);
                bg.addColorStop(0, '#7be38f'); bg.addColorStop(0.6, '#2f9e4f'); bg.addColorStop(1, '#14532d');
                ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.arc(x + 2, y + 3, 10, 0, 6.29); ctx.fill();
                ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, y, 10, 0, 6.29); ctx.fill();
            }
        }
        // kerbs
        for (let y = mod(off, 28) - 28; y < H; y += 28) {
            for (const kx of [ROAD_X - 6, ROAD_X + ROAD_W]) {
                ctx.fillStyle = '#e63946'; ctx.fillRect(kx, y, 6, 14);
                ctx.fillStyle = '#f8f9fb'; ctx.fillRect(kx, y + 14, 6, 14);
            }
        }
        const ag = ctx.createLinearGradient(ROAD_X, 0, ROAD_X + ROAD_W, 0);
        ag.addColorStop(0, '#262a35'); ag.addColorStop(0.5, '#3a3f4f'); ag.addColorStop(1, '#262a35');
        ctx.fillStyle = ag; ctx.fillRect(ROAD_X, 0, ROAD_W, H);
        ctx.fillStyle = 'rgba(255,214,102,0.85)';
        ctx.fillRect(ROAD_X + 3, 0, 1.5, H); ctx.fillRect(ROAD_X + ROAD_W - 4.5, 0, 1.5, H);
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        for (let k = 1; k < LANES; k++) {
            const lx = ROAD_X + LANE_W * k - 1.5;
            for (let y = mod(off, 44) - 44; y < H; y += 44) { rrect(ctx, lx, y, 3, 22, 1.5); ctx.fill(); }
        }
        if (this.state === 'play' && (this.turbo || this.v > 230)) {
            ctx.fillStyle = 'rgba(255,255,255,0.12)';
            for (let i = 0; i < 7; i++) {
                const x = ROAD_X + mod(i * 53 + 17, ROAD_W);
                const y = mod(i * 97 + off * 2.2, H + 60) - 60;
                ctx.fillRect(x, y, 1, 40);
            }
        }
    }

    draw(ctx) {
        this.drawRoad(ctx);
        for (const c of this.coins) {
            const sx = Math.max(0.15, Math.abs(Math.cos(c.spin * 4)));
            const g = ctx.createLinearGradient(c.x - 7, c.y - 7, c.x + 7, c.y + 7);
            g.addColorStop(0, '#fff3b0'); g.addColorStop(0.5, '#ffc61a'); g.addColorStop(1, '#c77d00');
            ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(c.x + 2, c.y + 3, 7 * sx, 7, 0, 0, 6.29); ctx.fill();
            ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(c.x, c.y, 7 * sx, 7, 0, 0, 6.29); ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.ellipse(c.x, c.y, 4.5 * sx, 4.5, 0, 0, 6.29); ctx.stroke();
        }
        for (const e of this.enemies) drawCar(ctx, e.x, e.y, e.w, e.h, e.color, { truck: e.truck, rot: e.rot });

        if (this.state !== 'title') {
            const blink = this.invuln > 0 && Math.floor(this.t * 8) % 2 === 0;
            const alpha = this.crashT > 0 ? clamp(this.crashT, 0.25, 1) : blink ? 0.35 : 1;
            drawCar(ctx, this.x, PY, CAR_W, CAR_H, '#18c8ff', { player: true, rot: this.crashT > 0 ? this.spin : this.tilt * 0.12, alpha });
        } else {
            const lx = laneX(1 + Math.round((Math.sin(this.t * 0.9) + 1) * 0.5));
            drawCar(ctx, lx, PY, CAR_W, CAR_H, '#18c8ff', { player: true });
        }

        for (const p of this.parts) {
            ctx.globalAlpha = clamp(p.life / p.max, 0, 1) * (p.glow ? 1 : 0.55);
            if (p.glow) ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
            ctx.globalCompositeOperation = 'source-over';
        }
        ctx.globalAlpha = 1;

        ctx.textAlign = 'center';
        ctx.font = '800 11px Outfit, system-ui, sans-serif';
        for (const p of this.pops) { ctx.globalAlpha = clamp(p.t * 2, 0, 1); ctx.fillStyle = '#ffe066'; ctx.fillText(p.text, p.x, p.y); }
        ctx.globalAlpha = 1;

        if (this.state === 'title') return;
        // HUD
        const hg = ctx.createLinearGradient(0, 0, 0, 40);
        hg.addColorStop(0, 'rgba(5,10,20,0.75)'); hg.addColorStop(1, 'rgba(5,10,20,0)');
        ctx.fillStyle = hg; ctx.fillRect(0, 0, W, 40);
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '700 8px Outfit, system-ui, sans-serif';
        ctx.fillText('SCORE', 8, 11);
        ctx.fillStyle = '#ffffff'; ctx.font = '800 17px Outfit, system-ui, sans-serif';
        ctx.fillText(String(this.score), 8, 27);
        ctx.textAlign = 'center';
        ctx.fillStyle = this.turbo ? '#ffd166' : 'rgba(255,255,255,0.75)';
        ctx.font = '800 11px Outfit, system-ui, sans-serif';
        ctx.fillText(`${Math.round(this.v * 0.55)} km/h`, W / 2, 16);
        for (let i = 0; i < 3; i++) {
            const x = W - 11 - i * 15;
            ctx.globalAlpha = i < this.lives ? 1 : 0.2;
            const g = ctx.createLinearGradient(0, 7, 0, 20);
            g.addColorStop(0, '#ffb3cf'); g.addColorStop(1, '#e0245e');
            ctx.fillStyle = g; heartPath(ctx, x, 14, 6); ctx.fill();
        }
        ctx.globalAlpha = 1;
    }
}

// ── UI pieces ─────────────────────────────────────────────────────
function fitSize(avW, avH) {
    const w = Math.max(160, Math.min(avW, avH * W / H, 520));
    return { w: Math.floor(w), h: Math.floor(w * H / W), dpr: Math.min(3, window.devicePixelRatio || 1) };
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

const ACCENT_BG = 'linear-gradient(135deg,#ff9f1c,#f3722c)';

function Overlay({ ui, onStart, onResume, onHome }) {
    return (
        <AnimatePresence>
            {ui.phase !== 'play' && (
                <motion.div key={ui.phase} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                    className="absolute inset-0 z-10 flex items-center justify-center p-4 bg-[#04100c]/50 backdrop-blur-[2px]">
                    <motion.div initial={{ scale: 0.92, y: 10 }} animate={{ scale: 1, y: 0 }}
                        className="w-full max-w-[280px] rounded-3xl border border-white/15 bg-gradient-to-b from-white/[0.14] to-white/[0.05] p-5 text-center shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
                        {ui.phase === 'title' && (<>
                            <div className="font-display font-extrabold text-3xl text-white">Lane Racer</div>
                            <div className="text-white/70 text-sm mt-1">Weave through traffic. How far can you go?</div>
                            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-200"><Trophy size={13} /> Best {ui.best}</div>
                            <button type="button" className="btn-primary w-full mt-4" style={{ background: ACCENT_BG }} onClick={onStart}><Play size={18} /> Race</button>
                            <div className="mt-3 text-[11px] text-white/55 leading-relaxed">Swipe or tap left / right to change lanes · hold Turbo to go faster · Keyboard ← → and ↑ / Space</div>
                        </>)}
                        {ui.phase === 'paused' && (<>
                            <div className="font-display font-extrabold text-2xl text-white">Paused</div>
                            <button type="button" className="btn-primary w-full mt-4" style={{ background: ACCENT_BG }} onClick={onResume}><Play size={18} /> Resume</button>
                            <button type="button" className="w-full mt-2 rounded-2xl bg-white/10 border border-white/15 py-3 font-bold text-white/85" onClick={onHome}>Quit</button>
                        </>)}
                        {ui.phase === 'over' && (<>
                            <div className="font-display font-extrabold text-2xl text-white">Race over</div>
                            <div className="mt-2 font-display font-extrabold text-5xl text-white">{ui.score}</div>
                            {ui.newBest
                                ? <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 border border-amber-300/40 px-3 py-1 text-xs font-extrabold text-amber-200"><Trophy size={13} /> New best!</div>
                                : <div className="mt-2 text-sm text-white/60">Best {ui.best}</div>}
                            <button type="button" className="btn-primary w-full mt-4" style={{ background: ACCENT_BG }} onClick={onStart}><RotateCcw size={18} /> Race again</button>
                            <button type="button" className="w-full mt-2 rounded-2xl bg-white/10 border border-white/15 py-3 font-bold text-white/85 inline-flex items-center justify-center gap-2" onClick={onHome}><Home size={16} /> Home</button>
                        </>)}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

const PAD_BTN = 'h-[72px] rounded-2xl flex items-center justify-center bg-gradient-to-b from-white/20 to-white/5 border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_rgba(0,0,0,0.35)] active:translate-y-[2px] transition-transform';

export default function LaneRacer() {
    const navigate = useNavigate();
    const areaRef = useRef(null);
    const canvasRef = useRef(null);
    const gameRef = useRef(null);
    const [size, setSize] = useState(() => fitSize(window.innerWidth - 28, window.innerHeight - 240));
    const [ui, setUi] = useState(() => ({ phase: 'title', score: 0, best: loadBest(), newBest: false, turbo: false }));

    useEffect(() => {
        const el = areaRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(([entry]) => {
            const r = entry.contentRect;
            setSize(fitSize(r.width - 4, r.height - 4));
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
            if (e.repeat) return;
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

    return (
        <div className="h-[100dvh] w-full overflow-hidden flex flex-col select-none text-white bg-[radial-gradient(ellipse_at_top,#145c4f_0%,#0b2f2c_50%,#05110f_100%)]">
            <header className="flex items-center gap-3 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button type="button" onClick={goHome} aria-label="Back" className="p-2.5 rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <ArrowLeft size={20} />
                </button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight">Lane Racer</div>
                    <div className="text-[11px] font-semibold text-white/50 flex items-center gap-1"><Trophy size={11} /> Best {ui.best}</div>
                </div>
                {ui.phase === 'play' && (
                    <button type="button" onClick={() => gameRef.current?.pause()} aria-label="Pause" className="p-2.5 rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                        <Pause size={20} />
                    </button>
                )}
            </header>

            <div ref={areaRef} className="flex-1 min-h-0 flex items-center justify-center px-3">
                <div className="relative rounded-[22px] p-[2px] bg-gradient-to-b from-amber-300/50 via-emerald-300/20 to-cyan-300/30 shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
                    <div className="relative overflow-hidden rounded-[20px]" style={{ width: size.w, height: size.h }}>
                        <canvas ref={canvasRef} className="block" style={{ width: size.w, height: size.h, touchAction: 'none' }}
                            onPointerDown={onCanvasPointer} onPointerMove={onCanvasPointer} onPointerUp={onCanvasPointer} onPointerCancel={onCanvasPointer} />
                        <Overlay ui={ui} onStart={() => gameRef.current?.start()} onResume={() => gameRef.current?.resume()} onHome={goHome} />
                    </div>
                </div>
            </div>

            <div className="shrink-0 grid grid-cols-[1fr_1.15fr_1fr] gap-3 px-3 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
                <HoldButton gameRef={gameRef} action="left" label="Steer left" className={PAD_BTN}>
                    <ChevronLeft size={40} strokeWidth={2.6} />
                </HoldButton>
                <HoldButton gameRef={gameRef} action="turbo" label="Turbo"
                    className={`h-[72px] rounded-2xl flex flex-col items-center justify-center font-display font-extrabold text-sm border transition-transform active:translate-y-[2px] ${ui.turbo
                        ? 'bg-gradient-to-b from-amber-300 to-orange-500 border-amber-200 text-[#3a1600] shadow-[0_0_24px_rgba(255,170,40,0.55)]'
                        : 'bg-gradient-to-b from-amber-400/35 to-orange-600/25 border-amber-300/40 text-amber-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_rgba(0,0,0,0.35)]'}`}>
                    <Zap size={24} fill="currentColor" />
                    TURBO
                </HoldButton>
                <HoldButton gameRef={gameRef} action="right" label="Steer right" className={PAD_BTN}>
                    <ChevronRight size={40} strokeWidth={2.6} />
                </HoldButton>
            </div>
        </div>
    );
}
