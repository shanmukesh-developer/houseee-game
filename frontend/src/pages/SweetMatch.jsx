import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, RotateCcw, Star } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { playSound } from '../utils/audio';

// ── Sweet Match: swap-3 puzzle (solo) ───────────────────────────
const N = 8;
const TYPES = 6;
const HS_KEY = 'sv_sweet_level';
const CANDY = [
    { base: '#ff3b5c', light: '#ff9aae' }, // ruby drop
    { base: '#ff8a00', light: '#ffc680' }, // orange gem
    { base: '#ffd000', light: '#fff09a' }, // lemon star
    { base: '#22c55e', light: '#9df5b8' }, // mint square
    { base: '#2f80ff', light: '#9cc3ff' }, // blueberry
    { base: '#a855f7', light: '#dcb8ff' }, // grape heart
];

let uid = 1;
const piece = (t, sp = null) => ({ id: uid++, t, sp });
const rnd = (n) => Math.floor(Math.random() * n);
const levelGoal = (lv) => ({ moves: Math.max(16, 26 - lv), target: 1500 + lv * 900 });

function makeGrid() {
    const g = [];
    for (let r = 0; r < N; r++) {
        g.push([]);
        for (let c = 0; c < N; c++) {
            let t;
            do { t = rnd(TYPES); } while (
                (c >= 2 && g[r][c - 1].t === t && g[r][c - 2].t === t) ||
                (r >= 2 && g[r - 1][c].t === t && g[r - 2][c].t === t)
            );
            g[r].push(piece(t));
        }
    }
    return g;
}

// returns runs: [{cells:[[r,c]...], dir}]
function findRuns(g) {
    const runs = [];
    for (let r = 0; r < N; r++) {
        let s = 0;
        for (let c = 1; c <= N; c++) {
            if (c < N && g[r][c] && g[r][s] && g[r][c].t === g[r][s].t && g[r][c].t >= 0) continue;
            if (c - s >= 3 && g[r][s] && g[r][s].t >= 0) runs.push({ cells: Array.from({ length: c - s }, (_, i) => [r, s + i]), dir: 'h' });
            s = c;
        }
    }
    for (let c = 0; c < N; c++) {
        let s = 0;
        for (let r = 1; r <= N; r++) {
            if (r < N && g[r][c] && g[s][c] && g[r][c].t === g[s][c].t && g[r][c].t >= 0) continue;
            if (r - s >= 3 && g[s][c] && g[s][c].t >= 0) runs.push({ cells: Array.from({ length: r - s }, (_, i) => [s + i, c]), dir: 'v' });
            s = r;
        }
    }
    return runs;
}

function findHint(g) {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        for (const [dr, dc] of [[0, 1], [1, 0]]) {
            const r2 = r + dr, c2 = c + dc;
            if (r2 >= N || c2 >= N) continue;
            const t = g.map(row => row.slice());
            [t[r][c], t[r2][c2]] = [t[r2][c2], t[r][c]];
            if (g[r][c].sp === 'bomb' || g[r2][c2].sp === 'bomb' || findRuns(t).length) return [[r, c], [r2, c2]];
        }
    }
    return null;
}

