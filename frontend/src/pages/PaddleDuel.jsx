import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, House, Trophy } from 'lucide-react';
import { playSound } from '../utils/audio';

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
    const g = {
        LH, diff, demo, you: 0, cpu: 0, server: demo ? 'cpu' : 'you', rally: 0, bestRally: 0, winner: null,
        p: { x: LW / 2, v: 0, target: LW / 2, timer: 0, aim: 0, miss: 0, aimRally: -1, serveX: LW / 2 },
        c: { x: LW / 2, v: 0, target: LW / 2, timer: 0, aim: 0, miss: 0, aimRally: -1, serveX: LW / 2 },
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
    burst(g, b.x + B / 2, b.y + (dir < 0 ? B : 0), color, 10, 60);
    if (Math.abs(b.spin) > 110) { g.msg = 'SPIN!'; g.msgT = 0.55; ev.push('spin'); } else ev.push('hit');
}

function scorePoint(g, side, ev) {
    const b = g.ball;
    g[side] += 1;
    g.state = 'point';
    g.t = 1.0;
    burst(g, clamp(b.x, 4, LW - 4), side === 'you' ? 2 : g.LH - 2, side === 'you' ? YOU_C : CPU_C, 26, 90);
    g.server = g.server === 'you' ? 'cpu' : 'you';
    if (g[side] >= WIN) {
        g.winner = side;
        g.t = 1.3;
        g.msg = side === 'you' ? 'YOU WIN!' : 'CPU WINS';
    } else {
        g.msg = side === 'you' ? 'POINT!' : 'MISSED!';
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
    const D = DIFFS[g.diff] || DIFFS.normal;
    const { p, c, ball: b } = g;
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
        q.vx *= 0.94; q.vy *= 0.94;
        q.life -= dt;
        if (q.life <= 0) g.parts.splice(i, 1);
    }
    if (g.msgT > 0) g.msgT -= dt;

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
        if (g.trail.length) g.trail.shift();
        if (g.t <= 0) {
            if (g.winner) { g.state = 'done'; ev.push('over'); } else toServe(g, 1.0);
        }
        return;
    }
    if (g.state !== 'play') return;
    const steps = Math.max(1, Math.ceil((b.speed * dt) / 2));
    const h = dt / steps;
    for (let i = 0; i < steps && g.state === 'play'; i++) stepBall(g, h, ev);
    g.trail.push({ x: b.x, y: b.y, s: Math.abs(b.spin) > 60 });
    if (g.trail.length > 8) g.trail.shift();
}

