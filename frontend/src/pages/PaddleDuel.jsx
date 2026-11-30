import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, House, Crown, HelpCircle, Flame } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';
import { adaptiveSkill } from '../utils/difficulty';

// ── Paddle Duel: portrait table-tennis, you (bottom) vs computer (top) ──
// World is in logical units: 160 wide, height follows the screen's aspect.
const LW = 160;
const PW = 30;     // paddle width
const PH = 4;      // paddle height
const B = 4;       // ball size
const WIN = 7;     // first to 7
const CPU_Y = 10;  // top of computer paddle
const youY = (LH) => LH - 10 - PH;
const YOU_C = '#4df3ff';
const CPU_C = '#ff5fd2';
const BALL_C = '#fff4c2';
const WINS_KEY = 'sv_paddle_wins';
const RALLY_KEY = 'sv_paddle_bestrally';
const SEEN_KEY = 'sv_seen_paddleduel';
const HEAT_AT = 8;   // twist: rallies this long turn the ball HOT and the point is worth 2
const HOT_C = '#ff7a3d';

const DIFFS = {
    easy: { label: 'Easy', react: 0.3, speed: 85, err: 0.6, aim: 0.08, spinRead: 0, color: '#6dffb0' },
    normal: { label: 'Normal', react: 0.17, speed: 130, err: 0.28, aim: 0.22, spinRead: 0.5, color: '#ffd166' },
    hard: { label: 'Hard', react: 0.07, speed: 190, err: 0.1, aim: 0.38, spinRead: 1, color: '#ff5f7e' },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const readWins = () => {
    try { return Math.max(0, parseInt(localStorage.getItem(WINS_KEY) || '0', 10) || 0); } catch { return 0; }
};
const saveWins = (n) => {
    try { localStorage.setItem(WINS_KEY, String(n)); } catch { /* storage blocked */ }
};
const readNum = (k) => { try { return Math.max(0, parseInt(localStorage.getItem(k) || '0', 10) || 0); } catch { return 0; } };
const saveNum = (k, n) => { try { localStorage.setItem(k, String(n)); } catch { /* storage blocked */ } };

// 3×5 pixel digits for the big faded table scores
const DIGITS = {
    0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'],
    3: ['111', '001', '111', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
    6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '001', '001', '001'], 8: ['111', '101', '111', '101', '111'],
    9: ['111', '101', '111', '001', '111'],
};

// ── engine ──────────────────────────────────────────────────────
const baseSpeed = (g) => g.LH * 0.52;
const maxSpeed = (g) => g.LH * 1.5;

function makeGame(LH, diff, demo) {
    // the computer gets a touch sharper as you improve (adaptive, never brutal)
    const base = DIFFS[diff] || DIFFS.normal;
    const sk = demo ? 0.3 : adaptiveSkill('/paddleduel');
    const D = { ...base, err: base.err * (1.2 - 0.4 * sk), speed: base.speed * (0.92 + 0.16 * sk), react: base.react * (1.1 - 0.2 * sk) };
    const g = {
        LH, diff, demo, D, you: 0, cpu: 0, server: demo ? 'cpu' : 'you', rally: 0, bestRally: 0, winner: null, heatPts: 0,
        p: { x: LW / 2, v: 0, target: LW / 2, timer: 0, aim: 0, miss: 0, aimRally: -1, serveX: LW / 2, hitT: 0 },
        c: { x: LW / 2, v: 0, target: LW / 2, timer: 0, aim: 0, miss: 0, aimRally: -1, serveX: LW / 2, hitT: 0 },
        ball: { x: LW / 2 - B / 2, y: LH / 2, vx: 0, vy: 0, spin: 0, speed: 0 },
        state: 'serve', t: 0, trail: [], parts: [], msg: '', msgT: 0, keys: 0, serveNow: false,
    };
    toServe(g, demo ? 0.6 : 1.4);
    return g;
}

function toServe(g, t) {
    g.state = 'serve';
    g.t = t;
    g.rally = 0;
    g.trail.length = 0;
    g.ball.spin = 0;
    g.serveNow = false;
    g.p.aimRally = -1;
    g.c.aimRally = -1;
    g.msg = g.server === 'you' ? 'YOUR SERVE' : 'CPU SERVE';
    g.msgT = Math.min(t, 1.1);
}

function burst(g, x, y, color, n, spd) {
    for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = spd * (0.3 + Math.random() * 0.7);
        const life = 0.25 + Math.random() * 0.45;
        g.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, color, size: Math.random() < 0.3 ? 2 : 1 });
    }
    if (g.parts.length > 180) g.parts.splice(0, g.parts.length - 180);
}

// Where will the ball cross lineY? Straight line + wall folds (+ some spin read).
function predictX(b, lineY, spinRead) {
    if (!b.vy) return b.x;
    const t = (lineY - b.y) / b.vy;
    if (t < 0) return b.x;
    let x = b.x + b.vx * t + 0.35 * b.spin * spinRead * t * t;
    const R = LW - B;
    x = ((x % (2 * R)) + 2 * R) % (2 * R);
    if (x > R) x = 2 * R - x;
    return x;
}

