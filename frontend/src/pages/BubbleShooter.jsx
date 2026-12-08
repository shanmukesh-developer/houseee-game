import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, RotateCcw, Star, Repeat, CircleHelp, ChevronRight } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound, shake } from '../utils/audio';
import { comboSound, burst as rushBurst, popText, praise, flyCoins } from '../utils/rush';
import { reportGame } from '../utils/rewards';

// ── Bubble Shooter (solo) ───────────────────────────────────────
// Hex grid, aim + bank shots, match 3+, falling orphans, ceiling drops.
const COLS = 11;
const START_ROWS = 6;
const MAX_ROWS = 15;
// gentle endless ramp: new rows come a little sooner only every 4 levels, never faster than every 4 misses
const missesFor = (lvl) => Math.max(4, 7 - Math.floor((lvl - 1) / 4));
const paletteSize = (lvl) => Math.min(6, 3 + Math.floor((lvl + 1) / 3)); // 3,4,4,4,5,5,5,6…
const startRows = (lvl) => START_ROWS + Math.min(2, Math.floor((lvl - 1) / 3));
const SEEN_KEY = 'sv_seen_bubbleshooter';
const HS_KEY = 'sv_bubble_best';
const COLORS = ['#ff4d6d', '#ffb703', '#22d3c5', '#3a86ff', '#a259ff', '#3ddc84'];
// a faint symbol inside each colour so colour isn't the only signal
const GLYPH = { '#ff4d6d': 'heart', '#ffb703': 'star', '#22d3c5': 'drop', '#3a86ff': 'diamond', '#a259ff': 'moon', '#3ddc84': 'leaf' };

const rnd = (n) => Math.floor(Math.random() * n);

