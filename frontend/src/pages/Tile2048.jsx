import { useState, useEffect, useRef, useCallback, memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, House, Undo2, Crown, HelpCircle, Hammer } from 'lucide-react';
import { playSound, shake } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Tile 2048: slide, merge, reach 2048 (and beyond) ──
// Twist: merge on 6 moves in a row to earn a Hammer that smashes any one tile.
const N = 4;
const BEST_KEY = 'sv_2048_best';
const SEEN_KEY = 'sv_seen_tile2048';
const UNDOS = 3;
const SLIDE_MS = 105;
const STREAK_FOR_HAMMER = 6;
const MAX_HAMMERS = 2;
let uid = 1;

const readBest = () => {
    try { return Math.max(0, parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0); } catch { return 0; }
};
const saveBest = (n) => {
    try { localStorage.setItem(BEST_KEY, String(n)); } catch { /* storage blocked */ }
};
const seen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage blocked */ } };

// ── pure board logic ────────────────────────────────────────────
function emptyCells(tiles) {
    const used = new Set(tiles.map((t) => t.r * N + t.c));
    const out = [];
    for (let i = 0; i < N * N; i++) if (!used.has(i)) out.push(i);
    return out;
}
function spawn(tiles) {
    const e = emptyCells(tiles);
    if (!e.length) return tiles;
    const i = e[Math.floor(Math.random() * e.length)];
    return [...tiles, { id: uid++, v: Math.random() < 0.9 ? 2 : 4, r: Math.floor(i / N), c: i % N, born: true, pop: 0, nv: 0 }];
}
// Moves tiles; merged pairs: survivor gets nv (next value), the other is marked gone at the same spot.
function slide(tiles, dir) {
    const grid = Array(N * N).fill(null);
    tiles.forEach((t) => { grid[t.r * N + t.c] = t; });
    const out = [];
    let gained = 0, moved = false, top = 0, merges = 0;
    for (let line = 0; line < N; line++) {
        const cells = [];
        for (let k = 0; k < N; k++) {
            if (dir === 'left') cells.push([line, k]);
            else if (dir === 'right') cells.push([line, N - 1 - k]);
            else if (dir === 'up') cells.push([k, line]);
            else cells.push([N - 1 - k, line]);
        }
        let pos = 0;
        let last = null;
        for (const [r, c] of cells) {
            const t = grid[r * N + c];
            if (!t) continue;
            if (last && !last.nv && last.v === t.v) {
                last.nv = t.v * 2;
                gained += last.nv;
                merges += 1;
                top = Math.max(top, last.nv);
                out.push({ ...t, r: last.r, c: last.c, gone: true, born: false, nv: 0 });
                moved = true;
            } else {
                const [tr, tc] = cells[pos++];
                const nt = { ...t, r: tr, c: tc, born: false, nv: 0 };
                if (tr !== r || tc !== c) moved = true;
                out.push(nt);
                last = nt;
            }
        }
    }
    return { tiles: out, gained, moved, top, merges };
}
const settle = (tiles) => tiles.filter((t) => !t.gone).map((t) => (t.nv ? { ...t, v: t.nv, nv: 0, pop: t.pop + 1 } : t));
function canMove(tiles) {
    if (tiles.length < N * N) return true;
    const g = Array(N * N);
    tiles.forEach((t) => { g[t.r * N + t.c] = t.v; });
    for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
            const i = r * N + c;
            if (c < N - 1 && g[i] === g[i + 1]) return true;
            if (r < N - 1 && g[i] === g[i + N]) return true;
        }
    }
    return false;
}

// ── warm retro palette, glossy chunky tiles ─────────────────────
const TILE = {
    2: '#f4e4c1', 4: '#f1d59a', 8: '#f6a75a', 16: '#f2843f', 32: '#ea5f3b', 64: '#d63f35',
    128: '#f5cf57', 256: '#f2bd3a', 512: '#eca925', 1024: '#86c06c', 2048: '#3fb8a6',
};
const tileColor = (v) => TILE[v] || (v <= 8192 ? '#5b7fd8' : '#9a5cd8');
const darkText = (v) => v <= 4 || (v >= 128 && v <= 512);
function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b);
    return `rgb(${r},${g},${b})`;
}
const faceCache = new Map();
function tileFace(v, cell) {
    const key = `${v}|${Math.round(cell)}`;
    const hit = faceCache.get(key);
    if (hit) return hit;
    const col = tileColor(v);
    const digits = String(v).length;
    const fs = cell * (digits <= 2 ? 0.44 : digits === 3 ? 0.36 : digits === 4 ? 0.29 : 0.23);
    const face = {
        width: cell,
        height: cell,
        borderRadius: Math.round(cell * 0.17),
        background: `linear-gradient(180deg, ${shade(col, 0.32)} 0%, ${col} 45%, ${shade(col, -0.1)} 100%)`,
        boxShadow: [
            `inset 0 ${Math.max(2, Math.round(cell * 0.045))}px 0 rgba(255,255,255,.55)`,
            `inset 0 -${Math.max(3, Math.round(cell * 0.075))}px 0 ${shade(col, -0.28)}`,
            `0 ${Math.max(2, Math.round(cell * 0.035))}px 0 rgba(0,0,0,.35)`,
            '0 6px 14px rgba(0,0,0,.35)',
            v >= 128 ? `0 0 ${v >= 2048 ? 24 : 12}px ${col}99` : null,
        ].filter(Boolean).join(', '),
        color: darkText(v) ? '#5a3b22' : '#fffaf0',
        fontSize: fs,
        textShadow: darkText(v) ? '0 1px 0 rgba(255,255,255,.45)' : '0 2px 0 rgba(0,0,0,.22)',
    };
    if (faceCache.size > 200) faceCache.clear();
    faceCache.set(key, face);
    return face;
}

