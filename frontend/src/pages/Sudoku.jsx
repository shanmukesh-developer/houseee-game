import { useState, useEffect, useRef, useCallback, memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Pause, Play, RotateCcw, House, Crown, HelpCircle, Undo2, Eraser, Pencil, Lightbulb, Sun, Heart, ChevronRight } from 'lucide-react';
import { playSound } from '../utils/audio';
import { reportGame } from '../utils/rewards';

// ── Sudoku: generated puzzles with a guaranteed unique solution ──
// Twist: SUN CELLS. Three cells per puzzle glow gold; fill one right on the first try
// (no hint) to catch its sun and earn a bonus hint. Catch all three for a Sun crown.
const DIFFS = {
    easy: { label: 'Easy', color: 'linear-gradient(180deg,#a7f3d0,#10b981)', bonus: 10 },
    medium: { label: 'Medium', color: 'linear-gradient(180deg,#bae6fd,#3b82f6)', bonus: 20 },
    hard: { label: 'Hard', color: 'linear-gradient(180deg,#ddd6fe,#8b5cf6)', bonus: 34 },
    expert: { label: 'Expert', color: 'linear-gradient(180deg,#fecdd3,#e11d48)', bonus: 50 },
};
const ORDER = ['easy', 'medium', 'hard', 'expert'];
const SAVE_KEY = 'sv_sudoku_save';
const BEST_KEY = 'sv_sudoku_best';
const STRIKE_KEY = 'sv_sudoku_strikes';
const SEEN_KEY = 'sv_seen_sudoku';
const HINTS = 3;
const MAX_HINTS = 6;
const SUNS = 3;
const SAVE_VERSION = 1;

/* @logic-start (self-contained: also runs inside a Web Worker and a node test) */
function sudokuEngine() {
    const ROW = [], COL = [], BOX = [], PEERS = [], UNITS = [], POP = [];
    for (let i = 0; i < 81; i++) { ROW[i] = (i / 9) | 0; COL[i] = i % 9; BOX[i] = ((ROW[i] / 3) | 0) * 3 + ((COL[i] / 3) | 0); }
    for (let k = 0; k < 9; k++) {
        const r = [], c = [], b = [];
        for (let i = 0; i < 81; i++) { if (ROW[i] === k) r.push(i); if (COL[i] === k) c.push(i); if (BOX[i] === k) b.push(i); }
        UNITS.push(r, c, b);
    }
    for (let i = 0; i < 81; i++) {
        const s = [];
        for (let j = 0; j < 81; j++) if (j !== i && (ROW[j] === ROW[i] || COL[j] === COL[i] || BOX[j] === BOX[i])) s.push(j);
        PEERS.push(s);
    }
    for (let m = 0; m < 512; m++) { let n = 0, x = m; while (x) { x &= x - 1; n += 1; } POP.push(n); }
    const rngFrom = (seed) => {
        let a = seed >>> 0;
        return () => {
            a = (a + 0x6d2b79f5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    };
    const masks = (g) => {
        const R = new Int16Array(9), C = new Int16Array(9), B = new Int16Array(9);
        for (let i = 0; i < 81; i++) {
            if (!g[i]) continue;
            const bit = 1 << (g[i] - 1);
            if ((R[ROW[i]] | C[COL[i]] | B[BOX[i]]) & bit) return null;
            R[ROW[i]] |= bit; C[COL[i]] |= bit; B[BOX[i]] |= bit;
        }
        return [R, C, B];
    };
    // counts solutions up to `limit` (bitmask backtracking, fewest-candidates cell first)
    function count(grid, limit = 2) {
        const g = Int8Array.from(grid);
        const m = masks(g);
        if (!m) return 0;
        const [R, C, B] = m;
        let n = 0;
        const rec = () => {
            let best = -1, bm = 0, bc = 10;
            for (let i = 0; i < 81; i++) {
                if (g[i]) continue;
                const a = 511 & ~(R[ROW[i]] | C[COL[i]] | B[BOX[i]]);
                const p = POP[a];
                if (p === 0) return;
                if (p < bc) { bc = p; best = i; bm = a; if (p === 1) break; }
            }
            if (best < 0) { n += 1; return; }
            let a = bm;
            while (a) {
                const bit = a & -a;
                a ^= bit;
                g[best] = 32 - Math.clz32(bit);
                R[ROW[best]] |= bit; C[COL[best]] |= bit; B[BOX[best]] |= bit;
                rec();
                R[ROW[best]] ^= bit; C[COL[best]] ^= bit; B[BOX[best]] ^= bit;
                g[best] = 0;
                if (n >= limit) return;
            }
        };
        rec();
        return n;
    }
    // a random complete grid
    function fill(rand) {
        const g = new Int8Array(81), R = new Int16Array(9), C = new Int16Array(9), B = new Int16Array(9);
        const rec = () => {
            let best = -1, bm = 0, bc = 10;
            for (let i = 0; i < 81; i++) {
                if (g[i]) continue;
                const a = 511 & ~(R[ROW[i]] | C[COL[i]] | B[BOX[i]]);
                if (!a) return false;
                if (POP[a] < bc) { bc = POP[a]; best = i; bm = a; }
            }
            if (best < 0) return true;
            const ds = [];
            for (let d = 0; d < 9; d++) if (bm & (1 << d)) ds.push(d);
            for (let k = ds.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); const t = ds[k]; ds[k] = ds[j]; ds[j] = t; }
            for (const d of ds) {
                const bit = 1 << d;
                g[best] = d + 1; R[ROW[best]] |= bit; C[COL[best]] |= bit; B[BOX[best]] |= bit;
                if (rec()) return true;
                R[ROW[best]] ^= bit; C[COL[best]] ^= bit; B[BOX[best]] ^= bit; g[best] = 0;
            }
            return false;
        };
        rec();
        return g;
    }
    // pure logic with naked + hidden singles; true if that alone solves it
    function singles(grid) {
        const g = Int8Array.from(grid);
        const m = masks(g);
        if (!m) return false;
        const [R, C, B] = m;
        const put = (i, d) => { const bit = 1 << (d - 1); g[i] = d; R[ROW[i]] |= bit; C[COL[i]] |= bit; B[BOX[i]] |= bit; };
        for (;;) {
            let progress = false, empty = 0;
            for (let i = 0; i < 81; i++) {
                if (g[i]) continue;
                const a = 511 & ~(R[ROW[i]] | C[COL[i]] | B[BOX[i]]);
                if (!a) return false;
                if (POP[a] === 1) { put(i, 32 - Math.clz32(a)); progress = true; } else empty += 1;
            }
            if (!empty) return true;
            if (progress) continue;
            for (const unit of UNITS) {
                for (let d = 1; d <= 9; d++) {
                    const bit = 1 << (d - 1);
                    let spot = -1, hits = 0;
                    for (const i of unit) {
                        if (g[i] === d) { hits = -1; break; }
                        if (!g[i] && !((R[ROW[i]] | C[COL[i]] | B[BOX[i]]) & bit)) { hits += 1; spot = i; }
                    }
                    if (hits === 1) { put(spot, d); progress = true; }
                }
            }
            if (!progress) return false;
        }
    }
    const TARGET = { easy: { min: 38, logic: true }, medium: { min: 30, logic: true }, hard: { min: 26, logic: false }, expert: { min: 22, logic: false } };
    function carve(diff, seed) {
        const rand = rngFrom(seed);
        const sol = fill(rand);
        const p = Array.from(sol);
        const t = TARGET[diff] || TARGET.medium;
        const order = [];
        for (let i = 0; i <= 40; i++) order.push(i);
        for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); const x = order[k]; order[k] = order[j]; order[j] = x; }
        let clues = 81;
        for (const i of order) {
            if (clues <= t.min) break;
            const pair = i === 40 ? [40] : [i, 80 - i]; // symmetric clue pattern
            if (clues - pair.length < t.min) continue;
            const keep = pair.map((q) => p[q]);
            pair.forEach((q) => { p[q] = 0; });
            if (count(p, 2) !== 1 || (t.logic && !singles(p))) pair.forEach((q, k) => { p[q] = keep[k]; });
            else clues -= pair.length;
        }
        return { puzzle: p, solution: Array.from(sol), seed: seed >>> 0, diff, clues, logic: singles(p) };
    }
    // hard/expert prefer puzzles that need more than singles
    function generate(diff, seed) {
        const tries = diff === 'expert' ? 6 : diff === 'hard' ? 3 : 1;
        let res = null;
        for (let k = 0; k < tries; k++) {
            const r = carve(diff, (seed + k * 7919) >>> 0);
            const better = !res || (res.logic && !r.logic) || (res.logic === r.logic && r.clues < res.clues);
            if (better) res = r;
            if (diff === 'hard' && !res.logic) break;
        }
        return res;
    }
    return { generate, count, singles, PEERS, UNITS, ROW, COL, BOX };
}
/* @logic-end */