function aiMove(g, pad, side, dt, D) {
    const b = g.ball;
    pad.timer -= dt;
    if (pad.timer <= 0) {
        pad.timer = D.react * (0.75 + Math.random() * 0.5);
        const coming = g.state === 'play' && (side === 'cpu' ? b.vy < 0 : b.vy > 0);
        if (g.state === 'serve' && g.server === side) {
            if (pad.aimRally !== -2) { pad.aimRally = -2; pad.serveX = LW / 2 + (Math.random() * 2 - 1) * LW * 0.28; }
            pad.target = pad.serveX;
        } else if (coming) {
            if (pad.aimRally !== g.rally) {
                pad.aimRally = g.rally;
                pad.aim = (Math.random() * 2 - 1) * PW * D.aim;
                pad.miss = (Math.random() * 2 - 1) * D.err * PW * (0.5 + b.speed / maxSpeed(g));
            }
            const lineY = side === 'cpu' ? CPU_Y + PH : youY(g.LH) - B;
            const limit = D.err > 0.4 ? 99 : PW / 2;
            pad.target = predictX(b, lineY, D.spinRead) + B / 2 + clamp(pad.aim + pad.miss, -limit, limit);
        } else {
            pad.target = LW / 2 + (b.x + B / 2 - LW / 2) * 0.3;
        }
    }
    const m = D.speed * dt;
    pad.x = clamp(pad.x + clamp(pad.target - pad.x, -m, m), PW / 2, LW - PW / 2);
}

function hitPaddle(g, pad, dir, color, ev) {
    const b = g.ball;
    const o = clamp((b.x + B / 2 - pad.x) / (PW / 2 + B / 2), -1, 1);
    b.speed = Math.min(maxSpeed(g), b.speed * 1.055 + 2);
    const ang = o * 1.0;
    b.vx = Math.sin(ang) * b.speed;
    b.vy = dir * Math.cos(ang) * b.speed;
    // edge hits curve the ball back in; a moving paddle brushes extra spin on
    const edge = Math.abs(o) > 0.55 ? (Math.abs(o) - 0.55) / 0.45 : 0;
    b.spin = clamp(-Math.sign(o) * edge * 240 + pad.v * 0.3, -280, 280);
    g.rally += 1;
    g.bestRally = Math.max(g.bestRally, g.rally);
    pad.hitT = 1;
    const hot = g.rally >= HEAT_AT;
    burst(g, b.x + B / 2, b.y + (dir < 0 ? B : 0), hot ? HOT_C : color, hot ? 16 : 10, hot ? 80 : 60);
    if (g.rally === HEAT_AT) { g.msg = 'HEAT! x2'; g.msgT = 0.9; ev.push('heat'); }
    else if (Math.abs(b.spin) > 110) { g.msg = 'SPIN!'; g.msgT = 0.55; ev.push('spin'); } else ev.push('hit');
}

function scorePoint(g, side, ev) {
    const b = g.ball;
    const hot = g.rally >= HEAT_AT;
    g[side] = Math.min(WIN, g[side] + (hot ? 2 : 1));
    if (hot && side === 'you') g.heatPts += 1;
    g.state = 'point';
    g.t = 1.0;
    burst(g, clamp(b.x, 4, LW - 4), side === 'you' ? 2 : g.LH - 2, hot ? HOT_C : side === 'you' ? YOU_C : CPU_C, hot ? 40 : 26, hot ? 120 : 90);
    g.server = g.server === 'you' ? 'cpu' : 'you';
    if (g[side] >= WIN) {
        g.winner = side;
        g.t = 1.3;
        g.msg = side === 'you' ? 'YOU WIN!' : 'CPU WINS';
    } else {
        g.msg = side === 'you' ? (hot ? 'HOT POINT +2' : 'POINT!') : (hot ? 'CPU +2' : 'MISSED!');
    }
    g.msgT = g.t;
    ev.push(side === 'you' ? 'point' : 'miss');
}

function stepBall(g, h, ev) {
    const b = g.ball;
    b.vx += b.spin * h;
    b.spin *= Math.exp(-1.1 * h);
    // keep constant speed, never too flat
    const minVy = b.speed * 0.42;
    if (Math.abs(b.vy) < minVy) b.vy = (b.vy < 0 ? -1 : 1) * minVy;
    const k = b.speed / Math.hypot(b.vx, b.vy);
    b.vx *= k; b.vy *= k;
    const py = b.y;
    b.x += b.vx * h;
    b.y += b.vy * h;
    if (b.x < 0) { b.x = 0; b.vx = Math.abs(b.vx); b.spin *= 0.5; ev.push('wall'); }
    if (b.x > LW - B) { b.x = LW - B; b.vx = -Math.abs(b.vx); b.spin *= 0.5; ev.push('wall'); }
    const yy = youY(g.LH);
    if (b.vy > 0 && py + B <= yy + 0.01 && b.y + B >= yy && b.x + B >= g.p.x - PW / 2 - 1 && b.x <= g.p.x + PW / 2 + 1) {
        b.y = yy - B;
        hitPaddle(g, g.p, -1, YOU_C, ev);
    }
    const cy = CPU_Y + PH;
    if (b.vy < 0 && py >= cy - 0.01 && b.y <= cy && b.x + B >= g.c.x - PW / 2 - 1 && b.x <= g.c.x + PW / 2 + 1) {
        b.y = cy;
        hitPaddle(g, g.c, 1, CPU_C, ev);
    }
    if (b.y > g.LH + 6) scorePoint(g, 'cpu', ev);
    else if (b.y < -B - 6) scorePoint(g, 'you', ev);
}