const Tile = memo(function Tile({ t, cell, gap, armed, onSmash }) {
    const x = gap + t.c * (cell + gap);
    const y = gap + t.r * (cell + gap);
    return (
        <motion.div
            className="absolute left-0 top-0"
            style={{ width: cell, height: cell, zIndex: t.gone ? 1 : 2, cursor: armed ? 'pointer' : undefined, willChange: 'transform' }}
            initial={t.born ? { x, y, scale: 0, opacity: 0 } : false}
            animate={{ x, y, scale: 1, opacity: 1 }}
            transition={{
                x: { duration: SLIDE_MS / 1000, ease: [0.2, 0.8, 0.3, 1] },
                y: { duration: SLIDE_MS / 1000, ease: [0.2, 0.8, 0.3, 1] },
                scale: { type: 'spring', stiffness: 520, damping: 22, delay: t.born ? 0.06 : 0 },
                opacity: { duration: 0.08, delay: t.born ? 0.06 : 0 },
            }}
            onPointerDown={armed && !t.gone ? (e) => { e.stopPropagation(); onSmash(t.id); } : undefined}
        >
            <motion.div
                key={t.pop}
                initial={t.pop ? { scale: 1.26 } : false}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 480, damping: 14 }}
                className={`relative grid place-items-center font-display font-black tabular-nums overflow-hidden ${armed ? 't48-wobble' : ''}`}
                style={tileFace(t.v, cell)}
            >
                <span className="absolute left-[8%] top-[6%] w-[60%] h-[28%] rounded-full pointer-events-none" style={{ background: 'linear-gradient(180deg, rgba(255,255,255,.42), rgba(255,255,255,0))' }} />
                <span className="relative leading-none">{t.v}</span>
            </motion.div>
        </motion.div>
    );
}, (a, b) => a.t === b.t && a.cell === b.cell && a.gap === b.gap && a.armed === b.armed);

// sparks layer over the board: its own rAF only while particles live
function makeSparks(cv) {
    const ctx = cv.getContext('2d');
    let parts = [], raf = 0, last = 0, size = 0, dpr = 1;
    const frame = (t) => {
        const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
        last = t;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalCompositeOperation = 'lighter';
        for (let i = parts.length - 1; i >= 0; i--) {
            const p = parts[i];
            p.life -= dt;
            if (p.life <= 0) { parts.splice(i, 1); continue; }
            p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt; p.vx *= Math.pow(0.97, dt * 60);
            ctx.globalAlpha = Math.min(1, p.life / p.max * 1.6);
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        if (parts.length) raf = requestAnimationFrame(frame);
        else { raf = 0; last = 0; }
    };
    return {
        resize(px) {
            size = px; dpr = Math.min(2, window.devicePixelRatio || 1);
            cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
            cv.style.width = `${size}px`; cv.style.height = `${size}px`;
        },
        burst(x, y, color, n, power = 1) {
            for (let i = 0; i < n; i++) {
                const a = Math.random() * Math.PI * 2, s = (60 + Math.random() * 160) * power, life = 0.35 + Math.random() * 0.35;
                parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80, life, max: life, color, s: 2 + Math.random() * 3 });
            }
            if (parts.length > 260) parts.splice(0, parts.length - 260);
            if (!raf) raf = requestAnimationFrame(frame);
        },
        destroy() { cancelAnimationFrame(raf); parts = []; },
    };
}

const fitBoard = () => {
    if (typeof window === 'undefined') return 340;
    return Math.floor(Math.max(250, Math.min(440, window.innerWidth - 28, window.innerHeight - 300)));
};

