import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, RotateCcw, Star, Repeat } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound } from '../utils/audio';

// ── Bubble Shooter (solo) ───────────────────────────────────────
// Hex grid, aim + bank shots, match 3+, falling orphans, ceiling drops.
const COLS = 11;
const START_ROWS = 6;
const MAX_ROWS = 15;
const MISSES_PER_DROP = 5;
const HS_KEY = 'sv_bubble_best';
const COLORS = ['#ff4d6d', '#ffb703', '#2ec4b6', '#3a86ff', '#9b5de5', '#06d6a0'];

const rnd = (n) => Math.floor(Math.random() * n);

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
        const palette = COLORS.slice(0, Math.min(COLORS.length, 3 + lvl));
        const grid = [];
        for (let r = 0; r < MAX_ROWS; r++) {
            const row = Array(COLS).fill(null);
            if (r < START_ROWS + Math.min(3, lvl - 1)) {
                const n = r % 2 === 1 ? COLS - 1 : COLS;
                for (let c = 0; c < n; c++) row[c] = palette[rnd(palette.length)];
            }
            grid.push(row);
        }
        G.current = {
            grid, shift: 0, palette,
            current: palette[rnd(palette.length)], next: palette[rnd(palette.length)],
            aim: null, shot: null, misses: 0,
            particles: [], falling: [], score: keepScore ? (G.current?.score || 0) : 0,
        };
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
    const land = (L, x, y, color) => {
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
            group.forEach(([gr, gc]) => {
                const p = cellCenter(gr, gc, L, g.shift);
                burst(p.x, p.y, g.grid[gr][gc], 8);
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
                        g.falling.push({ x: p.x, y: p.y, vy: -1 - Math.random() * 2, vx: (Math.random() - 0.5) * 2, color: g.grid[rr][cc] });
                        g.grid[rr][cc] = null;
                        dropped++;
                    }
                }
            }
            const pts = group.length * 10 + dropped * 25 * Math.max(1, Math.floor(dropped / 3));
            g.score += pts;
            setScore(g.score);
            g.misses = 0;
            playSound(dropped >= 3 ? 'combo' : 'clear', { shakeScreen: false });
            if (dropped >= 4) say(`Avalanche! +${pts}`);
            else if (group.length >= 5) say(`Super pop! +${pts}`);
        } else {
            playSound('place', { shakeScreen: false });
            g.misses += 1;
            if (g.misses >= MISSES_PER_DROP) {
                g.misses = 0;
                // ceiling drops: new row on top
                g.shift = (g.shift + 1) % 2;
                g.grid.pop();
                g.grid.unshift(Array(COLS).fill(null));
                const row = makeRow(colorsInPlay(g.grid), colsInRow(0, g.shift));
                row.forEach((col, i) => { g.grid[0][i] = col; });
                playSound('hit');
                say('Watch out — new row!');
            }
        }

        // win / lose checks
        const any = g.grid.some(row => row.some(Boolean));
        if (!any) {
            playSound('win');
            say(`Level ${level} clear!`);
            setTimeout(() => newGame(level + 1, true), 1200);
        } else {
            const lowest = g.grid.reduce((m, row, ri) => (row.some(Boolean) ? ri : m), 0);
            if (cellCenter(lowest, 0, L, g.shift).y + L.R >= L.shooterY - L.R * 1.2) {
                playSound('lose');
                setGameOver(true);
                try { if (g.score > (+localStorage.getItem(HS_KEY) || 0)) { localStorage.setItem(HS_KEY, String(g.score)); setBest(g.score); } } catch { /* ignore */ }
            }
        }
        // next bubble only uses colours still on the board
        const pal = colorsInPlay(g.grid);
        g.current = pal.includes(g.next) ? g.next : pal[rnd(pal.length)];
        g.next = pal[rnd(pal.length)];
        if (g.score > best) { setBest(g.score); try { localStorage.setItem(HS_KEY, String(g.score)); } catch { /* ignore */ } }
    };

    // ── render + physics loop ───────────────────────────────────
    useEffect(() => {
        let raf;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const drawBubble = (x, y, r, color, alpha = 1) => {
            ctx.globalAlpha = alpha;
            const grd = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
            grd.addColorStop(0, '#ffffff');
            grd.addColorStop(0.25, color);
            grd.addColorStop(1, shade(color, -0.45));
            ctx.fillStyle = grd;
            ctx.beginPath(); ctx.arc(x, y, r * 0.96, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.beginPath(); ctx.ellipse(x - r * 0.32, y - r * 0.42, r * 0.32, r * 0.18, -0.6, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 1;
        };

        const frame = () => {
            const g = G.current;
            if (!g || !wrapRef.current) { raf = requestAnimationFrame(frame); return; }
            const L = layout();
            if (canvas.width !== Math.round(L.W * dpr) || canvas.height !== Math.round(L.H * dpr)) {
                canvas.width = Math.round(L.W * dpr); canvas.height = Math.round(L.H * dpr);
                canvas.style.width = `${L.W}px`; canvas.style.height = `${L.H}px`;
            }
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, L.W, L.H);

            // danger line
            ctx.strokeStyle = 'rgba(255,90,90,0.25)';
            ctx.setLineDash([6, 6]);
            ctx.beginPath(); ctx.moveTo(0, L.shooterY - L.R * 1.2); ctx.lineTo(L.W, L.shooterY - L.R * 1.2); ctx.stroke();
            ctx.setLineDash([]);

            // grid
            for (let r = 0; r < MAX_ROWS; r++) {
                for (let c = 0; c < COLS; c++) {
                    const col = g.grid[r][c];
                    if (!col) continue;
                    const p = cellCenter(r, c, L, g.shift);
                    drawBubble(p.x, p.y, L.R, col);
                }
            }

            const sx = L.W / 2, sy = L.shooterY;

            // aim guide with one wall bounce
            if (g.aim && !g.shot && !gameOverRef.current) {
                let x = sx, y = sy, vx = Math.cos(g.aim), vy = Math.sin(g.aim);
                ctx.fillStyle = 'rgba(255,255,255,0.75)';
                for (let i = 0; i < 60; i++) {
                    x += vx * L.R * 0.8; y += vy * L.R * 0.8;
                    if (x < L.R || x > L.W - L.R) { vx = -vx; x = Math.max(L.R, Math.min(L.W - L.R, x)); }
                    if (y < L.R) break;
                    if (i % 2 === 0) { ctx.beginPath(); ctx.arc(x, y, Math.max(1.5, L.R * 0.13) * (1 - i / 80), 0, Math.PI * 2); ctx.fill(); }
                }
            }

            // flying shot
            if (g.shot) {
                const s = g.shot;
                for (let step = 0; step < 3; step++) {
                    s.x += s.vx; s.y += s.vy;
                    if (s.x < L.R) { s.x = L.R; s.vx = -s.vx; playSound('tick', { haptic: false }); }
                    if (s.x > L.W - L.R) { s.x = L.W - L.R; s.vx = -s.vx; playSound('tick', { haptic: false }); }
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
                    if (hit) { land(L, s.x, s.y, s.color); g.shot = null; break; }
                }
                if (g.shot) drawBubble(g.shot.x, g.shot.y, L.R, g.shot.color);
            }

            // falling orphans
            g.falling = g.falling.filter(f => {
                f.vy += 0.45; f.x += f.vx; f.y += f.vy;
                drawBubble(f.x, f.y, L.R, f.color, 0.95);
                return f.y < L.H + L.R;
            });

            // particles
            g.particles = g.particles.filter(p => {
                p.vy += 0.12; p.x += p.vx; p.y += p.vy; p.life -= 0.03;
                ctx.globalAlpha = Math.max(0, p.life);
                ctx.fillStyle = p.color;
                ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 1;
                return p.life > 0;
            });

            // shooter: base, current + next bubble
            ctx.fillStyle = 'rgba(255,255,255,0.06)';
            ctx.beginPath(); ctx.arc(sx, sy, L.R * 1.9, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(sx, sy, L.R * 1.9, 0, Math.PI * 2); ctx.stroke();
            if (!g.shot) drawBubble(sx, sy, L.R * 1.05, g.current);
            drawBubble(sx + L.R * 4.2, sy + L.R * 0.6, L.R * 0.75, g.next, 0.9);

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
    const onDown = (e) => { if (!G.current || gameOver) return; G.current.aim = toAngle(e); };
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
        <div className="fixed inset-0 flex flex-col text-white select-none bg-[radial-gradient(ellipse_at_top,#4c1d95_0%,#1e1b4b_50%,#0b0a22_100%)]">
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center">
                    <div className="text-[10px] font-black tracking-[0.3em] text-fuchsia-300">BUBBLE SHOOTER · LV {level}</div>
                    <div className="flex items-center justify-center gap-2">
                        <span className="text-3xl font-black">{score.toLocaleString('en-IN')}</span>
                        <span className="flex items-center gap-1 text-xs bg-black/30 border border-white/10 px-2 py-0.5 rounded-lg text-yellow-300 font-bold"><Star size={11} className="fill-yellow-300" />{best.toLocaleString('en-IN')}</span>
                    </div>
                </div>
                <button onClick={() => newGame(1)} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Restart"><RotateCcw size={20} /></button>
            </header>

            <div ref={wrapRef} className="relative flex-1 mx-auto w-full max-w-[520px] touch-none">
                <canvas
                    ref={canvasRef}
                    className="absolute left-1/2 -translate-x-1/2 top-0"
                    onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => { if (G.current) G.current.aim = null; }}
                />
                <button onClick={swap} className="absolute right-3 bottom-[max(env(safe-area-inset-bottom),10px)] flex items-center gap-1 text-xs font-bold px-3 py-2 rounded-full bg-white/10 border border-white/15" data-fx="off">
                    <Repeat size={14} /> Swap
                </button>
                <AnimatePresence>
                    {toast && (
                        <motion.div key={toast.id} initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, y: -20 }}
                            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none font-display text-3xl font-black italic text-transparent bg-clip-text bg-gradient-to-b from-white to-amber-300 whitespace-nowrap"
                            style={{ filter: 'drop-shadow(0 3px 0 rgba(0,0,0,0.35))' }}>
                            {toast.text}
                        </motion.div>
                    )}
                </AnimatePresence>
                {gameOver && (
                    <div className="absolute inset-0 grid place-items-center bg-black/55 backdrop-blur-sm">
                        <div className="text-center px-8 py-6 rounded-3xl bg-slate-900/90 border border-white/10">
                            <div className="text-3xl font-extrabold">Game over</div>
                            <div className="text-slate-300 mt-1">Score {score.toLocaleString('en-IN')} · Best {best.toLocaleString('en-IN')}</div>
                            <button onClick={() => newGame(1)} className="mt-4 btn-primary"><RotateCcw size={18} /> Play again</button>
                        </div>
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