function update(g, dt, ev) {
    const D = g.D || DIFFS[g.diff] || DIFFS.normal;
    const { p, c, ball: b } = g;
    p.hitT = Math.max(0, p.hitT - dt * 6);
    c.hitT = Math.max(0, c.hitT - dt * 6);
    // paddles
    const px0 = p.x;
    if (g.demo) aiMove(g, p, 'you', dt, DIFFS.normal);
    else {
        if (g.keys) p.target = clamp(p.target + g.keys * 220 * dt, PW / 2, LW - PW / 2);
        p.x = clamp(p.x + (p.target - p.x) * Math.min(1, dt * 28), PW / 2, LW - PW / 2);
    }
    p.v = dt > 0 ? (p.x - px0) / dt : 0;
    const cx0 = c.x;
    aiMove(g, c, 'cpu', dt, g.demo ? DIFFS.normal : D);
    c.v = dt > 0 ? (c.x - cx0) / dt : 0;

    // particles
    for (let i = g.parts.length - 1; i >= 0; i--) {
        const q = g.parts[i];
        q.x += q.vx * dt; q.y += q.vy * dt;
        const damp = Math.pow(0.94, dt * 60);
        q.vx *= damp; q.vy *= damp;
        q.life -= dt;
        if (q.life <= 0) g.parts.splice(i, 1);
    }
    if (g.msgT > 0) g.msgT -= dt;
    // trail ticks at a fixed ~60 Hz cadence so its length is the same at any refresh rate
    g.trAcc = (g.trAcc || 0) + dt;
    const trTick = g.trAcc >= 0.0155;
    if (trTick) g.trAcc = Math.max(0, g.trAcc - 1 / 60);

    if (g.state === 'serve') {
        const srv = g.server === 'you' ? p : c;
        b.x = srv.x - B / 2;
        b.y = g.server === 'you' ? youY(g.LH) - B - 1 : CPU_Y + PH + 1;
        g.t -= dt;
        if (g.t <= 0 || g.serveNow) {
            const dir = g.server === 'you' ? -1 : 1;
            const a = (Math.random() * 2 - 1) * 0.35;
            b.speed = baseSpeed(g);
            b.vx = Math.sin(a) * b.speed;
            b.vy = dir * Math.cos(a) * b.speed;
            b.spin = 0;
            g.state = 'play';
            g.msgT = Math.min(g.msgT, 0.15);
            ev.push('serve');
        }
        return;
    }
    if (g.state === 'point') {
        g.t -= dt;
        if (trTick && g.trail.length) g.trail.shift();
        if (g.t <= 0) {
            if (g.winner) { g.state = 'done'; ev.push('over'); } else toServe(g, 1.0);
        }
        return;
    }
    if (g.state !== 'play') return;
    const steps = Math.max(1, Math.ceil((b.speed * dt) / 2));
    const h = dt / steps;
    for (let i = 0; i < steps && g.state === 'play'; i++) stepBall(g, h, ev);
    if (!trTick) return;
    g.trail.push({ x: b.x, y: b.y, s: Math.abs(b.spin) > 60 });
    if (g.trail.length > (g.rally >= HEAT_AT ? 14 : 8)) g.trail.shift();
    if (g.trail.length > 14) g.trail.shift();
}

/// ── renderer ────────────────────────────────────────────────────
// Static table + glows are pre-rendered once per size; the frame only blits and fills rects.
function glowSprite(px, rgb, a) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = Math.max(4, Math.round(px));
    const x = cv.getContext('2d');
    const m = cv.width / 2;
    const rg = x.createRadialGradient(m, m, 0, m, m, m);
    rg.addColorStop(0, `rgba(${rgb},${a})`); rg.addColorStop(0.35, `rgba(${rgb},${a * 0.4})`); rg.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = rg; x.fillRect(0, 0, cv.width, cv.height);
    return cv;
}
function buildArt(view) {
    const { S, LH } = view;
    const table = document.createElement('canvas');
    table.width = Math.round(LW * S); table.height = Math.round(LH * S);
    const x = table.getContext('2d');
    const R = (X, Y, w, h) => {
        const x0 = Math.round(X * S), y0 = Math.round(Y * S);
        x.fillRect(x0, y0, Math.max(1, Math.round((X + w) * S) - x0), Math.max(1, Math.round((Y + h) * S) - y0));
    };
    const bg = x.createLinearGradient(0, 0, 0, table.height);
    bg.addColorStop(0, '#0a0614'); bg.addColorStop(0.5, '#03070d'); bg.addColorStop(1, '#03101a');
    x.fillStyle = bg; x.fillRect(0, 0, table.width, table.height);
    // soft spotlights on each half
    for (const [cy, rgb] of [[LH * 0.25, '255,95,210'], [LH * 0.75, '77,243,255']]) {
        const rg = x.createRadialGradient(LW / 2 * S, cy * S, 0, LW / 2 * S, cy * S, LW * 0.75 * S);
        rg.addColorStop(0, `rgba(${rgb},0.10)`); rg.addColorStop(1, `rgba(${rgb},0)`);
        x.fillStyle = rg; x.fillRect(0, 0, table.width, table.height);
    }
    // fine court grid
    x.fillStyle = 'rgba(150,200,255,0.045)';
    for (let gx = 20; gx < LW; gx += 20) R(gx, 0, 0.35, LH);
    for (let gy = 20; gy < LH; gy += 20) R(0, gy, LW, 0.35);
    x.fillStyle = 'rgba(180,220,255,0.16)';
    for (let y = 2; y < LH; y += 6) { R(1, y, 1, 3); R(LW - 2, y, 1, 3); }
    x.fillStyle = 'rgba(220,240,255,0.35)';
    for (let nx = 3; nx < LW - 3; nx += 7) R(nx, LH / 2 - 1, 4, 2);
    const ng = x.createLinearGradient(0, (LH / 2 - 6) * S, 0, (LH / 2 + 6) * S);
    ng.addColorStop(0, 'rgba(220,240,255,0)'); ng.addColorStop(0.5, 'rgba(220,240,255,0.08)'); ng.addColorStop(1, 'rgba(220,240,255,0)');
    x.fillStyle = ng; x.fillRect(0, (LH / 2 - 6) * S, table.width, 12 * S);
    const gs = 22 * S;
    return {
        table,
        ball: glowSprite(gs, '255,244,194', 0.8),
        spin: glowSprite(gs, '255,179,71', 0.85),
        hot: glowSprite(gs * 1.4, '255,122,61', 0.95),
        you: glowSprite(gs, '77,243,255', 0.7),
        cpu: glowSprite(gs, '255,95,210', 0.7),
    };
}