const ENG = sudokuEngine();
const { PEERS, UNITS, ROW, COL, BOX } = ENG;

// generation off the main thread (inline worker); falls back to a deferred call
function makeGenerator() {
    let worker = null;
    try {
        const src = `const E=(${sudokuEngine.toString()})();onmessage=function(e){postMessage({id:e.data.id,res:E.generate(e.data.diff,e.data.seed)})};`;
        const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        worker = new Worker(url);
        URL.revokeObjectURL(url);
    } catch { worker = null; }
    const waiting = new Map();
    let n = 0;
    if (worker) {
        worker.onmessage = (e) => { const cb = waiting.get(e.data.id); waiting.delete(e.data.id); cb?.(e.data.res); };
        worker.onerror = () => { worker?.terminate(); worker = null; waiting.forEach((cb, id) => cb(null, id)); waiting.clear(); };
    }
    return {
        request(diff, seed, cb) {
            n += 1;
            const id = n;
            const local = () => setTimeout(() => cb(ENG.generate(diff, seed)), 40);
            if (worker) { waiting.set(id, (res) => (res ? cb(res) : local())); worker.postMessage({ id, diff, seed }); } else local();
        },
        destroy() { worker?.terminate(); waiting.clear(); },
    };
}

const readJSON = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
const writeJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };
const seen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage blocked */ } };
const readSave = () => {
    const s = readJSON(SAVE_KEY, null);
    if (!s || s.v !== SAVE_VERSION || !Array.isArray(s.puzzle) || s.puzzle.length !== 81 || !DIFFS[s.diff]) return null;
    return s;
};
const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const clockMs = (c) => c.acc + (c.running ? performance.now() - c.start : 0);
const clockRun = (c) => { if (!c.running) { c.start = performance.now(); c.running = true; } };
const clockStop = (c) => { if (c.running) { c.acc += performance.now() - c.start; c.running = false; } };

function ClockText({ getMs }) {
    const [s, setS] = useState(0);
    useEffect(() => {
        const tick = () => setS(Math.floor(getMs() / 1000));
        tick();
        const id = setInterval(tick, 250);
        return () => clearInterval(id);
    }, [getMs]);
    return <>{fmt(s * 1000)}</>;
}

// pick sun cells spread across different boxes
function pickSuns(puzzle, rand) {
    const empty = [];
    for (let i = 0; i < 81; i++) if (!puzzle[i]) empty.push(i);
    for (let k = empty.length - 1; k > 0; k--) { const j = Math.floor(rand() * (k + 1)); const t = empty[k]; empty[k] = empty[j]; empty[j] = t; }
    const out = [], boxes = new Set();
    for (const i of empty) { if (out.length >= SUNS) break; if (boxes.has(BOX[i])) continue; boxes.add(BOX[i]); out.push(i); }
    return out;
}

const viewport = () => (typeof window === 'undefined' ? { w: 375, h: 812 } : { w: window.innerWidth, h: window.innerHeight });
const CTA = 'rounded-2xl font-display text-lg font-black text-white bg-gradient-to-b from-[#a5b4fc] to-[#6366f1] shadow-[0_4px_0_#3730a3] active:translate-y-[2px] active:shadow-[0_2px_0_#3730a3] flex items-center justify-center gap-1.5';
const GHOST = 'min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-white/10 border border-white/15 text-sm font-bold';

function Modal({ open, children, z = 80 }) {
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="m" className="fixed inset-0 grid place-items-center px-6 bg-[#070616]/75" style={{ zIndex: z }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, pointerEvents: 'none' }}>
                    <motion.div initial={{ scale: 0.82, y: 22 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.9, opacity: 0 }} transition={{ type: 'spring', stiffness: 280, damping: 19 }}
                        className="w-full max-w-[330px] rounded-[26px] p-[2px] shadow-2xl" style={{ background: 'linear-gradient(170deg,#c7d2fe,#4f46e5 50%,#fbbf24)' }}>
                        <div className="relative overflow-hidden rounded-[24px] px-5 py-5 bg-[linear-gradient(180deg,rgba(43,38,110,.98),rgba(16,14,44,.98))]">
                            <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(165,180,252,0.25), transparent)' }} />
                            <div className="relative">{children}</div>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}

