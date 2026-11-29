import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, Home, Trophy, Crosshair, Rocket } from 'lucide-react';
import { playSound, shake } from '../utils/audio';

// ── Space Raid ────────────────────────────────────────────────────
// Side-scrolling shooter: waves, power-ups and a boss every third level.
const W = 240;
const H = 250;
const HUD = 18;
const BEST_KEY = 'sv_spaceraid_best';
const MAX_LIVES = 5;

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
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

class SpaceRaidGame {
    constructor() {
        this.best = loadBest();
        this.state = 'title';
        this.onUi = null;
        this.keys = { up: false, down: false, left: false, right: false, fire: false };
        this.stick = { x: 0, y: 0 };
        this.t = 0;
        this.overAt = 0;
        this.stars = Array.from({ length: 70 }, (_, i) => ({ x: rand(0, W), y: rand(0, H), l: i % 3 }));
        this.reset();
    }

    reset() {
        this.score = 0; this.lives = 3; this.level = 1; this.bossNo = 0;
        this.ship = { x: 40, y: (H + HUD) / 2 };
        this.bullets = []; this.ebullets = []; this.missiles = []; this.enemies = []; this.powers = [];
        this.parts = []; this.rings = []; this.pops = [];
        this.boss = null; this.bossDone = false;
        this.fireT = 0; this.double = 0; this.shield = 0; this.missilesLeft = 2;
        this.invuln = 0; this.deadT = 0;
        this.waveId = 0; this.wave = null; this.wavesLeft = this.wavesFor(1); this.waveTimer = 0;
        this.banner = { text: 'LEVEL 1', sub: 'Get ready', t: 1.8 };
    }

    wavesFor(level) { return Math.min(4 + level, 10); }
    ui(p) { this.onUi?.(p); }
    start() { this.reset(); this.state = 'play'; this.ui({ phase: 'play', missiles: this.missilesLeft }); }
    pause() { if (this.state === 'play') { this.state = 'paused'; this.releaseAll(); this.ui({ phase: 'paused' }); } }
    resume() { if (this.state === 'paused') { this.state = 'play'; this.ui({ phase: 'play' }); } }
    releaseAll() { for (const k of Object.keys(this.keys)) this.keys[k] = false; this.stick = { x: 0, y: 0 }; }
    setStick(x, y) { this.stick = { x, y }; }

    key(name, down) {
        if (name in this.keys) {
            this.keys[name] = down;
            if (name === 'fire' && down && this.state === 'play') this.fireT = Math.min(this.fireT, 0);
            return;
        }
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
        return { kind, x, y, baseY: y, hp, hw: d.hw, hh: d.hh, score: d.score, color: d.color, t: 0, phase: 0, amp: 0, flash: 0, fireT: rand(1.2, 2.6), speed: 52 + this.level * 5, wave: this.waveId, stay: 0 };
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
        this.boss = { x: W + 50, y: (H + HUD) / 2, hw: 30, hh: 24, hp, maxHp: hp, t: 0, fireT: 2.2, pat: 0, flash: 0, no: this.bossNo };
        this.banner = { text: 'WARNING', sub: 'Boss approaching', t: 1.6 };
        playSound('boost');
        this.ui({ boss: true });
    }

    levelUp() {
        this.level += 1;
        this.score += 100 * (this.level - 1);
        this.wavesLeft = this.wavesFor(this.level);
        this.bossDone = false;
        this.waveTimer = 0;
        this.banner = { text: `LEVEL ${this.level}`, sub: this.level % 3 === 0 ? 'Boss ahead' : `+${100 * (this.level - 1)} bonus`, t: 1.8 };
        playSound('turn');
    }

    // ── combat ──
    shoot() {
        const s = this.ship;
        if (this.double > 0) {
            this.bullets.push({ x: s.x + 10, y: s.y - 4 }, { x: s.x + 10, y: s.y + 4 });
        } else this.bullets.push({ x: s.x + 12, y: s.y });
        playSound('shoot', { haptic: false, shakeScreen: false });
    }

    fireMissile() {
        if (this.state !== 'play' || this.deadT > 0 || this.missilesLeft <= 0) return;
        this.missilesLeft -= 1;
        this.missiles.push({ x: this.ship.x + 4, y: this.ship.y + 5, a: 0, life: 3 });
        playSound('boost');
        this.ui({ missiles: this.missilesLeft });
    }