// ── bubble sprites: drawn once per colour/size, then blitted (smooth on phones) ──
const spriteCache = new Map();
function glyphPath(ctx, kind, r) {
    ctx.beginPath();
    if (kind === 'heart') { ctx.moveTo(0, r * 0.55); ctx.bezierCurveTo(-r * 1.1, -r * 0.1, -r * 0.45, -r * 0.95, 0, -r * 0.35); ctx.bezierCurveTo(r * 0.45, -r * 0.95, r * 1.1, -r * 0.1, 0, r * 0.55); }
    else if (kind === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.42 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } }
    else if (kind === 'drop') { ctx.moveTo(0, -r); ctx.bezierCurveTo(r * 0.9, -r * 0.1, r * 0.75, r * 0.8, 0, r * 0.8); ctx.bezierCurveTo(-r * 0.75, r * 0.8, -r * 0.9, -r * 0.1, 0, -r); }
    else if (kind === 'diamond') { ctx.moveTo(0, -r); ctx.lineTo(r * 0.75, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.75, 0); }
    else if (kind === 'moon') { ctx.arc(0, 0, r * 0.85, Math.PI * 0.35, Math.PI * 1.65, false); ctx.arc(r * 0.35, 0, r * 0.62, Math.PI * 1.55, Math.PI * 0.45, true); }
    else { ctx.ellipse(0, 0, r * 0.45, r * 0.9, Math.PI / 4, 0, Math.PI * 2); }
    ctx.closePath();
}
function bubbleSprite(color, R, dpr) {
    const key = `${color}|${R.toFixed(2)}|${dpr}`;
    let c = spriteCache.get(key);
    if (c) return c;
    const pad = Math.ceil(R * 0.3);
    const size = Math.ceil((R * 2 + pad * 2) * dpr);
    c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    x.scale(dpr, dpr);
    const m = R + pad, r = R * 0.96;
    // soft contact shadow
    x.fillStyle = 'rgba(0,10,30,0.35)';
    x.beginPath(); x.ellipse(m, m + r * 0.18, r * 0.95, r * 0.9, 0, 0, Math.PI * 2); x.fill();
    // glossy body
    const g = x.createRadialGradient(m - r * 0.35, m - r * 0.42, r * 0.08, m, m, r);
    g.addColorStop(0, shade(color, 0.7)); g.addColorStop(0.32, shade(color, 0.12)); g.addColorStop(0.78, color); g.addColorStop(1, shade(color, -0.5));
    x.fillStyle = g;
    x.beginPath(); x.arc(m, m, r, 0, Math.PI * 2); x.fill();
    // bounce light from below
    const b = x.createRadialGradient(m, m + r * 0.75, 0, m, m + r * 0.75, r * 0.8);
    b.addColorStop(0, 'rgba(255,255,255,0.35)'); b.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = b;
    x.beginPath(); x.arc(m, m, r, 0, Math.PI * 2); x.fill();
    // glyph
    x.save(); x.translate(m, m + r * 0.04); x.fillStyle = 'rgba(255,255,255,0.32)'; glyphPath(x, GLYPH[color] || 'leaf', r * 0.4); x.fill(); x.restore();
    // rim + specular
    x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = r * 0.07;
    x.beginPath(); x.arc(m, m, r * 0.9, Math.PI * 0.95, Math.PI * 1.75); x.stroke();
    x.fillStyle = 'rgba(255,255,255,0.88)';
    x.beginPath(); x.ellipse(m - r * 0.34, m - r * 0.44, r * 0.3, r * 0.15, -0.6, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.arc(m + r * 0.32, m - r * 0.52, r * 0.07, 0, Math.PI * 2); x.fill();
    c.pad = pad;
    spriteCache.set(key, c);
    if (spriteCache.size > 80) spriteCache.delete(spriteCache.keys().next().value);
    return c;
}

function makeRow(colorsInPlay, cols) {
    return Array.from({ length: cols }, () => colorsInPlay[rnd(colorsInPlay.length)]);
}

export default function BubbleShooter() {
    const navigate = useNavigate();
    const canvasRef = useRef(null);
    const wrapRef = useRef(null);
    const G = useRef(null);           // mutable game state for the render loop
    const [score, setScore] = useState(0);
    const [best, setBest] = useState(() => { try { return +localStorage.getItem(HS_KEY) || 0; } catch { return 0; } });
    const [level, setLevel] = useState(1);
    const [gameOver, setGameOver] = useState(false);
    const [toast, setToast] = useState(null);
    const [, force] = useState(0);
    const [streak, setStreak] = useState(0);
    const [levelDone, setLevelDone] = useState(null); // { level, bonus }
    const [howOpen, setHowOpen] = useState(() => { try { return !localStorage.getItem(SEEN_KEY); } catch { return false; } });
    const scoreChip = useRef(null);
    const closeHow = () => { setHowOpen(false); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ } };
    // canvas coords → screen coords for the DOM rush overlays
    const toScreen = (x, y) => { const r = canvasRef.current?.getBoundingClientRect(); return r ? { x: r.left + x, y: r.top + y } : { x, y }; };
    const clampX = (x) => Math.min(window.innerWidth - 90, Math.max(90, x));

    const say = (text) => { setToast({ text, id: Date.now() }); setTimeout(() => setToast(null), 1100); };

    // ── geometry ────────────────────────────────────────────────
    const layout = () => {
        const wrap = wrapRef.current;
        const W = Math.min(wrap.clientWidth, 520);
        const H = wrap.clientHeight;
        const R = W / (COLS * 2 + 1);
        const rowH = R * Math.sqrt(3);
        return { W, H, R, rowH, shooterY: H - R * 3.2 };
    };
    const cellCenter = (row, col, L, shift) => {
        const odd = (row + shift) % 2 === 1;
        return { x: L.R + col * 2 * L.R + (odd ? L.R : 0) + L.R * 0.0, y: L.R + row * L.rowH };
    };
    const colsInRow = (row, shift) => ((row + shift) % 2 === 1 ? COLS - 1 : COLS);

    const colorsInPlay = (grid) => {
        const set = new Set();
        grid.forEach(r => r.forEach(c => c && set.add(c)));
        return set.size ? [...set] : COLORS.slice(0, 4);
    };

    const newGame = useCallback((lvl = 1, keepScore = false) => {
        const palette = COLORS.slice(0, paletteSize(lvl));
        const grid = [];
        for (let r = 0; r < MAX_ROWS; r++) {
            const row = Array(COLS).fill(null);
            if (r < startRows(lvl)) {
                const n = r % 2 === 1 ? COLS - 1 : COLS;
                for (let c = 0; c < n; c++) row[c] = palette[rnd(palette.length)];
            }
            grid.push(row);
        }
        G.current = {
            grid, shift: 0, palette,
            current: palette[rnd(palette.length)], next: palette[rnd(palette.length)],
            aim: null, lastAim: -Math.PI / 2, shot: null, misses: 0, perDrop: missesFor(lvl), dropAnim: 0,
            pops: [], floaters: [],
            particles: [], falling: [], score: keepScore ? (G.current?.score || 0) : 0,
            streak: 0, rescued: false, bestShown: keepScore ? !!G.current?.bestShown : false, almost: false, startBest: keepScore ? (G.current?.startBest ?? 0) : (() => { try { return +localStorage.getItem(HS_KEY) || 0; } catch { return 0; } })(),
        };
        setStreak(0);
        setLevelDone(null);
        setLevel(lvl);
        if (!keepScore) setScore(0);
        setGameOver(false);
        force(x => x + 1);
    }, []);

    useEffect(() => { newGame(1); }, [newGame]);

    // ── neighbours on the hex grid ──────────────────────────────
    const neighbours = (r, c, shift) => {
        const odd = (r + shift) % 2 === 1;
        const d = odd
            ? [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, 0], [1, 1]]
            : [[0, -1], [0, 1], [-1, -1], [-1, 0], [1, -1], [1, 0]];
        return d.map(([dr, dc]) => [r + dr, c + dc]).filter(([rr, cc]) => rr >= 0 && rr < MAX_ROWS && cc >= 0 && cc < colsInRow(rr, shift));
    };

    const flood = (g, r, c, shift, same) => {
        const target = g.grid[r][c];
        const seen = new Set([`${r},${c}`]);
        const stack = [[r, c]];
        while (stack.length) {
            const [cr, cc] = stack.pop();
            neighbours(cr, cc, shift).forEach(([nr, nc]) => {
                const k = `${nr},${nc}`;
                if (seen.has(k) || !g.grid[nr][nc]) return;
                if (same && g.grid[nr][nc] !== target) return;
                seen.add(k);
                stack.push([nr, nc]);
            });
        }
        return [...seen].map(k => k.split(',').map(Number));
    };

    const burst = (x, y, color, n = 10) => {
        const g = G.current;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const sp = 1.5 + Math.random() * 3.5;
            g.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1, life: 1, color, r: 2 + Math.random() * 3 });
        }
    };

    // ── landing a shot ──────────────────────────────────────────
    const land = (L, x, y, color, bounced = false) => {
        const g = G.current;
        // nearest empty cell
        let bestCell = null, bestD = Infinity;
        for (let r = 0; r < MAX_ROWS; r++) {
            for (let c = 0; c < colsInRow(r, g.shift); c++) {
                if (g.grid[r][c]) continue;
                const p = cellCenter(r, c, L, g.shift);
                const d = (p.x - x) ** 2 + (p.y - y) ** 2;
                if (d < bestD) { bestD = d; bestCell = [r, c]; }
            }
        }
        if (!bestCell) return;
        const [r, c] = bestCell;
        g.grid[r][c] = color;

        const group = flood(g, r, c, g.shift, true);
        if (group.length >= 3) {
            group.forEach(([gr, gc], i) => {
                const p = cellCenter(gr, gc, L, g.shift);
                g.pops.push({ x: p.x, y: p.y, color: g.grid[gr][gc], delay: i * 0.035, t: 0, burst: false });
                g.grid[gr][gc] = null;
            });
            // orphans: anything not connected to the top row falls
            const anchored = new Set();
            for (let cc = 0; cc < colsInRow(0, g.shift); cc++) {
                if (g.grid[0][cc]) flood(g, 0, cc, g.shift, false).forEach(([ar, ac]) => anchored.add(`${ar},${ac}`));
            }
            let dropped = 0;
            for (let rr = 0; rr < MAX_ROWS; rr++) {
                for (let cc = 0; cc < COLS; cc++) {
                    if (g.grid[rr][cc] && !anchored.has(`${rr},${cc}`)) {
                        const p = cellCenter(rr, cc, L, g.shift);
                        g.falling.push({ x: p.x, y: p.y, vy: -1 - Math.random() * 2.5, vx: (Math.random() - 0.5) * 2.4, color: g.grid[rr][cc], pts: 25 * Math.max(1, Math.floor(dropped / 3)) });
                        g.grid[rr][cc] = null;
                        dropped++;
                    }
                }
            }
            g.streak += 1;
            const k = g.streak;
            const bank = bounced ? 50 : 0;
            const pts = group.length * 10 * Math.min(4, 1 + Math.floor((k - 1) / 2)) + dropped * 25 * Math.max(1, Math.floor(dropped / 3)) + bank;
            const hitAt = cellCenter(r, c, L, g.shift);
            g.floaters.push({ x: hitAt.x, y: hitAt.y, text: `+${pts}`, t: 0, big: group.length >= 5 || dropped >= 3 });
            g.score += pts;
            setScore(g.score);
            setStreak(k);
            g.misses = 0;
            // rush: every pop in a row climbs in pitch
            comboSound(k + (dropped >= 3 ? 2 : 0), { base: 523.25 });
            const scr = toScreen(hitAt.x, hitAt.y);
            if (dropped >= 4) {
                playSound('combo', { shakeScreen: false });
                popText(dropped >= 8 ? `MEGA AVALANCHE!` : `AVALANCHE ×${dropped}`, { x: window.innerWidth / 2, y: scr.y + 40, size: dropped >= 8 ? 46 : 36, tone: 'gold' });
                if (scoreChip.current) flyCoins(scr, scoreChip.current, Math.min(12, dropped));
                if (dropped >= 8) shake('soft');
            } else if (bank) {
                popText('BANK SHOT! +50', { x: clampX(scr.x), y: scr.y - 20, size: 28, tone: 'cyan', duration: 0.9 });
            } else if (k >= 3) {
                popText(`${praise(k - 2)} ×${k}`, { x: clampX(scr.x), y: scr.y - 20, size: Math.min(42, 24 + k * 3), tone: k >= 6 ? 'gold' : 'pink', duration: 0.9 });
            } else if (group.length >= 5) {
                popText('Super pop!', { x: clampX(scr.x), y: scr.y - 20, size: 28, tone: 'pink', duration: 0.9 });
            }
            if (k >= 3) rushBurst(scr.x, scr.y, { count: Math.min(30, 8 + k * 3), spread: 60 + k * 8, colors: [color, '#fff', '#fde047'] });
            // tease: almost clear
            const left = g.grid.reduce((a, row) => a + row.filter(Boolean).length, 0);
            if (left > 0 && left <= 6 && !g.almost) { g.almost = true; popText('ALMOST CLEAR!', { y: window.innerHeight * 0.3, size: 34, tone: 'green' }); }
            // chase: passing your best mid-game
            if (!g.bestShown && g.startBest > 0 && g.score > g.startBest) {
                g.bestShown = true;
                comboSound(9, { base: 659.25 });
                popText('NEW BEST!', { y: window.innerHeight * 0.22, size: 40, tone: 'gold' });
            }
        } else {
            playSound('place', { shakeScreen: false });
            if (g.streak >= 3) popText('Streak over', { x: window.innerWidth / 2, y: window.innerHeight * 0.55, size: 20, tone: 'cyan', duration: 0.7 });
            g.streak = 0;
            setStreak(0);
            g.misses += 1;
            if (g.misses >= g.perDrop) {
                g.misses = 0;
                // ceiling drops: new row on top
                g.shift = (g.shift + 1) % 2;
                g.grid.pop();
                g.grid.unshift(Array(COLS).fill(null));
                const row = makeRow(colorsInPlay(g.grid), colsInRow(0, g.shift));
                row.forEach((col, i) => { g.grid[0][i] = col; });
                g.dropAnim = 1;
                playSound('hit');
                say('Watch out — new row!');
            }
        }

        // win / lose checks
        const any = g.grid.some(row => row.some(Boolean));
        if (!any) {
            const bonus = 500 + level * 100 + (g.rescued ? 0 : 300);
            g.score += bonus;
            setScore(g.score);
            playSound('win', { shakeScreen: false });
            comboSound(10, { base: 659.25 });
            popText(`LEVEL ${level} CLEAR!`, { size: 44, tone: 'gold', duration: 1.3 });
            [0.2, 0.5, 0.8].forEach((fx, i) => setTimeout(() => rushBurst(window.innerWidth * fx, window.innerHeight * 0.35, { count: 32, spread: 150, colors: COLORS }), i * 160));
            reportGame('win', { bonus: Math.min(40, 10 + level * 3) });
            setTimeout(() => setLevelDone({ level, bonus }), 900);
        } else {
            const lowest = g.grid.reduce((m, row, ri) => (row.some(Boolean) ? ri : m), 0);
            const danger = cellCenter(lowest, 0, L, g.shift).y + L.R >= L.shooterY - L.R * 1.2;
            if (danger && !g.rescued) {
                // stress-free: one free rescue per level clears the two lowest rows
                g.rescued = true;
                for (let rr = lowest; rr >= Math.max(0, lowest - 1); rr--) {
                    for (let cc = 0; cc < COLS; cc++) {
                        if (!g.grid[rr][cc]) continue;
                        const p = cellCenter(rr, cc, L, g.shift);
                        g.falling.push({ x: p.x, y: p.y, vy: -1 - Math.random() * 2, vx: (Math.random() - 0.5) * 2.4, color: g.grid[rr][cc], pts: 5 });
                        g.grid[rr][cc] = null;
                    }
                }
                g.misses = 0;
                playSound('boost', { shakeScreen: false });
                comboSound(6);
                popText('SAVED! 🛟', { y: window.innerHeight * 0.45, size: 42, tone: 'green', duration: 1.2 });
                setTimeout(() => popText('Free rescue used', { y: window.innerHeight * 0.52, size: 18, tone: 'cyan', duration: 1 }), 500);
            } else if (danger) {
                playSound('lose');
                reportGame(g.score > (Number(localStorage.getItem(HS_KEY) || 0) || best) ? 'best' : 'lose', { bonus: Math.min(40, level * 4) });
                setGameOver(true);
                force(x => x + 1);
                try { if (g.score > (+localStorage.getItem(HS_KEY) || 0)) { localStorage.setItem(HS_KEY, String(g.score)); setBest(g.score); } } catch { /* ignore */ }
            }
        }
        // next bubble only uses colours still on the board
        const pal = colorsInPlay(g.grid);
        g.current = pal.includes(g.next) ? g.next : pal[rnd(pal.length)];
        g.next = pal[rnd(pal.length)];
        force(x => x + 1);
        if (g.score > best) { setBest(g.score); try { localStorage.setItem(HS_KEY, String(g.score)); } catch { /* ignore */ } }
    };

    // ── render + physics loop ───────────────────────────────────
    useEffect(() => {
        let raf;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        let last = performance.now();

        const drawBubble = (x, y, r, color, alpha = 1, scale = 1) => {
            const sp = bubbleSprite(color, r, dpr);
            const w = sp.width / dpr * scale;
            ctx.globalAlpha = alpha;
            ctx.drawImage(sp, x - w / 2, y - w / 2, w, w);
            ctx.globalAlpha = 1;
        };

        // where would the current aim land? returns the dotted path + target cell
        const traceAim = (L, g, angle) => {
            let x = L.W / 2, y = L.shooterY, vx = Math.cos(angle), vy = Math.sin(angle);
            const pts = [];
            const step = L.R * 0.5;
            for (let i = 0; i < 500; i++) {
                x += vx * step; y += vy * step;
                if (x < L.R) { x = L.R; vx = -vx; }
                if (x > L.W - L.R) { x = L.W - L.R; vx = -vx; }
                pts.push([x, y]);
                let hit = y <= L.R;
                if (!hit) {
                    const rc = Math.round((y - L.R) / L.rowH);
                    for (let r = Math.max(0, rc - 1); r <= Math.min(MAX_ROWS - 1, rc + 1) && !hit; r++) {
                        for (let c = 0; c < COLS; c++) {
                            if (!g.grid[r][c]) continue;
                            const p = cellCenter(r, c, L, g.shift);
                            if ((p.x - x) ** 2 + (p.y - y) ** 2 < (L.R * 1.75) ** 2) { hit = true; break; }
                        }
                    }
                }
                if (hit) {
                    let best = null, bd = Infinity;
                    for (let r = 0; r < MAX_ROWS; r++) for (let c = 0; c < colsInRow(r, g.shift); c++) {
                        if (g.grid[r][c]) continue;
                        const p = cellCenter(r, c, L, g.shift);
                        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
                        if (d < bd) { bd = d; best = p; }
                    }
                    return { pts, land: best };
                }
            }
            return { pts, land: null };
        };

        const frame = (now) => {
            const dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            const fs = dt * 60; // per-frame tuning was authored at 60 Hz
            const g = G.current;
            if (!g || !wrapRef.current) { raf = requestAnimationFrame(frame); return; }
            const L = layout();
            if (canvas.width !== Math.round(L.W * dpr) || canvas.height !== Math.round(L.H * dpr)) {
                canvas.width = Math.round(L.W * dpr); canvas.height = Math.round(L.H * dpr);
                canvas.style.width = `${L.W}px`; canvas.style.height = `${L.H}px`;
            }
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, L.W, L.H);
            const t = now / 1000;

            // danger line: brighter as the stack gets close
            const lowest = g.grid.reduce((m, row, ri) => (row.some(Boolean) ? ri : m), 0);
            const dangerY = L.shooterY - L.R * 1.2;
            const near = Math.max(0, 1 - (dangerY - cellCenter(lowest, 0, L, g.shift).y) / (L.rowH * 3));
            ctx.strokeStyle = `rgba(255,${Math.round(120 - near * 60)},${Math.round(120 - near * 60)},${0.18 + near * (0.35 + 0.25 * Math.sin(t * 8))})`;
            ctx.lineWidth = 2;
            ctx.setLineDash([8, 7]);
            ctx.beginPath(); ctx.moveTo(4, dangerY); ctx.lineTo(L.W - 4, dangerY); ctx.stroke();
            ctx.setLineDash([]);

            // grid (eases down when a new row arrives)
            g.dropAnim = Math.max(0, g.dropAnim - dt * 4.5);
            const dropOff = -L.rowH * g.dropAnim * g.dropAnim;
            for (let r = 0; r < MAX_ROWS; r++) {
                for (let c = 0; c < COLS; c++) {
                    const col = g.grid[r][c];
                    if (!col) continue;
                    const p = cellCenter(r, c, L, g.shift);
                    drawBubble(p.x, p.y + dropOff, L.R, col);
                }
            }

            const sx = L.W / 2, sy = L.shooterY;
            const aiming = g.aim != null && !g.shot && !gameOverRef.current;
            if (g.aim != null) g.lastAim = g.aim;

            // aim guide: flowing dots in the bubble's colour + ghost ring where it lands
            if (aiming) {
                const { pts, land } = traceAim(L, g, g.aim);
                const flow = (t * 2.5) % 1;
                ctx.fillStyle = g.current;
                for (let i = 0; i < pts.length; i += 3) {
                    const idx = Math.min(pts.length - 1, Math.floor(i + flow * 3));
                    const [x, y] = pts[idx];
                    const fade = 1 - (i / pts.length) * 0.6;
                    ctx.globalAlpha = 0.85 * fade;
                    ctx.beginPath(); ctx.arc(x, y, Math.max(1.6, L.R * 0.16) * fade, 0, Math.PI * 2); ctx.fill();
                }
                ctx.globalAlpha = 1;
                if (land) {
                    drawBubble(land.x, land.y, L.R, g.current, 0.3);
                    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
                    ctx.lineWidth = 2;
                    ctx.setLineDash([4, 4]);
                    ctx.lineDashOffset = -t * 20;
                    ctx.beginPath(); ctx.arc(land.x, land.y, L.R * 0.92, 0, Math.PI * 2); ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.lineDashOffset = 0;
                }
            }

            // flying shot with a short comet trail
            if (g.shot) {
                const s = g.shot;
                // 3 velocity-steps per 60 Hz frame, time-scaled; each sub-step moves at most one
                // velocity length so a long frame can't tunnel through bubbles
                let move = 3 * dt * 60;
                while (move > 1e-6) {
                    const f = Math.min(1, move); move -= f;
                    s.x += s.vx * f; s.y += s.vy * f;
                    if (s.x < L.R) { s.x = L.R; s.vx = -s.vx; s.bounced = true; playSound('tick', { haptic: false }); }
                    if (s.x > L.W - L.R) { s.x = L.W - L.R; s.vx = -s.vx; s.bounced = true; playSound('tick', { haptic: false }); }
                    let hit = s.y <= L.R;
                    if (!hit) {
                        outer: for (let r = 0; r < MAX_ROWS; r++) {
                            for (let c = 0; c < COLS; c++) {
                                if (!g.grid[r][c]) continue;
                                const p = cellCenter(r, c, L, g.shift);
                                if ((p.x - s.x) ** 2 + (p.y - s.y) ** 2 < (L.R * 1.75) ** 2) { hit = true; break outer; }
                            }
                        }
                    }
                    if (hit) { land(L, s.x, s.y, s.color, s.bounced); g.shot = null; break; }
                }
                if (g.shot) {
                    for (let k = 3; k >= 1; k--) drawBubble(g.shot.x - g.shot.vx * k * 1.6, g.shot.y - g.shot.vy * k * 1.6, L.R * (1 - k * 0.15), g.shot.color, 0.18 * (4 - k));
                    drawBubble(g.shot.x, g.shot.y, L.R, g.shot.color);
                }
            }

            // pops: swell + fade, then shards (one after another for a satisfying ripple)
            g.pops = g.pops.filter(pp => {
                pp.t += dt;
                const k = (pp.t - pp.delay) / 0.16;
                if (k < 0) { drawBubble(pp.x, pp.y, L.R, pp.color); return true; }
                if (!pp.burst) { pp.burst = true; burst(pp.x, pp.y, pp.color, 7); }
                if (k >= 1) return false;
                drawBubble(pp.x, pp.y, L.R, pp.color, 1 - k, 1 + k * 0.45);
                ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`;
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(pp.x, pp.y, L.R * (1 + k * 0.9), 0, Math.PI * 2); ctx.stroke();
                return true;
            });

            // falling orphans: drop, then cash in at the bottom
            g.falling = g.falling.filter(f => {
                f.vy += 0.45 * fs; f.x += f.vx * fs; f.y += f.vy * fs;
                if (f.x < L.R || f.x > L.W - L.R) f.vx = -f.vx;
                drawBubble(f.x, f.y, L.R, f.color, 0.95);
                if (f.y > L.shooterY - L.R) {
                    burst(f.x, L.shooterY - L.R, f.color, 5);
                    g.floaters.push({ x: f.x, y: L.shooterY - L.R * 2, text: `+${f.pts}`, t: 0, big: false, gold: true });
                    return false;
                }
                return true;
            });

            // shards
            g.particles = g.particles.filter(p => {
                p.vy += 0.14 * fs; p.x += p.vx * fs; p.y += p.vy * fs; p.life -= 0.028 * fs;
                ctx.globalAlpha = Math.max(0, p.life);
                ctx.fillStyle = p.color;
                ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.life * 6);
                ctx.fillRect(-p.r, -p.r * 0.6, p.r * 2, p.r * 1.2);
                ctx.restore();
                ctx.globalAlpha = 1;
                return p.life > 0;
            });

            // score floaters
            ctx.textAlign = 'center';
            g.floaters = g.floaters.filter(f => {
                f.t += dt;
                const k = f.t / 0.9;
                if (k >= 1) return false;
                ctx.globalAlpha = k < 0.15 ? k / 0.15 : 1 - Math.max(0, (k - 0.6) / 0.4);
                ctx.font = `900 ${f.big ? 22 : 16}px Outfit, sans-serif`;
                ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,20,60,0.75)';
                ctx.strokeText(f.text, f.x, f.y - k * 34);
                ctx.fillStyle = f.gold ? '#ffd166' : '#ffffff';
                ctx.fillText(f.text, f.x, f.y - k * 34);
                ctx.globalAlpha = 1;
                return true;
            });

            // launcher: platform, barrel following the aim, loaded bubble, next pod
            const ang = g.lastAim;
            ctx.fillStyle = 'rgba(0,10,30,0.45)';
            ctx.beginPath(); ctx.ellipse(sx, sy + L.R * 1.6, L.R * 2.6, L.R * 0.7, 0, 0, Math.PI * 2); ctx.fill();
            ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang + Math.PI / 2);
            const bw = L.R * 1.25, bl = L.R * 2.9;
            const bg = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
            bg.addColorStop(0, '#1b3a6b'); bg.addColorStop(0.5, '#5fa8ff'); bg.addColorStop(1, '#16305c');
            ctx.fillStyle = bg;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(-bw / 2, -bl, bw, bl, bw * 0.3); else ctx.rect(-bw / 2, -bl, bw, bl);
            ctx.fill();
            ctx.fillStyle = '#bfe0ff';
            ctx.fillRect(-bw / 2 - 2, -bl - 2, bw + 4, L.R * 0.42);
            ctx.restore();
            const pg = ctx.createRadialGradient(sx - L.R * 0.6, sy - L.R * 0.8, L.R * 0.2, sx, sy, L.R * 2.05);
            pg.addColorStop(0, '#3d6db5'); pg.addColorStop(0.7, '#182c5c'); pg.addColorStop(1, '#0b1636');
            ctx.fillStyle = pg;
            ctx.beginPath(); ctx.arc(sx, sy, L.R * 1.9, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = `rgba(120,200,255,${0.55 + 0.25 * Math.sin(t * 3)})`; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.arc(sx, sy, L.R * 1.9, 0, Math.PI * 2); ctx.stroke();
            if (!g.shot) drawBubble(sx, sy, L.R * 1.1, g.current);
            const nx = sx - L.R * 4.2, ny = sy + L.R * 0.7;
            ctx.fillStyle = 'rgba(10,25,60,0.7)';
            ctx.beginPath(); ctx.arc(nx, ny, L.R * 1.15, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(160,210,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
            drawBubble(nx, ny, L.R * 0.78, g.next, 0.95);
            ctx.font = '800 9px Outfit, sans-serif'; ctx.fillStyle = 'rgba(190,220,255,0.75)';
            ctx.fillText('NEXT', nx, ny + L.R * 1.75);

            raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [level]);

    const gameOverRef = useRef(false);
    useEffect(() => { gameOverRef.current = gameOver; }, [gameOver]);

    // ── input: drag to aim, release to shoot ────────────────────
    const toAngle = (e) => {
        const rect = canvasRef.current.getBoundingClientRect();
        const L = layout();
        const x = e.clientX - rect.left, y = e.clientY - rect.top;
        let a = Math.atan2(y - L.shooterY, x - L.W / 2);
        if (a > -0.12) a = a > Math.PI / 2 ? -Math.PI + 0.12 : -0.12; // only upward
        return Math.max(-Math.PI + 0.12, Math.min(-0.12, a));
    };
    const onDown = (e) => {
        if (!G.current || gameOver || levelDone || howOpen) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const L = layout();
        const x = e.clientX - rect.left, y = e.clientY - rect.top;
        if ((x - (L.W / 2 - L.R * 4.2)) ** 2 + (y - (L.shooterY + L.R * 0.7)) ** 2 < (L.R * 1.6) ** 2) { swap(); return; }
        G.current.aim = toAngle(e);
    };
    const onMove = (e) => { if (G.current?.aim != null) G.current.aim = toAngle(e); };
    const onUp = () => {
        const g = G.current;
        if (!g || g.aim == null || g.shot || gameOver) { if (g) g.aim = null; return; }
        const L = layout();
        const speed = L.R * 0.55;
        g.shot = { x: L.W / 2, y: L.shooterY, vx: Math.cos(g.aim) * speed, vy: Math.sin(g.aim) * speed, color: g.current };
        g.aim = null;
        playSound('shoot', { shakeScreen: false });
    };
    const swap = () => {
        const g = G.current;
        if (!g || g.shot) return;
        [g.current, g.next] = [g.next, g.current];
        playSound('pop');
        force(x => x + 1);
    };

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[linear-gradient(180deg,#0a3d62_0%,#0b2a55_38%,#0a1b3d_72%,#060f26_100%)]">
            {/* Crystal Lagoon backdrop: light rays + slow rising bubbles (CSS only, GPU friendly) */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden>
                <div className="bs-rays" />
                {Array.from({ length: 12 }, (_, i) => (
                    <span key={i} className="bs-rise" style={{ left: `${(i * 37) % 100}%`, width: 6 + (i % 4) * 4, height: 6 + (i % 4) * 4, animationDuration: `${9 + (i % 5) * 2.5}s`, animationDelay: `${-i * 1.7}s` }} />
                ))}
                <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#04122c] to-transparent" />
            </div>
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center">
                    <div className="text-[10px] font-black tracking-[0.3em] text-fuchsia-300">BUBBLE SHOOTER · LV {level}</div>
                    <div className="flex items-center justify-center gap-2">
                        <span ref={scoreChip} className="text-3xl font-black tabular-nums">{score.toLocaleString('en-IN')}</span>
                        {streak >= 2 && (
                            <motion.span key={streak} initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 14 }}
                                className="text-xs font-black px-2 py-0.5 rounded-lg bg-gradient-to-b from-orange-400 to-rose-500 border border-white/30">🔥×{streak}</motion.span>
                        )}
                        <span className="flex items-center gap-1 text-xs bg-black/30 border border-white/10 px-2 py-0.5 rounded-lg text-yellow-300 font-bold"><Star size={11} className="fill-yellow-300" />{best.toLocaleString('en-IN')}</span>
                    </div>
                </div>
                <button onClick={() => setHowOpen(true)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><CircleHelp size={20} /></button>
                <button onClick={() => newGame(1)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Restart"><RotateCcw size={20} /></button>
            </header>
            {G.current && (
                <div className="relative flex items-center justify-center gap-1.5 -mt-1 mb-1 text-[10px] font-bold uppercase tracking-wider text-sky-200/80">
                    New row in
                    {Array.from({ length: G.current.perDrop }, (_, i) => (
                        <span key={i} className={`w-2 h-2 rounded-full transition-colors ${i < G.current.perDrop - G.current.misses ? 'bg-sky-300 shadow-[0_0_6px_#7dd3fc]' : 'bg-white/15'}`} />
                    ))}
                </div>
            )}

            <div ref={wrapRef} className="relative flex-1 mx-auto w-full max-w-[520px] touch-none border-x border-sky-300/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.01))] shadow-[inset_0_8px_16px_-8px_rgba(0,0,0,0.6)]">
                <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-b from-sky-200/50 to-transparent" />
                <canvas
                    ref={canvasRef}
                    className="absolute left-1/2 -translate-x-1/2 top-0"
                    onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ } onDown(e); }}
                    onPointerMove={onMove}
                    onPointerUp={onUp}
                    onPointerCancel={() => { if (G.current) G.current.aim = null; }}
                />
                <button onClick={swap} className="absolute right-3 bottom-[max(env(safe-area-inset-bottom),10px)] flex items-center gap-1 text-xs font-bold px-3 py-2 rounded-full bg-white/10 border border-white/15" data-fx="off">
                    <Repeat size={14} /> Swap
                </button>
                <AnimatePresence>
                    {toast && (
                        <motion.div key={toast.id} initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, y: -20 }}
                            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[92%] text-center leading-tight pointer-events-none font-display font-black italic text-transparent bg-clip-text bg-gradient-to-b from-white to-amber-300 text-[min(30px,7.5vw)]"
                            style={{ filter: 'drop-shadow(0 3px 0 rgba(0,0,0,0.35))' }}>
                            {toast.text}
                        </motion.div>
                    )}
                </AnimatePresence>
                {levelDone && !gameOver && (
                    <div className="absolute inset-0 grid place-items-center bg-[#04122c]/60 px-6">
                        <motion.div initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                            className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-amber-200 via-pink-400 to-sky-500 shadow-2xl">
                            <div className="rounded-[24px] bg-gradient-to-b from-[#0f3a6b] to-[#0a1b3d] px-6 py-5 text-center">
                                <div className="text-[11px] font-black tracking-[0.35em] text-amber-200/90">LEVEL {levelDone.level} CLEAR</div>
                                <div className="mt-1 font-display text-4xl font-black bg-gradient-to-b from-white to-amber-200 bg-clip-text text-transparent">Splendid! 🎉</div>
                                <div className="mt-2 text-sm font-bold text-sky-100">Clear bonus <span className="text-amber-300">+{levelDone.bonus.toLocaleString('en-IN')}</span></div>
                                <div className="mt-1 text-[12px] text-sky-200/80">Score {score.toLocaleString('en-IN')}</div>
                                <div className="mt-3 rounded-xl px-3 py-1.5 bg-white/10 border border-white/15 text-[12px] font-bold text-amber-100">
                                    🎯 {paletteSize(levelDone.level + 1) > paletteSize(levelDone.level) ? `Level ${levelDone.level + 1} brings a new colour!` : `Level ${levelDone.level + 1} — keep the streak going!`}
                                </div>
                                <button onClick={() => newGame(levelDone.level + 1, true)} className="mt-4 w-full min-h-[52px] rounded-2xl font-display text-xl font-black text-[#082040] bg-gradient-to-b from-amber-200 to-amber-400 shadow-[0_4px_0_#b45309] flex items-center justify-center gap-1.5">
                                    Next level <ChevronRight size={20} />
                                </button>
                            </div>
                        </motion.div>
                    </div>
                )}
                <AnimatePresence>
                    {howOpen && (
                        <motion.div className="absolute inset-0 z-40 grid place-items-center bg-[#04122c]/80 px-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeHow}>
                            <motion.div initial={{ scale: 0.85 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }} onClick={e => e.stopPropagation()}
                                className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-cyan-200 via-sky-400 to-fuchsia-500 shadow-2xl">
                                <div className="rounded-[24px] bg-gradient-to-b from-[#0f3a6b] to-[#0a1b3d] px-5 py-5">
                                    <div className="text-[11px] font-black tracking-[0.35em] text-sky-200/80 text-center">HOW TO PLAY</div>
                                    <div className="mt-1 font-display font-extrabold text-2xl text-center">Bubble Shooter</div>
                                    {[['👆', 'Drag to aim, let go to shoot. Bounce off the walls for a Bank Shot bonus.'],
                                        ['🫧', 'Join 3+ of the same colour to pop them. Pop in a row to build a 🔥 streak.'],
                                        ['🛟', 'Bubbles getting close? You get one free rescue every level. Tap NEXT to swap.']].map(([ic, t]) => (
                                        <div key={t} className="mt-3 flex items-start gap-3">
                                            <span className="shrink-0 w-8 h-8 rounded-xl grid place-items-center bg-white/10 border border-white/15">{ic}</span>
                                            <span className="text-[13px] leading-snug text-slate-200 pt-1">{t}</span>
                                        </div>
                                    ))}
                                    <button onClick={closeHow} className="mt-5 w-full min-h-[50px] rounded-2xl font-display text-lg font-black text-[#082040] bg-gradient-to-b from-cyan-200 to-sky-400 shadow-[0_4px_0_#0369a1]">Play</button>
                                </div>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>
                {gameOver && (
                    <div className="absolute inset-0 grid place-items-center bg-[#04122c]/75 px-6">
                        <motion.div initial={{ scale: 0.8, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                            className="w-full max-w-xs rounded-[26px] p-[2px] bg-gradient-to-b from-cyan-200 via-sky-400 to-indigo-500 shadow-2xl">
                            <div className="rounded-[24px] bg-gradient-to-b from-[#0f3a6b] to-[#0a1b3d] px-6 py-6 text-center">
                                <div className="text-[11px] font-black tracking-[0.35em] text-sky-200/80">{score >= best && score > 0 ? 'NEW BEST' : 'THE BUBBLES REACHED YOU'}</div>
                                <div className="mt-2 font-display text-5xl font-black">{score.toLocaleString('en-IN')}</div>
                                <div className="mt-1 text-sm font-bold text-amber-200 flex items-center justify-center gap-1"><Star size={14} className="fill-amber-300 text-amber-300" /> Best {best.toLocaleString('en-IN')} · Level {level}</div>
                                <div className="mt-3 rounded-xl px-3 py-1.5 bg-white/10 border border-white/15 text-[12px] font-bold text-amber-100">
                                    🎯 {score >= best && score > 0 ? 'Record! Can you reach the next level?' : `Only ${(best - score).toLocaleString('en-IN')} points to beat your best`}
                                </div>
                                <div className="mt-6 flex gap-2">
                                    <button onClick={() => navigate('/')} className="flex-1 py-3 rounded-2xl font-black bg-white/10 border border-white/15">Home</button>
                                    <button onClick={() => newGame(1)} className="flex-[1.8] min-h-[52px] py-3 rounded-2xl font-display text-lg font-black text-[#082040] bg-gradient-to-b from-cyan-200 to-sky-400 shadow-[0_4px_0_#0369a1] flex items-center justify-center gap-1.5"><RotateCcw size={18} /> Play again</button>
                                </div>
                            </div>
                        </motion.div>
                    </div>
                )}
            </div>
        </div>
    );
}

// darken/lighten a hex colour by amount (-1..1)
function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b);
    return `rgb(${r},${g},${b})`;
}
