import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CircleHelp, RotateCcw, ChevronRight, Star, Pause, Play, House } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound, vibrate, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { comboSound, burst, popText, nearMiss, praise, ringBurst } from '../utils/rush';

// ── Ring Splash: the childhood water-tank toy, rebuilt as our own game ──
// Hold the two pump buttons to shoot water jets, float the rings up and drop
// them onto the pegs. Relaxing: no timer, no fail, endless gentle levels.

const LEVEL_KEY = 'sv_ring_level';
const SEEN_KEY = 'sv_seen_ringsplash';
const RING_COLORS = [
    { base: '#ff3d71', light: '#ffc2d4', dark: '#9e0d3a' },
    { base: '#ffb21e', light: '#ffe7a8', dark: '#9c5d00' },
    { base: '#3ddc84', light: '#c4f7da', dark: '#0f7a3f' },
    { base: '#38b6ff', light: '#c2e9ff', dark: '#0b5c91' },
    { base: '#b26bff', light: '#e6d2ff', dark: '#5b1fa3' },
    { base: '#ff7a3d', light: '#ffd2b8', dark: '#a3380a' },
];

const readNum = (k, d) => { try { const v = +localStorage.getItem(k); return v > 0 ? v : d; } catch { return d; } };
const writeNum = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* ignore */ } };

// gentle endless ramp: a ring more each level up to 10, a third peg from level 6, pegs only a bit shorter
const levelSpec = (lv) => ({
    lv,
    rings: Math.min(10, 3 + lv),
    pegs: lv >= 6 ? 3 : 2,
    pegH: Math.max(0.32, 0.44 - Math.min(0.12, (lv - 1) * 0.01)),
});

const GRAV = 95;      // rings sink slowly
const DRAG = 1.5;     // water resistance
const JET = 520;      // steady push while a pump is held
const KICK = 340;     // burst of water on each press (the toy's 'pump' feel)

function setupLevel(lv, W, H) {
    const spec = levelSpec(lv);
    const floorY = H - 16;
    const r = Math.max(15, Math.min(30, W * 0.066));
    const fr = spec.pegs === 2 ? [0.34, 0.66] : [0.25, 0.5, 0.75];
    const pegs = fr.map((f, i) => ({ id: i, x: W * f, top: floorY - H * spec.pegH, stack: 0 }));
    const rings = Array.from({ length: spec.rings }, (_, i) => ({
        x: r + Math.random() * (W - 2 * r), y: H * 0.06 + Math.random() * (pegs[0].top - H * 0.12),
        vx: (Math.random() - 0.5) * 60, vy: 0, c: i % RING_COLORS.length,
        phase: Math.random() * 6, spin: 1.2 + Math.random() * 1.6, peg: -1, slot: 0, landed: false, nearT: 0,
    }));
    return {
        spec, W, H, floorY, r, pegs, rings,
        jets: [{ on: false, t: 0, x: W * 0.13 }, { on: false, t: 0, x: W * 0.87 }],
        bubbles: [], ambient: Array.from({ length: 14 }, () => ({ x: Math.random() * W, y: Math.random() * H, s: 1.5 + Math.random() * 3, v: 14 + Math.random() * 22 })),
        fish: Array.from({ length: Math.max(3, Math.round(W / 110)) }, (_, i) => ({
            x: Math.random() * W, y: H * (0.15 + i * 0.16), dir: i % 2 ? -1 : 1, v: 26 + Math.random() * 22, sz: 0.8 + Math.random() * 0.55,
            ph: Math.random() * 6, kind: i % FISH.length, dart: 0,
        })),
        events: [], presses: 0, score: 0, combo: 0, lastLand: -9, nearCD: 0, lastOne: false, done: false, t: 0,
    };
}

function rescaleLevel(g, nW, nH) {
    const sx = g.W ? nW / g.W : 1;
    const sy = g.H ? nH / g.H : 1;
    const floorY = nH - 16;
    const r = Math.max(15, Math.min(30, nW * 0.066));
    const fr = g.spec.pegs === 2 ? [0.34, 0.66] : [0.25, 0.5, 0.75];
    g.W = nW; g.H = nH; g.floorY = floorY; g.r = r;
    g.pegs.forEach((p, i) => { p.x = nW * fr[i]; p.top = floorY - nH * g.spec.pegH; });
    g.jets[0].x = nW * 0.13;
    g.jets[1].x = nW * 0.87;
    for (const ring of g.rings) {
        if (ring.peg >= 0) {
            const p = g.pegs[ring.peg];
            ring.x = p.x;
            const target = floorY - r * 0.3 - ring.slot * r * 0.44;
            ring.y = ring.landed ? target : Math.min(target, ring.y * sy);
        } else {
            ring.x = Math.max(r, Math.min(nW - r, ring.x * sx));
            ring.y = Math.max(r * 0.6, Math.min(floorY - r * 0.35, ring.y * sy));
        }
    }
    g.fish.forEach((f) => { f.x *= sx; f.y *= sy; });
    g.ambient.forEach((b) => { b.x *= sx; b.y *= sy; });
    g.bubbles.forEach((b) => { b.x *= sx; b.y *= sy; });
}