function Candy({ p, size }) {
    const { base, light } = CANDY[p.t] || { base: '#fff', light: '#fff' };
    const s = size;
    if (p.sp === 'bomb') {
        return (
            <svg viewBox="0 0 40 40" width={s} height={s}>
                <defs><radialGradient id="bombg" cx="35%" cy="30%" r="75%"><stop offset="0" stopColor="#fff" /><stop offset="0.3" stopColor="#6b4cff" /><stop offset="1" stopColor="#1a0b4d" /></radialGradient></defs>
                <circle cx="20" cy="20" r="16" fill="url(#bombg)" />
                {CANDY.map((cd, i) => <circle key={i} cx={20 + Math.cos(i) * 9} cy={20 + Math.sin(i) * 9} r="2.6" fill={cd.base} />)}
                <ellipse cx="14" cy="12" rx="5" ry="2.5" fill="#fff" opacity="0.6" transform="rotate(-30 14 12)" />
            </svg>
        );
    }
    const gid = `cg${p.t}`;
    const shapes = [
        <path key="0" d="M20 4 C30 14 34 20 34 25 A14 14 0 0 1 6 25 C6 20 10 14 20 4 Z" />,
        <polygon key="1" points="20,3 35,15 30,36 10,36 5,15" />,
        <path key="2" d="M20 3 L25 14 L37 15 L28 23 L31 36 L20 29 L9 36 L12 23 L3 15 L15 14 Z" strokeLinejoin="round" />,
        <rect key="3" x="5" y="5" width="30" height="30" rx="8" />,
        <circle key="4" cx="20" cy="20" r="15.5" />,
        <path key="5" d="M20 35 C6 25 3 18 3 13 A8.5 8.5 0 0 1 20 9 A8.5 8.5 0 0 1 37 13 C37 18 34 25 20 35 Z" />,
    ];
    return (
        <svg viewBox="0 0 40 40" width={s} height={s} style={{ overflow: 'visible' }}>
            <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={light} />
                    <stop offset="0.45" stopColor={base} />
                    <stop offset="1" stopColor={base} stopOpacity="1" />
                </linearGradient>
            </defs>
            <g transform="translate(0 1.5)" fill="#000" opacity="0.25">{shapes[p.t]}</g>
            <g fill={`url(#${gid})`} stroke="rgba(0,0,0,0.25)" strokeWidth="1">{shapes[p.t]}</g>
            <ellipse cx="14" cy="13" rx="5.5" ry="3" fill="#fff" opacity="0.55" transform="rotate(-25 14 13)" />
            {(p.sp === 'h' || p.sp === 'v') && (
                <g stroke="#fff" strokeWidth="2.6" strokeLinecap="round" opacity="0.9" transform={p.sp === 'v' ? 'rotate(90 20 20)' : undefined}>
                    <line x1="9" y1="16" x2="31" y2="16" /><line x1="9" y1="21" x2="31" y2="21" /><line x1="9" y1="26" x2="31" y2="26" />
                </g>
            )}
        </svg>
    );
}