// hl: 0 none · 1 row/col/box · 2 selected · 3 same digit
const Cell = memo(function Cell({ v, given, wrong, notes, hl, focus, sun, pop, x, y, s, onPick, i }) {
    const bg = hl === 2 ? 'linear-gradient(180deg,#8b93ff,#5b5ff0)' : hl === 3 ? 'rgba(129,140,248,.42)' : hl === 1 ? 'rgba(129,140,248,.16)' : sun ? 'rgba(251,191,36,.10)' : 'rgba(255,255,255,.045)';
    return (
        <div data-fx="off" role="button" onPointerDown={() => onPick(i)} className="absolute grid place-items-center rounded-[6px] cursor-pointer"
            style={{ left: x, top: y, width: s, height: s, background: bg, boxShadow: hl === 2 ? '0 0 14px rgba(129,140,248,.7), inset 0 1px 0 rgba(255,255,255,.45)' : 'inset 0 1px 0 rgba(255,255,255,.05)' }}>
            {sun && <span className="sd-sun absolute inset-[2px] rounded-[5px] pointer-events-none" />}
            {v ? (
                <span key={`${v}-${pop}`} className={`relative font-display leading-none ${pop ? 'sd-pop' : ''} ${given ? 'font-black' : 'font-extrabold'}`}
                    style={{ fontSize: s * 0.6, color: wrong ? '#ff6b81' : given ? (hl === 2 ? '#fff' : '#e7e9ff') : hl === 2 ? '#fff' : '#9fd3ff', textShadow: wrong ? '0 0 10px rgba(255,90,120,.6)' : given ? '0 1px 0 rgba(0,0,0,.45)' : '0 0 10px rgba(120,200,255,.35)' }}>
                    {v}
                </span>
            ) : notes ? (
                <span className="relative grid grid-cols-3 w-full h-full p-[2px] pointer-events-none">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
                        <span key={d} className="grid place-items-center font-bold leading-none rounded-[3px]"
                            style={{ fontSize: Math.max(9, s * 0.25), color: notes & (1 << (d - 1)) ? (focus === d ? '#1a1446' : '#c7cbf5') : 'transparent', background: notes & (1 << (d - 1)) && focus === d ? '#fbd36b' : 'transparent' }}>{d}</span>
                    ))}
                </span>
            ) : null}
        </div>
    );
});

// sparks layer: its own rAF only while particles live
function makeSparks(cv) {
    const ctx = cv.getContext('2d');
    let parts = [], raf = 0, last = 0, dpr = 1;
    const frame = (t) => {
        const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
        last = t;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalCompositeOperation = 'lighter';
        for (let k = parts.length - 1; k >= 0; k--) {
            const p = parts[k];
            p.life -= dt;
            if (p.life <= 0) { parts.splice(k, 1); continue; }
            p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 360 * dt; p.vx *= Math.pow(0.97, dt * 60);
            ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.6);
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        if (parts.length) raf = requestAnimationFrame(frame);
        else { raf = 0; last = 0; }
    };
    return {
        resize(w) {
            dpr = Math.min(2, window.devicePixelRatio || 1);
            cv.width = Math.round(w * dpr); cv.height = Math.round(w * dpr);
            cv.style.width = `${w}px`; cv.style.height = `${w}px`;
        },
        burst(x, y, color, n, power = 1) {
            for (let k = 0; k < n; k++) {
                const a = Math.random() * Math.PI * 2, sp = (50 + Math.random() * 160) * power, life = 0.4 + Math.random() * 0.4;
                parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80 * power, life, max: life, color: Array.isArray(color) ? color[k % color.length] : color, s: 2 + Math.random() * 3 });
            }
            if (parts.length > 300) parts.splice(0, parts.length - 300);
            if (!raf) raf = requestAnimationFrame(frame);
        },
        destroy() { cancelAnimationFrame(raf); parts = []; },
    };
}

const fresh = (res, rand) => ({
    diff: res.diff, seed: res.seed, puzzle: res.puzzle, solution: res.solution,
    values: res.puzzle.slice(), notes: new Array(81).fill(0), mistakes: 0, hints: HINTS, hinted: [],
    suns: pickSuns(res.puzzle, rand), sunGot: [], sunLost: [], ms: 0,
});

