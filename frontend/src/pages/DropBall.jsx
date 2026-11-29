import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home, ChevronLeft, ChevronRight, Trophy } from 'lucide-react';
import { playSound, shake } from '../utils/audio';

// ── Drop Ball ─────────────────────────────────────────────────────
// A ball rolls on bars that scroll upward. Fall through the gaps,
// keep clear of the ceiling spikes and the red spiky bars.
const W = 180;
const H = 300;
const BEST_KEY = 'sv_dropball_best';
const R = 7;            // ball radius
const BAR_H = 8;
const CEIL = 22;        // ceiling spikes end here
const GAP_W = 32;
const MAX_LIVES = 5;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const loadBest = () => { try { return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { return 0; } };
const saveBest = (v) => { try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* storage blocked */ } };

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
function drawHeart(ctx, x, y, s, alpha = 1) {
    ctx.globalAlpha = alpha;
    const g = ctx.createLinearGradient(0, y - s, 0, y + s * 0.6);
    g.addColorStop(0, '#ffb3cf'); g.addColorStop(0.5, '#ff4f8b'); g.addColorStop(1, '#c2185b');
    ctx.fillStyle = g; heartPath(ctx, x, y, s); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath(); ctx.ellipse(x - s * 0.42, y - s * 0.42, s * 0.2, s * 0.12, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
}

const solidAt = (bar, x) => x >= 0 && x <= W && !bar.gaps.some(([a, b]) => x > a && x < b);
const solidRange = (bar, a, b) => a >= 0 && b <= W && !bar.gaps.some(([g0, g1]) => g0 < b && g1 > a);

function makeBar(y, score, prevSpiky) {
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
    const spikyChance = score < 20 ? 0 : Math.min(0.32, 0.1 + score / 900);
    const spiky = !prevSpiky && Math.random() < spikyChance;
    const bar = { y, gaps, spiky, item: null };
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

class DropBallGame {
    constructor() {
        this.best = loadBest();
        this.state = 'title';
        this.onUi = null;
        this.keys = { left: false, right: false };
        this.touches = new Map();
        this.t = 0;
        this.overAt = 0;
        this.bokeh = Array.from({ length: 14 }, () => ({
            x: rand(0, W), y: rand(0, H), r: rand(6, 22), s: rand(5, 16), hue: Math.random() < 0.5 ? '255,92,170' : '90,200,255',
        }));
        this.reset();
    }

    reset() {
        this.score = 0; this.bonus = 0; this.dist = 0; this.lives = 3;
        this.parts = []; this.pops = []; this.invuln = 0; this.deadT = 0;
        this.bars = [];
        let prev = false;
        for (let y = 120; y < H + 30; y += 46) {
            const b = makeBar(y, 0, prev); prev = b.spiky; this.bars.push(b);
        }
        const first = this.bars[0];
        first.gaps = [[W - 46, W - 46 + GAP_W]]; first.item = null; first.spiky = false;
        this.ball = { x: W / 2 - 20, y: first.y - R, vy: 0, on: first, rot: 0, alive: true };
    }

    ui(p) { this.onUi?.(p); }
    start() { this.reset(); this.state = 'play'; this.ui({ phase: 'play' }); }
    pause() { if (this.state === 'play') { this.state = 'paused'; this.releaseAll(); this.ui({ phase: 'paused' }); } }
    resume() { if (this.state === 'paused') { this.state = 'play'; this.ui({ phase: 'play' }); } }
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

    get speed() { return Math.min(98, 30 + this.score * 0.11); }
    get spacing() { return Math.max(38, 48 - this.score / 40); }

    fillBars() {
        let last = this.bars[this.bars.length - 1];
        while (!last || last.y < H + 30 - this.spacing) {
            const b = makeBar((last ? last.y : H) + this.spacing, this.score, last?.spiky);
            this.bars.push(b); last = b;
        }
    }

    burst(x, y, n, colors, spd = 70) {
        for (let i = 0; i < n; i++) {
            const a = rand(0, Math.PI * 2), s = rand(spd * 0.3, spd);
            this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 20, life: rand(0.4, 0.9), max: 0.9, r: rand(1, 2.6), c: colors[i % colors.length] });
        }
    }

    loseLife() {
        const b = this.ball;
        this.lives -= 1;
        b.alive = false;
        this.burst(b.x, b.y, 22, ['#ff4d6d', '#ffb347', '#fff4c2']);
        playSound('hit', { shakeScreen: false });
        shake('soft');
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
        this.ball = { x, y: bar ? bar.y - R : 120, vy: 0, on: bar || null, rot: 0, alive: true };
        this.invuln = 1.5;
    }

    gameOver() {
        this.state = 'over';
        this.overAt = this.t;
        const newBest = this.score > this.best;
        if (newBest) { this.best = this.score; saveBest(this.best); }
        playSound('lose');
        this.ui({ phase: 'over', score: this.score, best: this.best, newBest });
    }

    update(dt) {
        this.t += dt;
        for (const k of this.bokeh) { k.y -= k.s * dt; if (k.y < -k.r) { k.y = H + k.r; k.x = rand(0, W); } }
        for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 160 * dt; p.life -= dt; }
        this.parts = this.parts.filter(p => p.life > 0);
        for (const p of this.pops) { p.y -= 22 * dt; p.t -= dt; }
        this.pops = this.pops.filter(p => p.t > 0);

        if (this.state === 'title') {
            for (const b of this.bars) b.y -= 18 * dt;
            this.bars = this.bars.filter(b => b.y > CEIL - 14);
            this.fillBars();
            return;
        }
        if (this.state !== 'play') return;

        const v = this.speed;
        const dy = v * dt;
        for (const b of this.bars) b.y -= dy;
        this.bars = this.bars.filter(b => b.y > CEIL - 14);
        this.fillBars();
        this.dist += dy;
        this.score = Math.floor(this.dist / 12) + this.bonus;
        this.invuln = Math.max(0, this.invuln - dt);

        if (this.deadT > 0) {
            this.deadT -= dt;
            if (this.deadT <= 0) { if (this.lives > 0) this.respawn(); else this.gameOver(); }
            return;
        }

        const b = this.ball;
        let dir = (this.keys.left ? -1 : 0) + (this.keys.right ? 1 : 0);
        for (const s of this.touches.values()) dir += s;
        dir = clamp(dir, -1, 1);
        const nx = clamp(b.x + dir * 118 * dt, R, W - R);
        b.rot += (nx - b.x) / R;
        b.x = nx;

        if (b.on && (!this.bars.includes(b.on) || !solidAt(b.on, b.x))) b.on = null;
        if (b.on) {
            b.y = b.on.y - R; b.vy = 0;
        } else {
            b.vy = Math.min(b.vy + 640 * dt, 235);
            const ny = b.y + b.vy * dt;
            let landed = null;
            for (const bar of this.bars) {
                const s1 = bar.y - R, s0 = s1 + dy;
                if (b.y <= s0 + 0.5 && ny >= s1 && solidAt(bar, b.x)) { landed = bar; break; }
            }
            if (landed) {
                if (landed.spiky && this.invuln <= 0) { b.y = landed.y - R; this.loseLife(); return; }
                if (b.vy > 140) playSound('step', { haptic: false, shakeScreen: false });
                b.on = landed; b.y = landed.y - R; b.vy = 0;
            } else b.y = ny;
        }

        if (b.y - R < CEIL && this.invuln <= 0) { this.loseLife(); return; }
        if (b.y - R > H) { this.loseLife(); return; }

        for (const bar of this.bars) {
            const it = bar.item;
            if (!it || it.taken) continue;
            const iy = bar.y - 9;
            if (Math.hypot(it.x - b.x, iy - b.y) < R + 7) {
                it.taken = true;
                playSound('coin');
                if (it.type === 'heart' && this.lives < MAX_LIVES) {
                    this.lives += 1;
                    this.pops.push({ x: it.x, y: iy, text: '+1 LIFE', t: 0.9, c: '#ff7aa8' });
                    this.burst(it.x, iy, 12, ['#ff7aa8', '#ffd1e3']);
                } else {
                    const pts = it.type === 'heart' ? 25 : 10;
                    this.bonus += pts;
                    this.pops.push({ x: it.x, y: iy, text: `+${pts}`, t: 0.8, c: '#7ff3ff' });
                    this.burst(it.x, iy, 10, ['#7ff3ff', '#ffffff']);
                }
            }
        }
    }

    drawBar(ctx, bar) {
        const y = bar.y;
        const segs = [];
        let x0 = 0;
        for (const [a, b] of bar.gaps) { if (a > x0) segs.push([x0, a]); x0 = b; }
        if (x0 < W) segs.push([x0, W]);
        for (const [a, b] of segs) {
            const w = b - a;
            if (w < 2) continue;
            const gr = ctx.createLinearGradient(0, y, 0, y + BAR_H);
            if (bar.spiky) { gr.addColorStop(0, '#ff9aa2'); gr.addColorStop(0.45, '#ff3d5a'); gr.addColorStop(1, '#9b1239'); }
            else { gr.addColorStop(0, '#9cf8ff'); gr.addColorStop(0.45, '#2bc4f0'); gr.addColorStop(1, '#1459b0'); }
            if (bar.spiky) {
                const sg = ctx.createLinearGradient(0, y - 7, 0, y);
                sg.addColorStop(0, '#ffffff'); sg.addColorStop(1, '#9aa1c4');
                ctx.fillStyle = sg;
                ctx.beginPath();
                for (let x = a + 2; x + 7 <= b - 1; x += 7) { ctx.moveTo(x, y + 1); ctx.lineTo(x + 3.5, y - 7); ctx.lineTo(x + 7, y + 1); }
                ctx.fill();
            }
            ctx.fillStyle = gr; rrect(ctx, a, y, w, BAR_H, 4); ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.55)'; rrect(ctx, a + 3, y + 1.2, Math.max(0, w - 6), 1.6, 1); ctx.fill();
        }
        const it = bar.item;
        if (it && !it.taken) {
            const iy = y - 9 + Math.sin(this.t * 4 + it.x) * 1.5;
            if (it.type === 'heart') drawHeart(ctx, it.x, iy, 7);
            else {
                const gg = ctx.createLinearGradient(it.x - 6, iy - 6, it.x + 6, iy + 6);
                gg.addColorStop(0, '#ffffff'); gg.addColorStop(0.4, '#7ff3ff'); gg.addColorStop(1, '#2a7bff');
                ctx.fillStyle = gg;
                ctx.beginPath(); ctx.moveTo(it.x, iy - 7); ctx.lineTo(it.x + 6, iy); ctx.lineTo(it.x, iy + 7); ctx.lineTo(it.x - 6, iy); ctx.closePath(); ctx.fill();
                ctx.fillStyle = 'rgba(255,255,255,0.8)';
                ctx.beginPath(); ctx.moveTo(it.x, iy - 7); ctx.lineTo(it.x + 2, iy - 1); ctx.lineTo(it.x - 3, iy - 1); ctx.closePath(); ctx.fill();
            }
        }
    }

    drawBall(ctx) {
        const b = this.ball;
        if (!b.alive) return;
        if (this.invuln > 0 && Math.floor(this.t * 8) % 2 === 0) ctx.globalAlpha = 0.35;
        if (b.on) {
            ctx.fillStyle = 'rgba(0,0,0,0.28)';
            ctx.beginPath(); ctx.ellipse(b.x + 1.5, b.on.y + 0.5, R * 0.9, 1.8, 0, 0, Math.PI * 2); ctx.fill();
        }
        const g = ctx.createRadialGradient(b.x - 2.5, b.y - 3, 1, b.x, b.y, R);
        g.addColorStop(0, '#fff4c2'); g.addColorStop(0.28, '#ffb347'); g.addColorStop(0.72, '#ff4d6d'); g.addColorStop(1, '#8a1036');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(b.x, b.y, R, 0, Math.PI * 2); ctx.fill();
        ctx.save();
        ctx.beginPath(); ctx.arc(b.x, b.y, R, 0, Math.PI * 2); ctx.clip();
        ctx.translate(b.x, b.y); ctx.rotate(b.rot);
        ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(-R, -1.2, R * 2, 2.4);
        ctx.fillStyle = 'rgba(120,0,40,0.25)'; ctx.fillRect(-1.2, -R, 2.4, R * 2);
        ctx.restore();
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.beginPath(); ctx.ellipse(b.x - 2.6, b.y - 3.2, 2.2, 1.4, -0.5, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
    }

    draw(ctx) {
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#2b1660'); bg.addColorStop(0.55, '#150c38'); bg.addColorStop(1, '#08061a');
        ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
        for (const k of this.bokeh) {
            ctx.fillStyle = `rgba(${k.hue},0.07)`;
            ctx.beginPath(); ctx.arc(k.x, k.y, k.r, 0, Math.PI * 2); ctx.fill();
        }
        // side rails
        ctx.fillStyle = 'rgba(140,120,255,0.25)';
        ctx.fillRect(0, 0, 1.5, H); ctx.fillRect(W - 1.5, 0, 1.5, H);

        for (const bar of this.bars) this.drawBar(ctx, bar);
        if (this.state !== 'title') this.drawBall(ctx);

        for (const p of this.parts) {
            ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
            ctx.fillStyle = p.c;
            ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;

        // ceiling with spikes
        const mg = ctx.createLinearGradient(0, 0, 0, CEIL - 8);
        mg.addColorStop(0, '#1d1738'); mg.addColorStop(1, '#3f3566');
        ctx.fillStyle = mg; ctx.fillRect(0, 0, W, CEIL - 7);
        const dg = ctx.createLinearGradient(0, CEIL - 8, 0, CEIL + 20);
        dg.addColorStop(0, 'rgba(255,60,100,0.32)'); dg.addColorStop(1, 'rgba(255,60,100,0)');
        ctx.fillStyle = dg; ctx.fillRect(0, CEIL - 8, W, 28);
        const sg = ctx.createLinearGradient(0, CEIL - 8, 0, CEIL);
        sg.addColorStop(0, '#f4f5ff'); sg.addColorStop(1, '#8a90b8');
        ctx.fillStyle = sg;
        ctx.beginPath();
        for (let x = 0; x < W; x += 10) { ctx.moveTo(x, CEIL - 8); ctx.lineTo(x + 5, CEIL); ctx.lineTo(x + 10, CEIL - 8); }
        ctx.fill();

        // HUD
        if (this.state !== 'title') {
            ctx.font = '800 20px Outfit, system-ui, sans-serif';
            ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
            ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillText(String(this.score), 9, CEIL + 25);
            ctx.fillStyle = '#ffffff'; ctx.fillText(String(this.score), 8, CEIL + 24);
            for (let i = 0; i < MAX_LIVES; i++) {
                const x = W - 11 - i * 15;
                if (i < this.lives) drawHeart(ctx, x, CEIL + 15, 6);
                else if (i < 3) drawHeart(ctx, x, CEIL + 15, 6, 0.18);
            }
        }
        ctx.textAlign = 'center';
        for (const p of this.pops) {
            ctx.globalAlpha = clamp(p.t * 2, 0, 1);
            ctx.font = '800 10px Outfit, system-ui, sans-serif';
            ctx.fillStyle = p.c; ctx.fillText(p.text, p.x, p.y);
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

function Overlay({ ui, onStart, onResume, onHome }) {
    return (
        <AnimatePresence>
            {ui.phase !== 'play' && (
                <motion.div key={ui.phase} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                    className="absolute inset-0 z-10 flex items-center justify-center p-4 bg-[#07041a]/55 backdrop-blur-[2px]">
                    <motion.div initial={{ scale: 0.92, y: 10 }} animate={{ scale: 1, y: 0 }}
                        className="w-full max-w-[280px] rounded-3xl border border-white/15 bg-gradient-to-b from-white/[0.12] to-white/[0.04] p-5 text-center shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
                        {ui.phase === 'title' && (<>
                            <div className="mx-auto mb-2 h-14 w-14 rounded-full shadow-[0_8px_24px_rgba(255,77,109,0.55)]"
                                style={{ background: 'radial-gradient(circle at 35% 30%, #fff4c2 0%, #ffb347 25%, #ff4d6d 70%, #8a1036 100%)' }} />
                            <div className="font-display font-extrabold text-3xl text-white">Drop Ball</div>
                            <div className="text-white/65 text-sm mt-1">Roll, drop through the gaps, dodge the spikes.</div>
                            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-200"><Trophy size={13} /> Best {ui.best}</div>
                            <button type="button" className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#ff6b8b,#d6336c)' }} onClick={onStart}><Play size={18} /> Play</button>
                            <div className="mt-3 text-[11px] text-white/50 leading-relaxed">Hold the left / right half of the screen or the arrow buttons · Keyboard ← →</div>
                        </>)}
                        {ui.phase === 'paused' && (<>
                            <div className="font-display font-extrabold text-2xl text-white">Paused</div>
                            <button type="button" className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#ff6b8b,#d6336c)' }} onClick={onResume}><Play size={18} /> Resume</button>
                            <button type="button" className="w-full mt-2 rounded-2xl bg-white/10 border border-white/15 py-3 font-bold text-white/85" onClick={onHome}>Quit</button>
                        </>)}
                        {ui.phase === 'over' && (<>
                            <div className="font-display font-extrabold text-2xl text-white">Game over</div>
                            <div className="mt-2 font-display font-extrabold text-5xl text-white">{ui.score}</div>
                            {ui.newBest
                                ? <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 border border-amber-300/40 px-3 py-1 text-xs font-extrabold text-amber-200"><Trophy size={13} /> New best!</div>
                                : <div className="mt-2 text-sm text-white/60">Best {ui.best}</div>}
                            <button type="button" className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#ff6b8b,#d6336c)' }} onClick={onStart}><RotateCcw size={18} /> Play again</button>
                            <button type="button" className="w-full mt-2 rounded-2xl bg-white/10 border border-white/15 py-3 font-bold text-white/85 inline-flex items-center justify-center gap-2" onClick={onHome}><Home size={16} /> Home</button>
                        </>)}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

export default function DropBall() {
    const navigate = useNavigate();
    const areaRef = useRef(null);
    const canvasRef = useRef(null);
    const gameRef = useRef(null);
    const [size, setSize] = useState(() => fitSize(window.innerWidth - 28, window.innerHeight - 240));
    const [ui, setUi] = useState(() => ({ phase: 'title', score: 0, best: loadBest(), newBest: false }));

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
        if (!gameRef.current) gameRef.current = new DropBallGame();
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
        const map = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Enter: 'start', Space: 'start', KeyP: 'pause', Escape: 'pause' };
        const kd = (e) => {
            const k = map[e.code];
            if (!k) return;
            e.preventDefault();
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

    return (
        <div className="h-[100dvh] w-full overflow-hidden flex flex-col select-none text-white bg-[radial-gradient(ellipse_at_top,#4a2585_0%,#1d1048_50%,#0a0620_100%)]">
            <header className="flex items-center gap-3 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button type="button" onClick={goHome} aria-label="Back" className="p-2.5 rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <ArrowLeft size={20} />
                </button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight">Drop Ball</div>
                    <div className="text-[11px] font-semibold text-white/50 flex items-center gap-1"><Trophy size={11} /> Best {ui.best}</div>
                </div>
                {ui.phase === 'play' && (
                    <button type="button" onClick={() => gameRef.current?.pause()} aria-label="Pause" className="p-2.5 rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                        <Pause size={20} />
                    </button>
                )}
            </header>

            <div ref={areaRef} className="flex-1 min-h-0 flex items-center justify-center px-3">
                <div className="relative rounded-[22px] p-[2px] bg-gradient-to-b from-pink-300/50 via-violet-400/25 to-cyan-300/30 shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
                    <div className="relative overflow-hidden rounded-[20px]" style={{ width: size.w, height: size.h }}>
                        <canvas ref={canvasRef} className="block" style={{ width: size.w, height: size.h, touchAction: 'none' }}
                            onPointerDown={onCanvasPointer} onPointerMove={onCanvasPointer} onPointerUp={onCanvasPointer} onPointerCancel={onCanvasPointer} />
                        <Overlay ui={ui} onStart={() => gameRef.current?.start()} onResume={() => gameRef.current?.resume()} onHome={goHome} />
                    </div>
                </div>
            </div>

            <div className="shrink-0 grid grid-cols-2 gap-3 px-3 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
                <HoldButton gameRef={gameRef} action="left" label="Roll left"
                    className="h-[72px] rounded-2xl flex items-center justify-center bg-gradient-to-b from-white/20 to-white/5 border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_rgba(0,0,0,0.35)] active:translate-y-[2px] active:from-white/10 transition-transform">
                    <ChevronLeft size={40} strokeWidth={2.6} />
                </HoldButton>
                <HoldButton gameRef={gameRef} action="right" label="Roll right"
                    className="h-[72px] rounded-2xl flex items-center justify-center bg-gradient-to-b from-white/20 to-white/5 border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_18px_rgba(0,0,0,0.35)] active:translate-y-[2px] active:from-white/10 transition-transform">
                    <ChevronRight size={40} strokeWidth={2.6} />
                </HoldButton>
            </div>
        </div>
    );
}