export default function SweetMatch() {
    const navigate = useNavigate();
    const [grid, setGrid] = useState(makeGrid);
    const [level, setLevel] = useState(() => { try { return Math.max(1, +localStorage.getItem(HS_KEY) || 1); } catch { return 1; } });
    const [score, setScore] = useState(0);
    const [moves, setMoves] = useState(() => levelGoal(level).moves);
    const [busy, setBusy] = useState(false);
    const [clearing, setClearing] = useState(new Set());
    const [hint, setHint] = useState(null);
    const [banner, setBanner] = useState(null);
    const [result, setResult] = useState(null); // 'win' | 'lose'
    const [size, setSize] = useState(40);
    const [shakeIds, setShakeIds] = useState([]);
    const gridRef = useRef(grid);
    gridRef.current = grid;
    const drag = useRef(null);
    const idle = useRef(null);
    const goal = levelGoal(level);

    useEffect(() => {
        const fit = () => setSize(Math.floor(Math.min((window.innerWidth - 32) / N, (window.innerHeight - 260) / N, 58)));
        fit();
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, []);

    const startLevel = useCallback((lv) => {
        setGrid(makeGrid());
        setScore(0);
        setMoves(levelGoal(lv).moves);
        setLevel(lv);
        setResult(null);
        setHint(null);
        try { localStorage.setItem(HS_KEY, String(lv)); } catch { /* ignore */ }
    }, []);

    // hint after 6s idle
    useEffect(() => {
        clearTimeout(idle.current);
        setHint(null);
        if (busy || result) return;
        idle.current = setTimeout(() => setHint(findHint(gridRef.current)), 6000);
        return () => clearTimeout(idle.current);
    }, [grid, busy, result]);

    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const say = (text) => { setBanner({ text, id: Date.now() }); setTimeout(() => setBanner(null), 1000); };

    // ── cascade resolver ────────────────────────────────────────
    const resolve = async (g, swapAt, forcedClear) => {
        let cascade = 0;
        let total = 0;
        while (true) {
            const runs = forcedClear ? [] : findRuns(g);
            let toClear = new Set(forcedClear || []);
            forcedClear = null;
            const specials = [];
            runs.forEach(run => {
                run.cells.forEach(([r, c]) => toClear.add(`${r},${c}`));
                if (run.cells.length >= 4) {
                    const at = (swapAt && run.cells.find(([r, c]) => swapAt.some(([sr, sc]) => sr === r && sc === c))) || run.cells[Math.floor(run.cells.length / 2)];
                    specials.push({ at, t: g[at[0]][at[1]].t, sp: run.cells.length >= 5 ? 'bomb' : (run.dir === 'h' ? 'v' : 'h') });
                }
            });
            if (!toClear.size) break;

            // chain specials caught in the blast
            let grew = true;
            while (grew) {
                grew = false;
                [...toClear].forEach(k => {
                    const [r, c] = k.split(',').map(Number);
                    const p = g[r][c];
                    if (!p || p.used) return;
                    p.used = true;
                    if (p.sp === 'h') for (let cc = 0; cc < N; cc++) { if (!toClear.has(`${r},${cc}`)) { toClear.add(`${r},${cc}`); grew = true; } }
                    if (p.sp === 'v') for (let rr = 0; rr < N; rr++) { if (!toClear.has(`${rr},${c}`)) { toClear.add(`${rr},${c}`); grew = true; } }
                    if (p.sp === 'bomb') for (let rr = 0; rr < N; rr++) for (let cc = 0; cc < N; cc++) if (g[rr][cc]?.t === p.t && !toClear.has(`${rr},${cc}`)) { toClear.add(`${rr},${cc}`); grew = true; }
                });
            }
            specials.forEach(s => toClear.delete(`${s.at[0]},${s.at[1]}`));

            cascade += 1;
            const pts = toClear.size * 20 * cascade + specials.length * 100;
            total += pts;
            setScore(s => s + pts);
            playSound(cascade >= 3 || toClear.size >= 8 ? 'combo' : cascade === 2 ? 'clear' : 'mark', { shakeScreen: false });
            if (cascade === 2) say('Sweet!');
            if (cascade === 3) say('Delicious!');
            if (cascade >= 4) say('Sugar rush!');

            setClearing(new Set([...toClear].map(k => { const [r, c] = k.split(',').map(Number); return g[r][c]?.id; })));
            await wait(230);
            setClearing(new Set());

            const ng = g.map(row => row.slice());
            toClear.forEach(k => { const [r, c] = k.split(',').map(Number); ng[r][c] = null; });
            specials.forEach(s => { ng[s.at[0]][s.at[1]] = piece(s.t, s.sp); });
            // gravity + refill
            for (let c = 0; c < N; c++) {
                const col = [];
                for (let r = N - 1; r >= 0; r--) if (ng[r][c]) col.push(ng[r][c]);
                for (let r = N - 1, i = 0; r >= 0; r--, i++) ng[r][c] = col[i] || piece(rnd(TYPES));
            }
            g = ng;
            setGrid(g);
            swapAt = null;
            await wait(260);
        }
        // no moves left on the board → reshuffle
        if (!findHint(g)) {
            say('Shuffle!');
            await wait(400);
            g = makeGrid();
            setGrid(g);
        }
        return total;
    };

    const trySwap = async (a, b) => {
        if (busy || result) return;
        const g = gridRef.current.map(row => row.slice());
        const pa = g[a[0]][a[1]], pb = g[b[0]][b[1]];
        [g[a[0]][a[1]], g[b[0]][b[1]]] = [pb, pa];
        setBusy(true);
        setGrid(g);
        playSound('move', { haptic: false });
        await wait(180);

        let forced = null;
        if (pa.sp === 'bomb' || pb.sp === 'bomb') {
            const other = pa.sp === 'bomb' ? pb : pa;
            forced = [`${a[0]},${a[1]}`, `${b[0]},${b[1]}`];
            for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (g[r][c].t === other.t) forced.push(`${r},${c}`);
            say('Rainbow blast!');
        }
        if (!forced && !findRuns(g).length) {
            // not a match: swap back with a little shake
            [g[a[0]][a[1]], g[b[0]][b[1]]] = [pa, pb];
            setGrid(g.map(row => row.slice()));
            setShakeIds([pa.id, pb.id]);
            playSound('error', { shakeScreen: false });
            setTimeout(() => setShakeIds([]), 300);
            setBusy(false);
            return;
        }
        setMoves(m => m - 1);
        await resolve(g, [a, b], forced);
        setBusy(false);
    };

    // level end check
    useEffect(() => {
        if (busy || result) return;
        if (moves <= 0) {
            if (score >= goal.target) { setResult('win'); playSound('win'); }
            else { setResult('lose'); playSound('lose'); }
        }
    }, [moves, busy, score, goal.target, result]);

    const stars = score >= goal.target * 1.6 ? 3 : score >= goal.target * 1.25 ? 2 : score >= goal.target ? 1 : 0;

    // ── input ────────────────────────────────────────────────────
    const onDown = (r, c, e) => { drag.current = { r, c, x: e.clientX, y: e.clientY, done: false }; };
    const onMove = (e) => {
        const d = drag.current;
        if (!d || d.done) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < size * 0.35) return;
        d.done = true;
        const [tr, tc] = Math.abs(dx) > Math.abs(dy) ? [d.r, d.c + Math.sign(dx)] : [d.r + Math.sign(dy), d.c];
        if (tr >= 0 && tr < N && tc >= 0 && tc < N) trySwap([d.r, d.c], [tr, tc]);
    };
    const onUp = () => { drag.current = null; };

    const progress = Math.min(1, score / goal.target);
    const cells = [];
    grid.forEach((row, r) => row.forEach((p, c) => p && cells.push({ p, r, c })));
    const isHint = (r, c) => hint && hint.some(([hr, hc]) => hr === r && hc === c);

    return (
        <div className="fixed inset-0 flex flex-col text-white select-none bg-[radial-gradient(ellipse_at_top,#ff7eb3_0%,#a83279_35%,#3b0a45_75%,#1a0520_100%)]"
            onPointerMove={onMove} onPointerUp={onUp}>
            <header className="flex items-center gap-2 px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
                <button onClick={() => navigate('/')} className="p-2.5 rounded-xl bg-black/20 border border-white/20" aria-label="Back"><ArrowLeft size={20} /></button>
                <div className="flex-1 text-center">
                    <div className="text-[10px] font-black tracking-[0.3em] text-pink-100">SWEET MATCH · LEVEL {level}</div>
                    <div className="text-3xl font-black drop-shadow">{score.toLocaleString('en-IN')}</div>
                </div>
                <div className="text-center px-3 py-1 rounded-2xl bg-black/25 border border-white/20 min-w-[64px]">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-pink-100">Moves</div>
                    <div className={`text-xl font-black ${moves <= 3 ? 'text-yellow-300' : ''}`}>{moves}</div>
                </div>
            </header>

            {/* target bar */}
            <div className="mx-auto w-full max-w-md px-4">
                <div className="relative h-3 rounded-full bg-black/30 overflow-hidden border border-white/15">
                    <motion.div className="absolute inset-y-0 left-0 bg-gradient-to-r from-yellow-300 to-orange-400" animate={{ width: `${progress * 100}%` }} />
                </div>
                <div className="flex justify-between text-[10px] text-pink-100 mt-1"><span>Target {goal.target.toLocaleString('en-IN')}</span>
                    <span className="flex gap-0.5">{[1, 2, 3].map(i => <Star key={i} size={12} className={i <= stars ? 'fill-yellow-300 text-yellow-300' : 'text-white/40'} />)}</span></div>
            </div>

            <div className="flex-1 grid place-items-center">
                <div className="relative rounded-3xl p-2 bg-white/15 border border-white/25 shadow-[0_20px_40px_-10px_rgba(0,0,0,0.6)] backdrop-blur-sm">
                    <div className="relative" style={{ width: size * N, height: size * N }}>
                        {/* checker wells */}
                        {Array.from({ length: N * N }, (_, i) => (
                            <div key={i} className="absolute rounded-lg" style={{ left: (i % N) * size, top: Math.floor(i / N) * size, width: size, height: size, background: (Math.floor(i / N) + i) % 2 ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.04)' }} />
                        ))}
                        {cells.map(({ p, r, c }) => (
                            <motion.div
                                key={p.id}
                                className="absolute grid place-items-center touch-none"
                                initial={{ left: c * size, top: -size, opacity: 0 }}
                                animate={{
                                    left: c * size, top: r * size,
                                    opacity: clearing.has(p.id) ? 0 : 1,
                                    scale: clearing.has(p.id) ? 1.35 : isHint(r, c) ? [1, 1.12, 1] : 1,
                                    x: shakeIds.includes(p.id) ? [0, -4, 4, -3, 0] : 0,
                                }}
                                transition={{
                                    left: { type: 'spring', stiffness: 520, damping: 34 },
                                    top: { type: 'spring', stiffness: 420, damping: 28 },
                                    opacity: { duration: 0.2 }, scale: isHint(r, c) ? { repeat: Infinity, duration: 0.9 } : { duration: 0.2 },
                                    x: { duration: 0.3 },
                                }}
                                style={{ width: size, height: size }}
                                onPointerDown={(e) => onDown(r, c, e)}
                            >
                                <Candy p={p} size={size * 0.86} />
                            </motion.div>
                        ))}
                    </div>
                    <AnimatePresence>
                        {banner && (
                            <motion.div key={banner.id} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0, y: -20 }}
                                className="absolute inset-0 grid place-items-center pointer-events-none">
                                <span className="font-display text-4xl font-black italic text-transparent bg-clip-text bg-gradient-to-b from-white via-yellow-200 to-pink-300"
                                    style={{ WebkitTextStroke: '1.5px rgba(131,24,67,0.6)', filter: 'drop-shadow(0 3px 0 rgba(0,0,0,0.3))' }}>{banner.text}</span>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            </div>

            {result && (
                <div className="absolute inset-0 grid place-items-center bg-black/50 backdrop-blur-sm">
                    <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-center px-8 py-6 rounded-3xl bg-gradient-to-b from-pink-500 to-fuchsia-800 border border-white/30 shadow-2xl">
                        <div className="text-3xl font-extrabold">{result === 'win' ? 'Level complete!' : 'Out of moves'}</div>
                        <div className="flex justify-center gap-1 my-3">{[1, 2, 3].map(i => <Star key={i} size={32} className={i <= stars ? 'fill-yellow-300 text-yellow-300' : 'text-white/30'} />)}</div>
                        <div className="text-pink-100">Score {score.toLocaleString('en-IN')}</div>
                        <button onClick={() => startLevel(result === 'win' ? level + 1 : level)} className="mt-4 btn-primary">
                            {result === 'win' ? 'Next level' : <><RotateCcw size={18} /> Try again</>}
                        </button>
                    </motion.div>
                </div>
            )}
        </div>
    );
}