export default function Sudoku() {
    const navigate = useNavigate();
    const [phase, setPhase] = useState('menu'); // menu | loading | playing | paused | won | lost
    const [game, setGame] = useState(null);
    const [sel, setSel] = useState(-1);
    const [notesMode, setNotesMode] = useState(false);
    const [undoN, setUndoN] = useState(0);
    const [pops, setPops] = useState({});
    const [waves, setWaves] = useState([]);
    const [toast, setToast] = useState(null);
    const [save, setSave] = useState(readSave);
    const [bests, setBests] = useState(() => readJSON(BEST_KEY, {}));
    const [strikes, setStrikes] = useState(() => readJSON(STRIKE_KEY, true) !== false);
    const [end, setEnd] = useState(null);
    const [howto, setHowto] = useState(() => !seen());
    const [vp, setVp] = useState(viewport);

    const gameRef = useRef(null);
    const phaseRef = useRef('menu');
    const selRef = useRef(-1);
    const notesRef = useRef(false);
    const strikesRef = useRef(strikes);
    const undoRef = useRef([]);
    const clock = useRef({ start: 0, acc: 0, running: false });
    const gen = useRef(null);
    const reqId = useRef(0);
    const sparkCv = useRef(null);
    const sparks = useRef(null);
    const timers = useRef([]);
    const uid = useRef(1);
    const reported = useRef(false);

    const go = useCallback((p) => { phaseRef.current = p; setPhase(p); }, []);
    const commit = useCallback((g) => { gameRef.current = g; setGame(g); }, []);
    const select = useCallback((i) => { selRef.current = i; setSel(i); }, []);
    const later = useCallback((fn, ms) => { timers.current.push(setTimeout(fn, ms)); }, []);
    const getMs = useCallback(() => clockMs(clock.current), []);

    const size = Math.floor(Math.max(288, Math.min(460, vp.w - 20, vp.h - 318)));
    const G = 2, BG = 4;
    const cs = (size - 12 - G * 6 - BG * 2) / 9;
    const pos = (k) => 6 + k * (cs + G) + Math.floor(k / 3) * (BG - G);

    useEffect(() => {
        const onResize = () => setVp(viewport());
        window.addEventListener('resize', onResize);
        gen.current = makeGenerator();
        sparks.current = makeSparks(sparkCv.current);
        const list = timers.current;
        return () => { window.removeEventListener('resize', onResize); gen.current?.destroy(); sparks.current?.destroy(); list.forEach(clearTimeout); };
    }, []);
    useEffect(() => { sparks.current?.resize(size); }, [size]);

    const persist = useCallback(() => {
        const g = gameRef.current;
        if (!g) return;
        const ph = phaseRef.current;
        if (ph === 'won' || ph === 'lost') { try { localStorage.removeItem(SAVE_KEY); } catch { /* storage blocked */ } setSave(null); return; }
        if (ph !== 'playing' && ph !== 'paused') return;
        const s = { v: SAVE_VERSION, ...g, ms: Math.round(clockMs(clock.current)) };
        writeJSON(SAVE_KEY, s);
    }, []);
    // auto-save after every change
    useEffect(() => { if (game) persist(); }, [game, persist]);

    const showToast = useCallback((text, gold) => {
        uid.current += 1;
        const id = uid.current;
        setToast({ id, text, gold });
        later(() => setToast((t) => (t && t.id === id ? null : t)), 1600);
    }, [later]);

    const begin = useCallback((g, ms = 0) => {
        timers.current.forEach(clearTimeout);
        timers.current = [];
        undoRef.current = [];
        setUndoN(0);
        commit(g);
        clock.current = { start: 0, acc: ms, running: false };
        clockRun(clock.current);
        setPops({}); setWaves([]); setEnd(null);
        select(-1);
        reported.current = false;
        go('playing');
        playSound('turn', { haptic: false });
    }, [commit, select, go]);

    const startNew = useCallback((diff) => {
        go('loading');
        setEnd(null);
        reqId.current += 1;
        const id = reqId.current;
        const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
        gen.current.request(diff, seed, (res) => {
            if (id !== reqId.current) return;
            let a = seed ^ 0x9e3779b9;
            const rand = () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; };
            begin(fresh(res, rand));
        });
    }, [go, begin]);

    const resumeSave = () => { const s = readSave(); if (!s) return; const { v: _v, ms, ...g } = s; begin(g, ms || 0); };

    const restartSame = () => {
        const g = gameRef.current;
        if (!g) return;
        begin({ ...g, values: g.puzzle.slice(), notes: new Array(81).fill(0), mistakes: 0, hints: HINTS, hinted: [], sunGot: [], sunLost: [] });
    };

    // ── endings ──
    const finishWin = useCallback((g) => {
        clockStop(clock.current);
        go('won');
        const ms = clockMs(clock.current);
        const prev = readJSON(BEST_KEY, {});
        const newBest = !prev[g.diff] || ms < prev[g.diff];
        if (newBest) { const nb = { ...prev, [g.diff]: Math.round(ms) }; writeJSON(BEST_KEY, nb); setBests(nb); }
        try { localStorage.removeItem(SAVE_KEY); } catch { /* storage blocked */ }
        setSave(null);
        if (!reported.current) { reported.current = true; reportGame(newBest ? 'best' : 'win', { bonus: DIFFS[g.diff].bonus + g.sunGot.length * 5 }); }
        playSound('win');
        uid.current += 1;
        const cells = [];
        for (let i = 0; i < 81; i++) cells.push([i, (ROW[i] + COL[i]) * 40]);
        setWaves((w) => [...w, { id: uid.current, cells, kind: 'win' }]);
        const cols = ['#c7d2fe', '#fbd36b', '#9fd3ff', '#f9a8d4', '#86efac'];
        [[0.2, 0.25], [0.8, 0.25], [0.5, 0.55], [0.3, 0.8], [0.7, 0.8]].forEach(([fx, fy], k) => later(() => sparks.current?.burst(size * fx, size * fy, cols, 26, 1.3), 200 + k * 160));
        later(() => setEnd({ win: true, ms, newBest, suns: g.sunGot.length, mistakes: g.mistakes, hintsUsed: g.hinted.length }), 1500);
    }, [go, later, size]);

    const finishLose = useCallback((g) => {
        clockStop(clock.current);
        go('lost');
        let filled = 0, empty = 0;
        for (let i = 0; i < 81; i++) if (!g.puzzle[i]) { empty += 1; if (g.values[i] === g.solution[i]) filled += 1; }
        if (!reported.current) { reported.current = true; reportGame('lose', { bonus: Math.round((filled / Math.max(1, empty)) * 10) }); }
        playSound('lose');
        later(() => setEnd({ win: false, ms: clockMs(clock.current), progress: Math.round((filled / Math.max(1, empty)) * 100) }), 700);
    }, [go, later]);

    // ── moves ──
    const pushUndo = (g) => {
        undoRef.current.push({ values: g.values, notes: g.notes });
        if (undoRef.current.length > 200) undoRef.current.shift();
        setUndoN(undoRef.current.length);
    };

    const celebrateUnits = useCallback((g, i) => {
        const done = [];
        for (const unit of UNITS) {
            if (!unit.includes(i)) continue;
            if (unit.every((q) => g.values[q] === g.solution[q])) done.push(unit);
        }
        if (!done.length) return false;
        uid.current += 1;
        const seenCells = new Set();
        const cells = [];
        done.forEach((unit) => unit.forEach((q) => {
            if (seenCells.has(q)) return; // a cell shared by two finished units waves once
            seenCells.add(q);
            cells.push([q, Math.abs(ROW[q] - ROW[i]) * 45 + Math.abs(COL[q] - COL[i]) * 45]);
        }));
        setWaves((w) => [...w.slice(-4), { id: uid.current, cells, kind: 'unit' }]);
        return true;
    }, []);

    const place = useCallback((d) => {
        const ph = phaseRef.current;
        const g = gameRef.current;
        const i = selRef.current;
        if (ph !== 'playing' || !g || i < 0 || g.puzzle[i]) return;
        if (g.values[i] && g.values[i] === g.solution[i]) return; // correct values are locked
        if (notesRef.current) {
            if (g.values[i]) return;
            pushUndo(g);
            const notes = g.notes.slice();
            notes[i] ^= 1 << (d - 1);
            commit({ ...g, notes });
            playSound('tick', { shakeScreen: false });
            return;
        }
        if (g.values[i] === d) return;
        pushUndo(g);
        const values = g.values.slice();
        values[i] = d;
        uid.current += 1;
        setPops((p) => ({ ...p, [i]: uid.current }));
        if (d !== g.solution[i]) {
            const mistakes = g.mistakes + 1;
            const sunLost = g.suns.includes(i) && !g.sunLost.includes(i) && !g.sunGot.includes(i) ? [...g.sunLost, i] : g.sunLost;
            const ng = { ...g, values, mistakes, sunLost };
            commit(ng);
            playSound('error');
            if (sunLost !== g.sunLost) showToast('Sun slipped away');
            if (strikesRef.current && mistakes >= 3) finishLose(ng);
            return;
        }
        // correct: clean this digit out of peer notes
        const notes = g.notes.slice();
        notes[i] = 0;
        const bit = 1 << (d - 1);
        for (const q of PEERS[i]) if (notes[q] & bit) notes[q] &= ~bit;
        let { hints, sunGot } = g;
        const sun = g.suns.includes(i) && !g.sunLost.includes(i) && !g.sunGot.includes(i) && !g.hinted.includes(i);
        if (sun) { sunGot = [...sunGot, i]; hints = Math.min(MAX_HINTS, hints + 1); }
        const ng = { ...g, values, notes, hints, sunGot };
        commit(ng);
        const x = pos(COL[i]) + cs / 2, y = pos(ROW[i]) + cs / 2;
        if (sun) {
            sparks.current?.burst(x, y, ['#fbd36b', '#fff3c4', '#f59e0b'], 26, 1.1);
            playSound('coin', { shakeScreen: false });
            showToast(sunGot.length === SUNS ? 'All 3 suns! +1 hint' : 'Sun caught! +1 hint', true);
        }
        const unit = celebrateUnits(ng, i);
        if (ng.values.every((v, q) => v === ng.solution[q])) { finishWin(ng); return; }
        if (unit) { playSound('clear', { shakeScreen: false }); sparks.current?.burst(x, y, ['#c7d2fe', '#9fd3ff'], 12, 0.8); } else if (!sun) playSound('place', { shakeScreen: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [commit, showToast, finishLose, finishWin, celebrateUnits, cs]);

    const erase = () => {
        const g = gameRef.current, i = selRef.current;
        if (phaseRef.current !== 'playing' || !g || i < 0 || g.puzzle[i]) return;
        if (g.values[i] === g.solution[i]) return;
        if (!g.values[i] && !g.notes[i]) return;
        pushUndo(g);
        const values = g.values.slice(), notes = g.notes.slice();
        values[i] = 0; notes[i] = 0;
        commit({ ...g, values, notes });
        playSound('move', { shakeScreen: false });
    };

    const undo = () => {
        const g = gameRef.current;
        if (phaseRef.current !== 'playing' || !g || !undoRef.current.length) return;
        const snap = undoRef.current.pop();
        setUndoN(undoRef.current.length);
        commit({ ...g, values: snap.values, notes: snap.notes });
        playSound('turn', { haptic: false });
    };

    const hint = () => {
        const g = gameRef.current;
        if (phaseRef.current !== 'playing' || !g) return;
        if (g.hints <= 0) { playSound('error', { shakeScreen: false }); showToast('No hints left'); return; }
        let i = selRef.current;
        if (i < 0 || g.puzzle[i] || g.values[i] === g.solution[i]) {
            // the most forced open cell (fewest candidates)
            let best = -1, bc = 10;
            for (let q = 0; q < 81; q++) {
                if (g.values[q] === g.solution[q]) continue;
                let used = 0;
                for (const p of PEERS[q]) if (g.values[p] && g.values[p] === g.solution[p]) used |= 1 << (g.values[p] - 1);
                let c = 0; for (let d = 0; d < 9; d++) if (!(used & (1 << d))) c += 1;
                if (c < bc) { bc = c; best = q; }
            }
            i = best;
        }
        if (i < 0) return;
        pushUndo(g);
        const d = g.solution[i];
        const values = g.values.slice(), notes = g.notes.slice();
        values[i] = d; notes[i] = 0;
        for (const q of PEERS[i]) notes[q] &= ~(1 << (d - 1));
        const ng = { ...g, values, notes, hints: g.hints - 1, hinted: [...g.hinted, i] };
        commit(ng);
        select(i);
        uid.current += 1;
        setPops((p) => ({ ...p, [i]: uid.current }));
        sparks.current?.burst(pos(COL[i]) + cs / 2, pos(ROW[i]) + cs / 2, ['#fbd36b', '#fff'], 14, 0.9);
        playSound('draw', { shakeScreen: false });
        celebrateUnits(ng, i);
        if (ng.values.every((v, q) => v === ng.solution[q])) finishWin(ng);
    };

    const pick = useCallback((i) => {
        if (phaseRef.current !== 'playing') return;
        select(selRef.current === i && !gameRef.current?.values[i] ? -1 : i);
        playSound('tap', { shakeScreen: false, haptic: false });
    }, [select]);

    const toggleNotes = () => { notesRef.current = !notesRef.current; setNotesMode(notesRef.current); };
    const toggleStrikes = () => { const v = !strikesRef.current; strikesRef.current = v; setStrikes(v); writeJSON(STRIKE_KEY, v); };

    const pause = useCallback(() => {
        if (phaseRef.current !== 'playing') return;
        clockStop(clock.current);
        go('paused');
        persist();
    }, [go, persist]);
    const resume = useCallback(() => { if (phaseRef.current !== 'paused') return; clockRun(clock.current); go('playing'); }, [go]);
    const openMenu = () => {
        if (phaseRef.current === 'playing') { clockStop(clock.current); persist(); }
        setSave(readSave());
        setEnd(null);
        go('menu');
    };

    // keyboard, auto-pause, save on leave
    const keyRef = useRef(null);
    useEffect(() => {
        keyRef.current = (e) => {
            if (e.key >= '1' && e.key <= '9') { place(Number(e.key)); return; }
            if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { erase(); return; }
            if (e.key === 'n' || e.key === 'N') { toggleNotes(); return; }
            if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey)) { undo(); return; }
            const mv = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
            if (mv && phaseRef.current === 'playing') {
                e.preventDefault();
                const i = selRef.current < 0 ? 40 : selRef.current;
                select(((ROW[i] + mv[0] + 9) % 9) * 9 + ((COL[i] + mv[1] + 9) % 9));
            }
        };
    });
    useEffect(() => {
        const onKey = (e) => keyRef.current?.(e);
        const onVis = () => { if (document.hidden) pause(); };
        window.addEventListener('keydown', onKey);
        document.addEventListener('visibilitychange', onVis);
        return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVis); persist(); };
    }, [pause, persist]);

    const openHelp = () => { pause(); setHowto(true); };
    const playFromHelp = () => { markSeen(); setHowto(false); if (phaseRef.current === 'paused') resume(); };

    // ── derived view ──
    const g = game;
    const selV = g && sel >= 0 ? g.values[sel] : 0;
    const counts = new Array(10).fill(0);
    if (g) for (let i = 0; i < 81; i++) if (g.values[i] && g.values[i] === g.solution[i]) counts[g.values[i]] += 1;
    const live = phase === 'playing';
    const hideBoard = phase === 'paused';

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none overflow-hidden bg-[radial-gradient(ellipse_at_top,#3b3496_0%,#1b1858_50%,#0a0920_100%)]">
            <style>{`
                .sd-orb{position:absolute;border-radius:9999px;will-change:transform;pointer-events:none;}
                @keyframes sd-d1{from{transform:translate3d(-6vw,-3vh,0) scale(1)}to{transform:translate3d(8vw,5vh,0) scale(1.12)}}
                @keyframes sd-d2{from{transform:translate3d(6vw,4vh,0) scale(1.08)}to{transform:translate3d(-7vw,-5vh,0) scale(.95)}}
                .sd-orb1{width:90vmax;height:90vmax;left:-45vmax;top:-40vmax;background:radial-gradient(closest-side,rgba(129,140,248,.22),transparent);animation:sd-d1 18s ease-in-out infinite alternate;}
                .sd-orb2{width:80vmax;height:80vmax;right:-45vmax;bottom:-40vmax;background:radial-gradient(closest-side,rgba(251,191,36,.10),transparent);animation:sd-d2 22s ease-in-out infinite alternate;}
                .sd-dots{background-image:radial-gradient(rgba(199,210,254,.10) 1px,transparent 1.2px);background-size:22px 22px;}
                .sd-pop{animation:sd-pop .34s cubic-bezier(.2,1.5,.4,1) both;}
                @keyframes sd-pop{from{transform:scale(.3);opacity:0}to{transform:scale(1);opacity:1}}
                .sd-sun{border:1.5px solid rgba(251,211,107,.75);box-shadow:inset 0 0 10px rgba(251,191,36,.35),0 0 8px rgba(251,191,36,.35);animation:sd-sunp 2.2s ease-in-out infinite;}
                @keyframes sd-sunp{0%,100%{opacity:.55}50%{opacity:1}}
                .sd-wave{animation:sd-wave .6s ease-out both;}
                @keyframes sd-wave{0%{transform:scale(.6);opacity:0}35%{transform:scale(1.06);opacity:1}100%{transform:scale(1);opacity:0}}
                .sd-load{animation:sd-spin 1s linear infinite;}
                @keyframes sd-spin{to{transform:rotate(360deg)}}
            `}</style>
            <div className="sd-orb sd-orb1" />
            <div className="sd-orb sd-orb2" />
            <div className="absolute inset-0 sd-dots pointer-events-none" />

            <header className="relative z-10 flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center min-w-0">
                    <div className="font-display font-extrabold text-lg leading-tight tracking-wide">Sudoku</div>
                    <button onClick={openMenu} className="mx-auto mt-0.5 inline-flex items-center gap-1 px-2 rounded-full text-[11px] font-bold tracking-[0.18em] text-indigo-200/80 bg-white/5 border border-white/10">
                        {g ? DIFFS[g.diff].label.toUpperCase() : 'CHOOSE'} <ChevronRight size={11} />
                    </button>
                </div>
                <button onClick={openHelp} className="p-2.5 rounded-xl bg-white/10 border border-white/15" aria-label="How to play"><HelpCircle size={20} /></button>
                <button onClick={() => (phase === 'paused' ? resume() : pause())} disabled={phase !== 'playing' && phase !== 'paused'}
                    className="p-2.5 rounded-xl bg-white/10 border border-white/15 disabled:opacity-30" aria-label={phase === 'paused' ? 'Resume' : 'Pause'}>
                    {phase === 'paused' ? <Play size={20} /> : <Pause size={20} />}
                </button>
            </header>

            <main className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center gap-2.5 px-2.5 pb-[max(env(safe-area-inset-bottom),10px)]">
                {/* HUD */}
                <div className="flex items-center gap-2" style={{ width: size }}>
                    <div className="flex-1 flex items-center gap-1.5 rounded-xl bg-black/30 border border-white/10 px-2.5 h-10">
                        {strikes ? [0, 1, 2].map((k) => (
                            <Heart key={k} size={16} className={(g?.mistakes || 0) > k ? 'text-white/25' : 'fill-rose-400 text-rose-300'} style={{ transition: 'transform .3s', transform: (g?.mistakes || 0) > k ? 'scale(.8)' : 'scale(1)' }} />
                        )) : <span className="text-[11px] font-black tracking-[0.15em] text-white/60">MISTAKES {g?.mistakes || 0}</span>}
                    </div>
                    <div className="flex items-center gap-1 rounded-xl bg-black/30 border border-amber-200/20 px-2.5 h-10" title="Suns caught">
                        {(g?.suns || [0, 1, 2]).map((q, k) => (
                            <Sun key={k} size={16} className={g?.sunGot.includes(q) ? 'fill-amber-300 text-amber-300' : g?.sunLost.includes(q) ? 'text-white/20' : 'text-amber-200/55'} />
                        ))}
                    </div>
                    <div className="flex-1 flex items-center justify-end rounded-xl bg-black/30 border border-white/10 px-2.5 h-10 font-mono text-lg font-black tabular-nums text-indigo-100">
                        {phase === 'menu' || phase === 'loading' ? '0:00' : <ClockText getMs={getMs} />}
                    </div>
                </div>

                {/* board */}
                <div className="relative rounded-[18px] p-[2px]" style={{ width: size + 4, height: size + 4, background: 'linear-gradient(160deg,#c7d2fe,#4f46e5 50%,#1e1b4b)', boxShadow: '0 20px 44px rgba(0,0,0,.55), 0 0 30px rgba(99,102,241,.25)' }}>
                    <div className="relative rounded-[16px] overflow-hidden" style={{ width: size, height: size, background: 'radial-gradient(ellipse at 50% 30%,#2a2678,#141238 80%)' }}>
                        {/* box wells */}
                        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((b) => (
                            <div key={b} className="absolute rounded-[10px]" style={{ left: pos((b % 3) * 3) - 2, top: pos(Math.floor(b / 3) * 3) - 2, width: cs * 3 + G * 2 + 4, height: cs * 3 + G * 2 + 4, background: b % 2 ? 'rgba(10,8,40,.45)' : 'rgba(10,8,40,.25)', boxShadow: 'inset 0 1px 3px rgba(0,0,0,.5)' }} />
                        ))}
                        {g && !hideBoard && g.values.map((v, i) => {
                            let hl = 0;
                            if (sel >= 0) {
                                if (i === sel) hl = 2;
                                else if (selV && v === selV) hl = 3;
                                else if (ROW[i] === ROW[sel] || COL[i] === COL[sel] || BOX[i] === BOX[sel]) hl = 1;
                            }
                            const sun = g.suns.includes(i) && !g.sunLost.includes(i) && !g.sunGot.includes(i) && v !== g.solution[i];
                            return (
                                <Cell key={i} i={i} v={v} given={!!g.puzzle[i]} wrong={!!v && v !== g.solution[i]} notes={v ? 0 : g.notes[i]}
                                    hl={hl} focus={selV} sun={sun} pop={pops[i] || 0} x={pos(COL[i])} y={pos(ROW[i])} s={cs} onPick={pick} />
                            );
                        })}
                        {waves.map((w) => w.cells.map(([q, d]) => (
                            <div key={`${w.id}-${q}`} className="sd-wave absolute rounded-[6px] pointer-events-none"
                                onAnimationEnd={q === w.cells[w.cells.length - 1][0] ? () => setWaves((arr) => arr.filter((x) => x.id !== w.id)) : undefined}
                                style={{ left: pos(COL[q]), top: pos(ROW[q]), width: cs, height: cs, animationDelay: `${d}ms`, background: w.kind === 'win' ? 'linear-gradient(180deg,rgba(251,211,107,.8),rgba(245,158,11,.5))' : 'linear-gradient(180deg,rgba(199,210,254,.55),rgba(129,140,248,.35))' }} />
                        )))}
                        <canvas ref={sparkCv} className="absolute left-0 top-0 pointer-events-none" />
                        {(phase === 'loading' || hideBoard) && (
                            <div className="absolute inset-0 grid place-items-center">
                                {phase === 'loading' ? (
                                    <div className="text-center">
                                        <div className="sd-load mx-auto w-10 h-10 rounded-full border-[3px] border-indigo-200/25 border-t-indigo-200" />
                                        <div className="mt-3 text-sm font-bold text-indigo-100/80">Crafting a unique puzzle…</div>
                                    </div>
                                ) : (
                                    <div className="text-center px-4">
                                        <div className="font-display text-2xl font-black">Paused</div>
                                        <div className="mt-1 text-sm text-white/60">Your puzzle is saved</div>
                                        <button onClick={resume} className={`mt-4 w-48 mx-auto min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> Resume</button>
                                        <button onClick={openMenu} className={`mt-2 w-48 mx-auto ${GHOST}`}>New puzzle</button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                    <AnimatePresence>
                        {toast && (
                            <motion.div key={toast.id} initial={{ opacity: 0, y: 8, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }}
                                className={`absolute left-1/2 -translate-x-1/2 -top-3 z-20 whitespace-nowrap rounded-full px-3 py-1 text-[12px] font-black shadow-lg ${toast.gold ? 'text-amber-950 bg-gradient-to-b from-yellow-100 to-amber-400' : 'text-indigo-950 bg-gradient-to-b from-white to-indigo-200'}`}>
                                {toast.text}
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>

                {/* tools */}
                <div className="grid grid-cols-4 gap-2" style={{ width: size }}>
                    {[
                        ['Undo', <Undo2 key="i" size={19} />, undo, !live || !undoN, null],
                        ['Erase', <Eraser key="i" size={19} />, erase, !live, null],
                        ['Notes', <Pencil key="i" size={19} />, toggleNotes, !live, notesMode ? 'ON' : 'OFF'],
                        ['Hint', <Lightbulb key="i" size={19} />, hint, !live, g ? g.hints : HINTS],
                    ].map(([label, icon, fn, dis, badge]) => (
                        <button key={label} onClick={fn} disabled={dis}
                            className={`relative min-h-[50px] rounded-2xl border flex flex-col items-center justify-center gap-0.5 disabled:opacity-35 ${label === 'Notes' && notesMode ? 'bg-indigo-400/30 border-indigo-200/70 shadow-[0_0_16px_rgba(129,140,248,.5)]' : 'bg-white/10 border-white/15'}`}>
                            {icon}
                            <span className="text-[11px] font-bold text-white/75 leading-none">{label}</span>
                            {badge !== null && <span className={`absolute -top-1.5 -right-1 min-w-5 h-5 px-1 grid place-items-center rounded-full text-[10px] font-black ${label === 'Hint' ? 'bg-amber-300 text-amber-950' : notesMode ? 'bg-indigo-200 text-indigo-950' : 'bg-white/25 text-white'}`}>{badge}</span>}
                        </button>
                    ))}
                </div>

                {/* number pad */}
                <div className="grid grid-cols-9 gap-1" style={{ width: size }}>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => {
                        const left = 9 - counts[d];
                        return (
                            <button key={d} data-fx="off" onPointerDown={(e) => { e.preventDefault(); place(d); }} disabled={!live || left <= 0}
                                className="relative min-h-[56px] rounded-xl flex flex-col items-center justify-center disabled:opacity-25 active:scale-95 transition-transform"
                                style={{ background: selV === d ? 'linear-gradient(180deg,#8b93ff,#5b5ff0)' : 'linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,.06))', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.25), 0 3px 0 rgba(0,0,0,.3)' }}>
                                <span className={`font-display font-black leading-none ${notesMode ? 'text-[18px] text-indigo-100' : 'text-[24px]'}`}>{d}</span>
                                <span className="mt-0.5 text-[10px] font-bold text-white/45 leading-none">{left}</span>
                            </button>
                        );
                    })}
                </div>
            </main>

            {/* menu */}
            <Modal open={phase === 'menu' && !howto} z={70}>
                <div className="text-center">
                    <div className="text-[11px] font-black tracking-[0.35em] text-indigo-200/80">NEW PUZZLE</div>
                    <div className="mt-1 font-display text-[28px] font-black leading-none">Sudoku</div>
                </div>
                {save && (
                    <button onClick={resumeSave} className="mt-4 w-full min-h-[56px] flex items-center gap-3 rounded-2xl px-3 py-2 text-left bg-gradient-to-b from-amber-200/25 to-amber-500/10 border border-amber-200/40">
                        <span className="w-10 h-10 rounded-xl grid place-items-center bg-gradient-to-b from-yellow-200 to-amber-400 text-amber-950"><Play size={18} fill="currentColor" /></span>
                        <span className="flex-1 min-w-0">
                            <span className="block font-display font-black text-[16px] leading-tight">Continue</span>
                            <span className="block text-[12px] text-white/60">{DIFFS[save.diff].label} · {fmt(save.ms || 0)} · {Math.round((save.values.filter((v, i) => v && v === save.solution[i]).length / 81) * 100)}% filled</span>
                        </span>
                    </button>
                )}
                <div className="mt-3 grid grid-cols-2 gap-2">
                    {ORDER.map((k) => (
                        <button key={k} onClick={() => startNew(k)} className="min-h-[64px] rounded-2xl px-2 py-2 bg-white/[.06] border border-white/10 flex flex-col items-center justify-center">
                            <span className="w-full h-1.5 rounded-full mb-1.5" style={{ background: DIFFS[k].color }} />
                            <span className="font-display font-black text-[15px] leading-tight">{DIFFS[k].label}</span>
                            <span className="flex items-center gap-1 text-[11px] font-bold text-amber-200/80"><Crown size={11} /> {bests[k] ? fmt(bests[k]) : '—'}</span>
                        </button>
                    ))}
                </div>
                <button onClick={toggleStrikes} className="mt-3 w-full min-h-[46px] flex items-center justify-between rounded-xl px-3 bg-white/[.05] border border-white/10">
                    <span className="flex items-center gap-2 text-sm font-bold"><Heart size={15} className="fill-rose-400 text-rose-300" /> 3-strike rule</span>
                    <span className={`relative w-11 h-6 rounded-full transition-colors ${strikes ? 'bg-emerald-400' : 'bg-white/20'}`}>
                        <span className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform" style={{ transform: strikes ? 'translateX(20px)' : 'none' }} />
                    </span>
                </button>
                <button onClick={() => navigate('/')} className={`mt-2 w-full ${GHOST}`}><House size={15} /> Home</button>
            </Modal>

            {/* end card */}
            <Modal open={!!end && !howto}>
                {end && (
                    <div className="text-center">
                        {end.win && end.newBest ? (
                            <motion.div initial={{ scale: 0, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 12, delay: 0.25 }}
                                className="mx-auto inline-flex items-center gap-1.5 rounded-full bg-gradient-to-b from-yellow-200 to-amber-400 px-3 py-1 text-[11px] font-black tracking-[0.2em] text-amber-950 shadow-[0_4px_14px_rgba(251,191,36,0.45)]">
                                <Crown size={13} /> NEW BEST
                            </motion.div>
                        ) : <div className={`text-[11px] font-black tracking-[0.35em] ${end.win ? 'text-indigo-200/80' : 'text-rose-300/80'}`}>{end.win ? 'SOLVED' : 'OUT OF STRIKES'}</div>}
                        <div className="mt-2 font-display text-[54px] font-black tabular-nums leading-none text-indigo-50" style={{ textShadow: '0 4px 0 rgba(0,0,0,.35), 0 0 24px rgba(129,140,248,.5)' }}>
                            {end.win ? fmt(end.ms) : `${end.progress}%`}
                        </div>
                        <div className="mt-1 text-[12px] font-bold text-white/55">{g ? DIFFS[g.diff].label : ''} · {end.win ? 'time' : 'of the empty cells filled'}</div>
                        <div className="mt-3 flex items-center justify-center gap-1.5 text-sm font-bold text-amber-200"><Crown size={16} className="fill-amber-300 text-amber-400" /> Best {g && bests[g.diff] ? fmt(bests[g.diff]) : '—'}</div>
                        {end.win && end.suns === SUNS && (
                            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }}
                                className="mt-3 mx-auto inline-flex items-center gap-1.5 rounded-full border border-amber-200/50 bg-amber-300/15 px-3 py-1 text-[12px] font-black text-amber-100">
                                <Sun size={13} className="fill-amber-300" /> Sun crown · all suns caught
                            </motion.div>
                        )}
                        {end.win && (
                            <div className="mt-4 grid grid-cols-3 gap-2">
                                {[['MISTAKES', end.mistakes], ['HINTS', end.hintsUsed], ['SUNS', `${end.suns}/${SUNS}`]].map(([k, v]) => (
                                    <div key={k} className="rounded-xl bg-black/30 border border-white/10 py-1.5">
                                        <div className="text-[10px] font-black tracking-[0.14em] text-white/50">{k}</div>
                                        <div className="font-mono text-base font-black text-indigo-100">{v}</div>
                                    </div>
                                ))}
                            </div>
                        )}
                        {!end.win && <button onClick={restartSame} className={`mt-4 w-full ${GHOST}`}><RotateCcw size={15} /> Retry this puzzle</button>}
                        <p className="mt-3 text-[11px] font-bold text-indigo-200/80">
                            {end.win
                                ? (end.mistakes === 0 && end.hintsUsed === 0
                                    ? 'Flawless solve! Ready for the next difficulty?'
                                    : 'Next goal: solve with 0 mistakes & 0 hints!')
                                : 'Tip: use Notes mode (N) to mark candidates before committing.'}
                        </p>
                        <div className="mt-4 flex gap-2">
                            <button onClick={() => navigate('/')} className="flex-1 min-h-[48px] rounded-2xl font-black bg-white/10 border border-white/15 flex items-center justify-center gap-1.5"><House size={17} /> Home</button>
                            <button onClick={() => startNew(g?.diff || 'easy')} className={`flex-[1.5] min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> {end.win ? 'Next puzzle' : 'New puzzle'}</button>
                        </div>
                        <button onClick={openMenu} className="mt-2 w-full min-h-[44px] rounded-xl text-sm font-bold text-white/70 bg-white/[.04] border border-white/10">Change difficulty</button>
                    </div>
                )}
            </Modal>

            {/* how to play */}
            <Modal open={howto} z={90}>
                <div className="text-[11px] font-black tracking-[0.35em] text-indigo-200/80 text-center">HOW TO PLAY</div>
                <div className="mt-1 font-display text-2xl font-extrabold text-center">Sudoku</div>
                <div className="mt-4 space-y-2.5">
                    {[
                        ['1', 'Fill 1 to 9', 'each row, column and 3×3 box holds every number once'],
                        [<Pencil key="i" size={14} />, 'Notes, undo, hints', 'pencil in candidates (cleaned automatically) · 3 hints per puzzle · progress saves itself'],
                        [<Sun key="i" size={14} />, 'Catch the suns', 'gold-ringed cells: fill them right on the first try for a bonus hint'],
                    ].map(([icon, a, b], i) => (
                        <div key={a} className="flex items-start gap-3">
                            <span className="shrink-0 w-7 h-7 rounded-full grid place-items-center font-black text-sm text-[#1a1446]" style={{ background: i === 2 ? 'linear-gradient(180deg,#fff3c4,#fbbf24)' : 'linear-gradient(180deg,#e0e7ff,#818cf8)' }}>{icon}</span>
                            <div className="min-w-0">
                                <div className="font-bold text-[14px] leading-tight">{a}</div>
                                <div className="text-[12px] text-white/60 leading-snug">{b}</div>
                            </div>
                        </div>
                    ))}
                </div>
                <button onClick={playFromHelp} className={`mt-5 w-full min-h-[48px] ${CTA}`}><Play size={18} fill="currentColor" /> Play</button>
            </Modal>
        </div>
    );
}