    aimed(x, y, speed, spread = 0) {
        const a = Math.atan2(this.ship.y - y, this.ship.x - x) + spread;
        this.ebullets.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed });
    }

    burst(x, y, n, colors, spd = 90, r = 2.2) {
        for (let i = 0; i < n; i++) {
            const a = rand(0, Math.PI * 2), s = rand(spd * 0.25, spd);
            this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.3, 0.8), max: 0.8, r: rand(r * 0.5, r), c: colors[i % colors.length] });
        }
    }

    dropPower(x, y) {
        const r = Math.random();
        let type = r < 0.34 ? 'D' : r < 0.64 ? 'M' : r < 0.88 ? 'S' : 'L';
        if (type === 'L' && this.lives >= MAX_LIVES) type = 'D';
        this.powers.push({ x, y, baseY: y, type, t: 0 });
    }

    killEnemy(e) {
        e.dead = true;
        this.score += e.score;
        this.burst(e.x, e.y, 14, [e.color, '#ffffff', '#ffd166']);
        this.rings.push({ x: e.x, y: e.y, r: 2, max: 16, t: 0.3, c: e.color });
        this.pops.push({ x: e.x, y: e.y - 6, text: `+${e.score}`, t: 0.6 });
        playSound('explode', { haptic: false, shakeScreen: false });
        if (this.wave && e.wave === this.wave.id) {
            this.wave.killed += 1;
            if (this.wave.killed === this.wave.total) { this.dropPower(e.x, e.y); return; }
        }
        if (Math.random() < 0.07) this.dropPower(e.x, e.y);
    }

    hitEnemy(e, dmg) {
        e.hp -= dmg; e.flash = 0.08;
        if (e.hp <= 0) this.killEnemy(e);
    }

    hitBoss(dmg) {
        const b = this.boss;
        b.hp -= dmg; b.flash = 0.06;
        if (b.hp <= 0) {
            this.boss = null; this.bossDone = true; this.ebullets = [];
            const bonus = 500 * b.no;
            this.score += bonus;
            for (let i = 0; i < 6; i++) this.rings.push({ x: b.x + rand(-20, 20), y: b.y + rand(-16, 16), r: 2, max: rand(18, 40), t: 0.5 + i * 0.08, c: i % 2 ? '#ffd166' : '#c58bff' });
            this.burst(b.x, b.y, 70, ['#ffffff', '#ffd166', '#ff6b6b', '#c58bff'], 160, 3.5);
            playSound('win');
            this.banner = { text: 'BOSS DOWN', sub: `+${bonus}`, t: 2.2 };
            this.ui({ boss: false });
        }
    }

    die() {
        const s = this.ship;
        this.lives -= 1;
        this.deadT = 1.3;
        this.double = 0; this.shield = 0;
        this.burst(s.x, s.y, 36, ['#5ef2ff', '#ffffff', '#ffd166', '#ff6b6b'], 130, 3);
        this.rings.push({ x: s.x, y: s.y, r: 2, max: 28, t: 0.5, c: '#5ef2ff' });
        playSound('hit', { shakeScreen: false });
        playSound('explode', { haptic: false, shakeScreen: false });
        shake('soft');
    }

    respawn() {
        this.ship = { x: 40, y: (H + HUD) / 2 };
        this.invuln = 2.2;
        this.ebullets = [];
    }

    gameOver() {
        this.state = 'over';
        this.overAt = this.t;
        const newBest = this.score > this.best;
        if (newBest) { this.best = this.score; saveBest(this.best); }
        playSound('lose');
        this.ui({ phase: 'over', score: this.score, best: this.best, newBest, boss: false });
    }

    // ── update ──
    updateEnemy(e, dt) {
        e.t += dt; e.flash -= dt;
        const s = this.ship;
        if (e.kind === 'drone') { e.x -= e.speed * dt; e.y = e.baseY + Math.sin(e.t * 2 + e.phase) * 4; }
        else if (e.kind === 'wave') { e.x -= e.speed * 0.9 * dt; e.y = e.baseY + Math.sin(e.t * 2.4 + e.phase) * e.amp; }
        else if (e.kind === 'diver') {
            e.x -= e.speed * 1.35 * dt;
            if (e.x < W * 0.78 && this.deadT <= 0) e.y += clamp(s.y - e.y, -1, 1) * 52 * dt;
        } else if (e.kind === 'shooter') {
            if (e.stay < 5) {
                if (e.x > e.stopX) e.x -= e.speed * dt; else e.stay += dt;
                e.y = e.baseY + Math.sin(e.t * 1.3) * 10;
                e.fireT -= dt;
                if (e.fireT <= 0 && e.x < W - 8 && this.deadT <= 0) { this.aimed(e.x - 10, e.y, 85 + this.level * 3); e.fireT = Math.max(0.8, 1.7 - this.level * 0.08); }
            } else e.x -= e.speed * 1.7 * dt;
        }
        if (e.kind !== 'shooter' && this.level >= 2 && e.x < W - 10 && e.x > s.x + 30 && this.deadT <= 0
            && Math.random() < dt * 0.22 * Math.min(1, (this.level - 1) / 3)) this.aimed(e.x - 6, e.y, 80);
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
                this.ebullets.push({ x: b.x - 26, y: b.y, vx: Math.cos(a) * 80, vy: Math.sin(a) * 80 });
            }
        } else if (pat === 1) {
            for (const dy of [-16, 16]) for (const sp of [-0.12, 0, 0.12]) this.aimed(b.x - 24, b.y + dy, 95, sp);
        } else {
            for (const dy of [-20, 20]) { const e = this.mk('drone', b.x - 22, b.y + dy); e.wave = -1; e.speed = 70; this.enemies.push(e); }
        }
        b.pat += 1;
        b.fireT = Math.max(0.75, 1.5 - b.no * 0.15);
    }

    update(dt) {
        this.t += dt;
        const starSp = [10, 26, 55];
        for (const st of this.stars) { st.x -= starSp[st.l] * dt; if (st.x < 0) { st.x += W; st.y = rand(0, H); } }
        for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.97; p.vy *= 0.97; p.life -= dt; }
        this.parts = this.parts.filter(p => p.life > 0);
        for (const r of this.rings) { r.t -= dt; r.r += (r.max - r.r) * Math.min(1, dt * 9); }
        this.rings = this.rings.filter(r => r.t > 0);
        for (const p of this.pops) { p.y -= 20 * dt; p.t -= dt; }
        this.pops = this.pops.filter(p => p.t > 0);
        if (this.state === 'title') { this.ship.y = (H + HUD) / 2 + Math.sin(this.t * 1.6) * 14; this.ship.x = 60; return; }
        if (this.state !== 'play') return;

        this.banner.t -= dt;
        this.invuln = Math.max(0, this.invuln - dt);
        this.shield = Math.max(0, this.shield - dt);
        this.double = Math.max(0, this.double - dt);

        const s = this.ship;
        if (this.deadT > 0) {
            this.deadT -= dt;
            if (this.deadT <= 0) { if (this.lives > 0) this.respawn(); else { this.gameOver(); return; } }
        } else {
            let mx = this.stick.x + (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
            let my = this.stick.y + (this.keys.down ? 1 : 0) - (this.keys.up ? 1 : 0);
            const len = Math.hypot(mx, my);
            if (len > 1) { mx /= len; my /= len; }
            s.x = clamp(s.x + mx * 118 * dt, 14, W - 16);
            s.y = clamp(s.y + my * 118 * dt, HUD + 10, H - 10);
            this.fireT -= dt;
            if (this.keys.fire && this.fireT <= 0) { this.shoot(); this.fireT = 0.15; }
            if (Math.random() < 0.6) this.parts.push({ x: s.x - 11, y: s.y + rand(-1.5, 1.5), vx: rand(-60, -30), vy: rand(-5, 5), life: 0.25, max: 0.25, r: rand(0.8, 1.6), c: Math.random() < 0.5 ? '#5ef2ff' : '#ffffff' });
        }

        for (const b of this.bullets) b.x += 320 * dt;
        this.bullets = this.bullets.filter(b => b.x < W + 10 && !b.dead);
        for (const e of this.ebullets) { e.x += e.vx * dt; e.y += e.vy * dt; }
        this.ebullets = this.ebullets.filter(e => !e.dead && e.x > -6 && e.x < W + 6 && e.y > HUD - 4 && e.y < H + 6);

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
        this.missiles = this.missiles.filter(m => !m.dead && m.life > 0 && m.x > -10 && m.x < W + 10 && m.y > HUD && m.y < H + 10);

        for (const e of this.enemies) this.updateEnemy(e, dt);
        this.enemies = this.enemies.filter(e => !e.dead && e.x > -30);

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
        this.powers = this.powers.filter(p => !p.taken && p.x > -10);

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
            if (hit) { m.dead = true; this.burst(m.x, m.y, 10, ['#ffb36b', '#ffffff']); this.rings.push({ x: m.x, y: m.y, r: 2, max: 14, t: 0.25, c: '#ffb36b' }); }
        }

        if (this.deadT <= 0) {
            for (const p of this.powers) {
                if (Math.hypot(p.x - s.x, p.y - s.y) < 13) {
                    p.taken = true;
                    playSound('coin');
                    if (p.type === 'D') this.double = 15;
                    else if (p.type === 'M') { this.missilesLeft = Math.min(9, this.missilesLeft + 3); this.ui({ missiles: this.missilesLeft }); }
                    else if (p.type === 'S') this.shield = 8;
                    else if (p.type === 'L') this.lives = Math.min(MAX_LIVES, this.lives + 1);
                    this.pops.push({ x: p.x, y: p.y - 8, text: POWER[p.type].label.toUpperCase(), t: 0.9 });
                    this.burst(p.x, p.y, 12, [POWER[p.type].color, '#ffffff']);
                }
            }
            const safe = this.invuln > 0;
            const shielded = this.shield > 0;
            let died = false;
            for (const b of this.ebullets) {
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
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x, y);
        const fl = 7 + Math.sin(this.t * 40) * 2;
        ctx.globalCompositeOperation = 'lighter';
        const fg = ctx.createLinearGradient(-9, 0, -9 - fl, 0);
        fg.addColorStop(0, '#ffffff'); fg.addColorStop(0.4, '#5ef2ff'); fg.addColorStop(1, 'rgba(94,242,255,0)');
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.moveTo(-9, -3); ctx.lineTo(-9 - fl, 0); ctx.lineTo(-9, 3); ctx.closePath(); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        const wg = ctx.createLinearGradient(0, -9, 0, 9);
        wg.addColorStop(0, '#b7c3ff'); wg.addColorStop(0.5, '#5266e8'); wg.addColorStop(1, '#2a3596');
        ctx.fillStyle = wg;
        ctx.beginPath(); ctx.moveTo(-11, -9); ctx.lineTo(3, -3); ctx.lineTo(3, 3); ctx.lineTo(-11, 9); ctx.lineTo(-7, 0); ctx.closePath(); ctx.fill();
        const hg = ctx.createLinearGradient(0, -5, 0, 5);
        hg.addColorStop(0, '#f2fbff'); hg.addColorStop(0.5, '#7fd8ff'); hg.addColorStop(1, '#1f6fd6');
        ctx.fillStyle = hg;
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(4, -4.5); ctx.lineTo(-10, -4); ctx.lineTo(-12, 0); ctx.lineTo(-10, 4); ctx.lineTo(4, 4.5); ctx.closePath(); ctx.fill();
        const cg = ctx.createRadialGradient(4, -1.5, 0.5, 3, -1, 5);
        cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.5, '#7af0ff'); cg.addColorStop(1, '#0b5f9e');
        ctx.fillStyle = cg; ctx.beginPath(); ctx.ellipse(3, -1, 4.5, 2.2, 0, 0, 6.29); ctx.fill();
        ctx.fillStyle = '#ff4d8d'; ctx.fillRect(-8, -1, 6, 2);
        ctx.restore();
    }

    drawEnemy(ctx, e) {
        ctx.save();
        ctx.translate(e.x, e.y);
        const c = e.color;
        if (e.kind === 'drone') {
            const g = ctx.createLinearGradient(0, -6, 0, 6);
            g.addColorStop(0, '#ffd1df'); g.addColorStop(0.5, c); g.addColorStop(1, '#8a1840');
            ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 1, 9, 4.2, 0, 0, 6.29); ctx.fill();
            ctx.fillStyle = 'rgba(180,240,255,0.9)'; ctx.beginPath(); ctx.ellipse(-1, -2, 4.5, 3.5, 0, Math.PI, 0); ctx.fill();
            ctx.fillStyle = '#fff7a8';
            for (const lx of [-5, 0, 5]) { ctx.beginPath(); ctx.arc(lx, 2, 0.9, 0, 6.29); ctx.fill(); }
        } else if (e.kind === 'wave') {
            const flap = Math.sin(e.t * 10) * 3;
            ctx.fillStyle = c;
            ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(7, -7 - flap); ctx.lineTo(5, 0); ctx.lineTo(7, 7 + flap); ctx.closePath(); ctx.fill();
            const g = ctx.createRadialGradient(-2, -2, 0.5, 0, 0, 6);
            g.addColorStop(0, '#fff1c9'); g.addColorStop(0.6, c); g.addColorStop(1, '#a5520c');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(-1, 0, 5.5, 0, 6.29); ctx.fill();
            ctx.fillStyle = '#2a0f00'; ctx.beginPath(); ctx.arc(-3.5, -1.5, 1.1, 0, 6.29); ctx.fill();
        } else if (e.kind === 'diver') {
            const g = ctx.createLinearGradient(0, -6, 0, 6);
            g.addColorStop(0, '#d8ffe5'); g.addColorStop(0.5, c); g.addColorStop(1, '#14703a');
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(7, -7); ctx.lineTo(3, 0); ctx.lineTo(7, 7); ctx.closePath(); ctx.fill();
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = 'rgba(160,255,190,0.8)'; ctx.beginPath(); ctx.arc(4, 0, 2, 0, 6.29); ctx.fill();
        } else {
            const g = ctx.createLinearGradient(0, -10, 0, 10);
            g.addColorStop(0, '#e6dbff'); g.addColorStop(0.5, c); g.addColorStop(1, '#4b2a8f');
            ctx.fillStyle = '#5b4a85'; rrect(ctx, -15, -2, 8, 4, 1.5); ctx.fill();
            ctx.fillStyle = g; rrect(ctx, -9, -9, 19, 18, 7); ctx.fill();
            const pulse = 0.6 + Math.sin(e.t * 6) * 0.3;
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = `rgba(255,80,110,${pulse})`; ctx.beginPath(); ctx.arc(0, 0, 3.6, 0, 6.29); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
        if (e.flash > 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            ctx.beginPath(); ctx.ellipse(0, 0, e.hw, e.hh + 1, 0, 0, 6.29); ctx.fill();
        }
        ctx.restore();
    }

    drawBoss(ctx) {
        const b = this.boss;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.fillStyle = '#4a3a78';
        rrect(ctx, -38, -19, 16, 6, 2); ctx.fill();
        rrect(ctx, -38, 13, 16, 6, 2); ctx.fill();
        ctx.fillStyle = '#7b62c4';
        ctx.beginPath(); ctx.moveTo(10, -18); ctx.lineTo(30, -30); ctx.lineTo(22, -10); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(10, 18); ctx.lineTo(30, 30); ctx.lineTo(22, 10); ctx.closePath(); ctx.fill();
        const g = ctx.createRadialGradient(-8, -10, 3, 0, 0, 32);
        g.addColorStop(0, '#f1e6ff'); g.addColorStop(0.35, '#b088ff'); g.addColorStop(0.8, '#5a35b8'); g.addColorStop(1, '#2a165e');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 30, 24, 0, 0, 6.29); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(0, 0, 22, 17, 0, 0, 6.29); ctx.stroke();
        const look = clamp((this.ship.y - b.y) / 30, -1, 1) * 3;
        const eg = ctx.createRadialGradient(-8, look, 1, -8, look, 9);
        eg.addColorStop(0, '#ffffff'); eg.addColorStop(0.35, '#ff8fa3'); eg.addColorStop(1, '#a1123a');
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,60,110,0.35)'; ctx.beginPath(); ctx.arc(-8, 0, 12, 0, 6.29); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(-8, 0, 8, 0, 6.29); ctx.fill();
        ctx.fillStyle = '#1a0010'; ctx.beginPath(); ctx.arc(-11, look, 2.4, 0, 6.29); ctx.fill();
        if (b.flash > 0) { ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.ellipse(0, 0, 30, 24, 0, 0, 6.29); ctx.fill(); }
        ctx.restore();
    }

    drawPower(ctx, p) {
        const def = POWER[p.type];
        const pulse = 1 + Math.sin(p.t * 6) * 0.12;
        ctx.strokeStyle = def.color; ctx.globalAlpha = 0.5; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, 9 * pulse, 0, 6.29); ctx.stroke();
        ctx.globalAlpha = 1;
        const g = ctx.createRadialGradient(p.x - 2, p.y - 2, 0.5, p.x, p.y, 7);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, def.color); g.addColorStop(1, 'rgba(20,20,60,0.95)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, 6.29); ctx.fill();
        if (p.type === 'L') { ctx.fillStyle = '#ffffff'; heartPath(ctx, p.x, p.y + 0.5, 4); ctx.fill(); }
        else {
            ctx.fillStyle = '#ffffff'; ctx.font = '900 8px Outfit, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(p.type, p.x, p.y + 0.5);
            ctx.textBaseline = 'alphabetic';
        }
    }

    draw(ctx) {
        const bg = ctx.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, '#0d1545'); bg.addColorStop(0.6, '#070b26'); bg.addColorStop(1, '#03040f');
        ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
        const nx = W - ((this.t * 4) % (W + 160)) + 80;
        const ng = ctx.createRadialGradient(nx, 90, 4, nx, 90, 90);
        ng.addColorStop(0, 'rgba(150,80,255,0.22)'); ng.addColorStop(1, 'rgba(150,80,255,0)');
        ctx.fillStyle = ng; ctx.fillRect(0, 0, W, H);
        const px = W + 40 - ((this.t * 6) % (W + 120));
        const pg = ctx.createRadialGradient(px - 6, 190, 2, px, 196, 20);
        pg.addColorStop(0, '#ffcf9e'); pg.addColorStop(0.6, '#d9673b'); pg.addColorStop(1, '#5a1d14');
        ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(px, 196, 18, 0, 6.29); ctx.fill();
        ctx.strokeStyle = 'rgba(255,220,180,0.35)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(px, 196, 30, 6, -0.3, 0, 6.29); ctx.stroke();
        const sizes = [0.6, 0.9, 1.4], alphas = [0.35, 0.6, 0.95];
        for (const st of this.stars) {
            ctx.fillStyle = `rgba(255,255,255,${alphas[st.l]})`;
            ctx.fillRect(st.x, st.y, sizes[st.l] * (st.l === 2 ? 2.2 : 1), sizes[st.l]);
        }

        for (const p of this.powers) this.drawPower(ctx, p);
        for (const e of this.enemies) this.drawEnemy(ctx, e);
        if (this.boss) this.drawBoss(ctx);

        ctx.globalCompositeOperation = 'lighter';
        for (const b of this.bullets) {
            ctx.fillStyle = 'rgba(94,242,255,0.35)'; rrect(ctx, b.x - 6, b.y - 2.5, 12, 5, 2.5); ctx.fill();
            ctx.fillStyle = '#e9fdff'; rrect(ctx, b.x - 4, b.y - 1, 8, 2, 1); ctx.fill();
        }
        for (const e of this.ebullets) {
            const g = ctx.createRadialGradient(e.x, e.y, 0.5, e.x, e.y, 5);
            g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, '#ffa53b'); g.addColorStop(1, 'rgba(255,90,40,0)');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(e.x, e.y, 5, 0, 6.29); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
        for (const m of this.missiles) {
            ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.a);
            ctx.fillStyle = '#e8ecf5'; rrect(ctx, -4, -1.6, 8, 3.2, 1.5); ctx.fill();
            ctx.fillStyle = '#ff6b3d'; ctx.beginPath(); ctx.moveTo(4, -1.6); ctx.lineTo(7, 0); ctx.lineTo(4, 1.6); ctx.closePath(); ctx.fill();
            ctx.restore();
        }

        if (this.state === 'title' || (this.state !== 'over' && this.deadT <= 0)) {
            const s = this.ship;
            const blink = this.invuln > 0 && Math.floor(this.t * 8) % 2 === 0;
            this.drawShip(ctx, s.x, s.y, blink ? 0.35 : 1);
            if (this.shield > 0) {
                const a = this.shield < 2 ? 0.25 + 0.25 * Math.sin(this.t * 10) : 0.5;
                const sg = ctx.createRadialGradient(s.x, s.y, 8, s.x, s.y, 17);
                sg.addColorStop(0, 'rgba(93,252,210,0)'); sg.addColorStop(1, `rgba(93,252,210,${a * 0.5})`);
                ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(s.x, s.y, 17, 0, 6.29); ctx.fill();
                ctx.strokeStyle = `rgba(160,255,230,${a + 0.2})`; ctx.lineWidth = 1.2;
                ctx.beginPath(); ctx.arc(s.x, s.y, 16, this.t * 3, this.t * 3 + 5); ctx.stroke();
            }
        }

        ctx.globalCompositeOperation = 'lighter';
        for (const p of this.parts) {
            ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
            ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill();
        }
        for (const r of this.rings) {
            ctx.globalAlpha = clamp(r.t * 2.5, 0, 1);
            ctx.strokeStyle = r.c; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 6.29); ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;

        ctx.textAlign = 'center';
        ctx.font = '800 8px Outfit, system-ui, sans-serif';
        for (const p of this.pops) { ctx.globalAlpha = clamp(p.t * 2.5, 0, 1); ctx.fillStyle = '#fff3b0'; ctx.fillText(p.text, p.x, p.y); }
        ctx.globalAlpha = 1;

        if (this.state === 'title') return;

        // HUD
        const hg = ctx.createLinearGradient(0, 0, 0, HUD);
        hg.addColorStop(0, 'rgba(0,0,0,0.6)'); hg.addColorStop(1, 'rgba(0,0,0,0.15)');
        ctx.fillStyle = hg; ctx.fillRect(0, 0, W, HUD);
        ctx.fillStyle = 'rgba(120,160,255,0.35)'; ctx.fillRect(0, HUD, W, 0.6);
        ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = '800 11px Outfit, system-ui, sans-serif';
        ctx.fillText(String(this.score).padStart(6, '0'), 6, 13);
        ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(190,210,255,0.85)'; ctx.font = '800 9px Outfit, system-ui, sans-serif';
        ctx.fillText(`LV ${this.level}`, W / 2 - 18, 12.5);
        // missiles
        ctx.fillStyle = '#ffb36b'; ctx.textAlign = 'left';
        ctx.fillText(`M×${this.missilesLeft}`, W / 2 + 4, 12.5);
        // lives
        for (let i = 0; i < this.lives; i++) {
            const x = W - 10 - i * 12;
            ctx.fillStyle = '#7fd8ff';
            ctx.beginPath(); ctx.moveTo(x + 5, 9); ctx.lineTo(x - 4, 4.5); ctx.lineTo(x - 2, 9); ctx.lineTo(x - 4, 13.5); ctx.closePath(); ctx.fill();
        }
        // power timers
        let ty = HUD + 4;
        for (const [k, v, max] of [['D', this.double, 15], ['S', this.shield, 8]]) {
            if (v <= 0) continue;
            ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(6, ty, 30, 2.5);
            ctx.fillStyle = POWER[k].color; ctx.fillRect(6, ty, 30 * (v / max), 2.5);
            ty += 5;
        }
        if (this.boss) {
            const b = this.boss;
            ctx.fillStyle = 'rgba(255,255,255,0.15)'; rrect(ctx, 50, HUD + 3, W - 100, 4, 2); ctx.fill();
            const bgd = ctx.createLinearGradient(50, 0, W - 50, 0);
            bgd.addColorStop(0, '#ff4d6d'); bgd.addColorStop(1, '#c58bff');
            ctx.fillStyle = bgd; rrect(ctx, 50, HUD + 3, Math.max(0, (W - 100) * (b.hp / b.maxHp)), 4, 2); ctx.fill();
        }
        if (this.banner.t > 0 && this.state === 'play') {
            const a = clamp(Math.min(this.banner.t * 3, 1), 0, 1);
            ctx.globalAlpha = a;
            ctx.textAlign = 'center';
            ctx.shadowColor = this.banner.text === 'WARNING' ? '#ff4d6d' : '#5ef2ff'; ctx.shadowBlur = 12;
            ctx.fillStyle = '#ffffff'; ctx.font = '900 24px Outfit, system-ui, sans-serif';
            ctx.fillText(this.banner.text, W / 2, H / 2);
            ctx.shadowBlur = 0;
            ctx.fillStyle = 'rgba(220,230,255,0.85)'; ctx.font = '700 10px Outfit, system-ui, sans-serif';
            ctx.fillText(this.banner.sub, W / 2, H / 2 + 16);
            ctx.globalAlpha = 1;
        }
    }
}