const EMPTY = { tiles: [], score: 0, undo: null, undos: UNDOS, won: false, streak: 0, hammers: 0 };
const CTA = 'rounded-2xl font-display text-lg font-black text-[#3a1a05] bg-gradient-to-b from-[#ffe29a] to-[#f59e0b] shadow-[0_4px_0_#9a4a0b] active:translate-y-[2px] active:shadow-[0_2px_0_#9a4a0b] flex items-center justify-center gap-1.5';

function Card({ children }) {
    return (
        <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="absolute inset-0 z-30 grid place-items-center rounded-[18px] bg-[#1a0d07]/80 px-4"
        >
            <motion.div
                initial={{ scale: 0.85, y: 14 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                className="w-full max-w-[290px] text-center rounded-3xl px-4 py-4 border border-amber-200/20 bg-[linear-gradient(180deg,rgba(66,38,22,.97),rgba(28,15,9,.97))] shadow-[0_20px_50px_rgba(0,0,0,.6),inset_0_1px_0_rgba(255,255,255,.14)]"
            >
                {children}
            </motion.div>
        </motion.div>
    );
}

// score counts up on the end card (writes text directly, no React re-render per frame)
function CountUp({ value }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        let raf = 0;
        const t0 = performance.now();
        const tick = (t) => {
            const k = Math.min(1, (t - t0) / 700);
            el.textContent = Math.round(value * (1 - Math.pow(1 - k, 3))).toLocaleString('en-IN');
            if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [value]);
    return <span ref={ref}>0</span>;
}

function EndCard({ open, score, best, newBest, stats, onHome, onAgain, children }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="end" className="fixed inset-0 z-[80] grid place-items-center px-6 bg-[#110705]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.8, y: 24 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                        className="w-full max-w-[320px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(180deg,#ffe29a,#f2843f 50%,#3fb8a6)' }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-6 text-center" style={{ background: 'linear-gradient(180deg,#4a2614,#1c0f09)' }}>
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(255,190,90,0.25), transparent)' }} />
                            {newBest ? (
                                <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                    className="relative mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                    <Crown size={13} /> NEW BEST
                                </motion.div>
                            ) : <div className="relative text-[11px] font-black tracking-[0.35em] text-amber-200/70">NO MOVES LEFT</div>}
                            <div className="relative mt-2 font-display text-6xl font-black tabular-nums leading-none text-amber-50" style={{ textShadow: '0 4px 0 rgba(0,0,0,.35), 0 0 24px rgba(255,170,80,.45)' }}><CountUp value={score} /></div>
                            <div className="relative mt-3 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {best.toLocaleString('en-IN')}</div>
                            <div className="relative mt-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0,1fr))` }}>
                                {stats.map(([k, v]) => (
                                    <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                        <div className="text-[10px] font-black tracking-[0.18em] text-white/50">{k}</div>
                                        <div className="font-mono text-base font-black text-amber-200">{v}</div>
                                    </div>
                                ))}
                            </div>
                            {children}
                            <div className="relative mt-5 flex gap-2">
                                <button onClick={onHome} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><House size={17} /> Home</button>
                                <button onClick={onAgain} className={`flex-[1.5] min-h-[48px] ${CTA}`}><RotateCcw size={18} /> Play again</button>
                            </div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

function HowTo({ open, onPlay }) {
    const lines = [
        ['Swipe to slide every tile', 'arrow keys work too'],
        ['Twins merge into one', 'reach the 2048 tile · 3 undos per game'],
        ['Hammer', `merge on ${STREAK_FOR_HAMMER} moves in a row to earn one, then tap any tile to smash it`],
    ];
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="howto" className="fixed inset-0 z-[85] grid place-items-center px-6 bg-[#110705]/75" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <motion.div initial={{ scale: 0.85, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 20 }}
                        className="w-full max-w-[320px] rounded-[24px] p-[2px]" style={{ background: 'linear-gradient(160deg,#ffe29a,#7a4422 50%,#3fb8a6)' }}>
                        <div className="rounded-[22px] px-5 py-5" style={{ background: 'linear-gradient(180deg,#4a2614,#1c0f09)' }}>
                            <div className="text-[11px] font-black tracking-[0.35em] text-amber-300/80 text-center">HOW TO PLAY</div>
                            <div className="mt-1 font-display text-2xl font-extrabold text-center">Tile 2048</div>
                            <div className="mt-4 space-y-2.5">
                                {lines.map(([a, b], i) => (
                                    <div key={a} className="flex items-start gap-3">
                                        <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#3a1a05]" style={{ background: i === 2 ? 'linear-gradient(180deg,#a8f0e4,#3fb8a6)' : 'linear-gradient(180deg,#ffe29a,#f59e0b)' }}>{i === 2 ? <Hammer size={14} /> : i + 1}</span>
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

export default function Tile2048() {
    const navigate = useNavigate();
    const [phase, setPhase] = useState('menu'); // menu | playing | paused | won | over
    const [game, setGame] = useState(EMPTY);
    const [best, setBest] = useState(readBest);
    const [gain, setGain] = useState(null);
    const [pops, setPops] = useState([]);
    const [size, setSize] = useState(fitBoard);
    const [armed, setArmed] = useState(false);
    const [howto, setHowto] = useState(() => !seen());
    const howtoRef = useRef(howto);
    useEffect(() => { howtoRef.current = howto; }, [howto]);
    const [end, setEnd] = useState(null);

    const phaseRef = useRef('menu');
    const gameRef = useRef(EMPTY);
    const armedRef = useRef(false);
    const pending = useRef(null);
    const swipe = useRef(null);
    const gainId = useRef(0);
    const reported = useRef(false);
    const startBest = useRef(readBest());
    const sparkCv = useRef(null);
    const sparks = useRef(null);
    const geo = useRef({ cell: 0, gap: 0 });

    const go = useCallback((p) => { phaseRef.current = p; setPhase(p); }, []);
    const commit = useCallback((g) => { gameRef.current = g; setGame(g); }, []);
    const arm = useCallback((v) => { armedRef.current = v; setArmed(v); }, []);

    const inner = size - 20;
    const gap = Math.max(6, Math.round(inner * 0.03));
    const cell = (inner - gap * (N + 1)) / N;
    useEffect(() => { geo.current = { cell, gap }; }, [cell, gap]);

    useEffect(() => {
        const onResize = () => setSize(fitBoard());
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    useEffect(() => {
        sparks.current = makeSparks(sparkCv.current);
        return () => sparks.current?.destroy();
    }, []);
    useEffect(() => { sparks.current?.resize(inner); }, [inner]);

    const center = useCallback((r, c) => {
        const { cell: cl, gap: gp } = geo.current;
        return [gp + c * (cl + gp) + cl / 2, gp + r * (cl + gp) + cl / 2];
    }, []);

    const endGame = useCallback((g) => {
        const top = g.tiles.reduce((m, t) => Math.max(m, t.v), 0);
        const newBest = g.score > startBest.current;
        if (!reported.current) {
            reported.current = true;
            reportGame(newBest ? 'best' : 'lose', { bonus: Math.min(90, Math.round(Math.log2(Math.max(2, top)) * 6)) });
            playSound('lose');
        } else playSound('error', { shakeScreen: false });
        setEnd({ score: g.score, top, newBest });
        go('over');
    }, [go]);

    // Finish the sliding step: drop merged-away tiles, double survivors, spawn a new tile.
    const finish = useCallback(() => {
        if (!pending.current) return;
        clearTimeout(pending.current);
        pending.current = null;
        const g = gameRef.current;
        // merge juice: sparks from every tile that just doubled
        for (const t of g.tiles) {
            if (!t.nv) continue;
            const [x, y] = center(t.r, t.c);
            sparks.current?.burst(x, y, tileColor(t.nv), t.nv >= 128 ? 16 : 9, t.nv >= 512 ? 1.3 : 1);
        }
        const tiles = spawn(settle(g.tiles));
        let next = { ...g, tiles };
        if (next.score > readBest()) { saveBest(next.score); setBest(next.score); }
        if (!g.won && tiles.some((t) => t.v >= 2048)) {
            next = { ...next, won: true };
            commit(next);
            go('won');
            if (!reported.current) {
                reported.current = true;
                reportGame('win', { bonus: 66 });
            }
            playSound('win');
            return;
        }
        commit(next);
        if (!canMove(tiles)) {
            // stuck but holding a hammer: offer the smash instead of ending the run
            if (next.hammers > 0) { arm(true); playSound('error', { shakeScreen: false }); }
            else endGame(next);
        }
    }, [commit, go, endGame, arm, center]);

    const move = useCallback((dir) => {
        if (phaseRef.current !== 'playing' || armedRef.current) return;
        finish();
        if (phaseRef.current !== 'playing') return;
        const g = gameRef.current;
        const res = slide(g.tiles, dir);
        if (!res.moved) return;
        let streak = res.merges ? g.streak + 1 : 0;
        let hammers = g.hammers;
        let earned = false;
        if (streak >= STREAK_FOR_HAMMER) {
            streak = 0;
            if (hammers < MAX_HAMMERS) { hammers += 1; earned = true; }
        }
        commit({ ...g, tiles: res.tiles, score: g.score + res.gained, streak, hammers, undo: { tiles: g.tiles, score: g.score, streak: g.streak } });
        if (res.gained) {
            gainId.current += 1;
            setGain({ id: gainId.current, v: res.gained });
            const add = res.tiles.filter((t) => t.nv).map((t) => {
                const [x, y] = center(t.r, t.c);
                gainId.current += 1;
                return { id: gainId.current, x, y, v: t.nv };
            });
            setPops((p) => [...p.slice(-6), ...add]);
        }
        if (earned) { playSound('combo', { shakeScreen: false }); }
        else if (res.top >= 256) playSound('combo', { shakeScreen: false });
        else if (res.merges) playSound('pop');
        else playSound('move', { haptic: false });
        pending.current = setTimeout(finish, SLIDE_MS);
    }, [commit, finish, center]);

    const undo = useCallback(() => {
        const g = gameRef.current;
        if (!g.undo || g.undos <= 0) { playSound('error', { shakeScreen: false }); return; }
        if (pending.current) { clearTimeout(pending.current); pending.current = null; }
        commit({ ...g, tiles: g.undo.tiles.map((t) => ({ ...t, born: false, gone: false, nv: 0 })), score: g.undo.score, streak: g.undo.streak, undo: null, undos: g.undos - 1 });
        playSound('turn', { haptic: false });
        if (phaseRef.current === 'over') { setEnd(null); go('playing'); }
    }, [commit, go]);

    const smash = useCallback((id) => {
        const g = gameRef.current;
        const t = g.tiles.find((q) => q.id === id);
        if (!t || g.hammers <= 0) return;
        if (pending.current) finish();
        const cur = gameRef.current;
        const [x, y] = center(t.r, t.c);
        sparks.current?.burst(x, y, tileColor(t.v), 26, 1.4);
        sparks.current?.burst(x, y, '#fff3d6', 10, 0.8);
        commit({ ...cur, tiles: cur.tiles.filter((q) => q.id !== id), hammers: cur.hammers - 1, undo: null });
        arm(false);
        playSound('explode', { shakeScreen: false });
        shake('soft');
    }, [commit, arm, finish, center]);

    const newGame = useCallback(() => {
        if (pending.current) { clearTimeout(pending.current); pending.current = null; }
        reported.current = false;
        startBest.current = readBest();
        commit({ tiles: spawn(spawn([])), score: 0, undo: null, undos: UNDOS, won: false, streak: 0, hammers: 0 });
        setGain(null);
        setPops([]);
        setEnd(null);
        arm(false);
        go('playing');
        playSound('turn');
    }, [commit, go, arm]);

    const toggleHammer = () => {
        const g = gameRef.current;
        if (phaseRef.current === 'over' && g.hammers > 0) { setEnd(null); go('playing'); arm(true); return; }
        if (phaseRef.current !== 'playing') return;
        if (armedRef.current) { arm(false); return; }
        if (g.hammers <= 0) { playSound('error', { shakeScreen: false }); return; }
        arm(true);
    };

    // keyboard + auto-pause when the app is hidden
    useEffect(() => {
        const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', a: 'left', d: 'right', w: 'up', s: 'down' };
        const onKey = (e) => {
            if (howtoRef.current) return; // the how-to card is open: keys must not play behind it
            if (e.key === 'Escape' && armedRef.current) { arm(false); return; }
            if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
                if (phaseRef.current === 'playing') go('paused');
                else if (phaseRef.current === 'paused') go('playing');
                return;
            }
            const dir = KEYS[e.key] || KEYS[e.key?.toLowerCase?.()];
            if (dir) { e.preventDefault(); move(dir); }
            if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey)) undo();
        };
        const onVis = () => { if (document.hidden && phaseRef.current === 'playing') go('paused'); };
        window.addEventListener('keydown', onKey);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            window.removeEventListener('keydown', onKey);
            document.removeEventListener('visibilitychange', onVis);
            if (pending.current) clearTimeout(pending.current);
        };
    }, [move, undo, go, arm]);

    // swipe: fire as soon as the finger passes the threshold
    const onDown = (e) => {
        if (e.target.closest?.('button')) return;
        if (phaseRef.current !== 'playing' || armedRef.current) return;
        swipe.current = { x: e.clientX, y: e.clientY, done: false };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onMove = (e) => {
        const s = swipe.current;
        if (!s || s.done) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
        s.done = true;
        move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    };
    const onUp = () => { swipe.current = null; };

    const openHelp = () => { if (phaseRef.current === 'playing') go('paused'); setHowto(true); };
    const playFromHelp = () => {
        markSeen();
        setHowto(false);
        if (phaseRef.current === 'paused') go('playing');
        else if (phaseRef.current === 'menu') newGame();
    };

    const shownBest = Math.max(best, game.score);
    const playing = phase === 'playing';

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[#110705]">
            <div className="absolute inset-0 -z-10 pointer-events-none bg-[radial-gradient(ellipse_at_top,#5c301a_0%,#2a140c_55%,#110705_100%)]" style={{ transform: 'translateZ(0)', contain: 'strict' }} />
            <style>{`
                .t48-scan{background:repeating-linear-gradient(0deg,rgba(0,0,0,.16) 0px,rgba(0,0,0,.16) 1px,transparent 1px,transparent 3px);}
                .t48-glow{text-shadow:0 0 12px rgba(255,179,71,.65),0 2px 0 rgba(0,0,0,.45);}
                .t48-title{text-shadow:0 0 20px rgba(255,170,80,.55),0 3px 0 #5a2a10;}
                .t48-orb{position:absolute;border-radius:9999px;will-change:transform;pointer-events:none;}
                @keyframes t48-d1{from{transform:translate3d(-6vw,-3vh,0) scale(1)}to{transform:translate3d(8vw,5vh,0) scale(1.12)}}
                @keyframes t48-d2{from{transform:translate3d(6vw,4vh,0) scale(1.08)}to{transform:translate3d(-7vw,-5vh,0) scale(.95)}}
                .t48-orb1{width:90vmax;height:90vmax;left:-45vmax;top:-42vmax;background:radial-gradient(closest-side,rgba(255,160,70,.16),transparent);animation:t48-d1 18s ease-in-out infinite alternate;}
                .t48-orb2{width:80vmax;height:80vmax;right:-45vmax;bottom:-40vmax;background:radial-gradient(closest-side,rgba(63,184,166,.12),transparent);animation:t48-d2 22s ease-in-out infinite alternate;}
                @keyframes t48-wob{0%,100%{transform:rotate(-2deg)}50%{transform:rotate(2deg)}}
                .t48-wobble{animation:t48-wob .32s ease-in-out infinite;}
                @keyframes t48-ready{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}
                .t48-ready{animation:t48-ready 1s ease-in-out infinite;}
            `}</style>
            <div className="t48-orb t48-orb1" />
            <div className="t48-orb t48-orb2" />

            <header className="relative flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center">
                    <div className="font-display font-extrabold text-lg leading-tight tracking-wide">Tile 2048</div>
                    <div className="text-[10px] font-bold tracking-[0.25em] text-amber-200/70">RETRO CLASSIC</div>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button
                    onClick={() => (phase === 'playing' ? go('paused') : phase === 'paused' ? go('playing') : null)}
                    disabled={phase !== 'playing' && phase !== 'paused'}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30"
                    aria-label={phase === 'paused' ? 'Resume' : 'Pause'}
                >
                    {phase === 'paused' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            <main
                className="relative flex-1 min-h-0 flex flex-col items-center justify-center gap-3 px-3 pb-[max(env(safe-area-inset-bottom),12px)] touch-none"
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            >
                {/* HUD */}
                <div className="flex items-stretch gap-2" style={{ width: size }}>
                    <div className="relative flex-1 rounded-2xl bg-black/35 border border-amber-200/15 px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]">
                        <div className="text-[10px] font-black tracking-[0.3em] text-amber-200/60">SCORE</div>
                        <motion.div key={game.score} initial={{ scale: 1.12 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                            className="origin-left font-mono text-2xl font-black leading-tight tabular-nums text-amber-100 t48-glow">{game.score.toLocaleString('en-IN')}</motion.div>
                        <AnimatePresence>
                            {gain && (
                                <motion.div
                                    key={gain.id}
                                    initial={{ opacity: 1, y: 0, scale: 0.8 }} animate={{ opacity: 0, y: -26, scale: 1.1 }} exit={{ opacity: 0 }}
                                    transition={{ duration: 0.7, ease: 'easeOut' }}
                                    className="absolute right-3 top-2 font-mono font-black text-amber-300 pointer-events-none t48-glow"
                                >
                                    +{gain.v}
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                    <div className="flex-1 rounded-2xl bg-black/35 border border-amber-200/15 px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]">
                        <div className="text-[10px] font-black tracking-[0.3em] text-amber-200/60 flex items-center gap-1"><Crown size={10} /> BEST</div>
                        <div className="font-mono text-2xl font-black leading-tight tabular-nums text-amber-100 t48-glow">{shownBest.toLocaleString('en-IN')}</div>
                    </div>
                    <button
                        onClick={undo}
                        disabled={!playing || !game.undo || game.undos <= 0 || armed}
                        className="relative w-14 rounded-2xl bg-white/10 border border-white/15 grid place-items-center disabled:opacity-35"
                        aria-label="Undo"
                    >
                        <Undo2 size={20} />
                        <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 grid place-items-center rounded-full bg-amber-400 text-[11px] font-black text-amber-950">{game.undos}</span>
                    </button>
                    <button
                        onClick={newGame}
                        disabled={phase === 'menu'}
                        className="w-14 rounded-2xl bg-white/10 border border-white/15 grid place-items-center disabled:opacity-35"
                        aria-label="New game"
                    >
                        <RotateCcw size={20} />
                    </button>
                </div>

                {/* merge streak → hammer */}
                <div className="flex items-center gap-2" style={{ width: size }}>
                    <div className="flex-1 min-w-0 rounded-2xl bg-black/30 border border-white/10 px-3 py-2">
                        <div className="flex items-center justify-between text-[10px] font-black tracking-[0.2em] text-amber-200/60">
                            <span>MERGE STREAK</span>
                            <span className="text-teal-200/80">{armed ? 'TAP A TILE' : `${game.streak}/${STREAK_FOR_HAMMER}`}</span>
                        </div>
                        <div className="mt-1.5 flex gap-1">
                            {Array.from({ length: STREAK_FOR_HAMMER }).map((_, i) => (
                                <span key={i} className="flex-1 h-[6px] rounded-full transition-[background-color,box-shadow] duration-200"
                                    style={{ background: i < game.streak ? 'linear-gradient(90deg,#ffe29a,#f59e0b)' : 'rgba(255,255,255,.1)', boxShadow: i < game.streak ? '0 0 8px rgba(245,158,11,.6)' : 'none' }} />
                            ))}
                        </div>
                    </div>
                    <button onClick={toggleHammer} disabled={!playing || (game.hammers <= 0 && !armed)}
                        className={`relative h-[52px] w-[68px] rounded-2xl border grid place-items-center disabled:opacity-35 ${armed ? 'bg-teal-400/30 border-teal-200/70' : 'bg-white/10 border-white/15'} ${game.hammers > 0 && !armed && playing ? 't48-ready' : ''}`}
                        style={game.hammers > 0 ? { boxShadow: '0 0 16px rgba(63,184,166,.45)' } : undefined}
                        aria-label={armed ? 'Cancel hammer' : 'Use hammer'}>
                        <Hammer size={22} className={game.hammers > 0 ? 'text-teal-200' : ''} />
                        <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 grid place-items-center rounded-full bg-teal-300 text-[11px] font-black text-teal-950">{game.hammers}</span>
                    </button>
                </div>

                {/* console bezel + CRT well */}
                <div
                    className="relative rounded-[24px] p-[10px]"
                    style={{ width: size, height: size, background: armed ? 'linear-gradient(160deg,#5fe0cf 0%,#2a6e66 45%,#12302c 100%)' : 'linear-gradient(160deg,#9a6a45 0%,#5e3a22 45%,#331d10 100%)', boxShadow: '0 22px 44px rgba(0,0,0,.55), inset 0 2px 0 rgba(255,225,190,.35), inset 0 -3px 0 rgba(0,0,0,.4)' }}
                >
                    <div className="relative rounded-[16px] overflow-hidden" style={{ width: inner, height: inner, background: 'radial-gradient(ellipse at 50% 35%,#3a2416 0%,#22140c 70%,#170d07 100%)', boxShadow: 'inset 0 0 0 1px rgba(0,0,0,.6), inset 0 6px 18px rgba(0,0,0,.6), 0 0 22px rgba(255,160,70,.12)' }}>
                        {Array.from({ length: N * N }).map((_, i) => (
                            <div
                                key={i}
                                className="absolute"
                                style={{
                                    left: gap + (i % N) * (cell + gap), top: gap + Math.floor(i / N) * (cell + gap), width: cell, height: cell,
                                    borderRadius: Math.round(cell * 0.17), background: 'rgba(255,205,150,.06)',
                                    boxShadow: 'inset 0 2px 4px rgba(0,0,0,.45), inset 0 -1px 0 rgba(255,220,180,.06)',
                                }}
                            />
                        ))}
                        {game.tiles.map((t) => <Tile key={t.id} t={t} cell={cell} gap={gap} armed={armed} onSmash={smash} />)}
                        <canvas ref={sparkCv} className="absolute left-0 top-0 z-[5] pointer-events-none" />
                        {pops.map((p) => (
                            <motion.div key={p.id} className="absolute left-0 top-0 z-[6] pointer-events-none font-display font-black text-amber-100 t48-glow"
                                style={{ fontSize: Math.max(14, cell * 0.26) }}
                                initial={{ x: p.x - 20, y: p.y - 10, opacity: 0, scale: 0.6 }}
                                animate={{ y: p.y - cell * 0.75, opacity: [0, 1, 1, 0], scale: [0.6, 1.15, 1, 1] }}
                                transition={{ duration: 0.75, ease: 'easeOut' }}
                                onAnimationComplete={() => setPops((arr) => arr.filter((q) => q.id !== p.id))}>
                                <span className="inline-block w-10 text-center">+{p.v}</span>
                            </motion.div>
                        ))}
                        <div className="t48-scan absolute inset-0 z-10 pointer-events-none opacity-60" />
                        <div className="absolute inset-0 z-10 pointer-events-none bg-[radial-gradient(ellipse_at_center,transparent_60%,rgba(0,0,0,.35)_100%)]" />
                    </div>

                    <AnimatePresence>
                        {phase === 'menu' && (
                            <Card key="menu">
                                <div className="text-[10px] font-black tracking-[0.35em] text-amber-300/80">RETRO CLASSIC</div>
                                <div className="t48-title mt-1 font-mono text-[32px] leading-none font-black text-amber-50">TILE<br />2048</div>
                                <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-amber-200 bg-black/40 border border-white/10 px-3 py-1 rounded-full">
                                    <Crown size={13} /> Best {best.toLocaleString('en-IN')}
                                </div>
                                <div className="mt-3 flex justify-center gap-1.5">
                                    {[2, 8, 64, 512, 2048].map((v) => (
                                        <div key={v} className="relative grid place-items-center font-display font-black overflow-hidden" style={tileFace(v, 36)}>
                                            <span className="relative leading-none text-[10px]">{v}</span>
                                        </div>
                                    ))}
                                </div>
                                <button onClick={newGame} className={`w-full mt-4 min-h-[48px] ${CTA}`}>
                                    <Play size={18} fill="currentColor" /> Play
                                </button>
                                <div className="mt-3 text-[11px] text-white/55">Swipe to slide · merge streaks earn hammers</div>
                            </Card>
                        )}
                        {phase === 'paused' && (
                            <Card key="pause">
                                <div className="t48-title font-mono text-2xl font-black text-amber-50">PAUSED</div>
                                <div className="mt-1 text-sm text-white/60">Score {game.score.toLocaleString('en-IN')}</div>
                                <button onClick={() => go('playing')} className={`w-full mt-4 min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> Resume</button>
                                <div className="mt-2 grid grid-cols-2 gap-2">
                                    <button onClick={newGame} className="min-h-[44px] flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><RotateCcw size={15} /> Restart</button>
                                    <button onClick={() => navigate('/')} className="min-h-[44px] flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><House size={15} /> Home</button>
                                </div>
                            </Card>
                        )}
                        {phase === 'won' && (
                            <Card key="won">
                                <div className="text-[10px] font-black tracking-[0.35em] text-teal-200/80">YOU DID IT</div>
                                <motion.div initial={{ scale: 0.4, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 11 }}
                                    className="mt-2 mx-auto relative grid place-items-center font-display font-black overflow-hidden" style={tileFace(2048, 72)}>
                                    <span className="relative leading-none">2048</span>
                                </motion.div>
                                <div className="mt-3 text-sm text-white/70">Score {game.score.toLocaleString('en-IN')}</div>
                                <button onClick={() => go('playing')} className="w-full mt-4 min-h-[48px] rounded-2xl font-display text-lg font-black text-[#04221d] bg-gradient-to-b from-[#a8f0e4] to-[#2dd4bf] shadow-[0_4px_0_#0f766e] flex items-center justify-center gap-1.5"><Play size={18} fill="currentColor" /> Keep going</button>
                                <button onClick={newGame} className="mt-2 w-full min-h-[44px] flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold"><RotateCcw size={15} /> New game</button>
                            </Card>
                        )}
                    </AnimatePresence>
                </div>

                <div className="text-[11px] font-semibold text-amber-100/50 tracking-wide">{armed ? 'Tap the tile you want to smash' : 'Swipe or use arrow keys'}</div>
            </main>

            <EndCard open={phase === 'over' && !!end && !howto} score={end?.score || 0} best={Math.max(best, end?.score || 0)} newBest={!!end?.newBest}
                stats={[['TOP TILE', end?.top || 0], ['UNDOS', game.undos], ['HAMMERS', game.hammers]]}
                onHome={() => navigate('/')} onAgain={newGame}>
                {(game.hammers > 0 || (game.undo && game.undos > 0)) && (
                    <div className="relative mt-3 grid grid-cols-2 gap-2">
                        <button onClick={undo} disabled={!game.undo || game.undos <= 0} className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold disabled:opacity-35"><Undo2 size={15} /> Undo</button>
                        <button onClick={toggleHammer} disabled={game.hammers <= 0} className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-teal-400/20 border border-teal-200/40 text-sm font-bold text-teal-100 disabled:opacity-35"><Hammer size={15} /> Smash</button>
                    </div>
                )}
            </EndCard>
            <HowTo open={howto} onPlay={playFromHelp} />
        </div>
    );
}