function draw(ctx, g, view, art, time) {
    const { S } = view;
    const LH = g.LH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(art.table, 0, 0, ctx.canvas.width, ctx.canvas.height);
    // device-pixel snapped rect → crisp pixel art at any scale
    const R = (x, y, w, h) => {
        const x0 = Math.round(x * S), y0 = Math.round(y * S);
        ctx.fillRect(x0, y0, Math.max(1, Math.round((x + w) * S) - x0), Math.max(1, Math.round((y + h) * S) - y0));
    };
    const glow = (sp, cx, cy, w, h = w) => ctx.drawImage(sp, cx * S - (w * S) / 2, cy * S - (h * S) / 2, w * S, h * S);
    const digits = (n, cx, y, px, color) => {
        const s = String(n);
        const w = (s.length * 4 - 1) * px;
        let x = cx - w / 2;
        ctx.fillStyle = color;
        for (const ch of s) {
            const rows = DIGITS[ch];
            rows.forEach((row, ry) => [...row].forEach((v, rx) => { if (v === '1') R(x + rx * px, y + ry * px, px, px); }));
            x += 4 * px;
        }
    };

    const hot = g.rally >= HEAT_AT && g.state === 'play';
    if (hot) {
        ctx.fillStyle = `rgba(255,90,40,${(0.05 + 0.03 * Math.sin(time * 8)).toFixed(3)})`;
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    digits(g.cpu, LW / 2, LH * 0.25 - 12, 5, 'rgba(255,95,210,0.14)');
    digits(g.you, LW / 2, LH * 0.75 - 12, 5, 'rgba(77,243,255,0.14)');

    const showBall = g.state === 'play' || g.state === 'serve';
    const b = g.ball;
    ctx.globalCompositeOperation = 'lighter';
    // ball trail
    if (showBall) {
        g.trail.forEach((t, i) => {
            const k = (i + 1) / (g.trail.length + 1);
            ctx.globalAlpha = k * (hot ? 0.55 : 0.35);
            ctx.fillStyle = hot ? HOT_C : t.s ? '#ffb347' : BALL_C;
            const sz = hot ? B * (0.5 + k * 0.6) : B - 1;
            R(t.x + B / 2 - sz / 2, t.y + B / 2 - sz / 2, sz, sz);
        });
        ctx.globalAlpha = 1;
    }
    // paddle + ball glows
    glow(art.cpu, g.c.x, CPU_Y + PH / 2, PW * 1.7, 18);
    glow(art.you, g.p.x, youY(LH) + PH / 2, PW * 1.7, 18);
    if (showBall) glow(hot ? art.hot : Math.abs(b.spin) > 60 ? art.spin : art.ball, b.x + B / 2, b.y + B / 2, hot ? 30 + Math.sin(time * 20) * 3 : 22);
    ctx.globalCompositeOperation = 'source-over';

    // paddles: squash a little on impact
    const paddle = (pad, y, color, down) => {
        const k = pad.hitT;
        const w = PW * (1 + 0.14 * k), h = PH * (1 - 0.3 * k);
        const yy = y + (down ? 0 : PH - h);
        ctx.fillStyle = color;
        R(pad.x - w / 2, yy, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.65)'; R(pad.x - w / 2 + 1, yy, w - 2, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.28)'; R(pad.x - w / 2, yy + h - 1, w, 1);
        if (k > 0.05) { ctx.fillStyle = `rgba(255,255,255,${(k * 0.5).toFixed(3)})`; R(pad.x - w / 2, yy, w, h); }
    };
    paddle(g.c, CPU_Y, CPU_C, true);
    paddle(g.p, youY(LH), YOU_C, false);

    if (showBall) {
        ctx.fillStyle = hot ? '#ffd7a8' : BALL_C;
        R(b.x, b.y, B, B);
        ctx.fillStyle = '#ffffff'; R(b.x, b.y, 1.4, 1.4);
    }

    // sparks
    ctx.globalCompositeOperation = 'lighter';
    for (const q of g.parts) {
        ctx.globalAlpha = Math.max(0, q.life / q.max);
        ctx.fillStyle = q.color;
        R(q.x, q.y, q.size, q.size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // centre message (outlined text, no per-frame shadow blur)
    if (!g.demo && g.msgT > 0 && g.msg) {
        const appear = Math.min(1, g.msgT * 4);
        ctx.globalAlpha = appear;
        const big = g.msg.startsWith('HEAT') || g.msg.startsWith('HOT');
        ctx.font = `900 ${Math.round((big ? 12 : 10) * S)}px ui-monospace, Menlo, Consolas, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        const col = big ? HOT_C : g.msg === 'SPIN!' ? '#ffb347' : (g.msg.startsWith('YOU') || g.msg === 'POINT!') ? YOU_C : g.msg === 'MISSED!' || g.msg.startsWith('CPU') ? CPU_C : '#e8f6ff';
        const y = g.msg === 'SPIN!' || g.msg.startsWith('HEAT') ? g.ball.y + (g.ball.vy > 0 ? -14 : 18) : LH / 2 + (g.server === 'you' ? 20 : -20);
        const X = (LW / 2) * S, Y = clamp(y, 16, LH - 16) * S;
        ctx.strokeStyle = 'rgba(2,4,9,0.85)'; ctx.lineWidth = 3 * S; ctx.strokeText(g.msg, X, Y);
        ctx.fillStyle = col;
        ctx.fillText(g.msg, X, Y);
        ctx.globalAlpha = 1;
    }
}

// ── UI bits ─────────────────────────────────────────────────────
function ScoreChip({ label, value, color, align }) {
    return (
        <div className={`flex flex-col ${align === 'right' ? 'items-end' : 'items-start'}`}>
            <span className="text-[10px] font-black tracking-[0.3em]" style={{ color, opacity: 0.8 }}>{label}</span>
            <motion.span key={value} initial={{ scale: 1.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 480, damping: 14 }}
                className="font-mono text-3xl font-black leading-none tabular-nums" style={{ color, textShadow: `0 0 12px ${color}aa, 0 2px 0 rgba(0,0,0,.5)` }}>{value}</motion.span>
        </div>
    );
}

const CTA = 'rounded-2xl font-display text-lg font-black text-[#032029] bg-gradient-to-b from-[#b8fbff] to-[#22d3ee] shadow-[0_4px_0_#0e6b80] active:translate-y-[2px] active:shadow-[0_2px_0_#0e6b80] flex items-center justify-center gap-1.5';

function Card({ children }) {
    return (
        <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 grid place-items-center bg-[#020409]/75 px-4"
        >
            <motion.div
                initial={{ scale: 0.85, y: 14 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                className="w-full max-w-[290px] text-center rounded-3xl px-5 py-6 border border-cyan-300/20 bg-[linear-gradient(180deg,rgba(18,32,56,.96),rgba(6,10,20,.96))] shadow-[0_20px_50px_rgba(0,0,0,.6),inset_0_1px_0_rgba(255,255,255,.12)]"
            >
                {children}
            </motion.div>
        </motion.div>
    );
}

function EndCard({ result, wins, bestRally, onHome, onAgain, onLevel }) {
    const open = !!result;
    const col = result?.won ? YOU_C : CPU_C;
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="end" className="fixed inset-0 z-[80] grid place-items-center px-6 bg-[#03050d]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.8, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                        className="w-full max-w-[320px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: `linear-gradient(180deg,${col},#1e3a5f 55%,${result.won ? CPU_C : YOU_C})` }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-6 text-center" style={{ background: 'linear-gradient(180deg,#123049,#060b17)' }}>
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: `radial-gradient(closest-side, ${col}40, transparent)` }} />
                            {result.newRally ? (
                                <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                    className="relative mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                    <Crown size={13} /> NEW BEST RALLY
                                </motion.div>
                            ) : <div className="relative text-[11px] font-black tracking-[0.35em] text-white/60">{DIFFS[result.diff].label.toUpperCase()} MATCH</div>}
                            <div className="relative mt-1 font-display text-3xl font-black" style={{ color: col, textShadow: `0 0 18px ${col}88` }}>{result.won ? 'YOU WIN!' : 'CPU WINS'}</div>
                            <div className="relative mt-2 flex items-center justify-center gap-3 font-display text-6xl font-black tabular-nums leading-none">
                                <span style={{ color: YOU_C }}>{result.you}</span>
                                <span className="text-white/30 text-3xl">–</span>
                                <span style={{ color: CPU_C }}>{result.cpu}</span>
                            </div>
                            <div className="relative mt-3 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best rally {bestRally} · Wins {wins}</div>
                            <div className="relative mt-4 grid grid-cols-3 gap-2">
                                {[['RALLY', result.bestRally], ['HEAT PTS', result.heatPts], ['LEVEL', DIFFS[result.diff].label]].map(([k, v]) => (
                                    <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                        <div className="text-[10px] font-black tracking-[0.15em] text-white/50">{k}</div>
                                        <div className="font-mono text-base font-black text-amber-200">{v}</div>
                                    </div>
                                ))}
                            </div>
                            <div className="relative mt-5 flex gap-2">
                                <button onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><House size={17} /> Home</button>
                                <button onClick={onAgain} className={`flex-[1.5] min-h-[48px] ${CTA}`}><RotateCcw size={18} /> Play again</button>
                            </div>
                            <button onClick={onLevel} className="relative mt-2 w-full min-h-[44px] rounded-xl text-sm font-bold text-white/70 bg-white/5 border border-white/10">Change level</button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

function HowTo({ open, onPlay }) {
    const lines = [
        ['Drag anywhere to move', 'your paddle is at the bottom · tap to serve'],
        ['Hit with the edge to spin', 'first to 7 points wins the match'],
        ['Heat rally', `keep a rally going for ${HEAT_AT} hits: the ball turns hot and that point counts double`],
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="howto" className="fixed inset-0 z-[85] grid place-items-center px-6 bg-[#03050d]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        className="w-full max-w-[320px] rounded-[24px] p-[2px]" style={{ background: `linear-gradient(160deg,${YOU_C},#1e3a5f 50%,${CPU_C})` }}>
                        <div className="rounded-[22px] px-5 py-5" style={{ background: 'linear-gradient(180deg,#123049,#060b17)' }}>
                            <div className="text-[11px] font-black tracking-[0.35em] text-cyan-300/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display text-2xl font-extrabold text-center">Paddle Duel</div>
                            <div className="mt-4 space-y-2.5">
                                {lines.map(([a, b], i) => (
                                    <div key={a} className="flex items-start gap-3">
                                        <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#032029]" style={{ background: i === 2 ? 'linear-gradient(180deg,#ffd0a8,#ff7a3d)' : 'linear-gradient(180deg,#b8fbff,#22d3ee)' }}>{i === 2 ? <Flame size={15} /> : i + 1}</span>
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

export default function PaddleDuel() {
    const navigate = useNavigate();
    const [phase, setPhase] = useState('menu'); // menu | playing | paused | over
    const [diff, setDiff] = useState('normal');
    const [hud, setHud] = useState({ you: 0, cpu: 0, rally: 0 });
    const [wins, setWins] = useState(readWins);
    const [bestRally, setBestRally] = useState(() => readNum(RALLY_KEY));
    const [result, setResult] = useState(null);
    const [howto, setHowto] = useState(() => readNum(SEEN_KEY) !== 1);

    const wrapRef = useRef(null);
    const canvasRef = useRef(null);
    const G = useRef(null);
    const viewRef = useRef(null);
    const artRef = useRef(null);
    const phaseRef = useRef('menu');
    const dragRef = useRef(null);

    const goPhase = useCallback((p) => { phaseRef.current = p; setPhase(p); }, []);

    // ── size canvas from the available space (crisp, DPR capped at 2) ──
    useEffect(() => {
        const wrap = wrapRef.current;
        const cv = canvasRef.current;
        const fit = () => {
            const w = wrap.clientWidth - 14;
            const h = wrap.clientHeight - 14;
            if (w < 50 || h < 50) return;
            const aspect = clamp(h / w, 1.25, 2.05);
            const cssW = Math.floor(Math.min(w, h / aspect, 460));
            const cssH = Math.floor(cssW * aspect);
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            cv.style.width = `${cssW}px`;
            cv.style.height = `${cssH}px`;
            cv.width = Math.round(cssW * dpr);
            cv.height = Math.round(cssH * dpr);
            const LH = (LW * cssH) / cssW;
            viewRef.current = { cssW, cssH, dpr, S: cv.width / LW, LH };
            artRef.current = buildArt(viewRef.current);
            const g = G.current;
            if (!g) G.current = makeGame(LH, 'normal', true);
            else if (Math.abs(g.LH - LH) > 0.5) {
                const r = LH / g.LH;
                g.ball.y *= r;
                g.trail.length = 0;
                g.LH = LH;
            }
        };
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(wrap);
        return () => ro.disconnect();
    }, []);

    // ── 60fps loop, delta-time, stops while the app is hidden ──
    useEffect(() => {
        const ctx = canvasRef.current.getContext('2d');
        let raf = 0;
        let last = 0;
        let running = false;
        let shown = { you: -1, cpu: -1, rally: -1 };

        const handle = (g, ev) => {
            if (g.demo) {
                if (ev.includes('over') && viewRef.current) G.current = makeGame(viewRef.current.LH, 'normal', true);
                return;
            }
            for (const e of ev) {
                if (e === 'hit') playSound('tick');
                else if (e === 'spin') { playSound('tick'); playSound('boost', { haptic: false }); }
                else if (e === 'heat') { playSound('boost'); playSound('combo', { haptic: false, shakeScreen: false }); }
                else if (e === 'wall') playSound('move', { haptic: false });
                else if (e === 'serve') playSound('pop', { haptic: false });
                else if (e === 'point') playSound('coin');
                else if (e === 'miss') { playSound('error', { shakeScreen: false }); shake('soft'); }
                else if (e === 'over') {
                    const won = g.winner === 'you';
                    let w = readWins();
                    if (won) { w += 1; saveWins(w); }
                    setWins(w);
                    const prevRally = readNum(RALLY_KEY);
                    const newRally = g.bestRally > prevRally && g.bestRally >= 5;
                    if (g.bestRally > prevRally) { saveNum(RALLY_KEY, g.bestRally); setBestRally(g.bestRally); }
                    setResult({ won, you: g.you, cpu: g.cpu, bestRally: g.bestRally, diff: g.diff, heatPts: g.heatPts, newRally });
                    goPhase('over');
                    reportGame(won ? 'win' : 'lose', { bonus: Math.min(80, g.bestRally * 3 + g.heatPts * 8 + (won && g.diff === 'hard' ? 20 : 0)) });
                    playSound(won ? 'win' : 'lose');
                }
            }
        };

        const frame = (t) => {
            raf = requestAnimationFrame(frame);
            const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
            last = t;
            const g = G.current;
            const view = viewRef.current;
            const art = artRef.current;
            if (!g || !view || !art) return;
            const ph = phaseRef.current;
            if (ph === 'playing' || (ph === 'menu' && g.demo)) {
                const ev = [];
                update(g, dt, ev);
                if (ev.length) handle(g, ev);
                if (!g.demo && (g.you !== shown.you || g.cpu !== shown.cpu || g.rally !== shown.rally)) {
                    shown = { you: g.you, cpu: g.cpu, rally: g.rally };
                    setHud(shown);
                }
            }
            draw(ctx, G.current, view, art, t / 1000);
        };
        const start = () => {
            if (running) return;
            running = true;
            last = 0;
            raf = requestAnimationFrame(frame);
        };
        const stop = () => { running = false; cancelAnimationFrame(raf); };
        const onVis = () => {
            if (document.hidden) {
                stop();
                if (phaseRef.current === 'playing') goPhase('paused');
            } else start();
        };
        const keyDir = { ArrowLeft: -1, ArrowRight: 1, a: -1, d: 1, A: -1, D: 1 };
        const held = new Set();
        const onKey = (e) => {
            const g = G.current;
            if (e.type === 'keydown' && (e.key === 'Escape' || e.key === 'p' || e.key === 'P')) {
                if (phaseRef.current === 'playing') goPhase('paused');
                else if (phaseRef.current === 'paused') goPhase('playing');
                return;
            }
            if (e.key in keyDir) {
                if (e.type === 'keydown') held.add(e.key); else held.delete(e.key);
                let k = 0;
                held.forEach((key) => { k += keyDir[key]; });
                if (g && !g.demo) g.keys = clamp(k, -1, 1);
                e.preventDefault();
            }
            if (e.type === 'keydown' && e.key === ' ' && g && !g.demo && g.state === 'serve' && g.server === 'you') g.serveNow = true;
        };
        document.addEventListener('visibilitychange', onVis);
        window.addEventListener('keydown', onKey);
        window.addEventListener('keyup', onKey);
        start();
        return () => {
            stop();
            document.removeEventListener('visibilitychange', onVis);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('keyup', onKey);
        };
    }, [goPhase]);

    const startMatch = (d = diff) => {
        const view = viewRef.current;
        if (!view) return;
        G.current = makeGame(view.LH, d, false);
        setHud({ you: 0, cpu: 0, rally: 0 });
        setResult(null);
        goPhase('playing');
        playSound('turn');
    };
    const toMenu = () => {
        const view = viewRef.current;
        if (view) G.current = makeGame(view.LH, 'normal', true);
        setResult(null);
        goPhase('menu');
    };
    const openHelp = () => { if (phaseRef.current === 'playing') goPhase('paused'); setHowto(true); };
    const playFromHelp = () => {
        saveNum(SEEN_KEY, 1);
        setHowto(false);
        if (phaseRef.current === 'paused') goPhase('playing');
        else if (phaseRef.current === 'menu') startMatch();
    };

    // ── drag anywhere: relative movement (instant on pointerdown), tap to serve ──
    const onDown = (e) => {
        if (e.target.closest?.('button')) return;
        const g = G.current;
        if (phaseRef.current !== 'playing' || !g || g.demo) return;
        dragRef.current = { x: e.clientX, start: g.p.target, moved: 0 };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onMove = (e) => {
        const d = dragRef.current;
        const g = G.current;
        const view = viewRef.current;
        if (!d || !g || !view) return;
        const dx = e.clientX - d.x;
        d.moved = Math.max(d.moved, Math.abs(dx));
        g.p.target = clamp(d.start + (dx / view.cssW) * LW * 1.25, PW / 2, LW - PW / 2);
    };
    const onUp = () => {
        const d = dragRef.current;
        const g = G.current;
        dragRef.current = null;
        if (d && g && d.moved < 6 && g.state === 'serve' && g.server === 'you') g.serveNow = true;
    };

    const D = DIFFS[diff];
    const heat = hud.rally >= HEAT_AT && phase === 'playing';

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#103a5c_0%,#0a1630_50%,#03050d_100%)]">
            <style>{`
                .pd-scan{background:repeating-linear-gradient(0deg,rgba(0,0,0,.24) 0px,rgba(0,0,0,.24) 1px,transparent 1px,transparent 3px);}
                .pd-vig{background:radial-gradient(ellipse at center,transparent 55%,rgba(0,0,0,.55) 100%);}
                .pd-glass{background:linear-gradient(160deg,rgba(255,255,255,.08) 0%,transparent 30%);}
                .pd-title{text-shadow:0 0 18px rgba(77,243,255,.55),0 3px 0 #0b3a52;}
                .pd-orb{position:absolute;border-radius:9999px;will-change:transform;pointer-events:none;}
                @keyframes pd-d1{from{transform:translate3d(-6vw,-3vh,0) scale(1)}to{transform:translate3d(8vw,5vh,0) scale(1.12)}}
                @keyframes pd-d2{from{transform:translate3d(6vw,4vh,0) scale(1.08)}to{transform:translate3d(-7vw,-5vh,0) scale(.95)}}
                .pd-orb1{width:90vmax;height:90vmax;left:-45vmax;top:-45vmax;background:radial-gradient(closest-side,rgba(255,95,210,.13),transparent);animation:pd-d1 17s ease-in-out infinite alternate;}
                .pd-orb2{width:85vmax;height:85vmax;right:-45vmax;bottom:-42vmax;background:radial-gradient(closest-side,rgba(77,243,255,.14),transparent);animation:pd-d2 21s ease-in-out infinite alternate;}
                @keyframes pd-flame{0%,100%{transform:scale(1)}50%{transform:scale(1.15)}}
                .pd-flame{animation:pd-flame .5s ease-in-out infinite;}
            `}</style>
            <div className="pd-orb pd-orb1" />
            <div className="pd-orb pd-orb2" />

            <header className="relative flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center">
                    <div className="font-display font-extrabold text-lg leading-tight tracking-wide">Paddle Duel</div>
                    <div className="text-[10px] font-bold tracking-[0.25em] text-cyan-200/70">
                        {phase === 'menu' ? 'RETRO CLASSIC' : `${D.label.toUpperCase()} · FIRST TO ${WIN}`}
                    </div>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button
                    onClick={() => (phase === 'playing' ? goPhase('paused') : phase === 'paused' ? goPhase('playing') : null)}
                    disabled={phase !== 'playing' && phase !== 'paused'}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30"
                    aria-label={phase === 'paused' ? 'Resume' : 'Pause'}
                >
                    {phase === 'paused' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            {/* HUD */}
            <div className="relative px-3 pb-2">
                <div className="mx-auto max-w-[460px] flex items-center justify-between rounded-2xl bg-black/40 border px-4 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,.08)] transition-colors duration-300"
                    style={{ borderColor: heat ? 'rgba(255,122,61,.6)' : 'rgba(255,255,255,.1)', boxShadow: heat ? '0 0 18px rgba(255,122,61,.35), inset 0 1px 0 rgba(255,255,255,.08)' : undefined }}>
                    <ScoreChip label="YOU" value={hud.you} color={YOU_C} />
                    <div className="text-center">
                        <div className="text-[10px] font-black tracking-[0.3em] text-white/50 flex items-center justify-center gap-1">
                            {heat ? <><Flame size={11} className="text-orange-400 pd-flame" /><span className="text-orange-300">HEAT x2</span></> : 'RALLY'}
                        </div>
                        <motion.div key={hud.rally} initial={{ scale: 1.35 }} animate={{ scale: 1 }} className="font-mono text-xl font-black tabular-nums" style={{ color: heat ? '#ffb07a' : '#fde68a', textShadow: heat ? '0 0 12px rgba(255,122,61,.8)' : '0 0 10px rgba(255,200,90,.6)' }}>
                            {hud.rally}
                        </motion.div>
                        <div className="mt-0.5 flex gap-[2px] justify-center">
                            {Array.from({ length: HEAT_AT }).map((_, i) => (
                                <span key={i} className="w-[6px] h-[3px] rounded-full" style={{ background: i < hud.rally ? (heat ? HOT_C : '#fcd34d') : 'rgba(255,255,255,.12)' }} />
                            ))}
                        </div>
                    </div>
                    <ScoreChip label="CPU" value={hud.cpu} color={CPU_C} align="right" />
                </div>
            </div>

            <main
                className="relative flex-1 min-h-0 px-3 pb-[max(env(safe-area-inset-bottom),10px)] touch-none"
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            >
                <div ref={wrapRef} className="w-full h-full flex items-center justify-center">
                    <div className="relative rounded-[22px] p-[6px]" style={{ background: 'linear-gradient(160deg,#3c4d6b 0%,#161e30 40%,#0a0e18 100%)', boxShadow: '0 18px 40px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.2), inset 0 -2px 0 rgba(0,0,0,.4)' }}>
                        <div className="relative rounded-[16px] overflow-hidden" style={{ boxShadow: '0 0 0 1px #000, 0 0 26px rgba(77,243,255,.16)' }}>
                            <canvas ref={canvasRef} className="block" />
                            <div className="pd-scan absolute inset-0 pointer-events-none opacity-60" />
                            <div className="pd-vig absolute inset-0 pointer-events-none" />
                            <div className="pd-glass absolute inset-0 pointer-events-none" />

                            <AnimatePresence>
                                {phase === 'menu' && (
                                    <Card key="menu">
                                        <div className="text-[10px] font-black tracking-[0.35em] text-cyan-300/80">RETRO CLASSIC</div>
                                        <div className="pd-title mt-1 font-mono text-[34px] leading-[1.05] font-black text-cyan-100">PADDLE<br />DUEL</div>
                                        <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-amber-200 bg-black/40 border border-white/10 px-3 py-1 rounded-full">
                                            <Crown size={13} /> Wins {wins} · Best rally {bestRally}
                                        </div>
                                        <div className="mt-4 grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-black/40 border border-white/10">
                                            {Object.entries(DIFFS).map(([k, v]) => (
                                                <button
                                                    key={k}
                                                    onClick={() => setDiff(k)}
                                                    className={`min-h-[40px] py-2 rounded-xl text-xs font-black transition-colors ${diff === k ? 'text-slate-900' : 'text-white/70'}`}
                                                    style={diff === k ? { background: v.color, boxShadow: `0 0 14px ${v.color}88` } : undefined}
                                                >
                                                    {v.label}
                                                </button>
                                            ))}
                                        </div>
                                        <button onClick={() => startMatch()} className={`w-full mt-4 min-h-[48px] ${CTA}`}>
                                            <Play size={18} fill="currentColor" /> Play
                                        </button>
                                        <div className="mt-3 text-[11px] text-white/55">Drag to move · {HEAT_AT}-hit rallies score double</div>
                                    </Card>
                                )}
                                {phase === 'paused' && (
                                    <Card key="pause">
                                        <div className="font-mono text-2xl font-black text-cyan-100 pd-title">PAUSED</div>
                                        <div className="mt-1 text-sm text-white/60">You {hud.you} – {hud.cpu} CPU</div>
                                        <button onClick={() => goPhase('playing')} className={`w-full mt-4 min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> Resume</button>
                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                            <button onClick={() => startMatch()} className="min-h-[44px] flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><RotateCcw size={15} /> Restart</button>
                                            <button onClick={() => navigate('/')} className="min-h-[44px] flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
                                        </div>
                                    </Card>
                                )}
                            </AnimatePresence>
                        </div>
                    </div>
                </div>
            </main>

            <EndCard result={phase === 'over' && !howto ? result : null} wins={wins} bestRally={bestRally}
                onHome={() => navigate('/')} onAgain={() => startMatch(result?.diff || diff)} onLevel={toMenu} />
            <HowTo open={howto} onPlay={playFromHelp} />
        </div>
    );
}