// ── renderer ────────────────────────────────────────────────────
function draw(ctx, g, view) {
    const { S, dpr } = view;
    const LH = g.LH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#03070d';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    // device-pixel snapped rect → crisp pixel art at any scale
    const R = (x, y, w, h) => {
        const x0 = Math.round(x * S), y0 = Math.round(y * S);
        ctx.fillRect(x0, y0, Math.max(1, Math.round((x + w) * S) - x0), Math.max(1, Math.round((y + h) * S) - y0));
    };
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

    // table halves, rails, net
    ctx.fillStyle = 'rgba(255,95,210,0.04)'; R(0, 0, LW, LH / 2);
    ctx.fillStyle = 'rgba(77,243,255,0.04)'; R(0, LH / 2, LW, LH / 2);
    ctx.fillStyle = 'rgba(180,220,255,0.16)';
    for (let y = 2; y < LH; y += 6) { R(1, y, 1, 3); R(LW - 2, y, 1, 3); }
    ctx.fillStyle = 'rgba(220,240,255,0.35)';
    for (let x = 3; x < LW - 3; x += 7) R(x, LH / 2 - 1, 4, 2);
    digits(g.cpu, LW / 2, LH * 0.25 - 12, 5, 'rgba(255,95,210,0.14)');
    digits(g.you, LW / 2, LH * 0.75 - 12, 5, 'rgba(77,243,255,0.14)');

    // ball trail
    const showBall = g.state === 'play' || g.state === 'serve';
    if (showBall) {
        g.trail.forEach((t, i) => {
            ctx.globalAlpha = ((i + 1) / (g.trail.length + 1)) * 0.35;
            ctx.fillStyle = t.s ? '#ffb347' : BALL_C;
            R(t.x + 0.5, t.y + 0.5, B - 1, B - 1);
        });
        ctx.globalAlpha = 1;
    }

    // paddles (phosphor glow)
    const paddle = (x, y, color) => {
        ctx.shadowBlur = 10 * dpr;
        ctx.shadowColor = color;
        ctx.fillStyle = color;
        R(x - PW / 2, y, PW, PH);
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; R(x - PW / 2 + 1, y, PW - 2, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.28)'; R(x - PW / 2, y + PH - 1, PW, 1);
    };
    paddle(g.c.x, CPU_Y, CPU_C);
    paddle(g.p.x, youY(LH), YOU_C);

    if (showBall) {
        const b = g.ball;
        ctx.shadowBlur = 12 * dpr;
        ctx.shadowColor = Math.abs(b.spin) > 60 ? '#ffb347' : BALL_C;
        ctx.fillStyle = BALL_C;
        R(b.x, b.y, B, B);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff'; R(b.x, b.y, 1, 1);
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

    // centre message
    if (!g.demo && g.msgT > 0 && g.msg) {
        ctx.globalAlpha = Math.min(1, g.msgT * 4);
        ctx.font = `900 ${Math.round(10 * S)}px ui-monospace, Menlo, Consolas, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const col = g.msg === 'SPIN!' ? '#ffb347' : (g.msg.startsWith('YOU') || g.msg === 'POINT!') ? YOU_C : g.msg === 'MISSED!' || g.msg.startsWith('CPU W') ? CPU_C : '#e8f6ff';
        ctx.shadowBlur = 14 * dpr;
        ctx.shadowColor = col;
        ctx.fillStyle = col;
        const y = g.msg === 'SPIN!' ? g.ball.y + (g.ball.vy > 0 ? -14 : 18) : LH / 2 + (g.server === 'you' ? 20 : -20);
        ctx.fillText(g.msg, (LW / 2) * S, clamp(y, 16, LH - 16) * S);
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
    }
}

// ── UI bits ─────────────────────────────────────────────────────
function ScoreChip({ label, value, color, align }) {
    return (
        <div className={`flex flex-col ${align === 'right' ? 'items-end' : 'items-start'}`}>
            <span className="text-[10px] font-black tracking-[0.3em]" style={{ color, opacity: 0.8 }}>{label}</span>
            <span className="font-mono text-3xl font-black leading-none tabular-nums" style={{ color, textShadow: `0 0 12px ${color}aa, 0 2px 0 rgba(0,0,0,.5)` }}>{value}</span>
        </div>
    );
}

function Card({ children }) {
    return (
        <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-20 grid place-items-center bg-[#020409]/70 backdrop-blur-[2px] px-4"
        >
            <motion.div
                initial={{ scale: 0.9, y: 12 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                className="w-full max-w-[290px] text-center rounded-3xl px-5 py-6 border border-cyan-300/20 bg-[linear-gradient(180deg,rgba(18,32,56,.95),rgba(6,10,20,.95))] shadow-[0_20px_50px_rgba(0,0,0,.6),inset_0_1px_0_rgba(255,255,255,.12)]"
            >
                {children}
            </motion.div>
        </motion.div>
    );
}

export default function PaddleDuel() {
    const navigate = useNavigate();
    const [phase, setPhase] = useState('menu'); // menu | playing | paused | over
    const [diff, setDiff] = useState('normal');
    const [hud, setHud] = useState({ you: 0, cpu: 0, rally: 0 });
    const [wins, setWins] = useState(readWins);
    const [result, setResult] = useState(null);

    const wrapRef = useRef(null);
    const canvasRef = useRef(null);
    const G = useRef(null);
    const viewRef = useRef(null);
    const phaseRef = useRef('menu');
    const dragRef = useRef(null);

    const goPhase = useCallback((p) => { phaseRef.current = p; setPhase(p); }, []);

    // ── size canvas from the available space (crisp with devicePixelRatio) ──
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
            const dpr = Math.min(3, window.devicePixelRatio || 1);
            cv.style.width = `${cssW}px`;
            cv.style.height = `${cssH}px`;
            cv.width = Math.round(cssW * dpr);
            cv.height = Math.round(cssH * dpr);
            const LH = (LW * cssH) / cssW;
            viewRef.current = { cssW, cssH, dpr, S: cv.width / LW, LH };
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
                else if (e === 'wall') playSound('move', { haptic: false });
                else if (e === 'serve') playSound('pop', { haptic: false });
                else if (e === 'point') playSound('coin');
                else if (e === 'miss') playSound('error', { shakeScreen: false });
                else if (e === 'over') {
                    const won = g.winner === 'you';
                    let w = readWins();
                    if (won) { w += 1; saveWins(w); }
                    setWins(w);
                    setResult({ won, you: g.you, cpu: g.cpu, bestRally: g.bestRally, diff: g.diff });
                    goPhase('over');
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
            if (!g || !view) return;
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
            draw(ctx, G.current, view);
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

    // ── drag anywhere: relative movement, tap to serve ──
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

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#103a5c_0%,#0a1630_50%,#03050d_100%)]">
            <style>{`
                .pd-scan{background:repeating-linear-gradient(0deg,rgba(0,0,0,.24) 0px,rgba(0,0,0,.24) 1px,transparent 1px,transparent 3px);}
                .pd-vig{background:radial-gradient(ellipse at center,transparent 55%,rgba(0,0,0,.55) 100%);}
                .pd-glass{background:linear-gradient(160deg,rgba(255,255,255,.08) 0%,transparent 30%);}
                .pd-title{text-shadow:0 0 18px rgba(77,243,255,.55),0 3px 0 #0b3a52;}
            `}</style>

            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center">
                    <div className="font-display font-extrabold text-lg leading-tight tracking-wide">Paddle Duel</div>
                    <div className="text-[10px] font-bold tracking-[0.25em] text-cyan-200/70">
                        {phase === 'menu' ? 'RETRO CLASSIC' : `${D.label.toUpperCase()} · FIRST TO ${WIN}`}
                    </div>
                </div>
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
            <div className="px-3 pb-2">
                <div className="mx-auto max-w-[460px] flex items-center justify-between rounded-2xl bg-black/40 border border-white/10 px-4 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]">
                    <ScoreChip label="YOU" value={hud.you} color={YOU_C} />
                    <div className="text-center">
                        <div className="text-[10px] font-black tracking-[0.3em] text-white/50">RALLY</div>
                        <motion.div key={hud.rally} initial={{ scale: 1.35 }} animate={{ scale: 1 }} className="font-mono text-xl font-black tabular-nums text-amber-200" style={{ textShadow: '0 0 10px rgba(255,200,90,.6)' }}>
                            {hud.rally}
                        </motion.div>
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
                                            <Trophy size={13} /> Wins {wins}
                                        </div>
                                        <div className="mt-4 grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-black/40 border border-white/10">
                                            {Object.entries(DIFFS).map(([k, v]) => (
                                                <button
                                                    key={k}
                                                    onClick={() => setDiff(k)}
                                                    className={`py-2 rounded-xl text-xs font-black transition-colors ${diff === k ? 'text-slate-900' : 'text-white/70'}`}
                                                    style={diff === k ? { background: v.color, boxShadow: `0 0 14px ${v.color}88` } : undefined}
                                                >
                                                    {v.label}
                                                </button>
                                            ))}
                                        </div>
                                        <button onClick={() => startMatch()} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#22d3ee,#0e7490)' }}>
                                            <Play size={18} /> Play
                                        </button>
                                        <div className="mt-3 text-[11px] text-white/55">Drag anywhere to move · edge hits spin</div>
                                    </Card>
                                )}
                                {phase === 'paused' && (
                                    <Card key="pause">
                                        <div className="font-mono text-2xl font-black text-cyan-100 pd-title">PAUSED</div>
                                        <div className="mt-1 text-sm text-white/60">You {hud.you} – {hud.cpu} CPU</div>
                                        <button onClick={() => goPhase('playing')} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#22d3ee,#0e7490)' }}><Play size={18} /> Resume</button>
                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                            <button onClick={() => startMatch()} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><RotateCcw size={15} /> Restart</button>
                                            <button onClick={() => navigate('/')} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
                                        </div>
                                    </Card>
                                )}
                                {phase === 'over' && result && (
                                    <Card key="over">
                                        <div className="text-[10px] font-black tracking-[0.35em]" style={{ color: result.won ? YOU_C : CPU_C }}>{DIFFS[result.diff].label.toUpperCase()} MATCH</div>
                                        <div className="mt-1 font-mono text-3xl font-black" style={{ color: result.won ? YOU_C : CPU_C, textShadow: `0 0 18px ${result.won ? YOU_C : CPU_C}88` }}>
                                            {result.won ? 'YOU WIN!' : 'CPU WINS'}
                                        </div>
                                        <div className="mt-3 flex items-center justify-center gap-3 font-mono text-4xl font-black tabular-nums">
                                            <span style={{ color: YOU_C }}>{result.you}</span>
                                            <span className="text-white/30 text-2xl">–</span>
                                            <span style={{ color: CPU_C }}>{result.cpu}</span>
                                        </div>
                                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                                            <div className="rounded-xl bg-black/40 border border-white/10 py-2"><div className="text-white/50 font-bold">BEST RALLY</div><div className="font-mono text-lg font-black text-amber-200">{result.bestRally}</div></div>
                                            <div className="rounded-xl bg-black/40 border border-white/10 py-2"><div className="text-white/50 font-bold">TOTAL WINS</div><div className="font-mono text-lg font-black text-amber-200">{wins}</div></div>
                                        </div>
                                        <button onClick={() => startMatch(result.diff)} className="btn-primary w-full mt-4" style={{ background: 'linear-gradient(135deg,#22d3ee,#0e7490)' }}><RotateCcw size={18} /> Play again</button>
                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                            <button onClick={toMenu} className="py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold">Level</button>
                                            <button onClick={() => navigate('/')} className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
                                        </div>
                                    </Card>
                                )}
                            </AnimatePresence>
                        </div>
                    </div>
                </div>
            </main>
        </div>
    );
}