// ── UI pieces ─────────────────────────────────────────────────────
function fitSize(avW, avH) {
    const w = Math.max(200, Math.min(avW, avH * W / H, 560));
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

function Joystick({ gameRef, size = 124 }) {
    const knobRef = useRef(null);
    const idRef = useRef(null);
    const travel = size / 2 - 28;
    const move = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        let dx = (e.clientX - (r.left + r.width / 2)) / travel;
        let dy = (e.clientY - (r.top + r.height / 2)) / travel;
        const len = Math.hypot(dx, dy);
        if (len > 1) { dx /= len; dy /= len; }
        if (knobRef.current) knobRef.current.style.transform = `translate(${dx * travel}px, ${dy * travel}px)`;
        const dead = Math.hypot(dx, dy) < 0.15;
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
        if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)';
        gameRef.current?.setStick(0, 0);
    };
    return (
        <div role="presentation" onPointerDown={down} onPointerMove={onMove} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
            onContextMenu={(e) => e.preventDefault()}
            className="relative shrink-0 rounded-full border border-white/20 bg-[radial-gradient(circle_at_50%_40%,rgba(255,255,255,0.14),rgba(255,255,255,0.03)_70%)] shadow-[inset_0_2px_10px_rgba(0,0,0,0.5),0_8px_20px_rgba(0,0,0,0.35)]"
            style={{ width: size, height: size, touchAction: 'none' }}>
            <div className="absolute inset-3 rounded-full border border-dashed border-white/10 pointer-events-none" />
            <div ref={knobRef} className="absolute rounded-full pointer-events-none bg-[radial-gradient(circle_at_35%_30%,#e6fbff,#5ec8ff_45%,#2350c8)] shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_-3px_6px_rgba(0,0,0,0.25)]"
                style={{ width: 56, height: 56, left: size / 2 - 28, top: size / 2 - 28, transition: 'transform 60ms linear' }} />
        </div>
    );
}