// friendly reef fish (original designs: round body, big eye, stripe)
const FISH = [
    { body: '#ff9f1c', belly: '#ffd9a0', stripe: '#ffffff', fin: '#ff6b1c' },
    { body: '#4cc9f0', belly: '#c8f3ff', stripe: '#1d4ed8', fin: '#3a86ff' },
    { body: '#ffd60a', belly: '#fff6bf', stripe: '#7c3aed', fin: '#f59e0b' },
    { body: '#f472b6', belly: '#ffd1ea', stripe: '#ffffff', fin: '#db2777' },
];
function drawFish(ctx, f, t) {
    const F = FISH[f.kind];
    const L = 30 * f.sz, Hh = 17 * f.sz;
    const wag = Math.sin(t * (f.dart > 0 ? 22 : 9) + f.ph) * 0.45;
    ctx.save();
    ctx.translate(f.x, f.y + Math.sin(t * 1.6 + f.ph) * 4);
    ctx.scale(f.dir, 1);
    ctx.save(); ctx.translate(-L * 0.45, 0); ctx.rotate(wag);
    ctx.fillStyle = F.fin;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-L * 0.35, -Hh * 0.9, -L * 0.45, -Hh * 0.75); ctx.quadraticCurveTo(-L * 0.3, 0, -L * 0.45, Hh * 0.75); ctx.quadraticCurveTo(-L * 0.35, Hh * 0.9, 0, 0); ctx.fill();
    ctx.restore();
    const bg = ctx.createLinearGradient(0, -Hh / 2, 0, Hh / 2);
    bg.addColorStop(0, F.body); bg.addColorStop(0.65, F.body); bg.addColorStop(1, F.belly);
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.ellipse(0, 0, L / 2, Hh / 2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = F.stripe; ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.ellipse(-L * 0.08, 0, L * 0.07, Hh * 0.46, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = F.fin;
    ctx.beginPath(); ctx.moveTo(-L * 0.2, -Hh * 0.42); ctx.quadraticCurveTo(0, -Hh * (0.95 + wag * 0.1), L * 0.15, -Hh * 0.4); ctx.fill();
    ctx.save(); ctx.translate(L * 0.02, Hh * 0.12); ctx.rotate(0.5 + wag * 0.6);
    ctx.beginPath(); ctx.ellipse(0, 0, L * 0.12, Hh * 0.12, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(L * 0.25, -Hh * 0.1, Hh * 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111827'; ctx.beginPath(); ctx.arc(L * 0.28, -Hh * 0.1, Hh * 0.11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(L * 0.3, -Hh * 0.14, Hh * 0.04, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.ellipse(L * 0.02, -Hh * 0.22, L * 0.26, Hh * 0.1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}

// caustic light pattern, pre-rendered once and scrolled
function makeCaustics(W, H) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(W); c.height = Math.ceil(H * 0.6);
    const x = c.getContext('2d');
    x.strokeStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 46; i++) {
        x.lineWidth = 1 + (i % 3);
        x.beginPath();
        x.ellipse((i * 67) % W, (i * 41) % (H * 0.6), 18 + (i % 5) * 9, 9 + (i % 4) * 5, (i % 7) * 0.4, 0, Math.PI * 2);
        x.stroke();
    }
    return c;
}

// pre-rendered tank backdrop (gradient water, light rays, sand)
function makeBackdrop(W, H, dpr) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(W * dpr); c.height = Math.ceil(H * dpr);
    const x = c.getContext('2d');
    x.scale(dpr, dpr);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#3fd3e8'); g.addColorStop(0.35, '#1b8fc4'); g.addColorStop(0.75, '#0e5a96'); g.addColorStop(1, '#0a3d70');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    // light rays
    for (let i = 0; i < 6; i++) {
        const sx = W * (0.05 + i * 0.18);
        const rg = x.createLinearGradient(0, 0, 0, H * 0.8);
        rg.addColorStop(0, 'rgba(255,255,255,0.16)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = rg;
        x.beginPath(); x.moveTo(sx, 0); x.lineTo(sx + 26, 0); x.lineTo(sx + 70, H * 0.8); x.lineTo(sx + 20, H * 0.8); x.closePath(); x.fill();
    }
    // sand bed
    const sg = x.createLinearGradient(0, H - 34, 0, H);
    sg.addColorStop(0, '#f3d79a'); sg.addColorStop(1, '#c9a25c');
    x.fillStyle = sg;
    x.beginPath(); x.moveTo(0, H - 22);
    for (let i = 0; i <= 10; i++) x.quadraticCurveTo(W * (i / 10) - W * 0.05, H - 30 + (i % 2) * 8, W * (i / 10), H - 22 + (i % 3) * 2);
    x.lineTo(W, H); x.lineTo(0, H); x.closePath(); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < 40; i++) { x.beginPath(); x.arc((i * 53) % W, H - 12 + (i * 7) % 10, 1, 0, Math.PI * 2); x.fill(); }
    // pebbles + shells
    [['#e98a8a', 0.2], ['#9ad0ff', 0.55], ['#ffe08a', 0.8]].forEach(([col, f]) => {
        x.fillStyle = col; x.beginPath(); x.ellipse(W * f, H - 14, 7, 4, 0, 0, Math.PI * 2); x.fill();
    });
    // coral branches
    const coral = (bx, col, s) => {
        x.strokeStyle = col; x.lineCap = 'round';
        const br = (px, py, ang, len, w, d) => {
            if (d > 4 || len < 4) return;
            const ex = px + Math.cos(ang) * len, ey = py + Math.sin(ang) * len;
            x.lineWidth = w; x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.stroke();
            x.fillStyle = col; x.beginPath(); x.arc(ex, ey, w * 0.6, 0, Math.PI * 2); x.fill();
            br(ex, ey, ang - 0.45, len * 0.72, w * 0.75, d + 1);
            br(ex, ey, ang + 0.4, len * 0.68, w * 0.75, d + 1);
        };
        br(bx, H - 22, -Math.PI / 2, 26 * s, 7 * s, 0);
    };
    coral(W * 0.2, '#ff6b9a', 1); coral(W * 0.83, '#ff9f4a', 0.9); coral(W * 0.58, '#c084fc', 0.7);
    // treasure chest
    const cx = W * 0.4, cy = H - 30;
    x.fillStyle = '#7c4a1e'; x.fillRect(cx - 16, cy - 8, 32, 18);
    x.fillStyle = '#9a5f2a'; x.beginPath(); x.ellipse(cx, cy - 8, 16, 8, 0, Math.PI, Math.PI * 2); x.fill();
    x.fillStyle = '#facc15'; x.fillRect(cx - 16, cy - 2, 32, 3); x.fillRect(cx - 2, cy - 6, 4, 8);
    x.fillStyle = 'rgba(253,224,71,0.8)'; x.beginPath(); x.arc(cx + 6, cy - 11, 2.5, 0, Math.PI * 2); x.fill();
    // starfish
    x.fillStyle = '#ff7a59'; x.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 4 : 10; x.lineTo(W * 0.7 + Math.cos(a) * rr, H - 13 + Math.sin(a) * rr); }
    x.closePath(); x.fill();
    return c;
}