const ACCENT_BG = 'linear-gradient(135deg,#3dd9ff,#3a63ff)';

function Overlay({ ui, onStart, onResume, onHome }) {
    return (
        <AnimatePresence>
            {ui.phase !== 'play' && (
                <motion.div key={ui.phase} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
                    className="absolute inset-0 z-10 flex items-center justify-center p-3 bg-[#02040f]/45 backdrop-blur-[2px]">
                    <motion.div initial={{ scale: 0.92, y: 10 }} animate={{ scale: 1, y: 0 }}
                        className="w-full max-w-[290px] rounded-3xl border border-white/15 bg-gradient-to-b from-white/[0.13] to-white/[0.04] px-5 py-4 text-center shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
                        {ui.phase === 'title' && (<>
                            <div className="font-display font-extrabold text-3xl text-white">Space Raid</div>
                            <div className="text-white/70 text-sm mt-1">Blast the waves. Beat the bosses.</div>
                            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-amber-200"><Trophy size={13} /> Best {ui.best}</div>
                            <button type="button" className="btn-primary w-full mt-3" style={{ background: ACCENT_BG }} onClick={onStart}><Play size={18} /> Launch</button>
                            <div className="mt-2 text-[11px] text-white/55 leading-relaxed">Joystick to fly · hold Fire · Missile homes in · Keyboard arrows, Space, X</div>
                        </>)}
                        {ui.phase === 'paused' && (<>
                            <div className="font-display font-extrabold text-2xl text-white">Paused</div>
                            <button type="button" className="btn-primary w-full mt-4" style={{ background: ACCENT_BG }} onClick={onResume}><Play size={18} /> Resume</button>
                            <button type="button" className="w-full mt-2 rounded-2xl bg-white/10 border border-white/15 py-3 font-bold text-white/85" onClick={onHome}>Quit</button>
                        </>)}
                        {ui.phase === 'over' && (<>
                            <div className="font-display font-extrabold text-2xl text-white">Mission over</div>
                            <div className="mt-1 font-display font-extrabold text-5xl text-white">{ui.score}</div>
                            {ui.newBest
                                ? <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 border border-amber-300/40 px-3 py-1 text-xs font-extrabold text-amber-200"><Trophy size={13} /> New best!</div>
                                : <div className="mt-2 text-sm text-white/60">Best {ui.best}</div>}
                            <button type="button" className="btn-primary w-full mt-3" style={{ background: ACCENT_BG }} onClick={onStart}><RotateCcw size={18} /> Fly again</button>
                            <button type="button" className="w-full mt-2 rounded-2xl bg-white/10 border border-white/15 py-3 font-bold text-white/85 inline-flex items-center justify-center gap-2" onClick={onHome}><Home size={16} /> Home</button>
                        </>)}
                    </motion.div>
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
    const [size, setSize] = useState(() => fitSize(window.innerWidth - 28, window.innerHeight - 260));
    const [ui, setUi] = useState(() => ({ phase: 'title', score: 0, best: loadBest(), newBest: false, missiles: 2 }));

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
        if (!gameRef.current) gameRef.current = new SpaceRaidGame();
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
            ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
            Space: 'fire', KeyJ: 'fire', KeyX: 'missile', KeyM: 'missile', KeyK: 'missile', Enter: 'start', KeyP: 'pause', Escape: 'pause',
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

    const goHome = () => navigate('/');

    return (
        <div className="h-[100dvh] w-full overflow-hidden flex flex-col select-none text-white bg-[radial-gradient(ellipse_at_top,#23307a_0%,#0c1236_50%,#04060f_100%)]">
            <header className="flex items-center gap-3 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2 shrink-0">
                <button type="button" onClick={goHome} aria-label="Back" className="p-2.5 rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                    <ArrowLeft size={20} />
                </button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight">Space Raid</div>
                    <div className="text-[11px] font-semibold text-white/50 flex items-center gap-1"><Trophy size={11} /> Best {ui.best}</div>
                </div>
                {ui.phase === 'play' && (
                    <button type="button" onClick={() => gameRef.current?.pause()} aria-label="Pause" className="p-2.5 rounded-xl bg-white/10 border border-white/15 active:scale-95 transition-transform">
                        <Pause size={20} />
                    </button>
                )}
            </header>

            <div ref={areaRef} className="flex-1 min-h-0 flex items-center justify-center px-3">
                <div className="relative rounded-[22px] p-[2px] bg-gradient-to-b from-cyan-300/50 via-indigo-400/25 to-fuchsia-400/30 shadow-[0_20px_50px_rgba(0,0,0,0.55)]">
                    <div className="relative overflow-hidden rounded-[20px]" style={{ width: size.w, height: size.h }}>
                        <canvas ref={canvasRef} className="block" style={{ width: size.w, height: size.h, touchAction: 'none' }} />
                        <Overlay ui={ui} onStart={() => gameRef.current?.start()} onResume={() => gameRef.current?.resume()} onHome={goHome} />
                    </div>
                </div>
            </div>

            <div className="shrink-0 flex items-center justify-between gap-3 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
                <Joystick gameRef={gameRef} />
                <div className="flex items-center gap-3">
                    <HoldButton gameRef={gameRef} action="missile" label="Fire missile"
                        className="relative h-[62px] w-[62px] rounded-full flex flex-col items-center justify-center bg-[radial-gradient(circle_at_35%_30%,#ffd8b0,#ff8a3d_50%,#b2400f)] border border-orange-200/60 shadow-[0_8px_18px_rgba(0,0,0,0.4),inset_0_-3px_6px_rgba(0,0,0,0.25)] active:scale-95 transition-transform">
                        <Rocket size={22} />
                        <span className="absolute -top-1 -right-1 min-w-[22px] h-[22px] rounded-full bg-[#140a2e] border border-orange-300/70 text-[11px] font-extrabold flex items-center justify-center">{ui.missiles}</span>
                    </HoldButton>
                    <HoldButton gameRef={gameRef} action="fire" label="Fire"
                        className="h-[92px] w-[92px] rounded-full flex flex-col items-center justify-center font-display font-extrabold text-sm bg-[radial-gradient(circle_at_35%_30%,#e9fdff,#3dd9ff_45%,#2346d8)] border border-cyan-100/60 shadow-[0_10px_24px_rgba(0,0,0,0.45),0_0_22px_rgba(61,217,255,0.35),inset_0_-4px_8px_rgba(0,0,0,0.25)] active:scale-95 transition-transform">
                        <Crosshair size={28} />
                        FIRE
                    </HoldButton>
                </div>
            </div>
        </div>
    );
}