function drawRing(ctx, x, y, rx, ry, rot, C, part = 'all', glow = false) {
    const lw = rx * 0.34;
    const [a0, a1] = part === 'back' ? [Math.PI, Math.PI * 2] : part === 'front' ? [0, Math.PI] : [0, Math.PI * 2];
    if (glow) {
        ctx.strokeStyle = 'rgba(255,240,150,0.55)'; ctx.lineWidth = lw * 2.2;
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, a0, a1); ctx.stroke();
    }
    ctx.strokeStyle = C.dark; ctx.lineWidth = lw * 1.18;
    ctx.beginPath(); ctx.ellipse(x, y + 1, rx, ry, rot, a0, a1); ctx.stroke();
    ctx.strokeStyle = C.base; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, a0, a1); ctx.stroke();
    ctx.strokeStyle = C.light; ctx.lineWidth = lw * 0.32;
    ctx.beginPath(); ctx.ellipse(x, y - lw * 0.18, rx, ry, rot, part === 'front' ? 0.25 : Math.PI * 1.1, part === 'front' ? 0.9 : Math.PI * 1.6); ctx.stroke();
}

function drawPeg(ctx, p, floorY) {
    const w = 8;
    const pg = ctx.createLinearGradient(p.x - w / 2, 0, p.x + w / 2, 0);
    pg.addColorStop(0, '#b8860b'); pg.addColorStop(0.45, '#fff2b0'); pg.addColorStop(1, '#a87400');
    ctx.fillStyle = pg;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(p.x - w / 2, p.top, w, floorY - p.top, 4); else ctx.rect(p.x - w / 2, p.top, w, floorY - p.top);
    ctx.fill();
    ctx.fillStyle = '#ffe27a';
    ctx.beginPath(); ctx.arc(p.x, p.top, w * 0.75, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.arc(p.x - 2, p.top - 2, 2, 0, Math.PI * 2); ctx.fill();
    // base
    ctx.fillStyle = '#7a5200';
    ctx.beginPath(); ctx.ellipse(p.x, floorY, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
}

function step(g, dt) {
    g.t += dt;
    g.nearCD = Math.max(0, g.nearCD - dt);
    const { W, H, r, floorY } = g;
    g.jets.forEach(j => { if (j.on) j.t += dt; });
    const kicked = g.jets.some(j => j.kick);
    // jet bubbles
    g.jets.forEach(j => {
        if (!j.on) return;
        // 2 bubbles per 60 Hz frame = 120/s, independent of refresh rate
        j.bub = (j.bub || 0) + dt * 120;
        for (; j.bub >= 1; j.bub -= 1) g.bubbles.push({ x: j.x + (Math.random() - 0.5) * 16, y: floorY - 6, vx: (Math.random() - 0.5) * 50, vy: -260 - Math.random() * 220, s: 1.5 + Math.random() * 3.5, life: 1 });
    });
    if (g.bubbles.length > 160) g.bubbles.splice(0, g.bubbles.length - 160);
    g.bubbles = g.bubbles.filter(b => { b.x += b.vx * dt; b.y += b.vy * dt; b.vy *= 1 - 0.8 * dt; b.life -= dt * 0.7; return b.life > 0 && b.y > 0; });
    g.fish.forEach(f => {
        f.dart = Math.max(0, f.dart - dt);
        for (const j of g.jets) {
            if (j.on && Math.abs(f.x - j.x) < 70 && f.y > H * 0.35 && f.dart <= 0) { f.dart = 1.2; f.dir = j.x < W / 2 ? 1 : -1; }
        }
        f.x += f.dir * f.v * (f.dart > 0 ? 3.2 : 1) * dt;
        if (f.x > W + 40) { f.dir = -1; f.y = H * (0.12 + Math.random() * 0.6); }
        if (f.x < -40) { f.dir = 1; f.y = H * (0.12 + Math.random() * 0.6); }
    });
    g.ambient.forEach(b => { b.y -= b.v * dt; b.x += Math.sin(g.t * 1.3 + b.y * 0.03) * 6 * dt; if (b.y < -5) { b.y = H + 5; b.x = Math.random() * W; } });

    let free = 0;
    for (const ring of g.rings) {
        ring.nearT = Math.max(0, ring.nearT - dt);
        if (ring.peg >= 0) {
            // threaded: slide down the peg to its stack slot
            const p = g.pegs[ring.peg];
            const target = floorY - r * 0.3 - ring.slot * r * 0.44;
            ring.x += (p.x - ring.x) * Math.min(1, dt * 14);
            if (!ring.landed) {
                ring.vy = Math.min(220, ring.vy + 260 * dt);
                ring.y += ring.vy * dt;
                if (ring.y >= target) { ring.y = target; ring.landed = true; g.events.push({ kind: 'settle', x: p.x, y: target }); }
            }
            continue;
        }
        free++;
        const prevY = ring.y;
        ring.vy += GRAV * dt;
        for (const j of g.jets) {
            if (!j.on) continue;
            const dy = floorY - ring.y;
            if (j.kick && dy >= 0) {
                const kdx = ring.x - j.x, ks = 60 + dy * 0.55;
                const kf = Math.exp(-(kdx * kdx) / (2 * ks * ks)) * Math.exp(-dy / (H * 0.75));
                ring.vy -= KICK * kf * (0.85 + Math.random() * 0.3);
                ring.vx += Math.sign(kdx || 1) * KICK * kf * 0.18;
                ring.spin += 4 * kf;
            }
            if (dy < 0) continue;
            const dx = ring.x - j.x;
            const sig = 46 + dy * 0.5;
            const fall = Math.exp(-(dx * dx) / (2 * sig * sig));
            const reach = Math.exp(-dy / (H * 0.24));
            const boost = j.t < 0.25 ? 1.8 : 1;
            const f = JET * fall * reach * boost;
            ring.vy -= f * dt;
            ring.vx += (dx >= 0 ? 1 : -1) * f * 0.18 * dt + (Math.random() - 0.5) * 70 * dt;
            // water near the floor flows toward the nozzle, so resting rings get swept into the jet
            if (dy < H * 0.22) ring.vx -= Math.sign(dx) * Math.min(160, Math.abs(dx) * 1.2) * dt * (j.t < 0.25 ? 2 : 1);
            ring.spin = Math.min(9, ring.spin + f * 0.004 * dt);
        }
        ring.vx *= 1 - DRAG * dt;
        ring.vy *= 1 - DRAG * dt;
        const sp = Math.hypot(ring.vx, ring.vy);
        if (sp > 540) { ring.vx *= 540 / sp; ring.vy *= 540 / sp; }
        ring.x += ring.vx * dt;
        ring.y += ring.vy * dt;
        ring.phase += ring.spin * dt;
        ring.spin = Math.max(1, ring.spin * (1 - 0.5 * dt));
        if (ring.x < r) { ring.x = r; ring.vx = Math.abs(ring.vx) * 0.5; }
        if (ring.x > W - r) { ring.x = W - r; ring.vx = -Math.abs(ring.vx) * 0.5; }
        if (ring.y < r * 0.6) { ring.y = r * 0.6; ring.vy = Math.abs(ring.vy) * 0.4; }
        if (ring.y > floorY - r * 0.35) { ring.y = floorY - r * 0.35; ring.vy = -Math.abs(ring.vy) * 0.2; ring.vx *= 0.92; }
        for (const p of g.pegs) {
            // friendly assist: a ring sinking just above a peg drifts toward its tip
            const pdx = ring.x - p.x;
            if (ring.vy > 0 && ring.y < p.top && p.top - ring.y < H * 0.36 && Math.abs(pdx) < r * 2.2) {
                ring.vx += -pdx * 4 * dt;
                ring.vx *= 1 - 2 * dt;
            }
            // threading: falling through the peg tip while roughly centred
            if (prevY <= p.top && ring.y > p.top && ring.vy > 0 && Math.abs(ring.x - p.x) < r * 0.78) {
                ring.peg = p.id; ring.slot = p.stack++; ring.vx = 0; ring.vy = Math.max(ring.vy, 50);
                g.events.push({ kind: 'ring', x: p.x, y: p.top, c: ring.c });
                break;
            }
            // body hits the peg: slide off to the side
            // (a centred ring above the tip is about to thread, so it doesn't bounce)
            const centred = Math.abs(ring.x - p.x) < r * 0.78 && ring.y <= p.top;
            if (!centred && ring.y + r * 0.3 > p.top && Math.abs(ring.x - p.x) < r + 4) {
                if (ring.y < p.top + r * 0.35 && ring.nearT <= 0 && g.nearCD <= 0 && ring.vy > 0) {
                    ring.nearT = 2.5; g.nearCD = 1.2;
                    g.events.push({ kind: 'near', x: p.x, y: p.top });
                }
                const side = ring.x >= p.x ? 1 : -1;
                ring.x = p.x + side * (r + 4);
                ring.vx = side * (Math.abs(ring.vx) * 0.6 + 18);
            }
        }
    }
    // free rings bump each other
    const fr = g.rings.filter(q => q.peg < 0);
    for (let i = 0; i < fr.length; i++) for (let k = i + 1; k < fr.length; k++) {
        const a = fr[i], b = fr[k];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, min = r * 1.55;
        if (d < min) {
            const push = (min - d) / 2, nx = dx / d, ny = dy / d;
            a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
            const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (rv < 0) { a.vx += nx * rv * 0.5; a.vy += ny * rv * 0.5; b.vx -= nx * rv * 0.5; b.vy -= ny * rv * 0.5; }
        }
    }
    if (kicked) g.jets.forEach(j => { j.kick = false; });
    if (free === 1 && !g.lastOne) { g.lastOne = true; g.events.push({ kind: 'last' }); }
    if (!g.done && g.rings.every(q => q.landed)) { g.done = true; g.events.push({ kind: 'win' }); }
}

function render(ctx, g, bg) {
    const { W, H, r, floorY } = g;
    ctx.drawImage(bg, 0, 0, W, H);
    // swaying seaweed
    ctx.lineCap = 'round';
    [[0.06, '#2fbf71', 0.3], [0.94, '#1f9e5c', 0.36], [0.46, '#3ad18a', 0.18]].forEach(([f, col, hh], i) => {
        const bx = W * f, top = floorY - H * hh;
        const sw = Math.sin(g.t * 1.2 + i) * 14;
        ctx.strokeStyle = col; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(bx, floorY); ctx.quadraticCurveTo(bx + sw, (floorY + top) / 2, bx + sw * 0.6, top); ctx.stroke();
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(bx + 6, floorY); ctx.quadraticCurveTo(bx + 6 - sw, (floorY + top) / 2 + 20, bx + 10 - sw * 0.5, top + 26); ctx.stroke();
    });
    // moving light ripples
    if (g.caustics) {
        ctx.save();
        ctx.globalAlpha = 0.08; ctx.globalCompositeOperation = 'lighter';
        const ox = (g.t * 9) % W, oy = Math.sin(g.t * 0.5) * 6;
        ctx.drawImage(g.caustics, -ox, oy); ctx.drawImage(g.caustics, W - ox, oy);
        ctx.globalAlpha = 0.05;
        const ox2 = (g.t * 5) % W;
        ctx.drawImage(g.caustics, ox2, 12 - oy); ctx.drawImage(g.caustics, ox2 - W, 12 - oy);
        ctx.restore();
    }
    // fish swim behind the rings
    g.fish.forEach(f => drawFish(ctx, f, g.t));
    // ambient bubbles
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    g.ambient.forEach(b => { ctx.beginPath(); ctx.arc(b.x, b.y, b.s, 0, Math.PI * 2); ctx.fill(); });
    // jet nozzles
    g.jets.forEach((j, k) => {
        ctx.fillStyle = k ? '#2563eb' : '#e11d48';
        ctx.beginPath(); ctx.ellipse(j.x, floorY, 18, 7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath(); ctx.ellipse(j.x - 4, floorY - 2, 6, 2, 0, 0, Math.PI * 2); ctx.fill();
        if (j.on) {
            const jg = ctx.createLinearGradient(0, floorY, 0, floorY - H * 0.5);
            jg.addColorStop(0, 'rgba(255,255,255,0.35)'); jg.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = jg;
            ctx.beginPath(); ctx.moveTo(j.x - 10, floorY); ctx.lineTo(j.x + 10, floorY); ctx.lineTo(j.x + 60, floorY - H * 0.5); ctx.lineTo(j.x - 60, floorY - H * 0.5); ctx.closePath(); ctx.fill();
        }
    });
    // pegs with their threaded rings (back half → peg → front half)
    g.pegs.forEach(p => {
        const on = g.rings.filter(q => q.peg === p.id);
        on.forEach(q => drawRing(ctx, q.x, q.y, r, r * 0.3, 0, RING_COLORS[q.c], 'back'));
        drawPeg(ctx, p, floorY);
        on.forEach(q => drawRing(ctx, q.x, q.y, r, r * 0.3, 0, RING_COLORS[q.c], 'front'));
    });
    // free rings tumbling in the water
    g.rings.forEach(q => {
        if (q.peg >= 0) return;
        const ry = r * (0.28 + 0.72 * Math.abs(Math.sin(q.phase)));
        drawRing(ctx, q.x, q.y, r, ry, Math.max(-0.5, Math.min(0.5, q.vx * 0.003)), RING_COLORS[q.c], 'all', g.lastOne);
    });
    // jet bubbles
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1;
    g.bubbles.forEach(b => { ctx.globalAlpha = Math.max(0, b.life); ctx.beginPath(); ctx.arc(b.x, b.y, b.s, 0, Math.PI * 2); ctx.stroke(); });
    ctx.globalAlpha = 1;
    // glass glare
    const gl = ctx.createLinearGradient(0, 0, W, 0);
    gl.addColorStop(0, 'rgba(255,255,255,0.14)'); gl.addColorStop(0.08, 'rgba(255,255,255,0)'); gl.addColorStop(0.9, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(255,255,255,0.1)');
    ctx.fillStyle = gl; ctx.fillRect(0, 0, W, H);
}

export default function RingSplash() {
    const navigate = useNavigate();
    const wrapRef = useRef(null);
    const canvasRef = useRef(null);
    const G = useRef(null);
    const [lv, setLv] = useState(() => readNum(LEVEL_KEY, 1));
    const [hud, setHud] = useState(() => {
        const s = levelSpec(readNum(LEVEL_KEY, 1));
        return { left: s.rings, total: s.rings, score: 0 };
    });
    const [won, setWon] = useState(null); // { stars, score }
    const [paused, setPaused] = useState(false);
    const [pressed, setPressed] = useState([false, false]);
    const [howOpen, setHowOpen] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const howRef = useRef(howOpen);
    const pausedRef = useRef(paused);
    const wonRef = useRef(false);
    useEffect(() => { howRef.current = howOpen; }, [howOpen]);
    useEffect(() => { pausedRef.current = paused; }, [paused]);
    useEffect(() => { wonRef.current = !!won; }, [won]);
    const [runId, setRunId] = useState(0);

    const releaseJets = useCallback(() => {
        if (G.current) G.current.jets.forEach(j => { j.on = false; });
        setPressed(p => (p[0] || p[1] ? [false, false] : p));
    }, []);

    const startLevel = useCallback((n) => {
        const s = levelSpec(n);
        writeNum(LEVEL_KEY, n);
        wonRef.current = false;
        pausedRef.current = false;
        setLv(n);
        setWon(null);
        setPaused(false);
        setPressed([false, false]);
        setHud({ left: s.rings, total: s.rings, score: 0 });
        setRunId(x => x + 1);
    }, []);

    useEffect(() => {
        const wrap = wrapRef.current, canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        let W = 0, H = 0, bg = null, initialized = false;
        const winTimers = [];
        const size = () => {
            const nW = Math.floor(wrap.clientWidth), nH = Math.floor(wrap.clientHeight);
            if (!nW || !nH) return;
            if (initialized && nW === W && nH === H) return;
            const smallResize = initialized && Math.abs(nW - W) < 8 && Math.abs(nH - H) < 40;
            W = nW; H = nH;
            canvas.width = W * dpr; canvas.height = H * dpr;
            canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            if (!initialized) {
                initialized = true;
                bg = makeBackdrop(W, H, dpr);
                G.current = setupLevel(lv, W, H);
                G.current.caustics = makeCaustics(W, H);
            } else {
                if (!smallResize) {
                    bg = makeBackdrop(W, H, dpr);
                    if (G.current) G.current.caustics = makeCaustics(W, H);
                }
                if (G.current) rescaleLevel(G.current, W, H);
            }
        };
        size();
        const onResize = () => size();
        window.addEventListener('resize', onResize);
        const toScreen = (x, y) => { const rc = canvas.getBoundingClientRect(); return { x: rc.left + x, y: rc.top + y }; };

        let raf, last = performance.now();
        const frame = (now) => {
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            const g = G.current;
            if (g && !howRef.current && !pausedRef.current) step(g, dt);
            if (g) {
                // turn engine events into rush moments (DOM overlays, never per-frame React state)
                while (g.events.length) {
                    const e = g.events.shift();
                    if (e.kind === 'ring') {
                        g.combo = g.t - g.lastLand < 3 ? g.combo + 1 : 1;
                        g.lastLand = g.t;
                        g.score += 100 * g.combo;
                        const s = toScreen(e.x, e.y);
                        const C = RING_COLORS[e.c];
                        comboSound(1 + g.combo);
                        vibrate(g.combo >= 3 ? 'medium' : 'light');
                        burst(s.x, s.y, { count: 14 + g.combo * 6, spread: 60 + g.combo * 12, colors: [C.base, C.light, '#fff', '#fde047'] });
                        if (g.combo >= 2) {
                            ringBurst(s.x, s.y, { color: g.combo >= 3 ? '#fde047' : C.light, size: 50, scale: 2.6 + Math.min(1.4, g.combo * 0.25), duration: 0.55 });
                        }
                        popText(g.combo >= 2 ? `${praise(g.combo)} ×${g.combo}` : 'RINGER!', { x: s.x, y: s.y - 34, size: 26 + Math.min(16, g.combo * 4), tone: g.combo >= 3 ? 'gold' : 'cyan', duration: 0.9 });
                        if (g.combo >= 4) shake('soft');
                        setHud({ left: g.rings.filter(q => q.peg < 0).length, total: g.rings.length, score: g.score });
                    } else if (e.kind === 'settle') {
                        playSound('tick', { haptic: false, shakeScreen: false });
                    } else if (e.kind === 'near') {
                        const s = toScreen(e.x, e.y);
                        nearMiss(s.x, s.y - 30);
                    } else if (e.kind === 'last') {
                        popText('LAST ONE!', { y: window.innerHeight * 0.3, size: 36, tone: 'gold' });
                    } else if (e.kind === 'win') {
                        const n = g.rings.length;
                        const stars = g.presses <= n * 5 ? 3 : g.presses <= n * 10 ? 2 : 1;
                        g.score += 500 + stars * 250;
                        reportGame('win', { bonus: Math.min(40, 8 + g.spec.lv * 2 + stars * 4) });
                        playSound('win', { shakeScreen: false });
                        comboSound(10, { base: 659.25 });
                        [0.2, 0.5, 0.8].forEach((f, i) => winTimers.push(setTimeout(() => burst(window.innerWidth * f, window.innerHeight * 0.35, { count: 32, spread: 150, colors: RING_COLORS.map(c => c.base) }), i * 160)));
                        popText('ALL RINGED!', { size: 46, tone: 'gold', duration: 1.3 });
                        g.jets.forEach(j => { j.on = false; });
                        winTimers.push(setTimeout(() => { wonRef.current = true; setWon({ stars, score: g.score }); }, 900));
                    }
                }
                render(ctx, g, bg);
            }
            raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        const onHide = () => {
            if (document.hidden) {
                releaseJets();
                if (G.current && !G.current.done && !howRef.current && !pausedRef.current) {
                    pausedRef.current = true;
                    setPaused(true);
                }
            }
        };
        document.addEventListener('visibilitychange', onHide);
        return () => {
            cancelAnimationFrame(raf);
            winTimers.forEach(clearTimeout);
            window.removeEventListener('resize', onResize);
            document.removeEventListener('visibilitychange', onHide);
        };
    }, [lv, runId, releaseJets]);

    const pump = useCallback((k, on) => {
        const g = G.current;
        if (on && (howRef.current || pausedRef.current)) return;
        if (!g || g.done) return;
        const j = g.jets[k];
        if (on && !j.on) {
            j.t = 0;
            j.kick = true;
            g.presses += 1;
            vibrate('light');
            playSound('pop', { haptic: false, shakeScreen: false });
        }
        j.on = on;
        setPressed(p => {
            if (p[k] === on) return p;
            const n = p.slice();
            n[k] = on;
            return n;
        });
    }, []);

    const togglePause = useCallback(() => {
        if (wonRef.current || howRef.current) return;
        const next = !pausedRef.current;
        pausedRef.current = next;
        setPaused(next);
        if (next) releaseJets();
    }, [releaseJets]);

    const pumpRef = useRef(pump);
    const togglePauseRef = useRef(togglePause);
    const releaseJetsRef = useRef(releaseJets);
    useEffect(() => {
        pumpRef.current = pump;
        togglePauseRef.current = togglePause;
        releaseJetsRef.current = releaseJets;
    });

    // keyboard for desktop: A / L (or ← / →), P / Esc to pause
    useEffect(() => {
        const down = (e) => {
            if (e.repeat) return;
            if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') pumpRef.current(0, true);
            if (e.key === 'l' || e.key === 'L' || e.key === 'ArrowRight') pumpRef.current(1, true);
            if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') togglePauseRef.current();
        };
        const up = (e) => {
            if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') pumpRef.current(0, false);
            if (e.key === 'l' || e.key === 'L' || e.key === 'ArrowRight') pumpRef.current(1, false);
        };
        const onBlur = () => releaseJetsRef.current();
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        window.addEventListener('blur', onBlur);
        return () => {
            window.removeEventListener('keydown', down);
            window.removeEventListener('keyup', up);
            window.removeEventListener('blur', onBlur);
        };
    }, []);

    const openHow = () => { howRef.current = true; releaseJets(); setHowOpen(true); };
    const closeHow = () => { howRef.current = false; setHowOpen(false); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ } };
    const spec = levelSpec(lv);
    const nextSpec = levelSpec(lv + 1);

    // a plain render function (not a component) so the button never remounts mid-press
    const pumpBtn = (k) => {
        const col = k ? ['#60a5fa', '#2563eb', '#1e3a8a'] : ['#fb7185', '#e11d48', '#881337'];
        return (
            <button key={k} type="button" data-fx="off" aria-label={k ? 'Right pump' : 'Left pump'}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); pump(k, true); }}
                onPointerUp={() => pump(k, false)} onPointerCancel={() => pump(k, false)} onLostPointerCapture={() => pump(k, false)}
                onContextMenu={(e) => e.preventDefault()}
                className="relative w-[92px] h-[92px] rounded-full touch-none select-none"
                style={{
                    background: `radial-gradient(circle at 35% 28%, ${col[0]} 0%, ${col[1]} 55%, ${col[2]} 100%)`,
                    boxShadow: pressed[k] ? `0 2px 0 ${col[2]}, inset 0 4px 10px rgba(0,0,0,0.35)` : `0 8px 0 ${col[2]}, 0 12px 20px rgba(0,0,0,0.45), inset 0 3px 0 rgba(255,255,255,0.45)`,
                    transform: pressed[k] ? 'translateY(6px) scale(0.97)' : 'none',
                    transition: 'transform 60ms, box-shadow 60ms',
                }}>
                <span className="absolute inset-0 grid place-items-center font-display font-black text-[15px] tracking-wider text-white drop-shadow">PUMP</span>
                <span className="absolute left-[22%] top-[14%] w-[30%] h-[18%] rounded-full bg-white/40" />
            </button>
        );
    };

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#ffd36e_0%,#ff8a5c_35%,#7c3aed_80%,#3b0d6e_100%)]">
            {/* header */}
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-black/20 border border-white/25" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 min-w-0">
                    <div className="font-display font-extrabold text-lg leading-none drop-shadow">Ring Splash</div>
                    <div className="mt-1 text-xs font-bold text-white/85">Level {lv} · {hud.total - hud.left}/{hud.total} rings</div>
                </div>
                <div className="px-3 py-1.5 rounded-2xl bg-black/20 border border-white/25 text-center leading-none">
                    <div className="text-[9px] font-black tracking-widest text-white/80">SCORE</div>
                    <div className="font-display text-lg font-black tabular-nums">{hud.score.toLocaleString('en-IN')}</div>
                </div>
                <button onClick={openHow} className="p-2.5 rounded-xl bg-black/20 border border-white/25" aria-label="How to play"><CircleHelp size={20} /></button>
                <button onClick={togglePause} disabled={!!won} className="p-2.5 rounded-xl bg-black/20 border border-white/25 disabled:opacity-35" aria-label={paused ? 'Resume' : 'Pause'}>
                    {paused ? <Play size={20} /> : <Pause size={20} />}
                </button>
                <button onClick={() => startLevel(lv)} className="p-2.5 rounded-xl bg-black/20 border border-white/25" aria-label="Restart"><RotateCcw size={20} /></button>
            </header>

            {/* the toy: plastic case + glass tank */}
            <div className="flex-1 min-h-0 px-3">
                <div className="h-full rounded-[30px] p-[10px] bg-gradient-to-b from-[#ffe066] via-[#ffb703] to-[#fb8500] shadow-[0_18px_40px_-10px_rgba(0,0,0,0.6),inset_0_3px_0_rgba(255,255,255,0.6)]">
                    <div ref={wrapRef} className="relative h-full rounded-[22px] overflow-hidden shadow-[inset_0_0_0_3px_rgba(255,255,255,0.45),inset_0_6px_14px_rgba(0,0,0,0.35)]">
                        <canvas ref={canvasRef} className="absolute inset-0" />
                    </div>
                </div>
            </div>

            {/* pumps */}
            <div className="flex items-center justify-between px-6 pt-4 pb-[max(env(safe-area-inset-bottom),18px)]">
                {pumpBtn(0)}
                <div className="text-center text-[12px] font-bold text-white/90 leading-tight max-w-[120px]">Hold to pump water<br />drop rings on the pegs</div>
                {pumpBtn(1)}
            </div>

            {/* pause modal */}
            <AnimatePresence>
                {paused && !won && !howOpen && (
                    <motion.div className="fixed inset-0 z-[85] grid place-items-center bg-[#2a0b4f]/75 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={togglePause}>
                        <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }} onClick={e => e.stopPropagation()}
                            className="w-full max-w-xs rounded-[26px] p-[3px] bg-gradient-to-b from-yellow-200 via-orange-400 to-sky-500 shadow-2xl">
                            <div className="rounded-[23px] bg-gradient-to-b from-[#1b8fc4] to-[#0a3d70] px-5 py-5 text-center">
                                <div className="text-[11px] font-black tracking-[0.35em] text-sky-100/85">PAUSED</div>
                                <div className="mt-1 font-display font-extrabold text-2xl">Level {lv}</div>
                                <div className="mt-1 text-[13px] font-bold text-white/80">{hud.total - hud.left}/{hud.total} rings · {hud.score.toLocaleString('en-IN')} pts</div>
                                <button onClick={togglePause} className="mt-5 w-full min-h-[50px] rounded-2xl font-display text-lg font-black text-[#3b1200] bg-gradient-to-b from-yellow-200 to-orange-400 shadow-[0_4px_0_#c2410c] flex items-center justify-center gap-2"><Play size={18} className="fill-current" /> Resume</button>
                                <div className="mt-2.5 flex gap-2">
                                    <button onClick={() => startLevel(lv)} className="flex-1 min-h-[44px] rounded-xl bg-white/15 border border-white/20 text-sm font-bold flex items-center justify-center gap-1.5"><RotateCcw size={15} /> Restart</button>
                                    <button onClick={() => navigate('/')} className="flex-1 min-h-[44px] rounded-xl bg-white/15 border border-white/20 text-sm font-bold flex items-center justify-center gap-1.5"><House size={15} /> Home</button>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* how to play */}
            <AnimatePresence>
                {howOpen && (
                    <motion.div className="fixed inset-0 z-[90] grid place-items-center bg-[#2a0b4f]/75 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeHow}>
                        <motion.div initial={{ scale: 0.85, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }} onClick={e => e.stopPropagation()}
                            className="w-full max-w-xs rounded-[26px] p-[3px] bg-gradient-to-b from-yellow-200 via-orange-400 to-sky-500 shadow-2xl">
                            <div className="rounded-[23px] bg-gradient-to-b from-[#1b8fc4] to-[#0a3d70] px-5 py-5">
                                <div className="text-[11px] font-black tracking-[0.35em] text-sky-100/85 text-center">HOW TO PLAY</div>
                                <div className="mt-1 font-display font-extrabold text-2xl text-center">Ring Splash</div>
                                {[['🔴', 'Hold the PUMP buttons to shoot water jets from the bottom corners.'],
                                    ['💍', 'Float the rings up and let them drop right onto the golden pegs.'],
                                    ['😌', 'No timer, no losing — land rings back-to-back for combo points.']].map(([ic, t]) => (
                                    <div key={t} className="mt-3 flex items-start gap-3">
                                        <span className="shrink-0 w-8 h-8 rounded-xl grid place-items-center bg-white/15 border border-white/20">{ic}</span>
                                        <span className="text-[13px] leading-snug text-white/90 pt-1">{t}</span>
                                    </div>
                                ))}
                                <button onClick={closeHow} className="mt-5 w-full min-h-[50px] rounded-2xl font-display text-lg font-black text-[#3b1200] bg-gradient-to-b from-yellow-200 to-orange-400 shadow-[0_4px_0_#c2410c]">Play</button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* level complete */}
            <AnimatePresence>
                {won && (
                    <motion.div className="fixed inset-0 z-[80] grid place-items-center px-6 bg-[#2a0b4f]/55" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                        <motion.div initial={{ y: 60, scale: 0.9 }} animate={{ y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                            className="w-full max-w-xs rounded-[26px] p-[3px] bg-gradient-to-b from-yellow-200 via-orange-400 to-sky-500 shadow-2xl">
                            <div className="rounded-[23px] bg-gradient-to-b from-[#1b8fc4] to-[#0a3d70] px-5 pt-4 pb-5 text-center">
                                <div className="text-[11px] font-black tracking-[0.35em] text-sky-100/85">LEVEL {lv} COMPLETE</div>
                                <div className="mt-1 font-display font-extrabold text-3xl">All ringed! 🎉</div>
                                <div className="mt-3 flex justify-center items-end gap-1">
                                    {[1, 2, 3].map(i => (
                                        <motion.span key={i} initial={{ scale: 0, rotate: -40 }} animate={{ scale: i <= won.stars ? 1 : 0.85, rotate: 0 }} transition={{ delay: 0.2 + i * 0.25, type: 'spring', stiffness: 300, damping: 12 }}
                                            onAnimationComplete={() => { if (i <= won.stars) playSound('coin', { shakeScreen: false }); }}>
                                            <Star size={i === 2 ? 48 : 38} className={i <= won.stars ? 'fill-yellow-300 text-amber-500 drop-shadow' : 'fill-white/15 text-white/30'} />
                                        </motion.span>
                                    ))}
                                </div>
                                <div className="mt-2 font-display text-3xl font-black tabular-nums">{won.score.toLocaleString('en-IN')}</div>
                                <div className="mt-2 rounded-xl px-3 py-1.5 bg-white/10 border border-white/15 text-[12px] font-bold text-amber-100">
                                    🎯 {won.stars < 3 ? `Fewer pumps = more stars — try for ${won.stars + 1}★!` : nextSpec.pegs > spec.pegs ? 'Next level adds a third peg!' : `Level ${lv + 1} has ${nextSpec.rings} rings`}
                                </div>
                                <div className="mt-4 flex gap-2">
                                    <button onClick={() => navigate('/')} className="flex-1 min-h-[52px] rounded-2xl font-black bg-white/10 border border-white/15">Home</button>
                                    <button onClick={() => startLevel(lv + 1)} className="flex-[1.8] min-h-[52px] rounded-2xl font-display text-xl font-black text-[#3b1200] bg-gradient-to-b from-yellow-200 to-orange-400 shadow-[0_4px_0_#c2410c] flex items-center justify-center gap-1.5">
                                        Next level <ChevronRight size={20} />
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
